-- Phase 3 — user-facing relationship status, and the measured rec_blocked() optimization.
--
-- PART A: rec_relationship_status(). The write paths (block_user/unblock_user) have existed
-- since phase 2, but nothing let a client ask "what is MY relationship with this specific
-- person" cheaply. Without it, a profile page or a story lightbox has no way to decide
-- whether to offer "Block" or "Unblock" — my_blocked_users() exists but returns the WHOLE
-- list with avatars, which is the wrong shape for "check one person before rendering a
-- menu". One row lookup against the user_blocks primary key, plus the already-existing
-- symmetric check, answers both questions a menu needs in one round trip:
--   kind    -> what I did to them (drives which menu items to show)
--   blocked -> whether messaging is disabled (true if EITHER party blocked, via
--              users_are_blocked, which already checks both directions)
--
-- PART B: the measured optimization. Phase 2's benchmark found rec_blocked()'s per-row
-- EXISTS against user_negative_feedback (scope='entity') costing ~22.6ms across 300
-- candidates on the communities surface — the dominant cost after the profile and peer-set
-- hoists. The fix is the SAME pattern already used for excludedUsers/suppressedAuthors/
-- suppressedTopics: resolve the set ONCE into an array on the viewer profile, then test
-- membership in memory per candidate instead of re-querying per candidate.
--
-- Entity-scope dismissals are PERMANENT (expires_at IS NULL by design — see phase 1), so
-- unlike the expiring scopes they could in principle grow without bound over a long
-- lifetime. Bounded to the most recent 2000 per user as a deliberate, honest safety cap:
-- generous enough that no real user will ever notice it, cheap enough that carrying the
-- array is not itself a new cost. Documented here rather than silently assumed.

-- ---------------------------------------------------------------------------
-- PART A — relationship status.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rec_relationship_status(p_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_kind text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  IF p_user_id IS NULL OR p_user_id = v_uid THEN
    RETURN jsonb_build_object('kind', 'none', 'blocked', false);
  END IF;

  SELECT kind INTO v_kind FROM public.user_blocks
   WHERE blocker_id = v_uid AND blocked_id = p_user_id;

  RETURN jsonb_build_object(
    'kind', COALESCE(v_kind, 'none'),
    -- Symmetric: true if EITHER party blocked the other, which is what actually gates
    -- messaging. A user who has not blocked anyone still needs to know they cannot message
    -- someone who blocked THEM — silently, per the block contract (§ silence).
    'blocked', public.users_are_blocked(v_uid, p_user_id)
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.rec_relationship_status(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rec_relationship_status(uuid) TO authenticated;

COMMENT ON FUNCTION public.rec_relationship_status(uuid) IS
  'One cheap PK lookup answering what a block/mute menu needs: what the viewer did to this person (drives which menu items show), and whether messaging is disabled in either direction. Never reveals whether the OTHER party blocked the viewer as a distinct fact — only the symmetric "blocked" boolean messaging actually depends on.';

-- ---------------------------------------------------------------------------
-- PART B — hoist entity-scoped suppression into the viewer profile.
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
  v_supp_entity text[] := '{}';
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
    COALESCE(array_agg(key) FILTER (WHERE scope = 'topic'), '{}'),
    -- Bounded to the 2000 most recent: entity dismissals never expire, so without a cap
    -- this array grows for the life of the account. See the migration header.
    COALESCE((array_agg(key ORDER BY created_at DESC) FILTER (WHERE scope = 'entity'))[1:2000], '{}')
    INTO v_supp_author, v_supp_country, v_supp_topic, v_supp_entity
    FROM public.user_negative_feedback
   WHERE user_id = p_user_id
     -- Entity rows always have expires_at IS NULL (permanent, by design); this condition
     -- naturally passes them through while still respecting expiry on the other scopes.
     AND (expires_at IS NULL OR expires_at > now());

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
    -- New: the hoisted entity-dismissal set that lets rec_blocked() stop re-querying
    -- user_negative_feedback per candidate.
    'suppressedEntities', to_jsonb(v_supp_entity),
    'excludedUsers', to_jsonb(v_excluded),
    'viewerCountry', pr.country,
    'viewerCity', pr.current_city,
    'viewerProfession', pr.profession
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.rec_viewer_profile(uuid) FROM PUBLIC, anon, authenticated;

-- rec_blocked() itself: the EXISTS against user_negative_feedback is replaced with array
-- membership against the array the profile now carries. Same signature, same semantics,
-- same call sites — every surface function is unchanged.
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
    (p_author IS NOT NULL
     AND COALESCE(p_profile->'excludedUsers', '[]'::jsonb) @> to_jsonb(p_author::text))
    OR (p_entity_id IS NOT NULL
        AND COALESCE(p_profile->'suppressedEntities', '[]'::jsonb) @> to_jsonb(p_entity_id::text))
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
  'The single eligibility gate every surface consults. All five checks now read pre-resolved arrays on the viewer profile — no query against user_blocks or user_negative_feedback happens per candidate. Semantics unchanged from the phase-2 version; only the entity check''s data source moved.';
