-- Repair: seven Paths functions still referenced path_content_tags.post_id.
--
-- PRE-EXISTING PRODUCTION BUG, found while extending the content graph — not introduced by
-- the recommendation engine work alongside it.
--
-- 20260904090000_paths_extend_to_shorts.sql re-keyed path_content_tags from post_id to
-- (kind, target_id) so Shorts could share the graph, and rewrote the classifier and the
-- contextual RPCs. Seven OTHER functions were not updated and have been raising
--   ERROR 42703: column t.post_id does not exist
-- in production ever since:
--
--   paths_related_videos          -- the user-facing related-video rail
--   paths_detail                  -- the Path page
--   paths_record_signals          -- the video branch only; events carrying a postId
--   paths_classify_pending        -- opportunistic classification backfill
--   paths_admin_overview
--   paths_admin_content_coverage
--   paths_admin_pending_enrichment -- YouTube enrichment never had a batch to work on
--
-- It went unnoticed because every one of these fails only on a code path that needs a post
-- id, and supabase/tests/paths_authorization.mjs — which does exercise them — had been
-- failing with the same error rather than being read as a real defect.
--
-- The fix is mechanical: path_content_tags.post_id becomes target_id, and every join
-- additionally constrains kind = 'post'. That second half matters — posts and shorts share
-- a uuid space in target_id, so an unconstrained join could match the wrong row.
--
-- Deliberately NOT changed: path_signal_events.post_id (that column still exists and is
-- still correct), the `p.id AS post_id` output alias in paths_admin_pending_enrichment,
-- and the p_post_id parameter of paths_related_videos.

-- ===== paths_admin_content_coverage =====
CREATE OR REPLACE FUNCTION public.paths_admin_content_coverage()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  s public.paths_settings;
  v_very_low integer; v_low integer; v_moderate integer; v_strong integer;
  v_totals jsonb; v_by_destination jsonb; v_by_topic jsonb; v_path_coverage jsonb;
BEGIN
  PERFORM public.paths_admin_guard();

  SELECT * INTO s FROM public.paths_settings WHERE id;
  v_very_low := public.paths_knob(s.coverage_thresholds, 'very_low', 1, 0, 10000)::integer;
  v_low      := public.paths_knob(s.coverage_thresholds, 'low', 3, 0, 10000)::integer;
  v_moderate := public.paths_knob(s.coverage_thresholds, 'moderate', 6, 0, 10000)::integer;
  v_strong   := public.paths_knob(s.coverage_thresholds, 'strong', 11, 0, 10000)::integer;

  SELECT jsonb_build_object(
    'total_videos', count(*),
    'classified', count(*) FILTER (WHERE t.target_id IS NOT NULL),
    'unclassified', count(*) FILTER (WHERE t.target_id IS NULL),
    'no_signal', count(*) FILTER (WHERE t.target_id IS NOT NULL AND t.match_strength = 0),
    'with_destination', count(*) FILTER (WHERE t.country_id IS NOT NULL),
    'with_intent', count(*) FILTER (WHERE t.intent_types IS NOT NULL AND array_length(t.intent_types, 1) > 0),
    -- The enrichment story: how many videos have any text at all to classify from, and
    -- how many are still waiting on a title fetch. Without this, "no_signal" conflates
    -- "we could not match the words" with "there were no words".
    'enriched', count(*) FILTER (WHERE t.youtube_title IS NOT NULL),
    'awaiting_enrichment', count(*) FILTER (
      WHERE t.youtube_fetched_at IS NULL AND COALESCE(t.youtube_fetch_attempts, 0) < 3),
    'enrichment_failed', count(*) FILTER (WHERE COALESCE(t.youtube_fetch_attempts, 0) >= 3),
    'no_text_at_all', count(*) FILTER (
      WHERE COALESCE(btrim(p.title), '') = ''
        AND COALESCE(btrim(p.content), '') = ''
        AND t.youtube_title IS NULL)
  ) INTO v_totals
  FROM public.posts p
  LEFT JOIN public.path_content_tags t ON t.kind = 'post' AND t.target_id = p.id
  WHERE p.youtube_url IS NOT NULL AND p.status = 'approved';

  SELECT COALESCE(jsonb_agg(row_to_json(d)::jsonb ORDER BY d.total DESC), '[]'::jsonb)
  INTO v_by_destination
  FROM (
    SELECT
      c.name AS destination,
      count(*) AS total,
      count(*) FILTER (WHERE t.topics @> ARRAY['visa']) AS visa,
      count(*) FILTER (WHERE t.topics @> ARRAY['documents']) AS documents,
      count(*) FILTER (WHERE t.topics @> ARRAY['jobs'] OR t.topics @> ARRAY['cv']) AS work,
      count(*) FILTER (WHERE t.topics @> ARRAY['accommodation']) AS housing,
      count(*) FILTER (WHERE t.topics @> ARRAY['cost_of_living']) AS cost_of_living
    FROM public.path_content_tags t
    JOIN public.posts p ON p.id = t.target_id AND p.status = 'approved'
    JOIN public.countries c ON c.id = t.country_id
    GROUP BY c.name
    ORDER BY total DESC
    LIMIT 30
  ) d;

  SELECT COALESCE(jsonb_agg(row_to_json(x)::jsonb ORDER BY x.videos DESC), '[]'::jsonb)
  INTO v_by_topic
  FROM (
    SELECT topic, count(*) AS videos
    FROM public.path_content_tags t
    JOIN public.posts p ON p.id = t.target_id AND p.status = 'approved',
         LATERAL unnest(t.topics) AS topic
    GROUP BY topic
  ) x;

  SELECT jsonb_build_object(
    'none',     count(*) FILTER (WHERE v = 0),
    'very_low', count(*) FILTER (WHERE v >= v_very_low AND v < v_low),
    'low',      count(*) FILTER (WHERE v >= v_low AND v < v_moderate),
    'moderate', count(*) FILTER (WHERE v >= v_moderate AND v < v_strong),
    'strong',   count(*) FILTER (WHERE v >= v_strong),
    'total_paths', count(*),
    'thresholds', jsonb_build_object(
      'very_low', v_very_low, 'low', v_low, 'moderate', v_moderate, 'strong', v_strong
    ),
    'weakest', COALESCE((
      SELECT jsonb_agg(row_to_json(w)::jsonb ORDER BY w.videos, w.title_pt)
      FROM (
        SELECT pp.slug, pp.title_pt, pp.type, cc.name AS destination, cnt.v AS videos
        FROM public.paths pp
        LEFT JOIN public.countries cc ON cc.id = pp.destination_country_id
        JOIN LATERAL (
          SELECT count(*) AS v
          FROM public.path_content_tags t2
          JOIN public.posts p2 ON p2.id = t2.target_id AND p2.status = 'approved'
          WHERE t2.country_id = pp.destination_country_id
            AND t2.topics && pp.topics
        ) cnt ON true
        WHERE pp.status = 'active'
        ORDER BY cnt.v, pp.title_pt
        LIMIT 15
      ) w
    ), '[]'::jsonb)
  ) INTO v_path_coverage
  FROM (
    SELECT (
      SELECT count(*)
      FROM public.path_content_tags t
      JOIN public.posts p ON p.id = t.target_id AND p.status = 'approved'
      WHERE t.country_id = pa.destination_country_id
        AND t.topics && pa.topics
    ) AS v
    FROM public.paths pa
    WHERE pa.status = 'active'
  ) counts;

  RETURN jsonb_build_object(
    'totals', v_totals,
    'by_destination', v_by_destination,
    'by_topic', v_by_topic,
    'path_coverage', v_path_coverage
  );
END;
$function$
;

-- ===== paths_admin_overview =====
CREATE OR REPLACE FUNCTION public.paths_admin_overview(p_days integer DEFAULT 30)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_days integer;
  v_since timestamptz;
BEGIN
  -- Authorization re-checked in the body, not merely via RLS.
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Administrator access required' USING ERRCODE = '42501';
  END IF;

  v_days := greatest(1, least(COALESCE(p_days, 30), 365));
  v_since := now() - make_interval(days => v_days);

  RETURN jsonb_build_object(
    'since', v_since,
    -- Event volume by type. Counts of PEOPLE and ACTIONS, never who did what.
    'events', COALESCE((
      SELECT jsonb_agg(row_to_json(e)::jsonb ORDER BY e.total DESC)
      FROM (
        SELECT event_type, count(*) AS total, count(DISTINCT user_id) AS users
        FROM public.path_signal_events
        WHERE created_at >= v_since
        GROUP BY event_type
      ) e
    ), '[]'::jsonb),
    -- Per-Path performance: impressions, opens, dismissals, action clicks + CTR.
    'paths', COALESCE((
      SELECT jsonb_agg(row_to_json(p)::jsonb ORDER BY p.impressions DESC)
      FROM (
        SELECT
          pa.slug, pa.type, pa.title_pt,
          count(*) FILTER (WHERE e.event_type = 'path_impression') AS impressions,
          count(*) FILTER (WHERE e.event_type = 'path_open') AS opens,
          count(*) FILTER (WHERE e.event_type = 'path_dismiss') AS dismissals,
          count(*) FILTER (WHERE e.event_type = 'path_action_click') AS action_clicks,
          round(
            count(*) FILTER (WHERE e.event_type = 'path_open')::numeric
            / greatest(1, count(*) FILTER (WHERE e.event_type = 'path_impression')), 4
          ) AS open_rate
        FROM public.paths pa
        LEFT JOIN public.path_signal_events e
          ON e.path_id = pa.id AND e.created_at >= v_since
        GROUP BY pa.id, pa.slug, pa.type, pa.title_pt
      ) p
    ), '[]'::jsonb),
    -- Scoring health: is the engine producing usable confidence at all?
    'intent_health', COALESCE((
      SELECT jsonb_agg(row_to_json(h)::jsonb)
      FROM (
        SELECT confidence, count(*) AS rows, count(DISTINCT user_id) AS users,
               round(avg(score), 2) AS avg_score
        FROM public.user_intent_scores
        GROUP BY confidence
      ) h
    ), '[]'::jsonb),
    'content_graph', (
      SELECT jsonb_build_object(
        'classified', count(*) FILTER (WHERE t.target_id IS NOT NULL),
        'unclassified', count(*) FILTER (WHERE t.target_id IS NULL),
        'no_signal', count(*) FILTER (WHERE t.target_id IS NOT NULL AND t.match_strength = 0)
      )
      FROM public.posts p
      LEFT JOIN public.path_content_tags t ON t.kind = 'post' AND t.target_id = p.id
      WHERE p.youtube_url IS NOT NULL AND p.status = 'approved'
    )
  );
END;
$function$
;

-- ===== paths_admin_pending_enrichment =====
CREATE OR REPLACE FUNCTION public.paths_admin_pending_enrichment(p_limit integer DEFAULT 25)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_rows jsonb;
BEGIN
  PERFORM public.paths_admin_guard();

  SELECT COALESCE(jsonb_agg(row_to_json(x)::jsonb), '[]'::jsonb) INTO v_rows
  FROM (
    SELECT p.id AS post_id, p.youtube_url
    FROM public.posts p
    LEFT JOIN public.path_content_tags t ON t.kind = 'post' AND t.target_id = p.id
    WHERE p.youtube_url IS NOT NULL
      AND p.status = 'approved'
      AND (t.youtube_fetched_at IS NULL)
      -- Three strikes: a video that is deleted or private will never resolve, and
      -- retrying it forever would burn the whole batch budget on the same failures.
      AND COALESCE(t.youtube_fetch_attempts, 0) < 3
    ORDER BY p.created_at DESC
    LIMIT greatest(1, least(COALESCE(p_limit, 25), 50))
  ) x;

  RETURN v_rows;
END;
$function$
;

-- ===== paths_classify_pending =====
CREATE OR REPLACE FUNCTION public.paths_classify_pending(p_limit integer DEFAULT 10)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_id uuid;
  v_done integer := 0;
BEGIN
  FOR v_id IN
    SELECT p.id
    FROM public.posts p
    LEFT JOIN public.path_content_tags t ON t.kind = 'post' AND t.target_id = p.id
    WHERE p.youtube_url IS NOT NULL
      AND p.status = 'approved'
      AND t.target_id IS NULL
    ORDER BY p.created_at DESC
    LIMIT greatest(0, least(COALESCE(p_limit, 10), 50))
  LOOP
    PERFORM public.paths_classify_post(v_id);
    v_done := v_done + 1;
  END LOOP;
  RETURN v_done;
END;
$function$
;

-- ===== paths_detail =====
CREATE OR REPLACE FUNCTION public.paths_detail(p_slug text, p_per_stage integer DEFAULT 3)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_path public.paths;
  v_per integer;
  v_stages jsonb;
  v_state public.user_path_state;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  IF NOT public.paths_is_enabled_for(v_uid) THEN
    RETURN jsonb_build_object('found', false);
  END IF;

  SELECT * INTO v_path FROM public.paths WHERE slug = p_slug AND status = 'active';
  IF NOT FOUND THEN RETURN jsonb_build_object('found', false); END IF;

  v_per := greatest(1, least(COALESCE(p_per_stage, 3), 10));
  SELECT * INTO v_state FROM public.user_path_state
   WHERE user_id = v_uid AND path_id = v_path.id;

  SELECT COALESCE(jsonb_agg(row_to_json(st)::jsonb ORDER BY st.position), '[]'::jsonb)
  INTO v_stages
  FROM (
    SELECT
      ps.id, ps.slug, ps.title_pt, ps.title_en, ps.position, ps.topics,
      -- Progress is DERIVED from behaviour, never stored as a step counter — which is
      -- what keeps a Path an objective rather than a checklist (§5).
      EXISTS (
        SELECT 1
        FROM public.path_signal_events e
        JOIN public.path_content_tags t ON t.kind = 'post' AND t.target_id = e.post_id
        WHERE e.user_id = v_uid
          AND e.event_type IN ('video_open', 'video_watch', 'video_complete')
          AND t.topics && ps.topics
      ) AS visited,
      -- Content inside a stage is resolved fresh on every read, so two users on the
      -- same Path genuinely see different videos.
      COALESCE((
        SELECT jsonb_agg(row_to_json(v)::jsonb)
        FROM (
          SELECT p.id, p.title, p.youtube_url, p.created_at
          FROM public.posts p
          JOIN public.path_content_tags t ON t.kind = 'post' AND t.target_id = p.id
          WHERE p.youtube_url IS NOT NULL
            AND p.status = 'approved'
            AND t.topics && ps.topics
            AND (v_path.destination_country_id IS NULL
                 OR t.country_id IS NULL
                 OR t.country_id = v_path.destination_country_id)
          ORDER BY
            -- Unseen content first: a Path should keep moving the user forward.
            (EXISTS (SELECT 1 FROM public.path_signal_events e2
                     WHERE e2.user_id = v_uid AND e2.post_id = p.id
                       AND e2.event_type IN ('video_open','video_watch','video_complete'))),
            t.match_strength DESC,
            p.created_at DESC
          LIMIT v_per
        ) v
      ), '[]'::jsonb) AS videos
    FROM public.path_stages ps
    WHERE ps.path_id = v_path.id
  ) st;

  RETURN jsonb_build_object(
    'found', true,
    'path', jsonb_build_object(
      'id', v_path.id, 'slug', v_path.slug, 'type', v_path.type,
      'title_pt', v_path.title_pt, 'title_en', v_path.title_en,
      'description_pt', v_path.description_pt, 'description_en', v_path.description_en,
      'icon', v_path.icon,
      'destination_country_id', v_path.destination_country_id,
      'destination_country', (SELECT name FROM public.countries WHERE id = v_path.destination_country_id),
      'destination_city', v_path.destination_city,
      'industry', v_path.industry
    ),
    'state', jsonb_build_object(
      'status', COALESCE(v_state.status, 'suggested'),
      'confidence', COALESCE(v_state.confidence, 'low')
    ),
    'stages', v_stages
  );
END;
$function$
;

-- ===== paths_record_signals =====
CREATE OR REPLACE FUNCTION public.paths_record_signals(p_events jsonb, p_surface text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  s public.paths_settings;
  cfg jsonb;
  ev jsonb;
  v_type text;
  v_post uuid;
  v_path uuid;
  v_country uuid;
  v_intent text;
  v_watch integer;
  v_percent smallint;
  v_surface text;
  v_tags public.path_content_tags;
  v_weight numeric;
  v_accepted integer := 0;
  v_seen integer := 0;
  v_max_events integer;
  v_max_watch integer;
  v_is_new_entity boolean;
  v_gain numeric;
  v_target_country uuid;
  v_target_intent text;
  v_intents text[];
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO s FROM public.paths_settings WHERE id;
  IF NOT FOUND OR NOT s.paths_enabled THEN
    -- Flag off: accept the call and do nothing. The client must never see an error for
    -- a disabled optional feature (§27).
    RETURN jsonb_build_object('accepted', 0, 'enabled', false);
  END IF;

  IF NOT public.paths_is_enabled_for(v_uid) THEN
    RETURN jsonb_build_object('accepted', 0, 'enabled', false);
  END IF;

  IF p_events IS NULL OR jsonb_typeof(p_events) <> 'array' THEN
    RAISE EXCEPTION 'events must be a JSON array' USING ERRCODE = '22023';
  END IF;

  cfg := s.scoring;
  v_max_events := s.max_events_per_batch;
  v_max_watch := s.max_watch_seconds;
  v_surface := NULLIF(left(btrim(COALESCE(p_surface, '')), 40), '');

  FOR ev IN SELECT * FROM jsonb_array_elements(p_events)
  LOOP
    v_seen := v_seen + 1;
    EXIT WHEN v_seen > v_max_events;             -- Clamp, never trust batch size.
    CONTINUE WHEN jsonb_typeof(ev) <> 'object';

    v_type := NULLIF(btrim(COALESCE(ev->>'type', '')), '');
    CONTINUE WHEN v_type IS NULL;

    -- Closed vocabulary. A malformed or unknown event is skipped silently rather than
    -- failing the batch: one bad event must not discard the good ones alongside it.
    -- This allowlist is SEPARATE from the table's CHECK constraint and both must be kept
    -- in sync. Widening only the constraint silently drops the new events here instead of
    -- rejecting them, which is exactly what happened when the contextual types were added
    -- (caught by supabase/tests/paths_authorization.mjs). If you add an event type, add it
    -- in BOTH places.
    CONTINUE WHEN v_type NOT IN (
      'video_impression', 'video_open', 'video_watch', 'video_complete', 'video_repeat',
      'video_save', 'video_share', 'related_click', 'quick_abandon',
      'related_impression',
      'search', 'country_view',
      'job_view', 'accommodation_view', 'specialist_view', 'community_view', 'event_view',
      -- Personalized Path product events.
      'path_impression', 'path_open', 'path_dismiss', 'path_action_click', 'path_return',
      -- Thematic Path product events. Accepted and logged for analytics, but the scoring
      -- CASE below has no branch for them, so they contribute exactly zero intent weight —
      -- being shown a topic label says nothing about what anyone is trying to accomplish.
      'path_contextual_impression', 'path_contextual_open',
      'not_interested'
    );

    -- Validate every reference. A bad uuid cast would abort the whole batch, so each is
    -- parsed defensively and dropped rather than raised.
    BEGIN
      v_post := NULLIF(ev->>'postId', '')::uuid;
    EXCEPTION WHEN others THEN v_post := NULL;
    END;
    BEGIN
      v_path := NULLIF(ev->>'pathId', '')::uuid;
    EXCEPTION WHEN others THEN v_path := NULL;
    END;
    BEGIN
      v_country := NULLIF(ev->>'countryId', '')::uuid;
    EXCEPTION WHEN others THEN v_country := NULL;
    END;

    v_intent := NULLIF(btrim(COALESCE(ev->>'intentType', '')), '');
    IF v_intent IS NOT NULL AND v_intent NOT IN (
      'move_to_country', 'work_in_country', 'study_in_country', 'visit_country',
      'find_accommodation', 'prepare_documents', 'understand_visa', 'settle_in_country',
      'start_business', 'integrate_locally'
    ) THEN
      v_intent := NULL;
    END IF;

    -- Referential integrity is checked rather than assumed: a client could name a post
    -- or path that does not exist, and an FK violation would abort the batch.
    IF v_post IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.posts WHERE id = v_post) THEN
      v_post := NULL;
    END IF;
    IF v_path IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.paths WHERE id = v_path) THEN
      v_path := NULL;
    END IF;
    IF v_country IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.countries WHERE id = v_country) THEN
      v_country := NULL;
    END IF;

    v_watch := greatest(0, least(v_max_watch, COALESCE((ev->>'watchSeconds')::integer, 0)));
    IF v_watch = 0 THEN v_watch := NULL; END IF;
    v_percent := greatest(0, least(100, COALESCE((ev->>'percentWatched')::smallint, -1)));
    IF (ev->>'percentWatched') IS NULL THEN v_percent := NULL; END IF;

    -- Is this the first time this user has engaged with this specific video? Computed
    -- BEFORE the event is written, because afterwards the row itself would answer "no".
    -- This is the guard that stops one video watched five times from counting as five
    -- independent pieces of evidence (§9).
    v_is_new_entity := v_post IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.path_signal_events e
      WHERE e.user_id = v_uid AND e.post_id = v_post
    );

    INSERT INTO public.path_signal_events (
      user_id, event_type, post_id, path_id, country_id, intent_type,
      watch_seconds, percent_watched, surface
    ) VALUES (
      v_uid, v_type, v_post, v_path, v_country, v_intent,
      v_watch, v_percent, COALESCE(NULLIF(btrim(COALESCE(ev->>'surface','')),''), v_surface)
    );
    v_accepted := v_accepted + 1;

    -- ---- Turn the event into intent evidence -------------------------------
    -- Product/analytics-only events (path_impression, path_return) carry no intent
    -- weight: showing someone a card is not evidence about their goals.
    v_weight := CASE v_type
      WHEN 'video_impression'    THEN public.paths_knob(cfg, 'weight_impression', 0, 0, 100)
      WHEN 'video_open'          THEN public.paths_knob(cfg, 'weight_open', 1, 0, 100)
      -- Watch depth. The platform embeds YouTube as a plain <iframe> with no IFrame API,
      -- so percent_watched is genuinely unmeasurable there and arrives NULL. Rather than
      -- fabricating a completion figure (§19), the fallback is honest dwell time: how long
      -- the player stayed open, saturating at dwell_full_seconds. percent_watched is still
      -- honoured when a surface can actually report it.
      WHEN 'video_watch'         THEN public.paths_knob(cfg, 'weight_watch', 2, 0, 100)
                                      * CASE
                                          WHEN v_percent IS NOT NULL THEN v_percent::numeric / 100.0
                                          ELSE least(1.0, COALESCE(v_watch, 0)::numeric
                                               / public.paths_knob(cfg, 'dwell_full_seconds', 300, 10, 7200))
                                        END
      WHEN 'video_complete'      THEN public.paths_knob(cfg, 'weight_completion', 3, 0, 100)
      WHEN 'video_repeat'        THEN public.paths_knob(cfg, 'weight_repeat', 2, 0, 100)
      WHEN 'video_save'          THEN public.paths_knob(cfg, 'weight_save', 5, 0, 100)
      WHEN 'video_share'         THEN public.paths_knob(cfg, 'weight_share', 4, 0, 100)
      WHEN 'related_click'       THEN public.paths_knob(cfg, 'weight_related_click', 2.5, 0, 100)
      WHEN 'search'              THEN public.paths_knob(cfg, 'weight_search', 4, 0, 100)
      WHEN 'country_view'        THEN public.paths_knob(cfg, 'weight_open', 1, 0, 100)
      WHEN 'job_view'            THEN public.paths_knob(cfg, 'weight_module_view', 6, 0, 100)
      WHEN 'accommodation_view'  THEN public.paths_knob(cfg, 'weight_module_view', 6, 0, 100)
      WHEN 'specialist_view'     THEN public.paths_knob(cfg, 'weight_module_view', 6, 0, 100)
      WHEN 'community_view'      THEN public.paths_knob(cfg, 'weight_module_view', 6, 0, 100)
      WHEN 'event_view'          THEN public.paths_knob(cfg, 'weight_module_view', 6, 0, 100)
      WHEN 'path_open'           THEN public.paths_knob(cfg, 'weight_path_open', 6, 0, 100)
      WHEN 'path_action_click'   THEN public.paths_knob(cfg, 'weight_module_view', 6, 0, 100)
      WHEN 'quick_abandon'       THEN -public.paths_knob(cfg, 'penalty_quick_abandon', 1.5, 0, 100)
      WHEN 'not_interested'      THEN -public.paths_knob(cfg, 'penalty_not_interested', 4, 0, 100)
      WHEN 'path_dismiss'        THEN -public.paths_knob(cfg, 'penalty_dismiss', 12, 0, 1000)
      ELSE 0
    END;

    CONTINUE WHEN v_weight = 0;

    -- Which objective and destination does this event speak to? The event may say so
    -- directly (a job view carries its country); otherwise it is read off the content
    -- graph for the video in question.
    v_tags := NULL;
    IF v_post IS NOT NULL THEN
      SELECT * INTO v_tags FROM public.path_content_tags WHERE kind = 'post' AND target_id = v_post;
      IF NOT FOUND THEN
        -- Classify on demand, once. This is what fills the content graph in without a job.
        PERFORM public.paths_classify_post(v_post);
        SELECT * INTO v_tags FROM public.path_content_tags WHERE kind = 'post' AND target_id = v_post;
      END IF;
    END IF;

    v_target_country := COALESCE(v_country, v_tags.country_id, '00000000-0000-0000-0000-000000000000'::uuid);
    v_intents := CASE
      WHEN v_intent IS NOT NULL THEN ARRAY[v_intent]
      WHEN v_tags.intent_types IS NOT NULL AND array_length(v_tags.intent_types, 1) > 0
        THEN v_tags.intent_types
      ELSE ARRAY[]::text[]
    END;

    -- An event we cannot attribute to any objective is still logged (it is real
    -- behaviour and useful for analytics) but contributes no intent evidence. Guessing
    -- here is exactly the "aggressive inference" the brief forbids (§9).
    CONTINUE WHEN array_length(v_intents, 1) IS NULL;

    -- A video about several objectives splits its evidence rather than counting fully
    -- for each, so a broad "moving to X" video cannot inflate five scores at once.
    v_gain := v_weight / array_length(v_intents, 1)::numeric;

    FOREACH v_target_intent IN ARRAY v_intents
    LOOP
      INSERT INTO public.user_intent_scores AS u (
        user_id, intent_type, country_id, score, signal_count, entity_count,
        negative_count, first_signal_at, last_signal_at, decayed_at, updated_at
      ) VALUES (
        v_uid, v_target_intent, v_target_country,
        greatest(0, v_gain), 1, CASE WHEN v_is_new_entity THEN 1 ELSE 0 END,
        CASE WHEN v_gain < 0 THEN 1 ELSE 0 END,
        now(), now(), now(), now()
      )
      ON CONFLICT (user_id, intent_type, country_id) DO UPDATE SET
        score = greatest(0, least(
          public.paths_knob(cfg, 'max_score', 100, 1, 100000),
          u.score + v_gain
        )),
        signal_count = u.signal_count + 1,
        entity_count = u.entity_count + CASE WHEN v_is_new_entity THEN 1 ELSE 0 END,
        negative_count = u.negative_count + CASE WHEN v_gain < 0 THEN 1 ELSE 0 END,
        last_signal_at = now(),
        updated_at = now();

      -- Contradictory signals (§10): committing to one destination weakens the others
      -- for the SAME objective. This is what makes "user starts exploring Spain instead"
      -- actually reduce the Portugal score rather than just adding a second one.
      IF v_gain > 0 AND v_target_country <> '00000000-0000-0000-0000-000000000000'::uuid THEN
        UPDATE public.user_intent_scores
        SET score = greatest(0, score - v_gain * public.paths_knob(
              cfg, 'penalty_competing_destination', 0.35, 0, 1
            )),
            updated_at = now()
        WHERE user_id = v_uid
          AND intent_type = v_target_intent
          AND country_id <> v_target_country
          AND country_id <> '00000000-0000-0000-0000-000000000000'::uuid;
      END IF;
    END LOOP;
  END LOOP;

  -- Amortised maintenance, on the call that already happened. No cron.
  IF v_accepted > 0 THEN
    PERFORM public.paths_recompute_intent(v_uid);
  END IF;

  RETURN jsonb_build_object('accepted', v_accepted, 'enabled', true);
END;
$function$
;

-- ===== paths_related_videos =====
CREATE OR REPLACE FUNCTION public.paths_related_videos(p_post_id uuid, p_limit integer DEFAULT 6)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  s public.paths_settings;
  r jsonb;
  v_limit integer;
  v_current public.path_content_tags;
  v_current_post public.posts;
  v_result jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('videos', '[]'::jsonb, 'personalized', false);
  END IF;

  SELECT * INTO s FROM public.paths_settings WHERE id;
  IF NOT FOUND OR NOT s.related_videos_enabled OR NOT public.paths_is_enabled_for(v_uid) THEN
    RETURN jsonb_build_object('videos', '[]'::jsonb, 'personalized', false);
  END IF;

  r := s.ranking;
  v_limit := greatest(1, least(COALESCE(p_limit, 6), 20));

  SELECT * INTO v_current_post FROM public.posts WHERE id = p_post_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('videos', '[]'::jsonb, 'personalized', false);
  END IF;

  SELECT * INTO v_current FROM public.path_content_tags WHERE kind = 'post' AND target_id = p_post_id;

  WITH
  -- The viewer's intent, at MEDIUM or better. Low confidence stays internal and never
  -- influences what is shown (§8).
  intent AS (
    SELECT i.intent_type, i.country_id, i.score
    FROM public.user_intent_scores i
    WHERE i.user_id = v_uid AND i.confidence IN ('medium', 'high')
  ),
  -- Videos this user already engaged with, for the repetition penalty.
  seen AS (
    SELECT DISTINCT e.post_id
    FROM public.path_signal_events e
    WHERE e.user_id = v_uid
      AND e.post_id IS NOT NULL
      AND e.event_type IN ('video_open', 'video_watch', 'video_complete')
  ),
  -- Bounded candidate pool. Newest video posts only — this never scans a full history.
  candidates AS (
    SELECT p.id, p.title, p.content, p.youtube_url, p.author_id, p.business_id, p.created_at,
           t.topics, t.intent_types, t.country_id, t.industry, t.immigration_stage, t.match_strength
    FROM public.posts p
    LEFT JOIN public.path_content_tags t ON t.kind = 'post' AND t.target_id = p.id
    WHERE p.youtube_url IS NOT NULL
      AND p.status = 'approved'
      AND p.id <> p_post_id
    ORDER BY p.created_at DESC
    LIMIT 200
  ),
  scored AS (
    SELECT
      c.*,
      -- ---- BASELINE: content relatedness, no personalization -----------------
      (
        -- Shared topics, capped so a heavily-tagged video cannot win on volume alone.
        public.paths_knob(r, 'weight_shared_topic', 3, 0, 100) * least(
          public.paths_knob(r, 'max_topic_matches', 3, 1, 20),
          COALESCE(cardinality(ARRAY(
            SELECT unnest(c.topics) INTERSECT SELECT unnest(v_current.topics)
          )), 0)
        )
        -- Every comparison requires BOTH sides to be set: sharing a NULL is not
        -- relatedness, or every unclassified video would look related to every other.
        + CASE WHEN v_current.country_id IS NOT NULL AND c.country_id = v_current.country_id
               THEN public.paths_knob(r, 'weight_same_country', 4, 0, 100) ELSE 0 END
        + CASE WHEN v_current.industry IS NOT NULL AND c.industry = v_current.industry
               THEN public.paths_knob(r, 'weight_same_industry', 2, 0, 100) ELSE 0 END
        + CASE WHEN v_current.immigration_stage IS NOT NULL AND c.immigration_stage = v_current.immigration_stage
               THEN public.paths_knob(r, 'weight_same_stage', 1.5, 0, 100) ELSE 0 END
        + CASE WHEN v_current.intent_types IS NOT NULL AND c.intent_types && v_current.intent_types
               THEN public.paths_knob(r, 'weight_same_intent', 3, 0, 100) ELSE 0 END
        + CASE WHEN v_current_post.author_id IS NOT NULL AND c.author_id = v_current_post.author_id
               THEN public.paths_knob(r, 'weight_same_author', 1, 0, 100) ELSE 0 END
        -- Freshness, decaying on its own half-life so an old but highly relevant video
        -- still outranks a fresh irrelevant one.
        + public.paths_knob(r, 'weight_freshness', 1.5, 0, 100) * power(
            0.5,
            greatest(0, EXTRACT(EPOCH FROM (now() - c.created_at)) / 86400.0)
              / public.paths_knob(r, 'freshness_half_life_days', 90, 1, 3650)
          )
      ) AS base_score,
      -- ---- PATH / INTENT boost: bounded, additive, never a filter ------------
      (
        COALESCE((
          SELECT public.paths_knob(r, 'weight_intent_relevance', 3, 0, 100)
                 * least(1.0, max(i.score) / 100.0)
          FROM intent i
          WHERE c.intent_types IS NOT NULL AND i.intent_type = ANY (c.intent_types)
        ), 0)
        + COALESCE((
          SELECT public.paths_knob(r, 'weight_path_relevance', 4, 0, 100)
          FROM public.user_path_state ups
          JOIN public.paths pa ON pa.id = ups.path_id AND pa.status = 'active'
          WHERE ups.user_id = v_uid
            AND ups.status = 'active'
            AND c.intent_types IS NOT NULL
            AND pa.type = ANY (c.intent_types)
            AND COALESCE(pa.destination_country_id, '00000000-0000-0000-0000-000000000000'::uuid) = COALESCE(c.country_id, '00000000-0000-0000-0000-000000000000'::uuid)
          LIMIT 1
        ), 0)
      ) AS path_score,
      CASE WHEN c.id IN (SELECT post_id FROM seen)
           THEN public.paths_knob(r, 'penalty_already_seen', 3, 0, 100) ELSE 0 END AS seen_penalty
    FROM candidates c
  ),
  ranked AS (
    SELECT
      sc.*,
      (sc.base_score + sc.path_score - sc.seen_penalty) AS total_score,
      -- Diversity guard (§17): rank within each primary topic so a single subject cannot
      -- take every slot and turn the rail into a filter bubble.
      row_number() OVER (
        PARTITION BY COALESCE(sc.topics[1], '~none')
        ORDER BY (sc.base_score + sc.path_score - sc.seen_penalty) DESC, sc.created_at DESC
      ) AS topic_rank
    FROM scored sc
  )
  SELECT COALESCE(jsonb_agg(row_to_json(y)::jsonb ORDER BY y.final_score DESC, y.created_at DESC), '[]'::jsonb)
  INTO v_result
  FROM (
    SELECT
      rk.id, rk.title, rk.youtube_url, rk.created_at, rk.author_id, rk.business_id,
      rk.topics, rk.country_id,
      -- Over-represented topics are DAMPED, not dropped — the fourth good video on the
      -- right subject should still be reachable, just not ahead of a fresh angle.
      (rk.total_score - CASE
        WHEN rk.topic_rank > public.paths_knob(r, 'max_per_topic', 3, 1, 20)
        THEN public.paths_knob(r, 'penalty_topic_repeat', 2, 0, 100) * (rk.topic_rank - public.paths_knob(r, 'max_per_topic', 3, 1, 20))
        ELSE 0
      END) AS final_score
    FROM ranked rk
    -- Anything with no relatedness at all is not "related"; showing it would be worse
    -- than showing fewer results.
    WHERE rk.total_score > 0
    ORDER BY final_score DESC, rk.created_at DESC
    LIMIT v_limit
  ) y;

  RETURN jsonb_build_object(
    'videos', v_result,
    -- Tells the client whether Path context actually contributed, purely so the UI can
    -- label the rail honestly. It is never used as an authorization signal.
    'personalized', EXISTS (SELECT 1 FROM public.user_intent_scores
                            WHERE user_id = v_uid AND confidence IN ('medium','high'))
  );
END;
$function$
;

-- ===== paths_admin_store_enrichment =====
-- Missed by the first repair pass: this one upserts rather than joins, so its broken
-- references were an INSERT column list and an ON CONFLICT target rather than a join
-- predicate. Same root cause, same fix.
CREATE OR REPLACE FUNCTION public.paths_admin_store_enrichment(p_items jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  it jsonb;
  v_post uuid;
  v_title text;
  v_author text;
  v_ok boolean;
  v_stored integer := 0;
  v_failed integer := 0;
  v_seen integer := 0;
BEGIN
  PERFORM public.paths_admin_guard();

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN
    RAISE EXCEPTION 'items must be a JSON array' USING ERRCODE = '22023';
  END IF;

  FOR it IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_seen := v_seen + 1;
    EXIT WHEN v_seen > 50;
    CONTINUE WHEN jsonb_typeof(it) <> 'object';

    BEGIN
      v_post := NULLIF(it->>'postId', '')::uuid;
    EXCEPTION WHEN others THEN v_post := NULL;
    END;
    CONTINUE WHEN v_post IS NULL;
    CONTINUE WHEN NOT EXISTS (SELECT 1 FROM public.posts WHERE id = v_post);

    v_ok := COALESCE((it->>'ok')::boolean, false);
    -- Bounded hard: a hostile or malformed oEmbed response must not be able to write an
    -- unbounded string into the row the classifier reads.
    v_title  := NULLIF(btrim(left(COALESCE(it->>'title', ''), 300)), '');
    v_author := NULLIF(btrim(left(COALESCE(it->>'author', ''), 150)), '');

    IF v_ok AND v_title IS NOT NULL THEN
      INSERT INTO public.path_content_tags AS t (kind, target_id, youtube_title, youtube_author, youtube_fetched_at)
      VALUES ('post', v_post, v_title, v_author, now())
      ON CONFLICT (kind, target_id) DO UPDATE SET
        youtube_title = EXCLUDED.youtube_title,
        youtube_author = EXCLUDED.youtube_author,
        youtube_fetched_at = now();
      -- Forced: the row already exists at this classifier version from the pre-enrichment
      -- pass, so without p_force it would decline to look at the new text.
      PERFORM public.paths_classify_post(v_post, true);
      v_stored := v_stored + 1;
    ELSE
      -- A failure still counts, so an unresolvable video eventually stops being retried.
      INSERT INTO public.path_content_tags AS t (kind, target_id, youtube_fetch_attempts)
      VALUES ('post', v_post, 1)
      ON CONFLICT (kind, target_id) DO UPDATE SET
        youtube_fetch_attempts = t.youtube_fetch_attempts + 1;
      v_failed := v_failed + 1;
    END IF;
  END LOOP;

  RETURN jsonb_build_object('stored', v_stored, 'failed', v_failed);
END;
$function$
;
