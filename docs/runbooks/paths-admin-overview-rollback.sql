-- Rollback of 20261031180000_paths_admin_overview_restore_observability.sql: the thin version of
-- paths_admin_overview (paths, events, intent_health, content_graph) that 20260905220500 left behind.
-- NOTE: the staff console's Paths tab needs the observability shape (signals, intent, surfaces, actions)
-- and shows an error with this one. Run only to undo the restore.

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
