-- Paths — admin observability.
--
-- The question this surface answers is "is the Paths system working, and are its
-- thresholds calibrated?" — never "what did user X watch?". Every function returns
-- aggregates. No user id ever leaves these RPCs, and no per-person behavioural timeline
-- is reachable through them (§29).
--
-- The single most important thing it has to reveal: whether HIGH is unreachable because
-- the threshold is wrong, or because the content library is too small to generate the
-- evidence. Those two failures look identical from the outside and have opposite fixes,
-- so `paths_admin_distance_to_high` and `paths_admin_content_coverage` exist specifically
-- to tell them apart.
--
-- Every function here re-checks is_admin() in its own body. RLS is not the gate: these
-- are SECURITY DEFINER and would otherwise run with the owner's privileges for anyone
-- who guessed the name.

-- ---------------------------------------------------------------------------
-- Shared guard. One place to audit, and one place to change if staff roles widen.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.paths_admin_guard()
RETURNS void
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Administrator access required' USING ERRCODE = '42501';
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public.paths_admin_guard() FROM PUBLIC, anon, authenticated;

-- Clamps a caller-supplied window to something that cannot table-scan a year of events.
CREATE OR REPLACE FUNCTION public.paths_admin_since(p_days integer)
RETURNS timestamptz
LANGUAGE sql
STABLE
SET search_path = pg_catalog, public
AS $function$
  SELECT now() - make_interval(days => greatest(1, least(COALESCE(p_days, 30), 365)));
$function$;

REVOKE ALL ON FUNCTION public.paths_admin_since(integer) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 1. Overview — the headline counters (§11).
--
-- Replaces the earlier thin version of paths_admin_overview rather than adding a second
-- one, and keeps the same name so nothing that already calls it breaks.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.paths_admin_overview(p_days integer DEFAULT 30)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_since timestamptz;
  v_signals jsonb;
  v_intent jsonb;
  v_surfaces jsonb;
  v_actions jsonb;
BEGIN
  PERFORM public.paths_admin_guard();
  v_since := public.paths_admin_since(p_days);

  -- Signal volume. `active_users` counts distinct people producing signals, which is the
  -- number that says whether ingestion is alive at all.
  SELECT jsonb_build_object(
    'today', count(*) FILTER (WHERE created_at >= date_trunc('day', now())),
    'last_7d', count(*) FILTER (WHERE created_at >= now() - interval '7 days'),
    'in_range', count(*) FILTER (WHERE created_at >= v_since),
    'active_users', count(DISTINCT user_id) FILTER (WHERE created_at >= v_since),
    'active_users_7d', count(DISTINCT user_id) FILTER (WHERE created_at >= now() - interval '7 days')
  ) INTO v_signals
  FROM public.path_signal_events;

  -- Intent state is a CURRENT snapshot, not a windowed count: a score is a standing
  -- fact about a user, not an event that happened on a date.
  SELECT jsonb_build_object(
    'low_users', count(DISTINCT user_id) FILTER (WHERE confidence = 'low'),
    'medium_users', count(DISTINCT user_id) FILTER (WHERE confidence = 'medium'),
    'high_users', count(DISTINCT user_id) FILTER (WHERE confidence = 'high'),
    'total_users', count(DISTINCT user_id),
    'total_intents', count(*),
    'active_intents', count(*) FILTER (WHERE last_signal_at >= v_since)
  ) INTO v_intent
  FROM public.user_intent_scores;

  -- The two Path surfaces are counted SEPARATELY and never summed. A contextual open is
  -- a navigation click on a topic label; a personalized open is someone accepting a guess
  -- about themselves. Averaging them would produce a number that means nothing (§30).
  SELECT jsonb_build_object(
    'contextual', jsonb_build_object(
      'impressions', count(*) FILTER (WHERE event_type = 'path_contextual_impression'),
      'opens',       count(*) FILTER (WHERE event_type = 'path_contextual_open'),
      'ctr', round(
        count(*) FILTER (WHERE event_type = 'path_contextual_open')::numeric
        / greatest(1, count(*) FILTER (WHERE event_type = 'path_contextual_impression')), 4)
    ),
    'personalized', jsonb_build_object(
      'impressions', count(*) FILTER (WHERE event_type = 'path_impression'),
      'opens',       count(*) FILTER (WHERE event_type = 'path_open'),
      'dismissals',  count(*) FILTER (WHERE event_type = 'path_dismiss'),
      'ctr', round(
        count(*) FILTER (WHERE event_type = 'path_open')::numeric
        / greatest(1, count(*) FILTER (WHERE event_type = 'path_impression')), 4),
      'dismissal_rate', round(
        count(*) FILTER (WHERE event_type = 'path_dismiss')::numeric
        / greatest(1, count(*) FILTER (WHERE event_type = 'path_impression')), 4)
    ),
    'related_videos', jsonb_build_object(
      'impressions', count(*) FILTER (WHERE event_type = 'related_impression'),
      'clicks',      count(*) FILTER (WHERE event_type = 'related_click'),
      'ctr', round(
        count(*) FILTER (WHERE event_type = 'related_click')::numeric
        / greatest(1, count(*) FILTER (WHERE event_type = 'related_impression')), 4)
    ),
    'video', jsonb_build_object(
      'opens', count(*) FILTER (WHERE event_type = 'video_open'),
      'watches', count(*) FILTER (WHERE event_type = 'video_watch'),
      'quick_abandons', count(*) FILTER (WHERE event_type = 'quick_abandon')
    )
  ) INTO v_surfaces
  FROM public.path_signal_events
  WHERE created_at >= v_since;

  -- Where Paths actually sent people. This is the "watch -> act" payoff the whole feature
  -- exists for, so it is a first-class counter rather than a derived one.
  SELECT jsonb_build_object(
    'path_action_clicks', count(*) FILTER (WHERE event_type = 'path_action_click'),
    'jobs',           count(*) FILTER (WHERE event_type = 'job_view'),
    'accommodation',  count(*) FILTER (WHERE event_type = 'accommodation_view'),
    'specialists',    count(*) FILTER (WHERE event_type = 'specialist_view'),
    'communities',    count(*) FILTER (WHERE event_type = 'community_view'),
    'events',         count(*) FILTER (WHERE event_type = 'event_view')
  ) INTO v_actions
  FROM public.path_signal_events
  WHERE created_at >= v_since;

  RETURN jsonb_build_object(
    'since', v_since,
    'days', greatest(1, least(COALESCE(p_days, 30), 365)),
    'signals', v_signals,
    'intent', v_intent,
    'surfaces', v_surfaces,
    'actions', v_actions
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.paths_admin_overview(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.paths_admin_overview(integer) TO authenticated;

-- ---------------------------------------------------------------------------
-- 2. Distance to HIGH (§18) — the calibration question, answered directly.
--
-- Recomputes the same effective score the engine uses (score * n/(n+k)) and buckets every
-- live intent by how far along it is. If the population is piled at 0-25% the threshold is
-- not the problem; if it is piled at 75-99% the threshold is very nearly right and worth
-- revisiting. Nothing here CHANGES a threshold — it only makes the decision informed.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.paths_admin_distance_to_high()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  s public.paths_settings;
  v_k numeric;
  v_high numeric;
  v_min_signals numeric;
  v_min_entities numeric;
  v_buckets jsonb;
  v_percentiles jsonb;
  v_blockers jsonb;
BEGIN
  PERFORM public.paths_admin_guard();

  SELECT * INTO s FROM public.paths_settings WHERE id;
  v_k            := public.paths_knob(s.scoring, 'confidence_k', 6, 0.1, 1000);
  v_high         := public.paths_knob(s.thresholds, 'high', 30, 0.01, 100000);
  v_min_signals  := public.paths_knob(s.thresholds, 'min_signals_for_high', 5, 1, 10000);
  v_min_entities := public.paths_knob(s.thresholds, 'min_entities_for_high', 3, 1, 10000);

  WITH effective AS (
    SELECT
      i.confidence,
      i.signal_count,
      i.entity_count,
      (i.score * (i.signal_count::numeric / (i.signal_count + v_k))) AS eff
    FROM public.user_intent_scores i
  ),
  progress AS (
    SELECT *, least(1.0, eff / v_high) AS pct FROM effective
  )
  SELECT
    jsonb_build_object(
      'b0_25',   count(*) FILTER (WHERE pct < 0.25 AND confidence <> 'high'),
      'b25_50',  count(*) FILTER (WHERE pct >= 0.25 AND pct < 0.50 AND confidence <> 'high'),
      'b50_75',  count(*) FILTER (WHERE pct >= 0.50 AND pct < 0.75 AND confidence <> 'high'),
      'b75_99',  count(*) FILTER (WHERE pct >= 0.75 AND confidence <> 'high'),
      'high',    count(*) FILTER (WHERE confidence = 'high'),
      'total',   count(*)
    ),
    jsonb_build_object(
      'avg', round(COALESCE(avg(eff), 0), 2),
      'p50', round(COALESCE(percentile_cont(0.5) WITHIN GROUP (ORDER BY eff), 0)::numeric, 2),
      'p75', round(COALESCE(percentile_cont(0.75) WITHIN GROUP (ORDER BY eff), 0)::numeric, 2),
      'p90', round(COALESCE(percentile_cont(0.9) WITHIN GROUP (ORDER BY eff), 0)::numeric, 2),
      'max', round(COALESCE(max(eff), 0), 2)
    ),
    -- WHICH of the three HIGH conditions is actually blocking. A row can clear the score
    -- and still be stuck on distinct-video count, and the fix for that is content, not
    -- calibration — this is the field that distinguishes them.
    jsonb_build_object(
      'blocked_by_score',    count(*) FILTER (WHERE confidence <> 'high' AND eff < v_high),
      'blocked_by_signals',  count(*) FILTER (WHERE confidence <> 'high' AND eff >= v_high AND signal_count < v_min_signals),
      'blocked_by_entities', count(*) FILTER (WHERE confidence <> 'high' AND eff >= v_high AND signal_count >= v_min_signals AND entity_count < v_min_entities)
    )
  INTO v_buckets, v_percentiles, v_blockers
  FROM progress;

  RETURN jsonb_build_object(
    'buckets', v_buckets,
    'effective_score', v_percentiles,
    'blockers', v_blockers,
    'thresholds', jsonb_build_object(
      'high', v_high,
      'min_signals', v_min_signals,
      'min_entities', v_min_entities,
      'confidence_k', v_k,
      'medium', public.paths_knob(s.thresholds, 'medium', 9, 0, 100000),
      'half_life_days', public.paths_knob(s.scoring, 'half_life_days', 21, 0.5, 3650),
      'dismiss_cooldown_days', public.paths_knob(s.thresholds, 'dismiss_cooldown_days', 90, 0, 3650)
    )
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.paths_admin_distance_to_high() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.paths_admin_distance_to_high() TO authenticated;

COMMENT ON FUNCTION public.paths_admin_distance_to_high() IS
  'How close live intent rows are to HIGH, plus which of the three HIGH conditions is blocking them. Read-only: exposes calibration, never changes it.';

-- ---------------------------------------------------------------------------
-- 3. Top destinations and top intents (§13, §14).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.paths_admin_intent_breakdown(p_days integer DEFAULT 30)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_since timestamptz;
  v_destinations jsonb;
  v_intents jsonb;
BEGIN
  PERFORM public.paths_admin_guard();
  v_since := public.paths_admin_since(p_days);

  SELECT COALESCE(jsonb_agg(row_to_json(d)::jsonb ORDER BY d.users DESC, d.avg_score DESC), '[]'::jsonb)
  INTO v_destinations
  FROM (
    SELECT
      COALESCE(c.name, '(sem destino)') AS destination,
      count(DISTINCT i.user_id) AS users,
      count(*) AS intents,
      count(*) FILTER (WHERE i.confidence = 'low') AS low,
      count(*) FILTER (WHERE i.confidence = 'medium') AS medium,
      count(*) FILTER (WHERE i.confidence = 'high') AS high,
      round(avg(i.score), 2) AS avg_score,
      round(avg(i.entity_count), 1) AS avg_distinct_videos,
      max(i.last_signal_at) AS last_activity
    FROM public.user_intent_scores i
    LEFT JOIN public.countries c ON c.id = i.country_id
    GROUP BY c.name
    ORDER BY users DESC
    LIMIT 25
  ) d;

  SELECT COALESCE(jsonb_agg(row_to_json(t)::jsonb ORDER BY t.users DESC), '[]'::jsonb)
  INTO v_intents
  FROM (
    SELECT
      i.intent_type,
      count(DISTINCT i.user_id) AS users,
      count(*) AS intents,
      sum(i.signal_count) AS signals,
      round(avg(i.score), 2) AS avg_score,
      count(*) FILTER (WHERE i.confidence = 'high') AS high_count,
      count(*) FILTER (WHERE i.confidence = 'medium') AS medium_count
    FROM public.user_intent_scores i
    GROUP BY i.intent_type
  ) t;

  RETURN jsonb_build_object(
    'since', v_since,
    'destinations', v_destinations,
    'intents', v_intents
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.paths_admin_intent_breakdown(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.paths_admin_intent_breakdown(integer) TO authenticated;

-- ---------------------------------------------------------------------------
-- 4. Path performance (§15, §22).
--
-- Paginated: there are 108 Paths today and the count grows with every destination added,
-- so this never returns them all at once. Paths with no activity at all are excluded —
-- a page of zeroes is noise, and content coverage below is the right place to see them.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.paths_admin_path_performance(
  p_days integer DEFAULT 30,
  p_limit integer DEFAULT 25,
  p_offset integer DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_since timestamptz;
  v_limit integer;
  v_offset integer;
  v_rows jsonb;
  v_total integer;
BEGIN
  PERFORM public.paths_admin_guard();
  v_since := public.paths_admin_since(p_days);
  v_limit := greatest(1, least(COALESCE(p_limit, 25), 100));
  v_offset := greatest(0, COALESCE(p_offset, 0));

  WITH activity AS (
    SELECT
      e.path_id,
      count(*) FILTER (WHERE e.event_type = 'path_contextual_impression') AS ctx_impressions,
      count(*) FILTER (WHERE e.event_type = 'path_contextual_open') AS ctx_opens,
      count(*) FILTER (WHERE e.event_type = 'path_impression') AS pers_impressions,
      count(*) FILTER (WHERE e.event_type = 'path_open') AS pers_opens,
      count(*) FILTER (WHERE e.event_type = 'path_dismiss') AS dismissals,
      count(*) FILTER (WHERE e.event_type = 'path_action_click') AS action_clicks,
      max(e.created_at) AS last_activity
    FROM public.path_signal_events e
    WHERE e.path_id IS NOT NULL AND e.created_at >= v_since
    GROUP BY e.path_id
  )
  SELECT
    COALESCE(jsonb_agg(row_to_json(r)::jsonb ORDER BY r.total_impressions DESC, r.slug), '[]'::jsonb),
    (SELECT count(*)::integer FROM activity)
  INTO v_rows, v_total
  FROM (
    SELECT
      p.slug, p.type, p.title_pt,
      c.name AS destination,
      a.ctx_impressions, a.ctx_opens, a.pers_impressions, a.pers_opens,
      a.dismissals, a.action_clicks, a.last_activity,
      (a.ctx_impressions + a.pers_impressions) AS total_impressions,
      -- Two separate rates, deliberately never combined into one "Path CTR".
      round(a.ctx_opens::numeric / greatest(1, a.ctx_impressions), 4) AS ctx_ctr,
      round(a.pers_opens::numeric / greatest(1, a.pers_impressions), 4) AS pers_ctr,
      round(a.dismissals::numeric / greatest(1, a.pers_impressions), 4) AS dismissal_rate,
      -- Average intent score among users who dismissed this Path. A high value here means
      -- the Path was well-evidenced and still rejected — which points at the Path itself
      -- rather than at premature exposure (§22).
      (SELECT round(avg(ups.score), 2) FROM public.user_path_state ups
        WHERE ups.path_id = p.id AND ups.status = 'dismissed') AS avg_score_at_dismissal
    FROM activity a
    JOIN public.paths p ON p.id = a.path_id
    LEFT JOIN public.countries c ON c.id = p.destination_country_id
    ORDER BY total_impressions DESC, p.slug
    LIMIT v_limit OFFSET v_offset
  ) r;

  RETURN jsonb_build_object(
    'since', v_since, 'total', COALESCE(v_total, 0),
    'limit', v_limit, 'offset', v_offset, 'rows', v_rows
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.paths_admin_path_performance(integer, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.paths_admin_path_performance(integer, integer, integer) TO authenticated;

-- ---------------------------------------------------------------------------
-- 5. Content coverage (§19, §20, §36) — the other half of the calibration answer.
--
-- The engine cannot infer intent from a library that does not exist. This makes the gap
-- visible per destination and per topic, so "HIGH is unreachable" can be attributed to
-- the real cause instead of guessed at.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.paths_admin_content_coverage()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  s public.paths_settings;
  v_very_low integer;
  v_low integer;
  v_moderate integer;
  v_strong integer;
  v_totals jsonb;
  v_by_destination jsonb;
  v_by_topic jsonb;
  v_path_coverage jsonb;
BEGIN
  PERFORM public.paths_admin_guard();

  SELECT * INTO s FROM public.paths_settings WHERE id;
  v_very_low := public.paths_knob(s.coverage_thresholds, 'very_low', 1, 0, 10000)::integer;
  v_low      := public.paths_knob(s.coverage_thresholds, 'low', 3, 0, 10000)::integer;
  v_moderate := public.paths_knob(s.coverage_thresholds, 'moderate', 6, 0, 10000)::integer;
  v_strong   := public.paths_knob(s.coverage_thresholds, 'strong', 11, 0, 10000)::integer;

  SELECT jsonb_build_object(
    'total_videos', count(*),
    'classified', count(*) FILTER (WHERE t.post_id IS NOT NULL),
    'unclassified', count(*) FILTER (WHERE t.post_id IS NULL),
    -- Classified but matched nothing: the post has text, the vocabulary just does not
    -- cover it. Distinct from "unclassified", and the fix is keywords, not content.
    'no_signal', count(*) FILTER (WHERE t.post_id IS NOT NULL AND t.match_strength = 0),
    'with_destination', count(*) FILTER (WHERE t.country_id IS NOT NULL),
    'with_intent', count(*) FILTER (WHERE t.intent_types IS NOT NULL AND array_length(t.intent_types, 1) > 0)
  ) INTO v_totals
  FROM public.posts p
  LEFT JOIN public.path_content_tags t ON t.post_id = p.id
  WHERE p.youtube_url IS NOT NULL AND p.status = 'approved';

  -- Destination x topic grid. This is the table that makes a missing column obvious.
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
    JOIN public.posts p ON p.id = t.post_id AND p.status = 'approved'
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
    JOIN public.posts p ON p.id = t.post_id AND p.status = 'approved',
         LATERAL unnest(t.topics) AS topic
    GROUP BY topic
  ) x;

  -- Per-Path coverage, bucketed by the configurable thresholds above. A Path with zero
  -- videos is a page that exists and has nothing to show — worth knowing.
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
    -- The named worst offenders, so the admin knows what to publish next rather than
    -- only that a gap exists.
    'weakest', COALESCE((
      SELECT jsonb_agg(row_to_json(w)::jsonb ORDER BY w.videos, w.title_pt)
      FROM (
        SELECT pp.slug, pp.title_pt, pp.type, cc.name AS destination, cnt.v AS videos
        FROM public.paths pp
        LEFT JOIN public.countries cc ON cc.id = pp.destination_country_id
        JOIN LATERAL (
          SELECT count(*) AS v
          FROM public.path_content_tags t2
          JOIN public.posts p2 ON p2.id = t2.post_id AND p2.status = 'approved'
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
      JOIN public.posts p ON p.id = t.post_id AND p.status = 'approved'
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
$function$;

REVOKE ALL ON FUNCTION public.paths_admin_content_coverage() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.paths_admin_content_coverage() TO authenticated;

COMMENT ON FUNCTION public.paths_admin_content_coverage() IS
  'Content-library health per destination, topic and Path. Exists so "HIGH is unreachable" can be attributed to a thin library rather than to threshold calibration.';

-- ---------------------------------------------------------------------------
-- 6. Funnel, mismatch proxy and video transitions (§16, §21, §23).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.paths_admin_funnel(p_days integer DEFAULT 30)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_since timestamptz;
  v_funnel jsonb;
  v_mismatch jsonb;
  v_transitions jsonb;
BEGIN
  PERFORM public.paths_admin_guard();
  v_since := public.paths_admin_since(p_days);

  -- Counted in PEOPLE, not events: "12 impressions and 3 opens" is ambiguous about
  -- whether three people opened or one person opened three times.
  SELECT jsonb_build_object(
    'impression', count(DISTINCT user_id) FILTER (WHERE event_type IN ('path_impression','path_contextual_impression')),
    'open',       count(DISTINCT user_id) FILTER (WHERE event_type IN ('path_open','path_contextual_open')),
    'content_interaction', count(DISTINCT user_id) FILTER (WHERE event_type = 'related_click'),
    'action_click', count(DISTINCT user_id) FILTER (WHERE event_type = 'path_action_click'),
    'module_view',  count(DISTINCT user_id) FILTER (WHERE event_type IN
      ('job_view','accommodation_view','specialist_view','community_view','event_view'))
  ) INTO v_funnel
  FROM public.path_signal_events
  WHERE created_at >= v_since;

  -- MISMATCH PROXY — deliberately named as a proxy, not as "false intent".
  --
  -- It counts personalized Paths that were shown and then either explicitly dismissed or
  -- never opened. That is evidence the suggestion did not land, but it is NOT proof the
  -- inference was wrong: someone may agree with a Path and simply not click it. Read it
  -- as a direction to investigate, never as a measured error rate.
  SELECT jsonb_build_object(
    'personalized_impressions', count(*) FILTER (WHERE event_type = 'path_impression'),
    'dismissed', count(*) FILTER (WHERE event_type = 'path_dismiss'),
    'opened', count(*) FILTER (WHERE event_type = 'path_open'),
    'shown_not_opened', greatest(0,
      count(*) FILTER (WHERE event_type = 'path_impression')
      - count(*) FILTER (WHERE event_type = 'path_open')),
    'mismatch_proxy_rate', round(
      (count(*) FILTER (WHERE event_type = 'path_dismiss')
       + greatest(0, count(*) FILTER (WHERE event_type = 'path_impression')
                     - count(*) FILTER (WHERE event_type = 'path_open')))::numeric
      / greatest(1, count(*) FILTER (WHERE event_type = 'path_impression')), 4)
  ) INTO v_mismatch
  FROM public.path_signal_events
  WHERE created_at >= v_since;

  -- Video-to-video continuation through the related rail. Aggregate pairs only: no user
  -- id, no ordering that could reconstruct one person's session (§16, §29).
  SELECT COALESCE(jsonb_agg(row_to_json(tr)::jsonb ORDER BY tr.transitions DESC), '[]'::jsonb)
  INTO v_transitions
  FROM (
    SELECT
      left(COALESCE(pf.title, '(sem título)'), 60) AS from_video,
      left(COALESCE(pt.title, '(sem título)'), 60) AS to_video,
      count(*) AS transitions
    FROM (
      SELECT
        e.user_id,
        e.post_id AS to_post,
        lag(e.post_id) OVER (PARTITION BY e.user_id ORDER BY e.created_at) AS from_post,
        e.event_type
      FROM public.path_signal_events e
      WHERE e.created_at >= v_since
        AND e.post_id IS NOT NULL
        AND e.event_type IN ('video_open', 'related_click')
    ) hops
    JOIN public.posts pf ON pf.id = hops.from_post
    JOIN public.posts pt ON pt.id = hops.to_post
    WHERE hops.event_type = 'related_click' AND hops.from_post <> hops.to_post
    GROUP BY 1, 2
    ORDER BY transitions DESC
    LIMIT 15
  ) tr;

  RETURN jsonb_build_object(
    'since', v_since,
    'funnel', v_funnel,
    'mismatch', v_mismatch,
    'transitions', v_transitions
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.paths_admin_funnel(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.paths_admin_funnel(integer) TO authenticated;

COMMENT ON FUNCTION public.paths_admin_funnel(integer) IS
  'Impression-to-action funnel counted in distinct people, plus an explicitly-labelled mismatch PROXY and aggregate video transitions. The proxy is a direction to investigate, not a measured error rate.';
