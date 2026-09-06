-- Unified Personalization & Recommendation Engine — VIEWER PROFILE AND SCORING.
--
-- This is the "UNIFIED USER INTEREST PROFILE" box in the architecture: the single place
-- that answers "who is this user, what are they interested in, which countries matter to
-- them, what are they trying to accomplish, and what are they interested in RIGHT NOW".
--
-- Every surface reads it. No surface computes its own version, which is the actual point:
-- without this, each page invents its own personalization rules and they drift apart.
--
-- THREE INPUTS, MERGED IN PRIORITY ORDER:
--   1. Explicit preferences (user_content_preferences) — what they SAID. Strongest.
--   2. Behavioural profile (user_affinity_scores + user_intent_scores) — what they DID.
--   3. Registration profile (profiles.country/interests/spoken_languages/profession) —
--      what the platform already knew before any of this existed. This is what makes cold
--      start work on day one without an onboarding questionnaire (§3).
--
-- OUTPUT SHAPE. Per-dimension maps of value -> normalized weight in [0, 1], so a surface
-- can score a candidate with a lookup instead of a join, and so scores are comparable
-- across users regardless of how heavy a user their history makes them.
--
-- WHAT IT DELIBERATELY DOES NOT CONTAIN: raw scores, event counts, or anything that would
-- let a client reverse-engineer the weighting. rec_my_profile() (the client-facing one)
-- returns labels only.

-- ---------------------------------------------------------------------------
-- 1. Viewer-safe configuration.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rec_get_config()
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  s public.recommendation_settings;
  prefs public.user_content_preferences;
  v_enabled boolean;
BEGIN
  SELECT * INTO s FROM public.recommendation_settings WHERE id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('enabled', false, 'learning', false, 'surfaces', '{}'::jsonb);
  END IF;

  v_enabled := public.rec_is_enabled_for(v_uid);
  prefs := public.rec_effective_preferences(v_uid);

  -- Only resolved booleans leave the database. The weights, the mix and the event weights
  -- stay server-side: publishing them would publish exactly which actions move a score.
  RETURN jsonb_build_object(
    'enabled', v_enabled AND prefs.personalized_recommendations,
    'learning', v_enabled AND s.learning_enabled AND prefs.use_activity,
    'personalizationAllowed', v_enabled,
    'surfaces', COALESCE(s.surfaces, '{}'::jsonb),
    'onboarded', prefs.onboarded_at IS NOT NULL
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.rec_get_config() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rec_get_config() TO authenticated;

COMMENT ON FUNCTION public.rec_get_config() IS
  'Per-viewer recommendation flags. Returns resolved booleans only — never the ranking weights, which would be a manipulation manual.';

-- ---------------------------------------------------------------------------
-- 2. The internal viewer profile.
--
-- Not granted to clients. Surfaces call it once per request and score against the result.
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
  v_behavioural integer := 0;
BEGIN
  IF p_user_id IS NULL THEN RETURN jsonb_build_object('personalized', false, 'cold', true); END IF;

  SELECT * INTO s FROM public.recommendation_settings WHERE id;
  prefs := public.rec_effective_preferences(p_user_id);
  SELECT * INTO pr FROM public.profiles WHERE id = p_user_id;

  sw := COALESCE(s.weights->'shared', '{}'::jsonb);
  v_w_long  := public.paths_knob(sw, 'w_long', 1.0, 0, 10);
  v_w_short := public.paths_knob(sw, 'w_short', 0.8, 0, 10);
  v_min     := public.paths_knob(sw, 'min_interest', 0.08, 0, 1);

  -- ---- behavioural dimensions ------------------------------------------------------
  -- Normalized within each dimension by that dimension's own maximum, then filtered by
  -- min_interest and capped at 12 values. The cap is the concrete guard behind §18: a
  -- profile can hold at most twelve topics, so no single burst of activity can crowd
  -- everything else out of the ranking.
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

  -- ---- explicit preferences override, at full weight -------------------------------
  -- A stated destination is not evidence to be weighed against behaviour; it is the
  -- answer. Merging with || puts these last so they win on conflict.
  IF array_length(prefs.destination_country_ids, 1) IS NOT NULL THEN
    v_country := v_country || (
      SELECT COALESCE(jsonb_object_agg(c::text, 1.0), '{}'::jsonb)
        FROM unnest(prefs.destination_country_ids) c
    );
  END IF;
  IF array_length(prefs.topics, 1) IS NOT NULL THEN
    v_topic := v_topic || (
      SELECT COALESCE(jsonb_object_agg(lower(t), 1.0), '{}'::jsonb)
        FROM unnest(prefs.topics) t WHERE btrim(t) <> ''
    );
  END IF;
  IF array_length(prefs.goals, 1) IS NOT NULL THEN
    v_intent := v_intent || (
      SELECT COALESCE(jsonb_object_agg(g, 1.0), '{}'::jsonb)
        FROM unnest(prefs.goals) g WHERE btrim(g) <> ''
    );
  END IF;
  IF array_length(prefs.destination_cities, 1) IS NOT NULL THEN
    v_city := v_city || (
      SELECT COALESCE(jsonb_object_agg(lower(c), 1.0), '{}'::jsonb)
        FROM unnest(prefs.destination_cities) c WHERE btrim(c) <> ''
    );
  END IF;
  IF array_length(prefs.languages, 1) IS NOT NULL THEN
    v_language := v_language || (
      SELECT COALESCE(jsonb_object_agg(lower(l), 1.0), '{}'::jsonb)
        FROM unnest(prefs.languages) l WHERE btrim(l) <> ''
    );
  END IF;

  -- ---- COLD START (§3) --------------------------------------------------------------
  -- A brand new account has no behaviour and may have skipped onboarding entirely. It is
  -- NOT, however, a blank slate: registration already collected country, interests, spoken
  -- languages and profession. Using them is the difference between a useful first session
  -- and a globally-popular firehose.
  --
  -- Seeded at 0.6 rather than 1.0: these are weaker statements than a deliberate
  -- preference, and they must yield gracefully as real behaviour accumulates.
  IF pr.id IS NOT NULL THEN
    IF v_country = '{}'::jsonb AND pr.country IS NOT NULL THEN
      v_country := (
        SELECT COALESCE(jsonb_object_agg(c.id::text, 0.6), '{}'::jsonb)
          FROM public.countries c
         WHERE public.paths_normalize_text(c.name::text)
             = public.paths_normalize_text(pr.country)
      );
    END IF;
    IF v_topic = '{}'::jsonb AND array_length(pr.interests, 1) IS NOT NULL THEN
      v_topic := (
        SELECT COALESCE(jsonb_object_agg(lower(btrim(t)), 0.6), '{}'::jsonb)
          FROM unnest(pr.interests) t WHERE btrim(COALESCE(t, '')) <> ''
      );
    END IF;
    IF v_language = '{}'::jsonb THEN
      v_language := (
        SELECT COALESCE(jsonb_object_agg(lower(btrim(l)), 0.6), '{}'::jsonb)
          FROM unnest(COALESCE(pr.spoken_languages, ARRAY[pr.language])) l
         WHERE btrim(COALESCE(l, '')) <> ''
      );
    END IF;
  END IF;

  -- ---- social graph -----------------------------------------------------------------
  -- This platform has no user-to-user follow table. The real graph is: pages you follow,
  -- groups you joined. Both are used; neither is invented.
  SELECT COALESCE(array_agg(bf.business_id), '{}') INTO v_followed
    FROM public.business_followers bf WHERE bf.user_id = p_user_id;
  SELECT COALESCE(array_agg(gm.group_id), '{}') INTO v_groups
    FROM public.group_members gm WHERE gm.user_id = p_user_id;

  -- ---- negative feedback ------------------------------------------------------------
  SELECT
    COALESCE(array_agg(key) FILTER (WHERE scope = 'author'), '{}'),
    COALESCE(array_agg(key) FILTER (WHERE scope = 'country'), '{}'),
    COALESCE(array_agg(key) FILTER (WHERE scope = 'topic'), '{}')
    INTO v_supp_author, v_supp_country, v_supp_topic
    FROM public.user_negative_feedback
   WHERE user_id = p_user_id
     AND scope <> 'entity'
     AND (expires_at IS NULL OR expires_at > now());

  RETURN jsonb_build_object(
    'userId', p_user_id,
    'personalized', prefs.personalized_recommendations AND public.rec_is_enabled_for(p_user_id),
    -- "Cold" is about the profile being thin, not about the account being new: a user who
    -- turned activity learning off is permanently cold, and should get the same
    -- explicit-preference-driven treatment rather than an empty feed.
    'cold', v_behavioural < 3,
    'topic', v_topic,
    'country', v_country,
    'city', v_city,
    'intent', v_intent,
    'industry', v_industry,
    'language', v_language,
    'followedBusinesses', to_jsonb(v_followed),
    'joinedGroups', to_jsonb(v_groups),
    'suppressedAuthors', to_jsonb(v_supp_author),
    'suppressedCountries', to_jsonb(v_supp_country),
    'suppressedTopics', to_jsonb(v_supp_topic),
    'viewerCountry', pr.country,
    'viewerCity', pr.current_city,
    'viewerProfession', pr.profession
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.rec_viewer_profile(uuid) FROM PUBLIC, anon, authenticated;

COMMENT ON FUNCTION public.rec_viewer_profile(uuid) IS
  'The unified interest profile for one viewer: explicit preferences, behavioural affinity and registration data merged into normalized per-dimension weight maps. Internal — clients see rec_my_profile() instead.';

-- ---------------------------------------------------------------------------
-- 3. Shared relevance scoring.
--
-- One implementation, so "matches my interests" means the same thing on every surface.
-- Surfaces differ in how heavily they WEIGH this against social proximity, freshness and
-- quality — not in how it is computed.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rec_topic_match(p_profile jsonb, p_topics text[])
RETURNS numeric
LANGUAGE sql
IMMUTABLE PARALLEL SAFE
SET search_path = pg_catalog, public
AS $function$
  -- Mean of the matched topic weights rather than the sum: summing would reward items
  -- tagged with many topics regardless of how well any of them fit, which is how a
  -- recommender ends up promoting whatever is most broadly labelled.
  SELECT COALESCE(
    (SELECT avg(COALESCE((p_profile->'topic'->>t)::numeric, 0))
       FROM unnest(COALESCE(p_topics, '{}'::text[])) t),
    0
  );
$function$;

CREATE OR REPLACE FUNCTION public.rec_dim_match(p_profile jsonb, p_dimension text, p_value text)
RETURNS numeric
LANGUAGE sql
IMMUTABLE PARALLEL SAFE
SET search_path = pg_catalog, public
AS $function$
  SELECT CASE
    WHEN p_value IS NULL OR btrim(p_value) = '' THEN 0
    ELSE COALESCE((p_profile->p_dimension->>lower(btrim(p_value)))::numeric, 0)
  END;
$function$;

-- Exponential freshness decay, shared so "recent" behaves identically everywhere.
-- STABLE, not IMMUTABLE: it reads now(). Marking it immutable would let the planner fold
-- it to a constant and silently freeze freshness at plan time.
CREATE OR REPLACE FUNCTION public.rec_freshness(p_at timestamptz, p_half_life_hours numeric)
RETURNS numeric
LANGUAGE sql
STABLE PARALLEL SAFE
SET search_path = pg_catalog, public
AS $function$
  SELECT CASE
    WHEN p_at IS NULL THEN 0
    ELSE power(0.5, greatest(0, extract(epoch FROM (now() - p_at)) / 3600.0)
                    / greatest(1, p_half_life_hours))
  END;
$function$;

REVOKE ALL ON FUNCTION public.rec_topic_match(jsonb, text[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.rec_dim_match(jsonb, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.rec_freshness(timestamptz, numeric) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. "Why am I seeing this?" (§27).
--
-- Reason CODES, never prose and never a score. The client renders the code in the viewer's
-- language, which is also what stops an explanation from leaking anything: a code cannot
-- accidentally contain another user's name, and the set of codes is closed.
--
-- The order matters — it is the order of honesty. The strongest true reason is returned,
-- so "you follow this page" wins over "popular right now" whenever both are true.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rec_reason(
  p_profile jsonb,
  p_kind text,
  p_topics text[],
  p_country uuid,
  p_author uuid,
  p_business uuid,
  p_is_social boolean,
  p_is_exploration boolean
)
RETURNS text
LANGUAGE sql
IMMUTABLE PARALLEL SAFE
SET search_path = pg_catalog, public
AS $function$
  SELECT CASE
    WHEN COALESCE(p_is_social, false) THEN 'social'
    WHEN p_business IS NOT NULL
      AND p_profile->'followedBusinesses' @> to_jsonb(p_business) THEN 'followed'
    WHEN p_country IS NOT NULL
      AND COALESCE((p_profile->'country'->>p_country::text)::numeric, 0) >= 0.5
      AND public.rec_topic_match(p_profile, p_topics) >= 0.3 THEN 'country_and_topic'
    WHEN p_country IS NOT NULL
      AND COALESCE((p_profile->'country'->>p_country::text)::numeric, 0) >= 0.3 THEN 'country'
    WHEN public.rec_topic_match(p_profile, p_topics) >= 0.3 THEN 'topic'
    WHEN COALESCE(p_is_exploration, false) THEN 'discovery'
    ELSE 'popular'
  END;
$function$;

REVOKE ALL ON FUNCTION public.rec_reason(jsonb, text, text[], uuid, uuid, uuid, boolean, boolean)
  FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5. The client-facing profile view.
--
-- Labels and booleans. No scores, no counts, no raw history — the user learns what the
-- system thinks they care about, not how confident it is or what produced it (§27, §34).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rec_my_profile()
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  p jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  p := public.rec_viewer_profile(v_uid);

  RETURN jsonb_build_object(
    'personalized', p->'personalized',
    'cold', p->'cold',
    -- Ordered by weight, but the weight itself is not returned.
    'topics', COALESCE((
      SELECT jsonb_agg(k ORDER BY v::numeric DESC)
        FROM jsonb_each_text(COALESCE(p->'topic', '{}'::jsonb)) AS e(k, v)
    ), '[]'::jsonb),
    'countries', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', e.k, 'name', c.name) ORDER BY e.v::numeric DESC)
        FROM jsonb_each_text(COALESCE(p->'country', '{}'::jsonb)) AS e(k, v)
        JOIN public.countries c ON c.id::text = e.k
    ), '[]'::jsonb),
    'goals', COALESCE((
      SELECT jsonb_agg(k ORDER BY v::numeric DESC)
        FROM jsonb_each_text(COALESCE(p->'intent', '{}'::jsonb)) AS e(k, v)
    ), '[]'::jsonb)
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.rec_my_profile() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rec_my_profile() TO authenticated;

COMMENT ON FUNCTION public.rec_my_profile() IS
  'What the recommender believes the calling user is interested in, as labels only. Never returns scores, counts or the raw behavioural log.';

-- ---------------------------------------------------------------------------
-- 6. Preferences: read and write.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rec_my_preferences()
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  p public.user_content_preferences;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  p := public.rec_effective_preferences(v_uid);
  RETURN jsonb_build_object(
    'personalizedRecommendations', p.personalized_recommendations,
    'useActivity', p.use_activity,
    'destinationCountryIds', to_jsonb(p.destination_country_ids),
    'destinationCities', to_jsonb(p.destination_cities),
    'topics', to_jsonb(p.topics),
    'goals', to_jsonb(p.goals),
    'languages', to_jsonb(p.languages),
    'onboarded', p.onboarded_at IS NOT NULL
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.rec_my_preferences() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rec_my_preferences() TO authenticated;

-- Partial update. NULL means "leave alone", so the settings UI can save one switch without
-- having to send — and therefore without being able to clobber — everything else.
CREATE OR REPLACE FUNCTION public.rec_set_preferences(p_patch jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  cur public.user_content_preferences;
  v_countries uuid[];
  v_cities text[];
  v_topics text[];
  v_goals text[];
  v_languages text[];
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  IF p_patch IS NULL OR jsonb_typeof(p_patch) <> 'object' THEN
    RAISE EXCEPTION 'patch must be a JSON object' USING ERRCODE = '22023';
  END IF;
  IF NOT public.rec_rate_limit('rec_prefs', 30, 60) THEN
    RAISE EXCEPTION 'Too many requests. Please wait and try again.' USING ERRCODE = '53400';
  END IF;

  cur := public.rec_effective_preferences(v_uid);

  -- Every array is validated and truncated here rather than trusted. The CHECK constraints
  -- are the backstop; this is what stops a valid-but-hostile 10-element array of junk from
  -- reaching them and raising an error the user cannot act on.
  v_countries := CASE WHEN p_patch ? 'destinationCountryIds' THEN (
      SELECT COALESCE(array_agg(c.id), '{}')
        FROM (SELECT DISTINCT jsonb_array_elements_text(p_patch->'destinationCountryIds') AS v
               LIMIT 10) x
        JOIN public.countries c ON c.id::text = x.v
    ) ELSE cur.destination_country_ids END;

  v_cities := CASE WHEN p_patch ? 'destinationCities' THEN (
      SELECT COALESCE(array_agg(DISTINCT left(btrim(v), 80)), '{}')
        FROM (SELECT jsonb_array_elements_text(p_patch->'destinationCities') AS v LIMIT 10) x
       WHERE btrim(v) <> ''
    ) ELSE cur.destination_cities END;

  v_topics := CASE WHEN p_patch ? 'topics' THEN (
      SELECT COALESCE(array_agg(DISTINCT lower(left(btrim(v), 60))), '{}')
        FROM (SELECT jsonb_array_elements_text(p_patch->'topics') AS v LIMIT 30) x
       WHERE btrim(v) <> ''
    ) ELSE cur.topics END;

  -- Goals are a closed vocabulary, shared with user_intent_scores.intent_type. Anything
  -- else is dropped rather than stored, so the two can never disagree.
  v_goals := CASE WHEN p_patch ? 'goals' THEN (
      SELECT COALESCE(array_agg(DISTINCT v), '{}')
        FROM (SELECT jsonb_array_elements_text(p_patch->'goals') AS v LIMIT 10) x
       WHERE v IN (
         'move_to_country', 'work_in_country', 'study_in_country', 'visit_country',
         'find_accommodation', 'prepare_documents', 'understand_visa',
         'settle_in_country', 'start_business', 'integrate_locally')
    ) ELSE cur.goals END;

  v_languages := CASE WHEN p_patch ? 'languages' THEN (
      SELECT COALESCE(array_agg(DISTINCT lower(left(btrim(v), 20))), '{}')
        FROM (SELECT jsonb_array_elements_text(p_patch->'languages') AS v LIMIT 10) x
       WHERE btrim(v) <> ''
    ) ELSE cur.languages END;

  INSERT INTO public.user_content_preferences AS u (
    user_id, personalized_recommendations, use_activity,
    destination_country_ids, destination_cities, topics, goals, languages,
    onboarded_at, updated_at
  ) VALUES (
    v_uid,
    COALESCE((p_patch->>'personalizedRecommendations')::boolean, cur.personalized_recommendations),
    COALESCE((p_patch->>'useActivity')::boolean, cur.use_activity),
    v_countries, v_cities, v_topics, v_goals, v_languages,
    CASE WHEN COALESCE((p_patch->>'onboarded')::boolean, false) THEN now() ELSE cur.onboarded_at END,
    now()
  )
  ON CONFLICT (user_id) DO UPDATE SET
    personalized_recommendations = EXCLUDED.personalized_recommendations,
    use_activity = EXCLUDED.use_activity,
    destination_country_ids = EXCLUDED.destination_country_ids,
    destination_cities = EXCLUDED.destination_cities,
    topics = EXCLUDED.topics,
    goals = EXCLUDED.goals,
    languages = EXCLUDED.languages,
    onboarded_at = COALESCE(u.onboarded_at, EXCLUDED.onboarded_at),
    updated_at = now();

  -- Turning activity learning OFF deletes what was learned. Leaving it in place would mean
  -- the switch stops new learning but keeps acting on old inferences, which is not what
  -- anyone means by that switch (§34).
  IF COALESCE((p_patch->>'useActivity')::boolean, cur.use_activity) = false THEN
    DELETE FROM public.user_affinity_scores WHERE user_id = v_uid;
    DELETE FROM public.user_intent_scores WHERE user_id = v_uid;
    DELETE FROM public.recommendation_exposures WHERE user_id = v_uid;
    DELETE FROM public.path_signal_events WHERE user_id = v_uid;
  END IF;

  RETURN public.rec_my_preferences();
END;
$function$;

REVOKE ALL ON FUNCTION public.rec_set_preferences(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rec_set_preferences(jsonb) TO authenticated;

COMMENT ON FUNCTION public.rec_set_preferences(jsonb) IS
  'Partial update of the calling user''s content preferences. Turning useActivity off also erases the behavioural profile — the switch means "do not use my activity", not "stop adding to it".';

-- ---------------------------------------------------------------------------
-- 7. "Not interested" (§28).
--
-- Scope decides how far the signal travels. A reason is optional and never required.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rec_not_interested(
  p_scope text,
  p_key text,
  p_entity_kind text DEFAULT NULL,
  p_reason text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  lim jsonb;
  v_days integer;
  v_expires timestamptz;
  v_key text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  IF p_scope IS NULL OR p_scope NOT IN ('entity', 'author', 'country', 'topic') THEN
    RAISE EXCEPTION 'Invalid scope' USING ERRCODE = '22023';
  END IF;
  IF NOT public.rec_rate_limit('rec_negative', 60, 60) THEN
    RAISE EXCEPTION 'Too many requests. Please wait and try again.' USING ERRCODE = '53400';
  END IF;

  v_key := left(btrim(COALESCE(p_key, '')), 80);
  IF v_key = '' THEN
    RAISE EXCEPTION 'Missing target' USING ERRCODE = '22023';
  END IF;
  IF p_scope = 'topic' THEN v_key := lower(v_key); END IF;

  SELECT limits INTO lim FROM public.recommendation_settings WHERE id;
  v_days := greatest(1, COALESCE((lim->>'negative_feedback_days')::integer, 120));

  -- An entity dismissal is permanent: you do not want that specific post back. A broader
  -- dismissal expires, because suppressing a whole country or topic forever off one bad
  -- afternoon is how a recommender quietly amputates part of the product.
  v_expires := CASE WHEN p_scope = 'entity' THEN NULL
                    ELSE now() + make_interval(days => v_days) END;

  INSERT INTO public.user_negative_feedback (
    user_id, scope, key, entity_kind, reason, created_at, expires_at
  ) VALUES (
    v_uid, p_scope, v_key,
    CASE WHEN p_scope = 'entity' THEN NULLIF(btrim(COALESCE(p_entity_kind, '')), '') ELSE NULL END,
    NULLIF(btrim(COALESCE(p_reason, '')), ''),
    now(), v_expires
  )
  ON CONFLICT (user_id, scope, key) DO UPDATE SET
    reason = COALESCE(EXCLUDED.reason, public.user_negative_feedback.reason),
    entity_kind = COALESCE(EXCLUDED.entity_kind, public.user_negative_feedback.entity_kind),
    created_at = now(),
    expires_at = EXCLUDED.expires_at;

  RETURN jsonb_build_object('ok', true, 'scope', p_scope);
END;
$function$;

REVOKE ALL ON FUNCTION public.rec_not_interested(text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rec_not_interested(text, text, text, text) TO authenticated;

COMMENT ON FUNCTION public.rec_not_interested(text, text, text, text) IS
  'Records scoped negative feedback for the calling user. Entity dismissals are permanent; author/country/topic dismissals expire after recommendation_settings.limits.negative_feedback_days.';

-- Undo, so a dismissal is not a one-way door.
CREATE OR REPLACE FUNCTION public.rec_undo_not_interested(p_scope text, p_key text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  DELETE FROM public.user_negative_feedback
   WHERE user_id = v_uid AND scope = p_scope AND key = left(btrim(COALESCE(p_key, '')), 80);
  RETURN jsonb_build_object('ok', true);
END;
$function$;

REVOKE ALL ON FUNCTION public.rec_undo_not_interested(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rec_undo_not_interested(text, text) TO authenticated;
