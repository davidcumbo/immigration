-- Specialists leave the people rail (they have their own strip with Agendar).
-- Specialist tiles show booking social proof: nearby bookers first, then platform-wide.

set local lock_timeout = '5s';

-- Avatar URLs + count only. Never names, ids, emails, or booking times.
CREATE OR REPLACE FUNCTION public.specialist_booking_proof(
  p_viewer uuid,
  p_business uuid
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_city integer;
  v_origin text;
  v_dest text;
  v_count integer := 0;
  v_avatars jsonb := '[]'::jsonb;
BEGIN
  IF p_viewer IS NULL OR p_business IS NULL THEN
    RETURN jsonb_build_object('count', 0, 'avatars', '[]'::jsonb);
  END IF;

  SELECT pr.current_city_id, pr.origin_country_code, pr.destination_country_code
    INTO v_city, v_origin, v_dest
    FROM public.profiles pr
   WHERE pr.id = p_viewer;

  SELECT count(DISTINCT b.user_id)::integer INTO v_count
    FROM public.bookings b
    JOIN public.profiles p2 ON p2.id = b.user_id
   WHERE b.business_id = p_business
     AND b.status IN ('approved', 'completed')
     AND b.user_id IS DISTINCT FROM p_viewer
     AND NOT COALESCE(p2.is_banned, false)
     AND COALESCE(p2.status, 'active') = 'active'
     AND (p2.deactivated_until IS NULL OR p2.deactivated_until < now())
     AND NOT public.users_are_blocked(p_viewer, b.user_id);

  SELECT COALESCE(jsonb_agg(sub.url), '[]'::jsonb) INTO v_avatars
    FROM (
      SELECT NULLIF(btrim(p2.avatar_url), '') AS url
        FROM public.bookings b
        JOIN public.profiles p2 ON p2.id = b.user_id
       WHERE b.business_id = p_business
         AND b.status IN ('approved', 'completed')
         AND b.user_id IS DISTINCT FROM p_viewer
         AND NOT COALESCE(p2.is_banned, false)
         AND COALESCE(p2.status, 'active') = 'active'
         AND (p2.deactivated_until IS NULL OR p2.deactivated_until < now())
         AND NOT public.users_are_blocked(p_viewer, b.user_id)
         AND NULLIF(btrim(p2.avatar_url), '') IS NOT NULL
       GROUP BY p2.id, p2.avatar_url, p2.current_city_id, p2.origin_country_code,
                p2.destination_country_code, p2.country_code
       ORDER BY
         (CASE WHEN v_city IS NOT NULL AND p2.current_city_id = v_city THEN 0 ELSE 1 END),
         (CASE WHEN v_origin IS NOT NULL AND p2.origin_country_code = v_origin THEN 0 ELSE 1 END),
         (CASE WHEN v_dest IS NOT NULL AND (
                 p2.destination_country_code = v_dest OR p2.country_code = v_dest
               ) THEN 0 ELSE 1 END),
         max(b.created_at) DESC,
         p2.id
       LIMIT 3
    ) sub
   WHERE sub.url IS NOT NULL;

  RETURN jsonb_build_object(
    'count', GREATEST(COALESCE(v_count, 0), 0),
    'avatars', COALESCE(v_avatars, '[]'::jsonb)
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.specialist_booking_proof(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.specialist_booking_proof(uuid, uuid) TO service_role;

COMMENT ON FUNCTION public.specialist_booking_proof(uuid, uuid) IS
  'Booking social proof for a specialist tile: distinct approved/completed bookers (count) and up to 3 avatar URLs, nearby to the viewer first then platform-wide.';

-- People rail: active specialist page owners belong on the specialists strip only.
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
  v_w_visits numeric;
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
  v_w_visits := public.paths_knob(w, 'w_visits', 5.0, 0, 20);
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
             WHERE uf2.followed_id = pr.id AND uf2.follower_id = ANY (v_following)) AS mutual_companions,
           (SELECT count(*)::integer
              FROM public.profile_visits pv
             WHERE pv.user_id = pr.id) AS visit_count,
           (
             (SELECT count(*)::integer
                FROM public.posts po
               WHERE po.author_id = pr.id
                 AND po.status = 'rejected') < 5
             AND NOT EXISTS (
               SELECT 1
                 FROM public.business_profiles b
                 JOIN LATERAL (
                   SELECT avg(r.rating)::numeric AS avg_rating,
                          count(*)::integer AS n
                     FROM public.reviews r
                    WHERE r.business_id = b.id
                 ) rv ON true
                WHERE b.owner_id = pr.id
                  AND COALESCE(b.status, 'active') = 'active'
                  AND rv.n >= 3
                  AND rv.avg_rating < 3.5
             )
           ) AS visits_clean
      FROM public.profiles pr
      LEFT JOIN public.path_content_tags t ON t.kind = 'profile' AND t.target_id = pr.id
      LEFT JOIN public.path_country_codes pc ON pc.iso2 = pr.country_code
     WHERE pr.id <> v_uid
       AND NOT COALESCE(pr.is_banned, false)
       AND COALESCE(pr.status, 'active') = 'active'
       AND (pr.deactivated_until IS NULL OR pr.deactivated_until < now())
       AND NOT (pr.id = ANY (v_following))
       -- Active specialist pages live on the specialists strip (Agendar), not people (Acompanhar).
       AND NOT EXISTS (
         SELECT 1 FROM public.business_profiles bp
          WHERE bp.owner_id = pr.id
            AND COALESCE(bp.status, 'active') = 'active'
            AND (bp.deactivated_until IS NULL OR bp.deactivated_until < now())
       )
       AND (
         pr.avatar_url IS NOT NULL
         OR COALESCE(btrim(pr.bio), '') <> ''
         OR pr.origin_country_code IS NOT NULL
         OR pr.destination_country_code IS NOT NULL
         OR pr.current_city_id IS NOT NULL
         OR NULLIF(btrim(COALESCE(pr.profession, '')), '') IS NOT NULL
         OR t.target_id IS NOT NULL
         OR EXISTS (SELECT 1 FROM public.profile_visits pv0 WHERE pv0.user_id = pr.id)
       )
     ORDER BY
       (SELECT count(*)::integer FROM public.profile_visits pv1 WHERE pv1.user_id = pr.id) DESC,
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
      + CASE
          WHEN c.visits_clean AND c.visit_count > 0 THEN
            v_w_visits * least(1.0, ln(1.0 + c.visit_count::numeric) / ln(41.0))
          ELSE 0
        END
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
        WHEN r.visits_clean AND r.visit_count >= 8 THEN 'popular'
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

COMMENT ON FUNCTION public.rec_surface_people(integer, integer) IS
  'People suggestions: affinity + Visitas virality; active specialist page owners are excluded (specialists strip).';

-- Specialists strip: same ranking, plus booking proof on each tile.
CREATE OR REPLACE FUNCTION public.rec_surface_specialists(p_limit integer DEFAULT 12, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  s public.recommendation_settings;
  p jsonb; w jsonb; lim jsonb;
  v_limit integer := greatest(1, least(COALESCE(p_limit, 12), 50));
  v_offset integer := greatest(0, least(COALESCE(p_offset, 0), 500));
  v_pool integer; v_fatigue integer; v_cooldown integer; v_per_country integer;
  v_personalized boolean;
  v_items jsonb;
  v_fatigued uuid[];
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501'; END IF;
  SELECT * INTO s FROM public.recommendation_settings WHERE id;
  p := public.rec_viewer_profile(v_uid);
  w := COALESCE(s.weights->'specialists', '{}'::jsonb);
  lim := COALESCE(s.limits, '{}'::jsonb);
  v_pool := greatest(20, least(COALESCE((lim->>'candidate_pool')::integer, 300), 1000));
  v_fatigue := COALESCE((lim->>'max_impressions_before_fatigue')::integer, 4);
  v_cooldown := COALESCE((lim->>'fatigue_cooldown_hours')::integer, 72);
  v_per_country := greatest(1, COALESCE((lim->>'max_per_country')::integer, 6));
  v_personalized := COALESCE((p->>'personalized')::boolean, false)
                    AND COALESCE((s.surfaces->>'specialists')::boolean, true);

  SELECT COALESCE(array_agg(x.entity_id), '{}'::uuid[]) INTO v_fatigued
    FROM public.recommendation_exposures x
   WHERE x.user_id = v_uid AND x.entity_kind = 'specialist' AND x.engagements = 0
     AND x.impressions >= v_fatigue
     AND x.last_seen_at > now() - make_interval(hours => v_cooldown);

  WITH candidates AS (
    SELECT b.id, b.business_name, b.name, b.logo_url, b.category, b.is_verified,
           b.public_id, b.country_id, b.owner_id, b.bio, b.created_at,
           t.topics AS topics, t.language AS lang,
           COALESCE(rv.avg_rating, 0) AS avg_rating, COALESCE(rv.n, 0) AS review_count
      FROM public.business_profiles b
      LEFT JOIN public.path_content_tags t ON t.kind = 'specialist' AND t.target_id = b.id
      LEFT JOIN LATERAL (
        SELECT avg(r.rating)::numeric AS avg_rating, count(*) AS n
          FROM public.reviews r WHERE r.business_id = b.id
      ) rv ON true
     WHERE b.status = 'active'
       AND (b.deactivated_until IS NULL OR b.deactivated_until < now())
       AND b.owner_id IS NOT NULL
     ORDER BY b.created_at DESC
     LIMIT v_pool
  ),
  scored AS (
    SELECT c.*,
      (CASE WHEN v_personalized THEN
          public.paths_knob(w, 'w_interest', 3.0, 0, 20) * public.rec_topic_match(p, c.topics)
        + public.paths_knob(w, 'w_country', 4.0, 0, 20)
          * COALESCE((p->'country'->>c.country_id::text)::numeric, 0)
        + public.paths_knob(w, 'w_language', 1.5, 0, 20)
          * public.rec_dim_match(p, 'language', c.lang)
        ELSE 0 END)
      + public.paths_knob(w, 'w_verified', 2.0, 0, 20) * (CASE WHEN c.is_verified THEN 1 ELSE 0 END)
      + public.paths_knob(w, 'w_completeness', 1.0, 0, 20)
        * ((CASE WHEN COALESCE(btrim(c.bio), '') <> '' THEN 0.34 ELSE 0 END)
         + (CASE WHEN c.logo_url IS NOT NULL THEN 0.33 ELSE 0 END)
         + (CASE WHEN c.category IS NOT NULL THEN 0.33 ELSE 0 END))
      + public.paths_knob(w, 'w_rating', 1.5, 0, 20)
        * (COALESCE(c.avg_rating, 0) / 5.0)
        * (c.review_count::numeric / (c.review_count + 3))
      + public.paths_knob(w, 'w_freshness', 0.5, 0, 20)
        * public.rec_freshness(c.created_at, 720) AS score
      FROM candidates c
     WHERE NOT public.rec_blocked(p, v_uid, c.id, c.owner_id, c.country_id, c.topics)
       AND c.id <> ALL (v_fatigued)
  ),
  ranked AS (
    SELECT sc.*, row_number() OVER (
             PARTITION BY COALESCE(sc.country_id, '00000000-0000-0000-0000-000000000000'::uuid)
             ORDER BY sc.score DESC, sc.created_at DESC) AS country_rank
      FROM scored sc
  )
  SELECT COALESCE(jsonb_agg(q.obj ORDER BY q.diverse DESC, q.score DESC, q.created_at DESC),
                  '[]'::jsonb)
    INTO v_items
    FROM (
      SELECT jsonb_build_object(
               'id', r.id, 'score', round(r.score::numeric, 4),
               'reason', public.rec_reason(p, 'specialist', r.topics, r.country_id,
                                           r.owner_id, r.id, false, NOT v_personalized),
               'display', jsonb_build_object(
                 'name', COALESCE(r.business_name, r.name), 'logoUrl', r.logo_url,
                 'category', r.category, 'isVerified', r.is_verified,
                 'publicId', r.public_id, 'countryId', r.country_id,
                 'ownerId', r.owner_id,
                 'proofCount', COALESCE((proof.payload->>'count')::integer, 0),
                 'proofAvatars', COALESCE(proof.payload->'avatars', '[]'::jsonb))
             ) AS obj,
             (r.country_rank <= v_per_country) AS diverse,
             r.score, r.created_at
        FROM ranked r
        CROSS JOIN LATERAL (
          SELECT public.specialist_booking_proof(v_uid, r.id) AS payload
        ) proof
       ORDER BY diverse DESC, r.score DESC, r.created_at DESC
       OFFSET v_offset LIMIT v_limit
    ) q;

  RETURN jsonb_build_object('surface', 'specialists',
                            'personalized', v_personalized, 'items', v_items);
END;
$$;

REVOKE ALL ON FUNCTION public.rec_surface_specialists(integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rec_surface_specialists(integer, integer) TO authenticated, service_role;

COMMENT ON FUNCTION public.rec_surface_specialists(integer, integer) IS
  'Specialist suggestions with booking social proof (nearby bookers first, platform-wide count).';

NOTIFY pgrst, 'reload schema';
