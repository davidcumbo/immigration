-- rec_record_events: decay and the intent recompute only when they can change something.
--
-- rec_record_events is the platform's largest database consumer by current rate (2026-10-09:
-- 166 calls x 43.8 ms in 4.6 h). Measured inside an aborted transaction for the most active
-- member (66 affinity rows, 18 intent rows), a batch of 10 impressions costs 18.5 ms warm, of
-- which rec_decay_affinity is 7.4-8.5 ms and paths_recompute_intent 2.4-2.9 ms -- and both ran
-- after every batch, although impressions (91 % of all events) have weight 0 and credit nothing.
-- Both are lazy and exact, so this only bounds how stale a stored score may be (15 minutes) for
-- someone who scrolls without engaging; any batch that credits runs them exactly as before.
--
-- CREATE OR REPLACE keeps the signature, SECURITY DEFINER and the existing grants
-- (authenticated, service_role). Body = the live definition of 2026-10-09 (identical to
-- 20260910280000) plus v_credited and the gate at the end; nothing else changes.

CREATE OR REPLACE FUNCTION public.rec_record_events(p_events jsonb, p_surface text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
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
  v_credited boolean := false;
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

    -- Closed vocabulary. 'unfollow' (accompany system) and 'help_request' as
    -- a v_kind (Community Help) both live here now.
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
      'community', 'job', 'accommodation', 'event', 'blog', 'help_request'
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
    v_credited := true;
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
    -- Decay and the intent recompute are lazy and exact (score x 0.5^(elapsed / half-life) from
    -- decayed_at), so running them less often changes only how stale the STORED value may get.
    -- They ran after EVERY batch: 57 % of a warm call (7.4-8.5 + 2.4-2.9 of 18.5 ms, measured
    -- 2026-10-09) and 68 322 rewrites of 171 affinity rows, although 91 % of events are
    -- impressions (weight 0) that credit nothing. Now: after every batch that credited
    -- something, exactly as before; otherwise only once the user's scores are 15 minutes
    -- stale (at most 0.36 % of a 2-day half-life).
    IF v_credited
       OR EXISTS (SELECT 1 FROM public.user_affinity_scores a
                   WHERE a.user_id = v_uid AND a.decayed_at < now() - interval '15 minutes')
       OR EXISTS (SELECT 1 FROM public.user_intent_scores u
                   WHERE u.user_id = v_uid AND u.decayed_at < now() - interval '15 minutes') THEN
      PERFORM public.rec_decay_affinity(v_uid);
      PERFORM public.paths_recompute_intent(v_uid);
    END IF;
    IF random() < 0.02 THEN
      PERFORM public.rec_prune_retention(500);
    END IF;
  END IF;

  RETURN jsonb_build_object('accepted', v_accepted, 'enabled', true);
END;
$function$;
