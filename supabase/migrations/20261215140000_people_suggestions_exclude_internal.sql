-- People suggestions must never show platform-internal / capacity / verify fixtures.
-- creator-explorer-verify*@himmih.internal (and load-ramp@himmih.internal) were entering
-- rec_surface_people via path_content_tags alone and rendering as raw email usernames.

CREATE OR REPLACE FUNCTION public.rec_profile_is_platform_internal(
  p_email text,
  p_username text,
  p_full_name text
)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
AS $fn$
  SELECT
    coalesce(lower(btrim(p_email)), '') LIKE '%@himmih.internal'
    OR coalesce(lower(btrim(p_username)), '') LIKE '%@himmih.internal'
    OR coalesce(lower(btrim(p_full_name)), '') LIKE '%@himmih.internal'
    OR coalesce(lower(btrim(p_email)), '') LIKE 'creator-explorer-verify%'
    OR coalesce(lower(btrim(p_username)), '') LIKE 'creator-explorer-verify%'
    OR coalesce(lower(btrim(p_full_name)), '') LIKE 'creator-explorer-verify%';
$fn$;

REVOKE ALL ON FUNCTION public.rec_profile_is_platform_internal(text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rec_profile_is_platform_internal(text, text, text) TO service_role;

COMMENT ON FUNCTION public.rec_profile_is_platform_internal(text, text, text) IS
  'True for capacity/soak/verify fixture profiles (@himmih.internal / creator-explorer-verify*).';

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
       -- Capacity / soak / verify fixtures must never appear on Sugestões para ti.
       AND NOT public.rec_profile_is_platform_internal(pr.email, pr.username, pr.full_name)
       AND (
         (
           NULLIF(btrim(COALESCE(pr.full_name, '')), '') IS NOT NULL
           AND position('@' in pr.full_name) = 0
         )
         OR (
           NULLIF(btrim(COALESCE(pr.username, '')), '') IS NOT NULL
           AND position('@' in pr.username) = 0
         )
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
  'People suggestions: affinity + Visitas virality; excludes specialists and platform-internal fixtures.';

NOTIFY pgrst, 'reload schema';
