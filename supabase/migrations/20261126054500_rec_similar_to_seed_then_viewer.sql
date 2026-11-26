-- Similar-after-accompany: genuine similarity to the accompanied seed first;
-- if that set is thin, fill with proximity to the viewer who just accompanied.
-- No blind discovery floor on the seed tier — a "semelhante" must share a real signal.

CREATE OR REPLACE FUNCTION public.rec_similar_to_seed(
  p_seed uuid,
  p_limit integer DEFAULT 12
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_limit integer := greatest(1, least(COALESCE(p_limit, 12), 24));
  v_pool integer := 320;
  v_seed_origin text;
  v_seed_city integer;
  v_seed_dest text;
  v_seed_profession text;
  v_seed_groups uuid[];
  v_seed_following uuid[];
  v_viewer_origin text;
  v_viewer_city integer;
  v_viewer_dest text;
  v_viewer_profession text;
  v_viewer_groups uuid[];
  v_following uuid[];
  v_items jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  IF p_seed IS NULL OR p_seed = v_uid THEN
    RETURN jsonb_build_object('seed', p_seed, 'items', '[]'::jsonb, 'fill', 'none');
  END IF;

  SELECT pr.origin_country_code,
         pr.current_city_id,
         COALESCE(pr.destination_country_code, pr.country_code),
         NULLIF(btrim(COALESCE(pr.profession, '')), '')
    INTO v_seed_origin, v_seed_city, v_seed_dest, v_seed_profession
    FROM public.profiles pr
   WHERE pr.id = p_seed
     AND NOT COALESCE(pr.is_banned, false)
     AND COALESCE(pr.status, 'active') = 'active'
     AND (pr.deactivated_until IS NULL OR pr.deactivated_until < now());

  IF NOT FOUND THEN
    RETURN jsonb_build_object('seed', p_seed, 'items', '[]'::jsonb, 'fill', 'none');
  END IF;

  SELECT pr.origin_country_code,
         pr.current_city_id,
         COALESCE(pr.destination_country_code, pr.country_code),
         NULLIF(btrim(COALESCE(pr.profession, '')), '')
    INTO v_viewer_origin, v_viewer_city, v_viewer_dest, v_viewer_profession
    FROM public.profiles pr
   WHERE pr.id = v_uid;

  SELECT COALESCE(array_agg(gm.group_id), '{}'::uuid[]) INTO v_seed_groups
    FROM public.group_members gm WHERE gm.user_id = p_seed;

  SELECT COALESCE(array_agg(gm.group_id), '{}'::uuid[]) INTO v_viewer_groups
    FROM public.group_members gm WHERE gm.user_id = v_uid;

  SELECT COALESCE(array_agg(uf.followed_id), '{}'::uuid[]) INTO v_seed_following
    FROM public.user_follows uf WHERE uf.follower_id = p_seed;

  SELECT COALESCE(array_agg(uf.followed_id), '{}'::uuid[]) INTO v_following
    FROM public.user_follows uf WHERE uf.follower_id = v_uid;

  WITH pool AS (
    SELECT pr.id, pr.full_name, pr.username, pr.avatar_url, pr.profession,
           pr.current_city, pr.country, pr.created_at,
           pr.origin_country_code, pr.current_city_id,
           COALESCE(pr.destination_country_code, pr.country_code) AS dest_code
      FROM public.profiles pr
     WHERE pr.id <> v_uid
       AND pr.id <> p_seed
       AND NOT COALESCE(pr.is_banned, false)
       AND COALESCE(pr.status, 'active') = 'active'
       AND (pr.deactivated_until IS NULL OR pr.deactivated_until < now())
       AND NOT (pr.id = ANY (v_following))
       AND NOT EXISTS (
         SELECT 1 FROM public.user_blocks b
          WHERE (b.blocker_id = v_uid AND b.blocked_id = pr.id)
             OR (b.blocker_id = pr.id AND b.blocked_id = v_uid)
       )
       AND (
         pr.avatar_url IS NOT NULL
         OR COALESCE(btrim(pr.bio), '') <> ''
         OR pr.origin_country_code IS NOT NULL
         OR pr.destination_country_code IS NOT NULL
         OR pr.current_city_id IS NOT NULL
         OR NULLIF(btrim(COALESCE(pr.profession, '')), '') IS NOT NULL
       )
     ORDER BY
       (CASE WHEN v_seed_origin IS NOT NULL AND pr.origin_country_code = v_seed_origin THEN 1 ELSE 0 END
        + CASE WHEN v_seed_city IS NOT NULL AND pr.current_city_id = v_seed_city THEN 1 ELSE 0 END
        + CASE WHEN v_viewer_origin IS NOT NULL AND pr.origin_country_code = v_viewer_origin THEN 1 ELSE 0 END
        + CASE WHEN v_viewer_city IS NOT NULL AND pr.current_city_id = v_viewer_city THEN 1 ELSE 0 END
        + CASE WHEN pr.avatar_url IS NOT NULL THEN 1 ELSE 0 END) DESC,
       pr.created_at DESC NULLS LAST,
       pr.id
     LIMIT v_pool
  ),
  features AS (
    SELECT p.*,
           COALESCE(p.origin_country_code = v_seed_origin, false) AS seed_same_origin,
           COALESCE(p.current_city_id = v_seed_city, false) AS seed_same_city,
           COALESCE(p.dest_code = v_seed_dest, false) AS seed_same_destination,
           (SELECT count(*)::integer FROM public.group_members gm
             WHERE gm.user_id = p.id AND gm.group_id = ANY (v_seed_groups)) AS seed_shared_groups,
           (p.id = ANY (v_seed_following)) AS seed_companion,
           (SELECT count(*)::integer FROM public.user_follows uf2
             WHERE uf2.followed_id = p.id AND uf2.follower_id = ANY (v_seed_following)) AS seed_mutual,
           (CASE
              WHEN v_seed_profession IS NOT NULL AND p.profession IS NOT NULL
               AND public.paths_normalize_text(p.profession)
                 = public.paths_normalize_text(v_seed_profession)
              THEN true ELSE false END) AS seed_same_profession,
           COALESCE(p.origin_country_code = v_viewer_origin, false) AS viewer_same_origin,
           COALESCE(p.current_city_id = v_viewer_city, false) AS viewer_same_city,
           COALESCE(p.dest_code = v_viewer_dest, false) AS viewer_same_destination,
           (SELECT count(*)::integer FROM public.group_members gm
             WHERE gm.user_id = p.id AND gm.group_id = ANY (v_viewer_groups)) AS viewer_shared_groups,
           (SELECT count(*)::integer FROM public.user_follows uf2
             WHERE uf2.followed_id = p.id AND uf2.follower_id = ANY (v_following)) AS viewer_mutual,
           (CASE
              WHEN v_viewer_profession IS NOT NULL AND p.profession IS NOT NULL
               AND public.paths_normalize_text(p.profession)
                 = public.paths_normalize_text(v_viewer_profession)
              THEN true ELSE false END) AS viewer_same_profession,
           -- Behavioural affinity: viewer has engaged with this country / city / industry.
           COALESCE((
             SELECT max(0.55 * a.long_score + 0.45 * a.short_score)
               FROM public.user_affinity_scores a
              WHERE a.user_id = v_uid
                AND (
                  (a.dimension = 'country' AND a.value IS NOT DISTINCT FROM p.origin_country_code)
                  OR (a.dimension = 'country' AND a.value IS NOT DISTINCT FROM p.dest_code)
                  OR (a.dimension = 'city' AND a.value IS NOT DISTINCT FROM p.current_city_id::text)
                  OR (a.dimension = 'industry' AND p.profession IS NOT NULL
                      AND a.value = public.paths_normalize_text(p.profession))
                )
           ), 0)::numeric AS viewer_affinity
      FROM pool p
  ),
  scored AS (
    SELECT f.*,
      (
        3.8 * (CASE WHEN f.seed_companion THEN 1 ELSE 0 END)
      + 3.2 * least(1.0, f.seed_mutual::numeric / 3.0)
      + 2.8 * least(1.0, f.seed_shared_groups::numeric / 3.0)
      + 2.4 * (CASE WHEN f.seed_same_city AND f.seed_same_origin THEN 1 ELSE 0 END)
      + 2.0 * (CASE WHEN f.seed_same_city THEN 1 ELSE 0 END)
      + 1.9 * (CASE WHEN f.seed_same_origin AND f.seed_same_destination THEN 1 ELSE 0 END)
      + 1.6 * (CASE WHEN f.seed_same_origin THEN 1 ELSE 0 END)
      + 1.6 * (CASE WHEN f.seed_same_destination THEN 1 ELSE 0 END)
      + 1.4 * (CASE WHEN f.seed_same_profession THEN 1 ELSE 0 END)
      ) AS seed_score,
      (
        2.6 * least(1.0, f.viewer_mutual::numeric / 3.0)
      + 2.4 * least(1.0, f.viewer_shared_groups::numeric / 3.0)
      + 2.2 * (CASE WHEN f.viewer_same_city AND f.viewer_same_origin THEN 1 ELSE 0 END)
      + 1.9 * (CASE WHEN f.viewer_same_city THEN 1 ELSE 0 END)
      + 1.7 * (CASE WHEN f.viewer_same_origin AND f.viewer_same_destination THEN 1 ELSE 0 END)
      + 1.5 * (CASE WHEN f.viewer_same_origin THEN 1 ELSE 0 END)
      + 1.5 * (CASE WHEN f.viewer_same_destination THEN 1 ELSE 0 END)
      + 1.3 * (CASE WHEN f.viewer_same_profession THEN 1 ELSE 0 END)
      + 1.1 * least(1.0, greatest(f.viewer_affinity, 0) / 3.0)
      ) AS viewer_score
      FROM features f
  ),
  seed_hits AS (
    SELECT s.*,
           'seed'::text AS match_tier,
           s.seed_score AS rank_score,
           CASE
             WHEN s.seed_companion THEN 'mutual_companions'
             WHEN s.seed_mutual >= 2 THEN 'mutual_companions'
             WHEN s.seed_shared_groups >= 1 THEN 'shared_community'
             WHEN s.seed_same_origin AND s.seed_same_city THEN 'diaspora_here'
             WHEN s.seed_same_destination THEN 'same_destination'
             WHEN s.seed_same_city THEN 'same_city'
             WHEN s.seed_same_origin THEN 'same_origin'
             WHEN s.seed_same_profession THEN 'topic'
             ELSE 'discovery'
           END AS reason
      FROM scored s
     WHERE s.seed_score > 0
     ORDER BY s.seed_score DESC, s.created_at DESC, s.id
     LIMIT v_limit
  ),
  seed_ids AS (
    SELECT id FROM seed_hits
  ),
  viewer_hits AS (
    SELECT s.*,
           'viewer'::text AS match_tier,
           s.viewer_score AS rank_score,
           CASE
             WHEN s.viewer_mutual >= 2 THEN 'mutual_companions'
             WHEN s.viewer_shared_groups >= 1 THEN 'shared_community'
             WHEN s.viewer_same_origin AND s.viewer_same_city THEN 'diaspora_here'
             WHEN s.viewer_same_destination THEN 'same_destination'
             WHEN s.viewer_same_city THEN 'same_city'
             WHEN s.viewer_same_origin THEN 'same_origin'
             WHEN s.viewer_same_profession THEN 'topic'
             WHEN s.viewer_affinity > 0.2 THEN 'social'
             ELSE 'discovery'
           END AS reason
      FROM scored s
     WHERE s.viewer_score > 0
       AND NOT EXISTS (SELECT 1 FROM seed_ids x WHERE x.id = s.id)
     ORDER BY s.viewer_score DESC, s.created_at DESC, s.id
     LIMIT greatest(0, v_limit - (SELECT count(*)::integer FROM seed_hits))
  ),
  combined AS (
    SELECT * FROM seed_hits
    UNION ALL
    SELECT * FROM viewer_hits
  )
  SELECT COALESCE(jsonb_agg(q.obj ORDER BY q.tier_ord, q.rank_score DESC, q.created_at DESC, q.id), '[]'::jsonb)
    INTO v_items
    FROM (
      SELECT jsonb_build_object(
               'id', c.id,
               'score', round(c.rank_score::numeric, 4),
               'reason', c.reason,
               'match', c.match_tier,
               'display', jsonb_build_object(
                 'fullName', c.full_name,
                 'username', c.username,
                 'avatarUrl', c.avatar_url,
                 'profession', c.profession,
                 'currentCity', c.current_city,
                 'country', c.country)
             ) AS obj,
             CASE c.match_tier WHEN 'seed' THEN 0 ELSE 1 END AS tier_ord,
             c.rank_score, c.created_at, c.id
        FROM combined c
    ) q;

  RETURN jsonb_build_object(
    'seed', p_seed,
    'items', COALESCE(v_items, '[]'::jsonb),
    'fill', CASE
              WHEN NOT EXISTS (SELECT 1 FROM jsonb_array_elements(COALESCE(v_items, '[]'::jsonb))) THEN 'none'
              WHEN EXISTS (
                SELECT 1 FROM jsonb_array_elements(COALESCE(v_items, '[]'::jsonb)) e
                 WHERE e->>'match' = 'viewer'
              ) AND EXISTS (
                SELECT 1 FROM jsonb_array_elements(COALESCE(v_items, '[]'::jsonb)) e
                 WHERE e->>'match' = 'seed'
              ) THEN 'mixed'
              WHEN EXISTS (
                SELECT 1 FROM jsonb_array_elements(COALESCE(v_items, '[]'::jsonb)) e
                 WHERE e->>'match' = 'viewer'
              ) THEN 'viewer'
              ELSE 'seed'
            END
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.rec_similar_to_seed(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rec_similar_to_seed(uuid, integer) TO authenticated;
