-- Blocking enforcement across every recommendation surface, plus people search.
--
-- The pleasant discovery here is that no surface function needs to change. All ten already
-- funnel their eligibility decision through rec_blocked(), which is exactly the
-- "reusable eligibility helper" this needed — it just did not know about blocks yet. So
-- two functions change and all ten surfaces are covered:
--
--   rec_viewer_profile()  resolves the exclusion set ONCE per request into the profile
--   rec_blocked()         consults it, alongside the negative-feedback scopes it already had
--
-- Every surface passes the candidate's owning user as p_author already:
--   people -> c.id     stories -> c.user_id       feed -> e.author_id
--   specialists/services/accommodation -> owner_id
--   communities -> created_by   jobs/blog -> author_id   events -> organizer_id
--
-- PERFORMANCE. The set is carried inside the profile jsonb, which is a plpgsql local, so
-- the per-row check reads memory rather than touching user_blocks. That is the difference
-- between one index scan per REQUEST and one correlated subquery per candidate ROW.
-- Block lists are small and rate-limited (60/hour), so the linear jsonb containment check
-- is cheaper than the join it replaces.

-- ---------------------------------------------------------------------------
-- 1. Carry the exclusion set on the viewer profile.
--
-- Only the tail of the function changes (the returned object). Reproduced in full because
-- plpgsql has no partial replacement.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rec_viewer_profile(p_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  s public.recommendation_settings;
  prefs public.user_content_preferences;
  pr public.profiles;
  sw jsonb;
  imap jsonb;
  v_w_long numeric;
  v_w_short numeric;
  v_min numeric;

  v_topic jsonb := '{}'::jsonb;
  v_country jsonb := '{}'::jsonb;
  v_city jsonb := '{}'::jsonb;
  v_intent jsonb := '{}'::jsonb;
  v_industry jsonb := '{}'::jsonb;
  v_language jsonb := '{}'::jsonb;

  v_followed uuid[] := '{}';
  v_groups uuid[] := '{}';
  v_supp_author text[] := '{}';
  v_supp_country text[] := '{}';
  v_supp_topic text[] := '{}';
  v_excluded uuid[] := '{}';
  v_behavioural integer := 0;
BEGIN
  IF p_user_id IS NULL THEN RETURN jsonb_build_object('personalized', false, 'cold', true); END IF;

  SELECT * INTO s FROM public.recommendation_settings WHERE id;
  prefs := public.rec_effective_preferences(p_user_id);
  SELECT * INTO pr FROM public.profiles WHERE id = p_user_id;

  sw   := COALESCE(s.weights->'shared', '{}'::jsonb);
  imap := COALESCE(s.profile_interest_map, '{}'::jsonb);
  v_w_long  := public.paths_knob(sw, 'w_long', 1.0, 0, 10);
  v_w_short := public.paths_knob(sw, 'w_short', 0.8, 0, 10);
  v_min     := public.paths_knob(sw, 'min_interest', 0.08, 0, 1);

  IF prefs.use_activity THEN
    WITH scored AS (
      SELECT a.dimension, a.value,
             (v_w_long * a.long_score + v_w_short * a.short_score) AS combined
        FROM public.user_affinity_scores a
       WHERE a.user_id = p_user_id
    ),
    normalized AS (
      SELECT dimension, value,
             combined / NULLIF(max(combined) OVER (PARTITION BY dimension), 0) AS w,
             row_number() OVER (PARTITION BY dimension ORDER BY combined DESC) AS rn
        FROM scored
       WHERE combined > 0
    )
    SELECT
      COALESCE(jsonb_object_agg(value, round(w, 4)) FILTER (WHERE dimension = 'topic'), '{}'::jsonb),
      COALESCE(jsonb_object_agg(value, round(w, 4)) FILTER (WHERE dimension = 'country'), '{}'::jsonb),
      COALESCE(jsonb_object_agg(value, round(w, 4)) FILTER (WHERE dimension = 'city'), '{}'::jsonb),
      COALESCE(jsonb_object_agg(value, round(w, 4)) FILTER (WHERE dimension = 'intent'), '{}'::jsonb),
      COALESCE(jsonb_object_agg(value, round(w, 4)) FILTER (WHERE dimension = 'industry'), '{}'::jsonb),
      COALESCE(jsonb_object_agg(value, round(w, 4)) FILTER (WHERE dimension = 'language'), '{}'::jsonb),
      count(*)
      INTO v_topic, v_country, v_city, v_intent, v_industry, v_language, v_behavioural
      FROM normalized
     WHERE w >= v_min AND rn <= 12;
  END IF;

  IF array_length(prefs.destination_country_ids, 1) IS NOT NULL THEN
    v_country := v_country || (
      SELECT COALESCE(jsonb_object_agg(c::text, 1.0), '{}'::jsonb)
        FROM unnest(prefs.destination_country_ids) c);
  END IF;
  IF array_length(prefs.topics, 1) IS NOT NULL THEN
    v_topic := v_topic || (
      SELECT COALESCE(jsonb_object_agg(lower(t), 1.0), '{}'::jsonb)
        FROM unnest(prefs.topics) t WHERE btrim(t) <> '');
  END IF;
  IF array_length(prefs.goals, 1) IS NOT NULL THEN
    v_intent := v_intent || (
      SELECT COALESCE(jsonb_object_agg(g, 1.0), '{}'::jsonb)
        FROM unnest(prefs.goals) g WHERE btrim(g) <> '');
  END IF;
  IF array_length(prefs.destination_cities, 1) IS NOT NULL THEN
    v_city := v_city || (
      SELECT COALESCE(jsonb_object_agg(lower(c), 1.0), '{}'::jsonb)
        FROM unnest(prefs.destination_cities) c WHERE btrim(c) <> '');
  END IF;
  IF array_length(prefs.languages, 1) IS NOT NULL THEN
    v_language := v_language || (
      SELECT COALESCE(jsonb_object_agg(lower(l), 1.0), '{}'::jsonb)
        FROM unnest(prefs.languages) l WHERE btrim(l) <> '');
  END IF;

  IF pr.id IS NOT NULL THEN
    IF v_country = '{}'::jsonb AND pr.country IS NOT NULL THEN
      v_country := (
        SELECT COALESCE(jsonb_object_agg(c.id::text, 0.6), '{}'::jsonb)
          FROM public.countries c
         WHERE public.paths_normalize_text(c.name::text)
             = public.paths_normalize_text(pr.country));
    END IF;
    IF v_topic = '{}'::jsonb AND array_length(pr.interests, 1) IS NOT NULL THEN
      v_topic := (
        SELECT COALESCE(jsonb_object_agg(t, 0.6), '{}'::jsonb)
          FROM (
            SELECT DISTINCT jsonb_array_elements_text(
                     COALESCE(imap->'topics'->public.paths_normalize_text(i), '[]'::jsonb)) AS t
              FROM unnest(pr.interests) i
             WHERE btrim(COALESCE(i, '')) <> ''
          ) x);
    END IF;
    IF v_intent = '{}'::jsonb AND array_length(pr.interests, 1) IS NOT NULL THEN
      v_intent := (
        SELECT COALESCE(jsonb_object_agg(g, 0.6), '{}'::jsonb)
          FROM (
            SELECT DISTINCT imap->'goals'->>public.paths_normalize_text(i) AS g
              FROM unnest(pr.interests) i
             WHERE btrim(COALESCE(i, '')) <> ''
          ) x WHERE g IS NOT NULL);
    END IF;
    IF v_language = '{}'::jsonb THEN
      v_language := (
        SELECT COALESCE(jsonb_object_agg(code, 0.6), '{}'::jsonb)
          FROM (
            SELECT DISTINCT COALESCE(
                     imap->'languages'->>public.paths_normalize_text(l),
                     CASE WHEN length(btrim(l)) <= 3 THEN lower(btrim(l)) END
                   ) AS code
              FROM unnest(COALESCE(NULLIF(pr.spoken_languages, '{}'), ARRAY[pr.language])) l
             WHERE btrim(COALESCE(l, '')) <> ''
          ) x WHERE code IS NOT NULL);
    END IF;
  END IF;

  SELECT COALESCE(array_agg(bf.business_id), '{}') INTO v_followed
    FROM public.business_followers bf WHERE bf.user_id = p_user_id;
  SELECT COALESCE(array_agg(gm.group_id), '{}') INTO v_groups
    FROM public.group_members gm WHERE gm.user_id = p_user_id;

  SELECT
    COALESCE(array_agg(key) FILTER (WHERE scope = 'author'), '{}'),
    COALESCE(array_agg(key) FILTER (WHERE scope = 'country'), '{}'),
    COALESCE(array_agg(key) FILTER (WHERE scope = 'topic'), '{}')
    INTO v_supp_author, v_supp_country, v_supp_topic
    FROM public.user_negative_feedback
   WHERE user_id = p_user_id AND scope <> 'entity'
     AND (expires_at IS NULL OR expires_at > now());

  -- Blocks and mutes, resolved once. Every surface consults this through rec_blocked().
  v_excluded := public.rec_excluded_user_ids(p_user_id);

  RETURN jsonb_build_object(
    'userId', p_user_id,
    'personalized', prefs.personalized_recommendations AND public.rec_is_enabled_for(p_user_id),
    'cold', v_behavioural < 3,
    'topic', v_topic, 'country', v_country, 'city', v_city,
    'intent', v_intent, 'industry', v_industry, 'language', v_language,
    'followedBusinesses', to_jsonb(v_followed),
    'joinedGroups', to_jsonb(v_groups),
    'suppressedAuthors', to_jsonb(v_supp_author),
    'suppressedCountries', to_jsonb(v_supp_country),
    'suppressedTopics', to_jsonb(v_supp_topic),
    'excludedUsers', to_jsonb(v_excluded),
    'viewerCountry', pr.country,
    'viewerCity', pr.current_city,
    'viewerProfession', pr.profession
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.rec_viewer_profile(uuid) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Teach the shared eligibility helper about blocks.
--
-- BLOCKING OVERRIDES RELEVANCE, ALWAYS. It is evaluated first and is not weighted against
-- anything — there is no score high enough to surface a blocked person.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rec_blocked(
  p_profile jsonb, p_user_id uuid, p_entity_id uuid,
  p_author uuid, p_country uuid, p_topics text[]
)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
  SELECT
    -- Blocked or muted: checked first and unconditionally. Never a ranking penalty.
    (p_author IS NOT NULL
     AND COALESCE(p_profile->'excludedUsers', '[]'::jsonb) @> to_jsonb(p_author::text))
    OR EXISTS (
      SELECT 1 FROM public.user_negative_feedback f
       WHERE f.user_id = p_user_id AND f.scope = 'entity'
         AND f.key = p_entity_id::text
         AND (f.expires_at IS NULL OR f.expires_at > now())
    )
    OR (p_author IS NOT NULL
        AND COALESCE(p_profile->'suppressedAuthors', '[]'::jsonb) @> to_jsonb(p_author::text))
    OR (p_country IS NOT NULL
        AND COALESCE(p_profile->'suppressedCountries', '[]'::jsonb) @> to_jsonb(p_country::text))
    OR EXISTS (
      SELECT 1 FROM unnest(COALESCE(p_topics, '{}'::text[])) t
       WHERE COALESCE(p_profile->'suppressedTopics', '[]'::jsonb) @> to_jsonb(t)
    );
$function$;

REVOKE ALL ON FUNCTION public.rec_blocked(jsonb, uuid, uuid, uuid, uuid, text[])
  FROM PUBLIC, anon, authenticated;

COMMENT ON FUNCTION public.rec_blocked(jsonb, uuid, uuid, uuid, uuid, text[]) IS
  'The single eligibility gate every recommendation surface consults: blocks and mutes first (they override relevance absolutely), then scoped negative feedback. Reads the pre-resolved exclusion set from the viewer profile rather than joining user_blocks per row.';

-- ---------------------------------------------------------------------------
-- 3. PEOPLE SEARCH.
--
-- SearchPage queried public.profiles directly, and profiles' SELECT policy is USING(true)
-- — correct for rendering an author's name on a post, wrong for discovery. Tightening the
-- table policy would make blocked users' rows vanish from every join in the app (a post
-- would render with no author instead of not rendering), so discovery gets its own gate
-- instead: a SECURITY DEFINER RPC that the search page calls.
--
-- This is what "do not rely on frontend hiding" means in practice here — the filtering
-- happens in the database, on a surface built for it.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.search_profiles(
  p_query text,
  p_limit integer DEFAULT 15
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_excluded uuid[];
  v_term text;
  v_limit integer := greatest(1, least(COALESCE(p_limit, 15), 50));
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  v_term := btrim(COALESCE(p_query, ''));
  IF length(v_term) < 2 THEN RETURN '[]'::jsonb; END IF;

  v_excluded := public.rec_excluded_user_ids(v_uid);

  RETURN COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
             'id', x.id, 'full_name', x.full_name, 'avatar_url', x.avatar_url,
             'bio', x.bio, 'current_city', x.current_city, 'country', x.country)
           ORDER BY x.full_name)
      FROM (
        SELECT p.id, p.full_name, p.avatar_url, p.bio, p.current_city, p.country
          FROM public.profiles p
         WHERE p.id <> v_uid
           AND p.id <> ALL (v_excluded)
           AND NOT COALESCE(p.is_banned, false)
           AND COALESCE(p.status, 'active') = 'active'
           AND (p.deactivated_until IS NULL OR p.deactivated_until < now())
           -- Accent-insensitive, and the term is matched as a LITERAL: passing it to
           -- ILIKE unescaped would let '%' and '_' turn a search into an enumeration.
           AND public.paths_normalize_text(p.full_name)
               LIKE '%' || replace(replace(replace(
                     public.paths_normalize_text(v_term),
                     '\', '\\'), '%', '\%'), '_', '\_') || '%'
         ORDER BY p.full_name
         LIMIT v_limit
      ) x
  ), '[]'::jsonb);
END;
$function$;

REVOKE ALL ON FUNCTION public.search_profiles(text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.search_profiles(text, integer) TO authenticated;

COMMENT ON FUNCTION public.search_profiles(text, integer) IS
  'People search with blocking, banning and deactivation applied server-side. Exists because profiles'' own SELECT policy is USING(true) — correct for rendering authorship, wrong for discovery.';
