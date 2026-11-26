-- People recommendations share the same engine as communities (2026-09 surfaces).
-- The candidate pool was "newest 300 profiles". Empty signup shells now fill that cut
-- (0 avatars / origins in the tip of created_at), so every score stayed 0 and the
-- surface returned []. Prefer profiles that have something to recommend, and keep a
-- small discovery floor so a named active profile is never wiped by score > 0.

CREATE OR REPLACE FUNCTION public.rec_surface_people(p_limit integer DEFAULT 12, p_offset integer DEFAULT 0)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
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
  v_following uuid[];
  v_fatigued uuid[];
  v_origin text; v_city integer; v_dest text;
  v_w_origin numeric; v_w_city numeric; v_w_diaspora numeric; v_w_destination numeric;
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
  v_origin := p->>'viewerOriginCode';
  v_city := (p->>'viewerCityId')::integer;
  v_dest := p->>'viewerDestinationCode';
  v_w_origin := public.paths_knob(w, 'w_same_origin', 1.5, 0, 20);
  v_w_city := public.paths_knob(w, 'w_same_city', 2.0, 0, 20);
  v_w_diaspora := public.paths_knob(w, 'w_diaspora', 2.0, 0, 20);
  v_w_destination := public.paths_knob(w, 'w_shared_destination', 2.5, 0, 20);
  v_peers := public.rec_peer_user_ids(v_uid);
  SELECT COALESCE(array_agg(uf.followed_id), '{}'::uuid[]) INTO v_following
    FROM public.user_follows uf WHERE uf.follower_id = v_uid;

  SELECT COALESCE(array_agg(x.entity_id), '{}'::uuid[]) INTO v_fatigued
    FROM public.recommendation_exposures x
   WHERE x.user_id = v_uid AND x.entity_kind = 'profile' AND x.engagements = 0
     AND x.impressions >= v_fatigue
     AND x.last_seen_at > now() - make_interval(hours => v_cooldown);

  WITH candidates AS (
    SELECT pr.id, pr.full_name, pr.username, pr.avatar_url, pr.bio, pr.profession,
           pr.current_city, pr.country, pr.origin_country, pr.created_at,
           pr.spoken_languages, pr.interests,
           t.topics AS topics,
           COALESCE(pc.country_id, t.country_id) AS country_id,
           COALESCE(pr.origin_country_code = v_origin, false) AS same_origin,
           COALESCE(pr.current_city_id = v_city, false) AS same_city,
           COALESCE(pr.country_code = v_dest, false) AS in_destination,
           COALESCE(pr.destination_country_code = v_dest, false) AS same_destination,
           (SELECT count(*) FROM public.group_members gm
             WHERE gm.user_id = pr.id
               AND gm.group_id IN (SELECT group_id FROM public.group_members
                                    WHERE user_id = v_uid)) AS shared_groups,
           (pr.id = ANY (v_peers)) AS is_peer,
           (SELECT count(*) FROM public.user_follows uf2
             WHERE uf2.followed_id = pr.id AND uf2.follower_id = ANY (v_following)) AS mutual_companions
      FROM public.profiles pr
      LEFT JOIN public.path_content_tags t ON t.kind = 'profile' AND t.target_id = pr.id
      LEFT JOIN public.path_country_codes pc ON pc.iso2 = pr.country_code
     WHERE pr.id <> v_uid
       AND NOT COALESCE(pr.is_banned, false)
       AND COALESCE(pr.status, 'active') = 'active'
       AND (pr.deactivated_until IS NULL OR pr.deactivated_until < now())
       AND NOT (pr.id = ANY (v_following))
       AND (
         pr.avatar_url IS NOT NULL
         OR COALESCE(btrim(pr.bio), '') <> ''
         OR pr.origin_country_code IS NOT NULL
         OR pr.destination_country_code IS NOT NULL
         OR pr.current_city_id IS NOT NULL
         OR NULLIF(btrim(COALESCE(pr.profession, '')), '') IS NOT NULL
         OR t.target_id IS NOT NULL
       )
     ORDER BY
       (CASE WHEN v_origin IS NOT NULL AND pr.origin_country_code = v_origin THEN 1 ELSE 0 END) DESC,
       (CASE WHEN v_city IS NOT NULL AND pr.current_city_id = v_city THEN 1 ELSE 0 END) DESC,
       (CASE WHEN pr.avatar_url IS NOT NULL THEN 1 ELSE 0 END) DESC,
       (CASE WHEN t.target_id IS NOT NULL THEN 1 ELSE 0 END) DESC,
       pr.created_at DESC NULLS LAST,
       pr.id
     LIMIT v_pool
  ),
  scored AS (
    SELECT c.*,
      (CASE WHEN v_personalized THEN
          public.paths_knob(w, 'w_mutual_community', 3.0, 0, 20)
          * least(1.0, c.shared_groups::numeric / 3.0)
        + public.paths_knob(w, 'w_mutual_companion', 3.5, 0, 20)
          * least(1.0, c.mutual_companions::numeric / 3.0)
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
        + v_w_origin * (CASE WHEN c.same_origin THEN 1 ELSE 0 END)
        + v_w_city * (CASE WHEN c.same_city THEN 1 ELSE 0 END)
        + v_w_diaspora * (CASE WHEN c.same_origin AND (c.same_city OR c.in_destination) THEN 1 ELSE 0 END)
        + v_w_destination * (CASE WHEN c.same_destination THEN 1 ELSE 0 END)
        ELSE 0 END)
      + public.paths_knob(w, 'w_activity', 1.0, 0, 20)
        * ((CASE WHEN c.avatar_url IS NOT NULL THEN 0.5 ELSE 0 END)
         + (CASE WHEN COALESCE(btrim(c.bio), '') <> '' THEN 0.5 ELSE 0 END))
      -- Discovery floor: a named profile that entered the usable pool is never score-0.
      + 0.25 AS score
      FROM candidates c
     WHERE NOT public.rec_blocked(p, v_uid, c.id, c.id, c.country_id, c.topics)
       AND c.id <> ALL (v_fatigued)
  )
  SELECT COALESCE(jsonb_agg(q.obj ORDER BY q.score DESC, q.created_at DESC, q.id), '[]'::jsonb)
    INTO v_items
    FROM (
      SELECT jsonb_build_object(
               'id', r.id, 'score', round(r.score::numeric, 4),
               'reason', CASE
                 WHEN v_personalized AND r.mutual_companions >= 2 THEN 'mutual_companions'
                 WHEN v_personalized AND r.is_peer THEN 'shared_community'
                 WHEN v_personalized AND r.same_origin AND r.same_city THEN 'diaspora_here'
                 WHEN v_personalized AND r.same_origin AND r.in_destination THEN 'diaspora_there'
                 WHEN v_personalized AND r.same_destination THEN 'same_destination'
                 WHEN v_personalized AND r.same_city THEN 'same_city'
                 WHEN v_personalized AND r.in_destination THEN 'in_destination'
                 WHEN v_personalized AND r.same_origin THEN 'same_origin'
                 ELSE public.rec_reason(p, 'profile', r.topics, r.country_id,
                                        NULL, NULL, false, NOT v_personalized)
               END,
               'display', jsonb_build_object(
                 'fullName', r.full_name, 'username', r.username,
                 'avatarUrl', r.avatar_url, 'profession', r.profession,
                 'currentCity', r.current_city, 'country', r.country)
             ) AS obj, r.score, r.created_at, r.id
        FROM scored r
       WHERE r.score > 0
       ORDER BY r.score DESC, r.created_at DESC, r.id
       OFFSET v_offset LIMIT v_limit
    ) q;

  RETURN jsonb_build_object('surface', 'people',
                            'personalized', v_personalized, 'items', COALESCE(v_items, '[]'::jsonb));
END;
$function$;

-- Keep the Worker/rec_recommend path: members do not call this directly.
REVOKE ALL ON FUNCTION public.rec_surface_people(integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rec_surface_people(integer, integer) TO service_role;

-- Same empty-shell pool broke post-accompany similarity.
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
       AND (
         pr.avatar_url IS NOT NULL
         OR COALESCE(btrim(pr.bio), '') <> ''
         OR pr.origin_country_code IS NOT NULL
         OR pr.destination_country_code IS NOT NULL
         OR pr.current_city_id IS NOT NULL
         OR NULLIF(btrim(COALESCE(pr.profession, '')), '') IS NOT NULL
       )
     ORDER BY
       (CASE WHEN v_seed_origin IS NOT NULL AND pr.origin_country_code = v_seed_origin THEN 1 ELSE 0 END) DESC,
       (CASE WHEN v_seed_city IS NOT NULL AND pr.current_city_id = v_seed_city THEN 1 ELSE 0 END) DESC,
       (CASE WHEN pr.avatar_url IS NOT NULL THEN 1 ELSE 0 END) DESC,
       pr.created_at DESC NULLS LAST,
       pr.id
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
      + 0.25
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
