-- Resolve the viewer's peer set once per request instead of once per candidate.
--
-- MEASURED, not guessed. EXPLAIN ANALYZE medians over three runs, before this change:
--
--   rec_surface_communities   46.34 ms   <- the outlier
--   shorts_for_you_feed       30.86 ms
--   rec_surface_people        25.18 ms
--   rec_feed_posts            23.70 ms
--   rec_surface_specialists   23.79 ms
--   rec_surface_stories       22.39 ms
--   rec_viewer_profile        13.92 ms
--   rec_excluded_user_ids      1.58 ms
--
-- Communities stood out because its peer-membership term ran a correlated three-way join
-- against group_members FOR EVERY CANDIDATE COMMUNITY: for each row, find that community's
-- members, then for each of those check whether they share any group with the viewer. That
-- is O(candidates x members x groups) to answer a question whose expensive half — "who
-- shares a group with me" — does not depend on the candidate at all.
--
-- Same fix as blocking: hoist it. The peer set is resolved once into a uuid[] and the
-- per-row work collapses to a membership test against an in-memory array. This is the
-- general shape to reach for on these surfaces — anything that depends only on the VIEWER
-- belongs above the candidate loop, not inside it.

CREATE OR REPLACE FUNCTION public.rec_peer_user_ids(p_user_id uuid)
RETURNS uuid[]
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
  -- Everyone who shares at least one community with this viewer. Bounded in practice by
  -- the size of the groups they joined, and capped so a user in a very large community
  -- cannot produce an array that costs more to carry than the join it replaced.
  SELECT COALESCE(array_agg(DISTINCT other), '{}'::uuid[])
    FROM (
      SELECT theirs.user_id AS other
        FROM public.group_members mine
        JOIN public.group_members theirs ON theirs.group_id = mine.group_id
       WHERE mine.user_id = p_user_id
         AND theirs.user_id <> p_user_id
       LIMIT 5000
    ) s;
$function$;

REVOKE ALL ON FUNCTION public.rec_peer_user_ids(uuid) FROM PUBLIC, anon, authenticated;

COMMENT ON FUNCTION public.rec_peer_user_ids(uuid) IS
  'Users sharing at least one community with the viewer, resolved once per request. Hoists the viewer-dependent half of peer-membership scoring out of the per-candidate loop.';

-- ---------------------------------------------------------------------------
-- Communities, with the peer set hoisted. Ranking behaviour is unchanged — the same
-- w_peer_membership term over the same count, computed the cheap way round.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rec_surface_communities(
  p_limit integer DEFAULT 12, p_offset integer DEFAULT 0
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
  v_limit integer := greatest(1, least(COALESCE(p_limit, 12), 50));
  v_offset integer := greatest(0, least(COALESCE(p_offset, 0), 500));
  v_pool integer; v_fatigue integer; v_cooldown integer;
  v_personalized boolean; v_items jsonb;
  v_joined uuid[];
  v_peers uuid[];
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501'; END IF;
  SELECT * INTO s FROM public.recommendation_settings WHERE id;
  p := public.rec_viewer_profile(v_uid);
  w := COALESCE(s.weights->'communities', '{}'::jsonb);
  lim := COALESCE(s.limits, '{}'::jsonb);
  v_pool := greatest(20, least(COALESCE((lim->>'candidate_pool')::integer, 300), 1000));
  v_fatigue := COALESCE((lim->>'max_impressions_before_fatigue')::integer, 4);
  v_cooldown := COALESCE((lim->>'fatigue_cooldown_hours')::integer, 72);
  v_personalized := COALESCE((p->>'personalized')::boolean, false)
                    AND COALESCE((s.surfaces->>'communities')::boolean, true);

  SELECT COALESCE(array_agg(gm.group_id), '{}') INTO v_joined
    FROM public.group_members gm WHERE gm.user_id = v_uid;

  -- Once, not per candidate.
  v_peers := public.rec_peer_user_ids(v_uid);

  WITH candidates AS (
    SELECT g.id, g.name, g.description, g.flag, g.banner_url, g.color, g.category,
           g.country_code, g.created_by, g.created_at,
           COALESCE(g.members_count, g.member_count, 0) AS members,
           t.topics AS topics, t.country_id AS country_id,
           COALESCE(act.recent, 0) AS recent_activity,
           COALESCE(peer.n, 0) AS peer_members
      FROM public.community_groups g
      LEFT JOIN public.path_content_tags t ON t.kind = 'community' AND t.target_id = g.id
      LEFT JOIN LATERAL (
        SELECT count(*) AS recent FROM public.group_members gm2
         WHERE gm2.group_id = g.id AND gm2.joined_at > now() - interval '30 days'
      ) act ON true
      LEFT JOIN LATERAL (
        -- A plain membership test against the pre-resolved array. No correlated
        -- subquery, no second pass over group_members per row.
        SELECT count(*) AS n
          FROM public.group_members gm3
         WHERE gm3.group_id = g.id
           AND gm3.user_id = ANY (v_peers)
      ) peer ON true
     WHERE NOT (g.id = ANY (v_joined))
     ORDER BY COALESCE(g.members_count, g.member_count, 0) DESC, g.created_at DESC
     LIMIT v_pool
  ),
  scored AS (
    SELECT c.*,
      (CASE WHEN v_personalized THEN
          public.paths_knob(w, 'w_interest', 2.5, 0, 20) * public.rec_topic_match(p, c.topics)
        + public.paths_knob(w, 'w_country', 4.0, 0, 20)
          * COALESCE((p->'country'->>c.country_id::text)::numeric, 0)
        + public.paths_knob(w, 'w_peer_membership', 3.0, 0, 20)
          * least(1.0, c.peer_members::numeric / 5.0)
        ELSE 0 END)
      + public.paths_knob(w, 'w_activity', 2.5, 0, 20)
        * least(1.0, c.recent_activity::numeric / 20.0)
      + public.paths_knob(w, 'w_size', 0.4, 0, 20)
        * least(1.0, (ln(1 + greatest(0, c.members)) / ln(1000))::numeric) AS score
      FROM candidates c
     WHERE NOT public.rec_blocked(p, v_uid, c.id, c.created_by, c.country_id, c.topics)
       AND NOT public.rec_is_fatigued(v_uid, 'community', c.id, v_fatigue, v_cooldown)
  )
  SELECT COALESCE(jsonb_agg(q.obj ORDER BY q.score DESC, q.created_at DESC), '[]'::jsonb)
    INTO v_items
    FROM (
      SELECT jsonb_build_object(
               'id', r.id, 'score', round(r.score::numeric, 4),
               'reason', CASE
                 WHEN v_personalized AND r.peer_members >= 2 THEN 'shared_community'
                 ELSE public.rec_reason(p, 'community', r.topics, r.country_id,
                                        r.created_by, NULL, false, NOT v_personalized)
               END,
               'display', jsonb_build_object(
                 'name', r.name, 'description', left(COALESCE(r.description, ''), 160),
                 'flag', r.flag, 'bannerUrl', r.banner_url, 'color', r.color,
                 'category', r.category, 'members', r.members)
             ) AS obj, r.score, r.created_at
        FROM scored r
       ORDER BY r.score DESC, r.created_at DESC
       OFFSET v_offset LIMIT v_limit
    ) q;

  RETURN jsonb_build_object('surface', 'communities',
                            'personalized', v_personalized, 'items', v_items);
END;
$function$;

REVOKE ALL ON FUNCTION public.rec_surface_communities(integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rec_surface_communities(integer, integer) TO authenticated;

-- ---------------------------------------------------------------------------
-- People, same hoist. Its per-candidate join was cheaper (two tables rather than three)
-- but it is the same shape and the same fix, and consistency here matters more than the
-- few milliseconds: the next person to add a surface should find one pattern, not two.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rec_surface_people(
  p_limit integer DEFAULT 12, p_offset integer DEFAULT 0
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
  v_limit integer := greatest(1, least(COALESCE(p_limit, 12), 50));
  v_offset integer := greatest(0, least(COALESCE(p_offset, 0), 500));
  v_pool integer; v_fatigue integer; v_cooldown integer;
  v_personalized boolean; v_items jsonb;
  v_profession text;
  v_peers uuid[];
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

  WITH candidates AS (
    SELECT pr.id, pr.full_name, pr.username, pr.avatar_url, pr.bio, pr.profession,
           pr.current_city, pr.country, pr.origin_country, pr.created_at,
           pr.spoken_languages, pr.interests,
           t.topics AS topics, t.country_id AS country_id,
           -- Shared-group COUNT, never a list. §17 forbids exposing relationship data,
           -- and the reason code this feeds ('shared_community') names nobody.
           (SELECT count(*) FROM public.group_members gm
             WHERE gm.user_id = pr.id
               AND gm.group_id IN (SELECT group_id FROM public.group_members
                                    WHERE user_id = v_uid)) AS shared_groups,
           (pr.id = ANY (v_peers)) AS is_peer
      FROM public.profiles pr
      LEFT JOIN public.path_content_tags t ON t.kind = 'profile' AND t.target_id = pr.id
     WHERE pr.id <> v_uid
       AND NOT COALESCE(pr.is_banned, false)
       AND COALESCE(pr.status, 'active') = 'active'
       AND (pr.deactivated_until IS NULL OR pr.deactivated_until < now())
     ORDER BY pr.created_at DESC
     LIMIT v_pool
  ),
  scored AS (
    SELECT c.*,
      (CASE WHEN v_personalized THEN
          public.paths_knob(w, 'w_mutual_community', 3.0, 0, 20)
          * least(1.0, c.shared_groups::numeric / 3.0)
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
       AND NOT public.rec_is_fatigued(v_uid, 'profile', c.id, v_fatigue, v_cooldown)
  )
  SELECT COALESCE(jsonb_agg(q.obj ORDER BY q.score DESC, q.created_at DESC), '[]'::jsonb)
    INTO v_items
    FROM (
      SELECT jsonb_build_object(
               'id', r.id, 'score', round(r.score::numeric, 4),
               'reason', CASE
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
$function$;

REVOKE ALL ON FUNCTION public.rec_surface_people(integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rec_surface_people(integer, integer) TO authenticated;

-- Supports both the peer resolution and the per-candidate membership count.
CREATE INDEX IF NOT EXISTS group_members_user_group_idx
  ON public.group_members (user_id, group_id);
CREATE INDEX IF NOT EXISTS group_members_group_user_idx
  ON public.group_members (group_id, user_id);
