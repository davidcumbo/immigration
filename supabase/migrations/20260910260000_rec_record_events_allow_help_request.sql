-- rec_record_events() carries its OWN hardcoded entity-kind allowlist,
-- separate from the path_content_tags / path_signal_events / recommendation_
-- exposures CHECK constraints that 20260910180000_community_help_feed_story.sql
-- already widened to 'help_request'. That constraint widening alone was not
-- enough -- exactly the trap this function's own comment warns about: any
-- 'help_request' view/dwell signal sent from the client was silently dropped
-- (v_kind set to NULL, never erroring) by the allowlist below before it ever
-- reached a table. This migration is a single-line change: 'help_request'
-- added to that list. Every other line is reproduced unchanged from the
-- function as it stands today (20260905220200_recommendations_ingestion.sql).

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
    -- Accepted and discarded. The client must never see an error for a disabled optional
    -- subsystem, and re-enabling must not require a client deploy.
    RETURN jsonb_build_object('accepted', 0, 'enabled', false);
  END IF;

  IF NOT public.rec_is_enabled_for(v_uid) THEN
    RETURN jsonb_build_object('accepted', 0, 'enabled', false);
  END IF;

  prefs := public.rec_effective_preferences(v_uid);
  IF NOT prefs.use_activity THEN
    -- "Use my activity for recommendations: OFF". Nothing is logged at all — not the raw
    -- event, not the rollup. Explicit preferences still work, so personalization degrades
    -- rather than disappearing (§26, §34).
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
    -- Over budget. Silently dropped: throttled telemetry is not a user-visible failure,
    -- and raising here would surface an error on a page that is working fine.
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

    -- Closed vocabulary. This allowlist is SEPARATE from the table's CHECK constraint and
    -- both must be kept in sync — widening only the constraint silently drops the new
    -- event here instead of rejecting it, which has already happened once on this codebase
    -- and was only caught by a behavioural test.
    CONTINUE WHEN v_type NOT IN (
      'video_impression', 'video_open', 'video_watch', 'video_complete', 'video_repeat',
      'video_save', 'video_share', 'related_click', 'related_impression', 'quick_abandon',
      'search', 'country_view',
      'job_view', 'accommodation_view', 'specialist_view', 'community_view', 'event_view',
      'entity_impression', 'entity_open', 'entity_dwell', 'entity_save', 'entity_share',
      'entity_hide', 'entity_report',
      'profile_open', 'follow', 'suggestion_dismiss',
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

    -- Every reference is parsed defensively: an unparseable uuid would abort the whole
    -- batch rather than losing one event.
    BEGIN v_entity := NULLIF(ev->>'id', '')::uuid;
    EXCEPTION WHEN others THEN v_entity := NULL; END;
    BEGIN v_country := NULLIF(ev->>'countryId', '')::uuid;
    EXCEPTION WHEN others THEN v_country := NULL; END;
    -- Paths product events carry a path_id rather than an entity. It is accepted here so
    -- this RPC is a true superset of paths_record_signals and the client can have ONE
    -- write path: routing Paths through a function that dropped path_id would silently
    -- break the Paths admin funnel, which reads that column.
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

    -- A post reference keeps the legacy column populated, so the existing Paths reads
    -- (related-video "already seen", the admin funnel) keep working on new events.
    v_post := CASE WHEN v_kind = 'post' THEN v_entity ELSE NULL END;
    IF v_post IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.posts WHERE id = v_post) THEN
      v_post := NULL;
    END IF;

    -- ---- resolve the content graph -------------------------------------------------
    v_tags := NULL;
    v_topics := '{}';
    v_intents := '{}';

    IF v_kind IS NOT NULL AND v_entity IS NOT NULL THEN
      SELECT * INTO v_tags FROM public.path_content_tags
       WHERE kind = v_kind AND target_id = v_entity;
      IF NOT FOUND THEN
        -- Classify on demand, once. This is what fills the graph in as the platform is
        -- used, instead of needing a scheduled job.
        PERFORM public.rec_classify_entity(v_kind, v_entity, false);
        SELECT * INTO v_tags FROM public.path_content_tags
         WHERE kind = v_kind AND target_id = v_entity;
      END IF;
    END IF;

    -- A search is intent expressed in words. Only the DERIVED topics and country are
    -- kept — the raw query string is never stored (§4, §34).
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

    -- First engagement with this specific entity? Computed BEFORE the write, because
    -- afterwards the row itself would answer "no". This is the guard that stops one item
    -- opened five times reading as five independent pieces of evidence.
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

    -- ---- exposure ledger -----------------------------------------------------------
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

    -- ---- explicit suppression from a hide/report -----------------------------------
    -- A hide is an interest signal AND a suppression. A report is ONLY a suppression:
    -- it says the content may be a problem, not that the subject is uninteresting (§5).
    IF v_type IN ('entity_hide', 'entity_report', 'not_interested')
       AND v_kind IS NOT NULL AND v_entity IS NOT NULL THEN
      INSERT INTO public.user_negative_feedback (user_id, scope, key, entity_kind, reason)
      VALUES (v_uid, 'entity', v_entity::text, v_kind,
              CASE WHEN v_type = 'entity_report' THEN 'other' ELSE 'not_relevant' END)
      ON CONFLICT (user_id, scope, key) DO UPDATE SET created_at = now(), expires_at = NULL;
    END IF;

    -- ---- turn the event into interest evidence -------------------------------------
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

    -- Topic: the gain is SPLIT across topics, so a broadly tagged item cannot credit six
    -- topics at full strength and dominate the profile in one event (§18).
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

    -- Objectives go to the shared intent table, not to a second one.
    IF array_length(v_intents, 1) IS NOT NULL THEN
      PERFORM public.rec_credit_intent(v_uid, v_intents, v_country, v_weight, v_new_entity);
      FOREACH v_topic IN ARRAY v_intents LOOP
        PERFORM public.rec_credit_affinity(v_uid, 'intent', v_topic,
          v_weight / array_length(v_intents, 1)::numeric, v_new_entity);
      END LOOP;
    END IF;
  END LOOP;

  -- ---- amortised maintenance, on the call that already happened --------------------
  IF v_accepted > 0 THEN
    PERFORM public.rec_decay_affinity(v_uid);
    PERFORM public.paths_recompute_intent(v_uid);
    -- Retention runs on a small fraction of ingestion calls rather than on all of them.
    -- Every call would put a bounded delete on the hot path for no benefit; never calling
    -- it would let the raw log grow without limit. Sampling gives amortised cleanup whose
    -- frequency scales with traffic, which is exactly when it is needed.
    IF random() < 0.02 THEN
      PERFORM public.rec_prune_retention(500);
    END IF;
  END IF;

  RETURN jsonb_build_object('accepted', v_accepted, 'enabled', true);
END;
$function$;

REVOKE ALL ON FUNCTION public.rec_record_events(jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rec_record_events(jsonb, text) TO authenticated;
