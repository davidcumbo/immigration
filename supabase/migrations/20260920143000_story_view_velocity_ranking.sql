-- Give fast-rising active stories a bounded discovery boost while preserving the
-- existing relationship, interest, country, freshness and fatigue signals. Views are
-- unique per viewer and limited to the last 30 minutes, so repeated opens by one person
-- cannot manufacture velocity. The existing (post_id, viewed_at DESC) index serves this.

UPDATE public.recommendation_settings
   SET weights = jsonb_set(
     weights,
     '{stories,w_velocity}',
     COALESCE(weights #> '{stories,w_velocity}', '2.5'::jsonb),
     true
   )
 WHERE id;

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
           COALESCE(velocity.n, 0) AS recent_views,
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
      LEFT JOIN LATERAL (
        SELECT count(*)::numeric AS n
          FROM public.turismo_post_views tv
         WHERE tv.post_id = tp.id
           AND tv.viewed_at > now() - interval '30 minutes'
      ) velocity ON true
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
      + public.paths_knob(w, 'w_velocity', 2.5, 0, 20)
        * least(1.0, c.recent_views / 10.0)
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
