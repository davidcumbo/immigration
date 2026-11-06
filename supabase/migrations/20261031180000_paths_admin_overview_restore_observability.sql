-- paths_admin_overview: put the observability version back.
--
-- 20260905220500 ("restore seven functions broken by the post_id rename") re-created this function
-- from the EARLIER thin definition (paths, events, intent_health, content_graph), overwriting the
-- observability one of 20260903110000 that the admin console reads (signals, intent, surfaces,
-- actions). Since 2026-09-06 the Paths tab of the staff console read signals.today from an object
-- that had no signals and crashed. The other six functions that migration restored kept their
-- contract. The body below is the observability one, unchanged: it reads only path_signal_events
-- and user_intent_scores, neither touched by the post_id rename. CREATE OR REPLACE keeps the grants.
-- Rollback: docs/runbooks/paths-admin-overview-rollback.sql.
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