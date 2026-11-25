-- Similar profiles to a just-accompanied seed — for the post-accompany carousel.
-- Scores candidates against the SEED's places/profession/groups/companions (not the viewer),
-- then excludes people the viewer already accompanies. Called only via the Worker.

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
  v_pool integer := 240;
  v_seed_origin text;
  v_seed_city integer;
  v_seed_dest text;
  v_seed_profession text;
  v_seed_groups uuid[];
  v_seed_following uuid[];
  v_following uuid[];
  v_items jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  IF p_seed IS NULL OR p_seed = v_uid THEN
    RETURN jsonb_build_object('seed', p_seed, 'items', '[]'::jsonb);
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
    RETURN jsonb_build_object('seed', p_seed, 'items', '[]'::jsonb);
  END IF;

  SELECT COALESCE(array_agg(gm.group_id), '{}'::uuid[]) INTO v_seed_groups
    FROM public.group_members gm WHERE gm.user_id = p_seed;

  SELECT COALESCE(array_agg(uf.followed_id), '{}'::uuid[]) INTO v_seed_following
    FROM public.user_follows uf WHERE uf.follower_id = p_seed;

  SELECT COALESCE(array_agg(uf.followed_id), '{}'::uuid[]) INTO v_following
    FROM public.user_follows uf WHERE uf.follower_id = v_uid;

  WITH candidates AS (
    SELECT pr.id, pr.full_name, pr.username, pr.avatar_url, pr.profession,
           pr.current_city, pr.country, pr.created_at,
           COALESCE(pr.origin_country_code = v_seed_origin, false) AS same_origin,
           COALESCE(pr.current_city_id = v_seed_city, false) AS same_city,
           COALESCE(
             pr.destination_country_code = v_seed_dest
             OR pr.country_code = v_seed_dest,
             false
           ) AS same_destination,
           (SELECT count(*)::integer FROM public.group_members gm
             WHERE gm.user_id = pr.id AND gm.group_id = ANY (v_seed_groups)) AS shared_groups,
           (pr.id = ANY (v_seed_following)) AS seed_companion,
           (SELECT count(*)::integer FROM public.user_follows uf2
             WHERE uf2.followed_id = pr.id AND uf2.follower_id = ANY (v_seed_following)) AS mutual_with_seed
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
     ORDER BY pr.created_at DESC, pr.id
     LIMIT v_pool
  ),
  scored AS (
    SELECT c.*,
      (
        3.5 * (CASE WHEN c.seed_companion THEN 1 ELSE 0 END)
      + 3.0 * least(1.0, c.mutual_with_seed::numeric / 3.0)
      + 2.5 * least(1.0, c.shared_groups::numeric / 3.0)
      + 2.0 * (CASE WHEN c.same_city THEN 1 ELSE 0 END)
      + 1.8 * (CASE WHEN c.same_origin AND c.same_destination THEN 1 ELSE 0 END)
      + 1.5 * (CASE WHEN c.same_origin THEN 1 ELSE 0 END)
      + 1.5 * (CASE WHEN c.same_destination THEN 1 ELSE 0 END)
      + 1.2 * (CASE
                 WHEN v_seed_profession IS NOT NULL AND c.profession IS NOT NULL
                  AND public.paths_normalize_text(c.profession)
                    = public.paths_normalize_text(v_seed_profession)
                 THEN 1 ELSE 0 END)
      ) AS score
      FROM candidates c
  )
  SELECT COALESCE(jsonb_agg(q.obj ORDER BY q.score DESC, q.created_at DESC, q.id), '[]'::jsonb)
    INTO v_items
    FROM (
      SELECT jsonb_build_object(
               'id', r.id,
               'score', round(r.score::numeric, 4),
               'reason', CASE
                 WHEN r.seed_companion THEN 'mutual_companions'
                 WHEN r.mutual_with_seed >= 2 THEN 'mutual_companions'
                 WHEN r.shared_groups >= 1 THEN 'shared_community'
                 WHEN r.same_origin AND r.same_city THEN 'diaspora_here'
                 WHEN r.same_destination THEN 'same_destination'
                 WHEN r.same_city THEN 'same_city'
                 WHEN r.same_origin THEN 'same_origin'
                 ELSE 'discovery'
               END,
               'display', jsonb_build_object(
                 'fullName', r.full_name,
                 'username', r.username,
                 'avatarUrl', r.avatar_url,
                 'profession', r.profession,
                 'currentCity', r.current_city,
                 'country', r.country)
             ) AS obj,
             r.score, r.created_at, r.id
        FROM scored r
       WHERE r.score > 0
       ORDER BY r.score DESC, r.created_at DESC, r.id
       LIMIT v_limit
    ) q;

  RETURN jsonb_build_object('seed', p_seed, 'items', COALESCE(v_items, '[]'::jsonb));
END;
$function$;

REVOKE ALL ON FUNCTION public.rec_similar_to_seed(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rec_similar_to_seed(uuid, integer) TO authenticated;
