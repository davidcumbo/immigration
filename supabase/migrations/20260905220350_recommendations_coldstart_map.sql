-- Cold start — translate registration data into the content graph's vocabulary.
--
-- profiles.interests does NOT hold topic slugs. It holds i18n KEYS from the settings form
-- ('interestEmployment', 'interestStudy', ...), and profiles.spoken_languages holds
-- Portuguese language NAMES ('Português', 'Inglês'). The content graph speaks a different
-- vocabulary: topics like 'jobs' / 'visa' / 'universities' (22 of them, defined by
-- path_keywords) and ISO-ish language codes.
--
-- Seeding a cold profile with 'interestemployment' therefore matches nothing at all — the
-- cold-start path silently produced a profile that looked populated and ranked nothing.
-- This migration is the translation layer, kept as DATA so adding a new interest option to
-- the settings form is an UPDATE rather than a code change.
--
-- The mapping is deliberately conservative. 'interestEmployment' maps to jobs and salaries,
-- not to the seven topics an employment-seeker might conceivably care about: a registration
-- checkbox is a weak signal and should not pre-populate half the taxonomy.

ALTER TABLE public.recommendation_settings
  ADD COLUMN IF NOT EXISTS profile_interest_map jsonb NOT NULL DEFAULT jsonb_build_object(
    'topics', jsonb_build_object(
      'interestemployment',      jsonb_build_array('jobs', 'salaries'),
      'intereststudy',           jsonb_build_array('universities', 'student_life', 'scholarships'),
      'interesttourism',         jsonb_build_array('culture', 'transport'),
      'interestinvestment',      jsonb_build_array('business', 'banking', 'taxes'),
      'interestentrepreneurship',jsonb_build_array('business', 'contracts'),
      'interestimmigration',     jsonb_build_array('visa', 'documents', 'getting_started'),
      'interestfamily',          jsonb_build_array('documents', 'community'),
      'interestbusiness',        jsonb_build_array('business', 'banking'),
      'interesttechnology',      jsonb_build_array('jobs'),
      'interestother',           jsonb_build_array()
    ),
    'goals', jsonb_build_object(
      'interestemployment',      'work_in_country',
      'intereststudy',           'study_in_country',
      'interesttourism',         'visit_country',
      'interestinvestment',      'start_business',
      'interestentrepreneurship','start_business',
      'interestimmigration',     'move_to_country',
      'interestfamily',          'settle_in_country',
      'interestbusiness',        'start_business'
    ),
    -- The profile form stores language NAMES in Portuguese. The content graph and
    -- path_keywords.locale use codes. Accent-stripped keys, because that is what
    -- paths_normalize_text produces.
    'languages', jsonb_build_object(
      'portugues', 'pt', 'ingles', 'en', 'frances', 'fr', 'espanhol', 'es',
      'portuguese', 'pt', 'english', 'en', 'french', 'fr', 'spanish', 'es',
      'arabe', 'ar', 'mandarim', 'zh', 'suaili', 'sw', 'lingala', 'ln', 'africaner', 'af'
    )
  );

COMMENT ON COLUMN public.recommendation_settings.profile_interest_map IS
  'Translation from registration-form vocabulary (profiles.interests i18n keys, spoken_languages names) into the content graph vocabulary (path_keywords topics, intent types, language codes). Data rather than code so a new settings option is an UPDATE.';

-- Rebuild the cold-start branch of the viewer profile to go through the map.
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

  -- Explicit preferences win on conflict: they are the answer, not evidence.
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

  -- ---- COLD START (§3), now translated through profile_interest_map ------------------
  -- Seeded at 0.6: a registration checkbox is a weaker statement than a deliberate
  -- preference and must yield as real behaviour accumulates.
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
                     -- Already a short code (the profile's `language` column holds one).
                     CASE WHEN length(btrim(l)) <= 3 THEN lower(btrim(l)) END
                   ) AS code
              FROM unnest(COALESCE(NULLIF(pr.spoken_languages, '{}'), ARRAY[pr.language])) l
             WHERE btrim(COALESCE(l, '')) <> ''
          ) x WHERE code IS NOT NULL);
    END IF;
  END IF;

  -- ---- social graph. No user-to-user follow table exists on this platform; the real
  -- graph is pages followed and groups joined. Both are used; neither is invented.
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
    'viewerCountry', pr.country,
    'viewerCity', pr.current_city,
    'viewerProfession', pr.profession
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.rec_viewer_profile(uuid) FROM PUBLIC, anon, authenticated;
