-- Social proof on people suggestion tiles: up to 3 companion avatars + count
-- keyed by the reason (mutual / city / group / origin / destination / interests).

CREATE OR REPLACE FUNCTION public.rec_people_proof(
  p_viewer uuid,
  p_candidate uuid,
  p_reason text,
  p_following uuid[],
  p_mutual_count integer,
  p_shared_groups integer,
  p_origin text,
  p_city integer,
  p_dest text
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_avatars jsonb := '[]'::jsonb;
  v_count integer := 0;
BEGIN
  IF p_viewer IS NULL OR p_candidate IS NULL THEN
    RETURN jsonb_build_object('count', 0, 'avatars', '[]'::jsonb);
  END IF;

  IF p_reason = 'mutual_companions' OR (COALESCE(p_mutual_count, 0) >= 1 AND p_reason IS NULL) THEN
    v_count := GREATEST(COALESCE(p_mutual_count, 0), 0);
    SELECT COALESCE(jsonb_agg(sub.url), '[]'::jsonb) INTO v_avatars
      FROM (
        SELECT NULLIF(btrim(p2.avatar_url), '') AS url
          FROM public.user_follows uf
          JOIN public.profiles p2 ON p2.id = uf.follower_id
         WHERE uf.followed_id = p_candidate
           AND uf.follower_id = ANY (p_following)
           AND NULLIF(btrim(p2.avatar_url), '') IS NOT NULL
         ORDER BY p2.full_name NULLS LAST, p2.id
         LIMIT 3
      ) sub
     WHERE sub.url IS NOT NULL;
    IF v_count < 1 THEN
      v_count := jsonb_array_length(v_avatars);
    END IF;

  ELSIF p_reason = 'shared_community' THEN
    v_count := GREATEST(COALESCE(p_shared_groups, 0), 0);
    SELECT COALESCE(jsonb_agg(sub.url), '[]'::jsonb) INTO v_avatars
      FROM (
        SELECT NULLIF(btrim(p2.avatar_url), '') AS url
          FROM public.user_follows uf
          JOIN public.profiles p2 ON p2.id = uf.followed_id
         WHERE uf.follower_id = p_viewer
           AND p2.id <> p_candidate
           AND NULLIF(btrim(p2.avatar_url), '') IS NOT NULL
           AND EXISTS (
             SELECT 1 FROM public.group_members gm1
             JOIN public.group_members gm2 ON gm2.group_id = gm1.group_id
              WHERE gm1.user_id = p_viewer
                AND gm2.user_id = p_candidate
                AND EXISTS (
                  SELECT 1 FROM public.group_members gm3
                   WHERE gm3.group_id = gm1.group_id AND gm3.user_id = p2.id
                )
           )
         ORDER BY p2.full_name NULLS LAST, p2.id
         LIMIT 3
      ) sub
     WHERE sub.url IS NOT NULL;
    IF v_count < 1 THEN
      SELECT count(*)::integer INTO v_count
        FROM public.user_follows uf
        JOIN public.profiles p2 ON p2.id = uf.followed_id
       WHERE uf.follower_id = p_viewer
         AND p2.id <> p_candidate
         AND EXISTS (
           SELECT 1 FROM public.group_members gm1
           JOIN public.group_members gm2 ON gm2.group_id = gm1.group_id
            WHERE gm1.user_id = p_viewer AND gm2.user_id = p_candidate
              AND EXISTS (
                SELECT 1 FROM public.group_members gm3
                 WHERE gm3.group_id = gm1.group_id AND gm3.user_id = p2.id
              )
         );
    END IF;

  ELSIF p_reason IN ('same_city', 'diaspora_here') AND p_city IS NOT NULL THEN
    SELECT count(*)::integer INTO v_count
      FROM public.user_follows uf
      JOIN public.profiles p2 ON p2.id = uf.followed_id
     WHERE uf.follower_id = p_viewer
       AND p2.id <> p_candidate
       AND p2.current_city_id = p_city;
    SELECT COALESCE(jsonb_agg(sub.url), '[]'::jsonb) INTO v_avatars
      FROM (
        SELECT NULLIF(btrim(p2.avatar_url), '') AS url
          FROM public.user_follows uf
          JOIN public.profiles p2 ON p2.id = uf.followed_id
         WHERE uf.follower_id = p_viewer
           AND p2.id <> p_candidate
           AND p2.current_city_id = p_city
           AND NULLIF(btrim(p2.avatar_url), '') IS NOT NULL
         ORDER BY p2.full_name NULLS LAST, p2.id
         LIMIT 3
      ) sub
     WHERE sub.url IS NOT NULL;

  ELSIF p_reason IN ('same_origin', 'diaspora_there') AND p_origin IS NOT NULL THEN
    SELECT count(*)::integer INTO v_count
      FROM public.user_follows uf
      JOIN public.profiles p2 ON p2.id = uf.followed_id
     WHERE uf.follower_id = p_viewer
       AND p2.id <> p_candidate
       AND p2.origin_country_code = p_origin;
    SELECT COALESCE(jsonb_agg(sub.url), '[]'::jsonb) INTO v_avatars
      FROM (
        SELECT NULLIF(btrim(p2.avatar_url), '') AS url
          FROM public.user_follows uf
          JOIN public.profiles p2 ON p2.id = uf.followed_id
         WHERE uf.follower_id = p_viewer
           AND p2.id <> p_candidate
           AND p2.origin_country_code = p_origin
           AND NULLIF(btrim(p2.avatar_url), '') IS NOT NULL
         ORDER BY p2.full_name NULLS LAST, p2.id
         LIMIT 3
      ) sub
     WHERE sub.url IS NOT NULL;

  ELSIF p_reason IN ('same_destination', 'in_destination') AND p_dest IS NOT NULL THEN
    SELECT count(*)::integer INTO v_count
      FROM public.user_follows uf
      JOIN public.profiles p2 ON p2.id = uf.followed_id
     WHERE uf.follower_id = p_viewer
       AND p2.id <> p_candidate
       AND (
         p2.destination_country_code = p_dest
         OR p2.country_code = p_dest
       );
    SELECT COALESCE(jsonb_agg(sub.url), '[]'::jsonb) INTO v_avatars
      FROM (
        SELECT NULLIF(btrim(p2.avatar_url), '') AS url
          FROM public.user_follows uf
          JOIN public.profiles p2 ON p2.id = uf.followed_id
         WHERE uf.follower_id = p_viewer
           AND p2.id <> p_candidate
           AND (
             p2.destination_country_code = p_dest
             OR p2.country_code = p_dest
           )
           AND NULLIF(btrim(p2.avatar_url), '') IS NOT NULL
         ORDER BY p2.full_name NULLS LAST, p2.id
         LIMIT 3
      ) sub
     WHERE sub.url IS NOT NULL;

  ELSIF p_reason IN ('topic', 'country_and_topic') AND COALESCE(p_mutual_count, 0) >= 1 THEN
    -- Interests share the mutual-companion face when we have one; count stays honest.
    RETURN public.rec_people_proof(
      p_viewer, p_candidate, 'mutual_companions', p_following,
      p_mutual_count, p_shared_groups, p_origin, p_city, p_dest);

  ELSIF COALESCE(p_mutual_count, 0) >= 1 THEN
    RETURN public.rec_people_proof(
      p_viewer, p_candidate, 'mutual_companions', p_following,
      p_mutual_count, p_shared_groups, p_origin, p_city, p_dest);
  END IF;

  RETURN jsonb_build_object(
    'count', GREATEST(COALESCE(v_count, 0), 0),
    'avatars', COALESCE(v_avatars, '[]'::jsonb)
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.rec_people_proof(uuid, uuid, text, uuid[], integer, integer, text, integer, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rec_people_proof(uuid, uuid, text, uuid[], integer, integer, text, integer, text)
  TO service_role;

-- Wire proof into the people surface display payload.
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
      + 0.25 AS score
      FROM candidates c
     WHERE NOT public.rec_blocked(p, v_uid, c.id, c.id, c.country_id, c.topics)
       AND c.id <> ALL (v_fatigued)
  ),
  picked AS (
    SELECT r.*,
      CASE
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
      END AS reason_code
      FROM scored r
     WHERE r.score > 0
     ORDER BY r.score DESC, r.created_at DESC, r.id
     OFFSET v_offset LIMIT v_limit
  )
  SELECT COALESCE(jsonb_agg(q.obj ORDER BY q.score DESC, q.created_at DESC, q.id), '[]'::jsonb)
    INTO v_items
    FROM (
      SELECT jsonb_build_object(
               'id', r.id, 'score', round(r.score::numeric, 4),
               'reason', r.reason_code,
               'display', jsonb_build_object(
                 'fullName', r.full_name, 'username', r.username,
                 'avatarUrl', r.avatar_url, 'profession', r.profession,
                 'currentCity', r.current_city, 'country', r.country,
                 'proofCount', COALESCE((proof.payload->>'count')::integer, 0),
                 'proofAvatars', COALESCE(proof.payload->'avatars', '[]'::jsonb))
             ) AS obj, r.score, r.created_at, r.id
        FROM picked r
        CROSS JOIN LATERAL (
          SELECT public.rec_people_proof(
            v_uid, r.id, r.reason_code, v_following,
            r.mutual_companions::integer, r.shared_groups::integer,
            v_origin, v_city, v_dest
          ) AS payload
        ) proof
    ) q;

  RETURN jsonb_build_object('surface', 'people',
                            'personalized', v_personalized, 'items', COALESCE(v_items, '[]'::jsonb));
END;
$function$;

REVOKE ALL ON FUNCTION public.rec_surface_people(integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rec_surface_people(integer, integer) TO service_role;
