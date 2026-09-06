-- Wires the new person-to-person "Acompanhar" graph (user_follows) into the recommendation
-- engine, exactly the way business_followers already feeds it via followedBusinesses/
-- w_social — same hoisting discipline (§14-19 of the accompany brief), same "diversity is a
-- sort key" and "no per-candidate query" rules already established for this engine.
--
-- Five functions change, each a full CREATE OR REPLACE reproducing its current body with one
-- addition spliced in (Postgres has no ALTER FUNCTION for a function body). Every addition is
-- marked "-- NEW:" so a diff against the previous migration that defined each function shows
-- exactly what moved.

-- ---------------------------------------------------------------------------
-- 1. rec_record_events: add 'unfollow' to the ingestion allowlist. This is the SECOND of the
--    "three places" (CHECK constraint already widened in the previous migration; RecEventType
--    changes in the same frontend commit). Body otherwise byte-for-byte identical to
--    20260905220200_recommendations_ingestion.sql.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rec_record_events(
  p_events jsonb,
  p_surface text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  s public.recommendation_settings;
  prefs public.user_content_preferences;
  ew jsonb;
  lim jsonb;
  sw jsonb;

  ev jsonb;
  v_type text;
  v_kind text;
  v_entity uuid;
  v_country uuid;
  v_intent text;
  v_dwell integer;
  v_percent smallint;
  v_query text;
  v_path uuid;
  v_surface text;
  v_ev_surface text;

  v_tags public.path_content_tags;
  v_weight numeric;
  v_gain numeric;
  v_max_gain numeric;
  v_new_entity boolean;
  v_topics text[];
  v_intents text[];
  v_topic text;
  v_primary_topic text;
  m jsonb;

  v_seen integer := 0;
  v_accepted integer := 0;
  v_max_events integer;
  v_max_dwell integer;
  v_post uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO s FROM public.recommendation_settings WHERE id;
  IF NOT FOUND OR NOT s.recommendations_enabled OR NOT s.learning_enabled THEN
    RETURN jsonb_build_object('accepted', 0, 'enabled', false);
  END IF;

  IF NOT public.rec_is_enabled_for(v_uid) THEN
    RETURN jsonb_build_object('accepted', 0, 'enabled', false);
  END IF;

  prefs := public.rec_effective_preferences(v_uid);
  IF NOT prefs.use_activity THEN
    RETURN jsonb_build_object('accepted', 0, 'enabled', true, 'learning', false);
  END IF;

  ew  := s.event_weights;
  lim := s.limits;
  sw  := s.weights->'shared';
  v_max_events := greatest(1, least(COALESCE((lim->>'max_events_per_batch')::integer, 40), 100));
  v_max_dwell  := greatest(1, least(COALESCE((lim->>'max_dwell_seconds')::integer, 3600), 21600));
  v_max_gain   := public.paths_knob(sw, 'max_gain_per_event', 8, 0.1, 100);

  IF NOT public.rec_rate_limit(
    'rec_events',
    greatest(1, COALESCE((lim->>'max_batches_per_minute')::integer, 12)),
    60
  ) THEN
    RETURN jsonb_build_object('accepted', 0, 'enabled', true, 'throttled', true);
  END IF;

  IF p_events IS NULL OR jsonb_typeof(p_events) <> 'array' THEN
    RAISE EXCEPTION 'events must be a JSON array' USING ERRCODE = '22023';
  END IF;

  v_surface := NULLIF(left(btrim(COALESCE(p_surface, '')), 40), '');

  FOR ev IN SELECT * FROM jsonb_array_elements(p_events)
  LOOP
    v_seen := v_seen + 1;
    EXIT WHEN v_seen > v_max_events;
    CONTINUE WHEN jsonb_typeof(ev) <> 'object';

    v_type := NULLIF(btrim(COALESCE(ev->>'type', '')), '');
    CONTINUE WHEN v_type IS NULL;

    -- Closed vocabulary. NEW: 'unfollow' added alongside the pre-existing 'follow', for the
    -- accompany system (§18 — a mild relationship-removal signal, weighted separately from
    -- 'follow' in recommendation_settings.event_weights).
    CONTINUE WHEN v_type NOT IN (
      'video_impression', 'video_open', 'video_watch', 'video_complete', 'video_repeat',
      'video_save', 'video_share', 'related_click', 'related_impression', 'quick_abandon',
      'search', 'country_view',
      'job_view', 'accommodation_view', 'specialist_view', 'community_view', 'event_view',
      'entity_impression', 'entity_open', 'entity_dwell', 'entity_save', 'entity_share',
      'entity_hide', 'entity_report',
      'profile_open', 'follow', 'unfollow', 'suggestion_dismiss',
      'community_join', 'community_leave', 'community_participate',
      'service_view', 'contact_initiated', 'booking_start', 'booking_complete',
      'story_open', 'story_complete', 'story_skip', 'story_reaction',
      'blog_view',
      'recommendation_impression', 'recommendation_click',
      'path_impression', 'path_open', 'path_dismiss', 'path_action_click', 'path_return',
      'path_contextual_impression', 'path_contextual_open',
      'not_interested'
    );

    v_kind := NULLIF(btrim(COALESCE(ev->>'kind', '')), '');
    IF v_kind IS NOT NULL AND v_kind NOT IN (
      'post', 'short', 'story', 'profile', 'specialist', 'service',
      'community', 'job', 'accommodation', 'event', 'blog'
    ) THEN
      v_kind := NULL;
    END IF;

    BEGIN v_entity := NULLIF(ev->>'id', '')::uuid;
    EXCEPTION WHEN others THEN v_entity := NULL; END;
    BEGIN v_country := NULLIF(ev->>'countryId', '')::uuid;
    EXCEPTION WHEN others THEN v_country := NULL; END;
    BEGIN v_path := NULLIF(ev->>'pathId', '')::uuid;
    EXCEPTION WHEN others THEN v_path := NULL; END;
    IF v_path IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.paths WHERE id = v_path) THEN
      v_path := NULL;
    END IF;

    IF v_country IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.countries WHERE id = v_country
    ) THEN
      v_country := NULL;
    END IF;

    v_intent := NULLIF(btrim(COALESCE(ev->>'intentType', '')), '');
    IF v_intent IS NOT NULL AND v_intent NOT IN (
      'move_to_country', 'work_in_country', 'study_in_country', 'visit_country',
      'find_accommodation', 'prepare_documents', 'understand_visa', 'settle_in_country',
      'start_business', 'integrate_locally'
    ) THEN
      v_intent := NULL;
    END IF;

    v_dwell := greatest(0, least(v_max_dwell, COALESCE((ev->>'dwellSeconds')::integer, 0)));
    IF v_dwell = 0 THEN v_dwell := NULL; END IF;
    v_percent := NULL;
    IF (ev->>'percentWatched') IS NOT NULL THEN
      v_percent := greatest(0, least(100, COALESCE((ev->>'percentWatched')::smallint, 0)));
    END IF;

    v_post := CASE WHEN v_kind = 'post' THEN v_entity ELSE NULL END;
    IF v_post IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.posts WHERE id = v_post) THEN
      v_post := NULL;
    END IF;

    v_tags := NULL;
    v_topics := '{}';
    v_intents := '{}';

    IF v_kind IS NOT NULL AND v_entity IS NOT NULL THEN
      SELECT * INTO v_tags FROM public.path_content_tags
       WHERE kind = v_kind AND target_id = v_entity;
      IF NOT FOUND THEN
        PERFORM public.rec_classify_entity(v_kind, v_entity, false);
        SELECT * INTO v_tags FROM public.path_content_tags
         WHERE kind = v_kind AND target_id = v_entity;
      END IF;
    END IF;

    IF v_type = 'search' THEN
      v_query := left(btrim(COALESCE(ev->>'query', '')), 200);
      IF v_query <> '' THEN
        m := public.rec_match_keywords(v_query);
        v_topics := ARRAY(SELECT jsonb_array_elements_text(COALESCE(m->'topics', '[]'::jsonb)));
        v_intents := ARRAY(SELECT jsonb_array_elements_text(COALESCE(m->'intents', '[]'::jsonb)));
        v_country := COALESCE(v_country, NULLIF(m->>'country', '')::uuid);
      END IF;
    END IF;

    IF array_length(v_topics, 1) IS NULL AND v_tags.topics IS NOT NULL THEN
      v_topics := v_tags.topics;
    END IF;
    IF array_length(v_intents, 1) IS NULL THEN
      v_intents := CASE
        WHEN v_intent IS NOT NULL THEN ARRAY[v_intent]
        WHEN v_tags.intent_types IS NOT NULL THEN v_tags.intent_types
        ELSE '{}'::text[]
      END;
    END IF;
    v_country := COALESCE(v_country, v_tags.country_id);
    v_primary_topic := CASE
      WHEN array_length(v_topics, 1) IS NOT NULL THEN left(v_topics[1], 60) ELSE NULL END;

    v_new_entity := v_entity IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.path_signal_events e
       WHERE e.user_id = v_uid AND e.entity_kind = v_kind AND e.entity_id = v_entity
    );

    v_ev_surface := COALESCE(
      NULLIF(left(btrim(COALESCE(ev->>'surface', '')), 40), ''), v_surface);

    INSERT INTO public.path_signal_events (
      user_id, event_type, post_id, path_id, entity_kind, entity_id, topic,
      country_id, intent_type, watch_seconds, percent_watched, surface
    ) VALUES (
      v_uid, v_type, v_post, v_path, v_kind, v_entity, v_primary_topic,
      v_country, v_intent, v_dwell, v_percent, v_ev_surface
    );
    v_accepted := v_accepted + 1;

    IF v_kind IS NOT NULL AND v_entity IS NOT NULL THEN
      INSERT INTO public.recommendation_exposures AS x (
        user_id, entity_kind, entity_id, impressions, engagements,
        first_seen_at, last_seen_at
      ) VALUES (
        v_uid, v_kind, v_entity,
        CASE WHEN v_type IN ('entity_impression', 'video_impression',
                             'recommendation_impression', 'related_impression')
             THEN 1 ELSE 0 END,
        CASE WHEN v_type IN ('entity_impression', 'video_impression',
                             'recommendation_impression', 'related_impression')
             THEN 0 ELSE 1 END,
        now(), now()
      )
      ON CONFLICT (user_id, entity_kind, entity_id) DO UPDATE SET
        impressions = x.impressions + CASE WHEN v_type IN (
            'entity_impression', 'video_impression',
            'recommendation_impression', 'related_impression') THEN 1 ELSE 0 END,
        engagements = x.engagements + CASE WHEN v_type IN (
            'entity_impression', 'video_impression',
            'recommendation_impression', 'related_impression') THEN 0 ELSE 1 END,
        last_seen_at = now();
    END IF;

    IF v_type IN ('entity_hide', 'entity_report', 'not_interested')
       AND v_kind IS NOT NULL AND v_entity IS NOT NULL THEN
      INSERT INTO public.user_negative_feedback (user_id, scope, key, entity_kind, reason)
      VALUES (v_uid, 'entity', v_entity::text, v_kind,
              CASE WHEN v_type = 'entity_report' THEN 'other' ELSE 'not_relevant' END)
      ON CONFLICT (user_id, scope, key) DO UPDATE SET created_at = now(), expires_at = NULL;
    END IF;

    v_weight := public.paths_knob(ew, v_type, 0, -100, 100);

    IF v_type IN ('entity_dwell', 'video_watch') THEN
      v_weight := v_weight * CASE
        WHEN v_percent IS NOT NULL THEN v_percent::numeric / 100.0
        ELSE least(1.0, COALESCE(v_dwell, 0)::numeric
                        / public.paths_knob(ew, 'dwell_full_seconds', 240, 10, 7200))
      END;
    END IF;

    CONTINUE WHEN v_weight = 0;
    v_weight := greatest(-v_max_gain, least(v_max_gain, v_weight));

    IF array_length(v_topics, 1) IS NOT NULL THEN
      v_gain := v_weight * public.paths_knob(ew, 'dim_factor_topic', 1.0, 0, 5)
                / array_length(v_topics, 1)::numeric;
      FOREACH v_topic IN ARRAY v_topics LOOP
        PERFORM public.rec_credit_affinity(v_uid, 'topic', v_topic, v_gain, v_new_entity);
      END LOOP;
    END IF;

    IF v_country IS NOT NULL THEN
      PERFORM public.rec_credit_affinity(v_uid, 'country', v_country::text,
        v_weight * public.paths_knob(ew, 'dim_factor_country', 1.0, 0, 5), v_new_entity);
    END IF;
    IF v_tags.city IS NOT NULL THEN
      PERFORM public.rec_credit_affinity(v_uid, 'city', lower(v_tags.city),
        v_weight * public.paths_knob(ew, 'dim_factor_city', 0.5, 0, 5), v_new_entity);
    END IF;
    IF v_tags.industry IS NOT NULL THEN
      PERFORM public.rec_credit_affinity(v_uid, 'industry', lower(v_tags.industry),
        v_weight * public.paths_knob(ew, 'dim_factor_industry', 0.5, 0, 5), v_new_entity);
    END IF;
    IF v_tags.language IS NOT NULL THEN
      PERFORM public.rec_credit_affinity(v_uid, 'language', lower(v_tags.language),
        v_weight * public.paths_knob(ew, 'dim_factor_language', 0.3, 0, 5), v_new_entity);
    END IF;
    IF v_tags.immigration_stage IS NOT NULL THEN
      PERFORM public.rec_credit_affinity(v_uid, 'stage', v_tags.immigration_stage,
        v_weight * public.paths_knob(ew, 'dim_factor_stage', 0.4, 0, 5), v_new_entity);
    END IF;

    IF array_length(v_intents, 1) IS NOT NULL THEN
      PERFORM public.rec_credit_intent(v_uid, v_intents, v_country, v_weight, v_new_entity);
      FOREACH v_topic IN ARRAY v_intents LOOP
        PERFORM public.rec_credit_affinity(v_uid, 'intent', v_topic,
          v_weight / array_length(v_intents, 1)::numeric, v_new_entity);
      END LOOP;
    END IF;
  END LOOP;

  IF v_accepted > 0 THEN
    PERFORM public.rec_decay_affinity(v_uid);
    PERFORM public.paths_recompute_intent(v_uid);
    IF random() < 0.02 THEN
      PERFORM public.rec_prune_retention(500);
    END IF;
  END IF;

  RETURN jsonb_build_object('accepted', v_accepted, 'enabled', true);
END;
$function$;

REVOKE ALL ON FUNCTION public.rec_record_events(jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rec_record_events(jsonb, text) TO authenticated;

-- ---------------------------------------------------------------------------
-- 2. rec_viewer_profile: hoist "who the viewer accompanies" the same way followedBusinesses
--    already is. Body otherwise identical to 20260907090000_phase3_relationship_and_
--    suppression.sql.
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
  v_following uuid[] := '{}';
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
  -- NEW: person-to-person accompany set, same hoist-once discipline as followedBusinesses.
  SELECT COALESCE(array_agg(uf.followed_id), '{}') INTO v_following
    FROM public.user_follows uf WHERE uf.follower_id = p_user_id;

  SELECT
    COALESCE(array_agg(key) FILTER (WHERE scope = 'author'), '{}'),
    COALESCE(array_agg(key) FILTER (WHERE scope = 'country'), '{}'),
    COALESCE(array_agg(key) FILTER (WHERE scope = 'topic'), '{}'),
    COALESCE((array_agg(key ORDER BY created_at DESC) FILTER (WHERE scope = 'entity'))[1:2000], '{}')
    INTO v_supp_author, v_supp_country, v_supp_topic, v_supp_entity
    FROM public.user_negative_feedback
   WHERE user_id = p_user_id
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
    -- NEW: the set every surface's "is this author someone I accompany" check reads.
    'followedUsers', to_jsonb(v_following),
    'suppressedAuthors', to_jsonb(v_supp_author),
    'suppressedCountries', to_jsonb(v_supp_country),
    'suppressedTopics', to_jsonb(v_supp_topic),
    'suppressedEntities', to_jsonb(v_supp_entity),
    'excludedUsers', to_jsonb(v_excluded),
    'viewerCountry', pr.country,
    'viewerCity', pr.current_city,
    'viewerProfession', pr.profession
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.rec_viewer_profile(uuid) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. rec_reason: recognise a followed AUTHOR (person-to-person), not only a followed
--    business. Body otherwise identical to 20260905220300_recommendations_profile.sql.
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
    -- NEW: the equivalent check for a person the viewer directly accompanies.
    WHEN p_author IS NOT NULL
      AND p_profile->'followedUsers' @> to_jsonb(p_author) THEN 'followed'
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
-- 4. rec_feed_posts: a third candidate pool (posts by accompanied authors), and
--    is_followed widened to cover both kinds of follow. Everything else — diversity caps,
--    freshness, exploration jitter, the non-personalized fallback — is untouched. Body
--    otherwise identical to 20260905220400_recommendations_surfaces.sql.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rec_feed_posts(
  p_limit integer DEFAULT 20, p_offset integer DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  s public.recommendation_settings;
  p jsonb; w jsonb; lim jsonb;
  v_limit integer := greatest(1, least(COALESCE(p_limit, 20), 50));
  v_offset integer := greatest(0, least(COALESCE(p_offset, 0), 1000));
  v_pool integer; v_hl numeric;
  v_per_author integer; v_per_topic integer;
  v_personalized boolean; v_items jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501'; END IF;
  SELECT * INTO s FROM public.recommendation_settings WHERE id;
  p := public.rec_viewer_profile(v_uid);
  w := COALESCE(s.weights->'home_feed', '{}'::jsonb);
  lim := COALESCE(s.limits, '{}'::jsonb);
  v_pool := greatest(50, least(COALESCE((lim->>'candidate_pool')::integer, 300), 1000));
  v_hl := public.paths_knob(w, 'freshness_half_life_hours', 30, 1, 100000);
  v_per_author := greatest(1, COALESCE((lim->>'max_per_author')::integer, 2));
  v_per_topic := greatest(1, COALESCE((lim->>'max_per_topic')::integer, 3));
  v_personalized := COALESCE((p->>'personalized')::boolean, false)
                    AND COALESCE((s.surfaces->>'home_feed')::boolean, true);

  IF NOT v_personalized THEN
    SELECT COALESCE(jsonb_agg(jsonb_build_object('id', x.id, 'score', 0, 'reason', 'recent')
                              ORDER BY x.created_at DESC), '[]'::jsonb)
      INTO v_items
      FROM (
        SELECT po.id, po.created_at FROM public.posts po
         WHERE po.status = 'approved' AND po.youtube_url IS NULL
         ORDER BY po.created_at DESC
         OFFSET v_offset LIMIT v_limit
      ) x;
    RETURN jsonb_build_object('surface', 'home_feed', 'personalized', false, 'items', v_items);
  END IF;

  WITH candidates AS (
    (SELECT po.id, po.author_id, po.business_id, po.created_at,
            po.likes_count, po.comments_count, po.reposts_count
       FROM public.posts po
      WHERE po.status = 'approved' AND po.youtube_url IS NULL
      ORDER BY po.created_at DESC
      LIMIT v_pool)
    UNION
    (SELECT po.id, po.author_id, po.business_id, po.created_at,
            po.likes_count, po.comments_count, po.reposts_count
       FROM public.posts po
      WHERE po.status = 'approved' AND po.youtube_url IS NULL
        AND po.business_id IS NOT NULL
        AND COALESCE(p->'followedBusinesses', '[]'::jsonb) @> to_jsonb(po.business_id::text)
      ORDER BY po.created_at DESC
      LIMIT 100)
    -- NEW: posts by accompanied people, the same shape as the followed-business pool above.
    UNION
    (SELECT po.id, po.author_id, po.business_id, po.created_at,
            po.likes_count, po.comments_count, po.reposts_count
       FROM public.posts po
      WHERE po.status = 'approved' AND po.youtube_url IS NULL
        AND COALESCE(p->'followedUsers', '[]'::jsonb) @> to_jsonb(po.author_id::text)
      ORDER BY po.created_at DESC
      LIMIT 100)
  ),
  enriched AS (
    SELECT c.*,
           t.topics AS topics, t.country_id AS country_id,
           -- NEW: is_followed now covers either kind of accompany, matching the candidate
           -- pool above. w_social (unchanged weight/knob) already treats both uniformly —
           -- one social-relevance term, not two, since the product view is one relationship
           -- kind per §7 even though storage stays on two tables.
           ((c.business_id IS NOT NULL
             AND COALESCE(p->'followedBusinesses', '[]'::jsonb) @> to_jsonb(c.business_id::text))
            OR COALESCE(p->'followedUsers', '[]'::jsonb) @> to_jsonb(c.author_id::text)
           ) AS is_followed,
           EXISTS (
             SELECT 1 FROM public.recommendation_exposures x
              WHERE x.user_id = v_uid AND x.entity_kind = 'post' AND x.entity_id = c.id
           ) AS already_seen
      FROM candidates c
      LEFT JOIN public.path_content_tags t ON t.kind = 'post' AND t.target_id = c.id
  ),
  scored AS (
    SELECT e.*,
        public.paths_knob(w, 'w_interest', 3.0, 0, 20) * public.rec_topic_match(p, e.topics)
      + public.paths_knob(w, 'w_country', 2.0, 0, 20)
        * COALESCE((p->'country'->>e.country_id::text)::numeric, 0)
      + public.paths_knob(w, 'w_social', 3.5, 0, 20) * (CASE WHEN e.is_followed THEN 1 ELSE 0 END)
      + public.paths_knob(w, 'w_quality', 1.5, 0, 20)
        * least(1.0, (ln(1 + greatest(0, COALESCE(e.likes_count, 0)
                                      + 2 * COALESCE(e.comments_count, 0)
                                      + 3 * COALESCE(e.reposts_count, 0))) / ln(100))::numeric)
      + public.paths_knob(w, 'w_freshness', 2.5, 0, 20)
        * public.rec_freshness(e.created_at, v_hl)
      + public.paths_knob(w, 'w_exploration', 0.8, 0, 20)
        * ((abs(hashtextextended(e.id::text || v_uid::text, 7)) % 1000)::numeric / 1000.0)
      - (CASE WHEN e.already_seen
              THEN public.paths_knob(w, 'penalty_seen', 2.5, 0, 20) ELSE 0 END) AS score
      FROM enriched e
     WHERE NOT public.rec_blocked(p, v_uid, e.id, e.author_id, e.country_id, e.topics)
  ),
  diversified AS (
    SELECT sc.*,
           row_number() OVER (PARTITION BY COALESCE(sc.business_id, sc.author_id)
                              ORDER BY sc.score DESC) AS author_rank,
           row_number() OVER (PARTITION BY COALESCE(sc.topics[1], '~none~')
                              ORDER BY sc.score DESC) AS topic_rank
      FROM scored sc
  )
  SELECT COALESCE(jsonb_agg(q.obj ORDER BY q.diverse DESC, q.score DESC, q.created_at DESC),
                  '[]'::jsonb)
    INTO v_items
    FROM (
      SELECT jsonb_build_object(
               'id', d.id, 'score', round(d.score::numeric, 4),
               'reason', public.rec_reason(p, 'post', d.topics, d.country_id,
                                           d.author_id, d.business_id, d.is_followed, false)
             ) AS obj,
             (d.author_rank <= v_per_author
              AND (d.topics IS NULL OR array_length(d.topics, 1) IS NULL
                   OR d.topic_rank <= v_per_topic)) AS diverse,
             d.score, d.created_at
        FROM diversified d
       ORDER BY diverse DESC, d.score DESC, d.created_at DESC
       OFFSET v_offset LIMIT v_limit
    ) q;

  RETURN jsonb_build_object('surface', 'home_feed',
                            'personalized', true, 'items', v_items);
END;
$function$;

-- ---------------------------------------------------------------------------
-- 5. rec_surface_stories: an explicit w_accompany term (§15 — "strong priority", so it gets
--    its own tunable knob rather than folding into w_social's shared-groups/past-engagement
--    formula), plus a dedicated 'followed' reason ahead of the generic 'social' one. Body
--    otherwise identical to the phase-3 hoisted version (20260905220400_recommendations_
--    surfaces.sql, unchanged by 20260907090100_hoist_fatigue_suppression.sql).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rec_surface_stories(
  p_limit integer DEFAULT 40
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  s public.recommendation_settings;
  p jsonb; w jsonb; lim jsonb;
  v_limit integer := greatest(1, least(COALESCE(p_limit, 40), 100));
  v_hl numeric; v_personalized boolean; v_items jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501'; END IF;
  SELECT * INTO s FROM public.recommendation_settings WHERE id;
  p := public.rec_viewer_profile(v_uid);
  w := COALESCE(s.weights->'stories', '{}'::jsonb);
  lim := COALESCE(s.limits, '{}'::jsonb);
  v_hl := public.paths_knob(w, 'freshness_half_life_hours', 8, 1, 720);
  v_personalized := COALESCE((p->>'personalized')::boolean, false)
                    AND COALESCE((s.surfaces->>'stories')::boolean, true);

  WITH candidates AS (
    SELECT tp.id, tp.user_id, tp.media_url, tp.media_type, tp.poster_path,
           tp.description, tp.background_id, tp.created_at, tp.expires_at,
           t.topics AS topics, t.country_id AS country_id,
           COALESCE(peer.n, 0) AS shared_groups,
           COALESCE(hist.n, 0) AS past_engagement,
           -- NEW: is this story's author someone the viewer accompanies.
           COALESCE(p->'followedUsers', '[]'::jsonb) @> to_jsonb(tp.user_id::text) AS is_accompanied,
           EXISTS (
             SELECT 1 FROM public.recommendation_exposures x
              WHERE x.user_id = v_uid AND x.entity_kind = 'story' AND x.entity_id = tp.id
           ) AS already_seen
      FROM public.turismo_posts tp
      LEFT JOIN public.path_content_tags t ON t.kind = 'story' AND t.target_id = tp.id
      LEFT JOIN LATERAL (
        SELECT count(*) AS n
          FROM public.group_members mine
          JOIN public.group_members theirs ON theirs.group_id = mine.group_id
         WHERE mine.user_id = v_uid AND theirs.user_id = tp.user_id
      ) peer ON true
      LEFT JOIN LATERAL (
        SELECT count(*) AS n
          FROM public.path_signal_events e
         WHERE e.user_id = v_uid
           AND e.entity_kind = 'story'
           AND e.created_at > now() - interval '30 days'
           AND EXISTS (
             SELECT 1 FROM public.turismo_posts tp2
              WHERE tp2.id = e.entity_id AND tp2.user_id = tp.user_id
           )
      ) hist ON true
     WHERE tp.expires_at > now()
       AND tp.status = 'ready'
     ORDER BY tp.created_at DESC
     LIMIT 400
  ),
  scored AS (
    SELECT c.*,
      (CASE WHEN c.user_id = v_uid THEN 1000 ELSE 0 END)
      + (CASE WHEN v_personalized THEN
          public.paths_knob(w, 'w_social', 6.0, 0, 30)
          * least(1.0, (c.shared_groups * 0.4 + c.past_engagement * 0.3))
        -- NEW: a direct accompany relationship, scored separately from the shared-
        -- groups/past-engagement blend above so it can be tuned independently and does not
        -- get diluted by the least(1.0, ...) cap on that formula.
        + public.paths_knob(w, 'w_accompany', 8.0, 0, 30)
          * (CASE WHEN c.is_accompanied THEN 1 ELSE 0 END)
        + public.paths_knob(w, 'w_interest', 1.5, 0, 20) * public.rec_topic_match(p, c.topics)
        + public.paths_knob(w, 'w_country', 1.0, 0, 20)
          * COALESCE((p->'country'->>c.country_id::text)::numeric, 0)
        ELSE 0 END)
      + public.paths_knob(w, 'w_freshness', 3.0, 0, 20)
        * public.rec_freshness(c.created_at, v_hl)
      - (CASE WHEN c.already_seen
              THEN public.paths_knob(w, 'penalty_seen', 4.0, 0, 20) ELSE 0 END) AS score
      FROM candidates c
     WHERE NOT public.rec_blocked(p, v_uid, c.id, c.user_id, c.country_id, c.topics)
  )
  SELECT COALESCE(jsonb_agg(q.obj ORDER BY q.score DESC, q.created_at DESC), '[]'::jsonb)
    INTO v_items
    FROM (
      SELECT jsonb_build_object(
               'id', r.id, 'score', round(r.score::numeric, 4),
               'userId', r.user_id,
               'reason', CASE
                 WHEN r.user_id = v_uid THEN 'own'
                 -- NEW: a direct accompany relationship is a more specific, more confident
                 -- explanation than the generic 'social' shared-groups signal, so it takes
                 -- priority when both are true.
                 WHEN v_personalized AND r.is_accompanied THEN 'followed'
                 WHEN v_personalized AND (r.shared_groups > 0 OR r.past_engagement > 0)
                   THEN 'social'
                 ELSE public.rec_reason(p, 'story', r.topics, r.country_id,
                                        r.user_id, NULL, false, NOT v_personalized)
               END,
               'seen', r.already_seen
             ) AS obj, r.score, r.created_at
        FROM scored r
       ORDER BY r.score DESC, r.created_at DESC
       LIMIT v_limit
    ) q;

  RETURN jsonb_build_object('surface', 'stories',
                            'personalized', v_personalized, 'items', v_items);
END;
$function$;

-- ---------------------------------------------------------------------------
-- 6. rec_surface_people: exclude already-accompanied candidates (recommending someone
--    already accompanied is not a useful suggestion), add the "Companheiros em comum"
--    mutual-companion signal — a COUNT only, never a list, matching the existing shared_
--    groups discipline (§17 of the original recommendation-engine spec, still binding).
--    Body otherwise identical to 20260907090100_hoist_fatigue_suppression.sql (the fatigue
--    hoist from phase 3 is preserved as-is).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rec_surface_people(p_limit integer DEFAULT 12, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  s public.recommendation_settings;
  p jsonb; w jsonb; lim jsonb;
  v_limit integer := greatest(1, least(COALESCE(p_limit, 12), 50));
  v_offset integer := greatest(0, least(COALESCE(p_offset, 0), 500));
  v_pool integer; v_fatigue integer; v_cooldown integer;
  v_personalized boolean; v_items jsonb;
  v_profession text;
  v_peers uuid[];
  v_following uuid[];
  v_fatigued uuid[];
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501'; END IF;
  SELECT * INTO s FROM public.recommendation_settings WHERE id;
  p := public.rec_viewer_profile(v_uid);
  w := COALESCE(s.weights->'people', '{}'::jsonb);
  lim := COALESCE(s.limits, '{}'::jsonb);
  v_pool := greatest(20, least(COALESCE((lim->>'candidate_pool')::integer, 300), 1000));
  v_fatigue := COALESCE((lim->>'max_impressions_before_fatigue')::integer, 4);
  v_cooldown := COALESCE((lim->>'fatigue_cooldown_hours')::integer, 72);
  v_personalized := COALESCE((p->>'personalized')::boolean, false)
                    AND COALESCE((s.surfaces->>'people')::boolean, true);
  v_profession := NULLIF(btrim(COALESCE(p->>'viewerProfession', '')), '');
  v_peers := public.rec_peer_user_ids(v_uid);
  -- NEW: hoisted once, same as v_peers — feeds both the exclusion filter and the mutual-
  -- companion count below.
  SELECT COALESCE(array_agg(uf.followed_id), '{}'::uuid[]) INTO v_following
    FROM public.user_follows uf WHERE uf.follower_id = v_uid;

  SELECT COALESCE(array_agg(x.entity_id), '{}'::uuid[]) INTO v_fatigued
    FROM public.recommendation_exposures x
   WHERE x.user_id = v_uid AND x.entity_kind = 'profile' AND x.engagements = 0
     AND x.impressions >= v_fatigue
     AND x.last_seen_at > now() - make_interval(hours => v_cooldown);

  WITH candidates AS (
    SELECT pr.id, pr.full_name, pr.username, pr.avatar_url, pr.bio, pr.profession,
           pr.current_city, pr.country, pr.origin_country, pr.created_at,
           pr.spoken_languages, pr.interests,
           t.topics AS topics, t.country_id AS country_id,
           (SELECT count(*) FROM public.group_members gm
             WHERE gm.user_id = pr.id
               AND gm.group_id IN (SELECT group_id FROM public.group_members
                                    WHERE user_id = v_uid)) AS shared_groups,
           (pr.id = ANY (v_peers)) AS is_peer,
           -- NEW: "Companheiros em comum" — how many people the VIEWER accompanies also
           -- accompany this candidate. A count, never the identities, mirroring shared_
           -- groups immediately above.
           (SELECT count(*) FROM public.user_follows uf2
             WHERE uf2.followed_id = pr.id AND uf2.follower_id = ANY (v_following)) AS mutual_companions
      FROM public.profiles pr
      LEFT JOIN public.path_content_tags t ON t.kind = 'profile' AND t.target_id = pr.id
     WHERE pr.id <> v_uid
       AND NOT COALESCE(pr.is_banned, false)
       AND COALESCE(pr.status, 'active') = 'active'
       AND (pr.deactivated_until IS NULL OR pr.deactivated_until < now())
       -- NEW: already-accompanied people are not a useful "you might want to accompany
       -- this person" suggestion — the same reasoning rec_surface_communities already
       -- applies to already-joined communities via v_joined.
       AND NOT (pr.id = ANY (v_following))
     ORDER BY pr.created_at DESC
     LIMIT v_pool
  ),
  scored AS (
    SELECT c.*,
      (CASE WHEN v_personalized THEN
          public.paths_knob(w, 'w_mutual_community', 3.0, 0, 20)
          * least(1.0, c.shared_groups::numeric / 3.0)
        -- NEW: mutual companions, same saturating-count shape as mutual communities.
        + public.paths_knob(w, 'w_mutual_companion', 3.5, 0, 20)
          * least(1.0, c.mutual_companions::numeric / 3.0)
        + public.paths_knob(w, 'w_shared_interest', 2.0, 0, 20)
          * public.rec_topic_match(p, c.topics)
        + public.paths_knob(w, 'w_same_destination', 2.5, 0, 20)
          * COALESCE((p->'country'->>c.country_id::text)::numeric, 0)
        + public.paths_knob(w, 'w_language', 1.5, 0, 20)
          * (CASE WHEN EXISTS (
                SELECT 1 FROM unnest(COALESCE(c.spoken_languages, '{}'::text[])) l
                 WHERE public.rec_dim_match(p, 'language', l) > 0
              ) THEN 1 ELSE 0 END)
        + public.paths_knob(w, 'w_profession', 1.5, 0, 20)
          * (CASE WHEN v_profession IS NOT NULL AND c.profession IS NOT NULL
                   AND public.paths_normalize_text(c.profession)
                     = public.paths_normalize_text(v_profession)
                  THEN 1 ELSE 0 END)
        ELSE 0 END)
      + public.paths_knob(w, 'w_activity', 1.0, 0, 20)
        * ((CASE WHEN c.avatar_url IS NOT NULL THEN 0.5 ELSE 0 END)
         + (CASE WHEN COALESCE(btrim(c.bio), '') <> '' THEN 0.5 ELSE 0 END)) AS score
      FROM candidates c
     WHERE NOT public.rec_blocked(p, v_uid, c.id, c.id, c.country_id, c.topics)
       AND c.id <> ALL (v_fatigued)
  )
  SELECT COALESCE(jsonb_agg(q.obj ORDER BY q.score DESC, q.created_at DESC), '[]'::jsonb)
    INTO v_items
    FROM (
      SELECT jsonb_build_object(
               'id', r.id, 'score', round(r.score::numeric, 4),
               'reason', CASE
                 -- NEW: mutual companions takes priority over shared community when both
                 -- clear the same "worth naming" bar (>= 2), since it is the more specific
                 -- of the two available social explanations.
                 WHEN v_personalized AND r.mutual_companions >= 2 THEN 'mutual_companions'
                 WHEN v_personalized AND r.is_peer THEN 'shared_community'
                 ELSE public.rec_reason(p, 'profile', r.topics, r.country_id,
                                        NULL, NULL, false, NOT v_personalized)
               END,
               'display', jsonb_build_object(
                 'fullName', r.full_name, 'username', r.username,
                 'avatarUrl', r.avatar_url, 'profession', r.profession,
                 'currentCity', r.current_city, 'country', r.country)
             ) AS obj, r.score, r.created_at
        FROM scored r
       WHERE r.score > 0
       ORDER BY r.score DESC, r.created_at DESC
       OFFSET v_offset LIMIT v_limit
    ) q;

  RETURN jsonb_build_object('surface', 'people',
                            'personalized', v_personalized, 'items', v_items);
END;
$function$
;

NOTIFY pgrst, 'reload schema';
