-- =====================================================================================
-- rec_profile_signals — the profile's places and interests as recommendation signals
-- (step 4 of the geography work; reads the columns of 20261009240000 and 20261009245000)
--
-- OWNER (2026-10-09): the profile's fields should serve as "sistema secundários de recomendação
-- de grupos e usuarios, mesmo conteúdos, além do sistema já existem atualmente"; "Ponha também
-- país de Destino"; gender is never used; and "NADA PODE PESAR NA PLATAFORMA".
--
-- 1. The cold-start map learns the travel-only interest list. Each new key maps onto the intent
--    the content graph already has for it (find_accommodation, prepare_documents,
--    understand_visa, integrate_locally); Tourism gains the 'travel' topic; Business carries what
--    Investment and Entrepreneurship carried. The retired keys stay in the map, harmless, for a
--    page still open from before.
-- 2. Content: the destination the member named is a stated plan, so it is a FLOOR on their interest
--    in that country (rec_viewer_profile, knob shared.profile_destination = 0.8). Every surface
--    that ranks by country — feed, jobs, housing, events, services, groups — learns it with no
--    change of its own. Behaviour can raise it, never lower it; "não me interessa" on that
--    country still wins (rec_blocked reads the suppression, not the score).
-- 3. People (rec_surface_people): same origin, same current city, both — the diaspora — and the
--    same destination. Someone who LIVES in the viewer's destination is already ranked by the
--    existing w_same_destination term, which now reads the candidate's country from their own
--    code first: classification is lazy (10 of 27 profiles tagged), the code is not.
-- 4. Groups (rec_surface_communities) read the ISO links of 20261009245000: origin_country_code
--    (the members' origin, "Angolanos em …" → AO) and host_country_code (where the group is, "…
--    em Portugal" → PT). A group of the viewer's origin scores; one of their origin where they live
--    or where they are going scores more. The group's country for the existing country-interest
--    term is its host first, the old keyword classification only where there is no host. Those
--    groups enter the 300-group pool before the size cut: 391 of 393 groups tie on size, so the
--    cut used to drop them by chance.
-- 5. A TOTAL order (id last) in every ORDER BY of both rails — the pool, the page and the
--    aggregate — so two identical requests return the same rail (agreed with -2c, who measured
--    the ties).
--
-- Reasons stay a CLOSED set of codes the client translates (src/lib/recommendations/reasons.ts):
-- diaspora_here, diaspora_there, same_destination, same_city, in_destination, same_origin.
--
-- WEIGHT. No new query per candidate: every new signal is an equality on a column the candidate
-- scan already reads, and each new knob is read once per call, not once per row. Each rail joins
-- the 244-row path_country_codes once (hashed); rec_viewer_profile gains one lookup by unique key
-- for the destination — and its cold-start country seed now reads the profile's code instead of
-- scanning every country's name, which takes ~1.9 ms off every rail request of a viewer whose
-- country interest is not yet learned (net: lighter than before).
--
-- Replaces exactly the live definitions read on 2026-10-09 (md5): rec_viewer_profile 6e93ee28…,
-- rec_surface_people 683f2819…, rec_surface_communities 3edb6a0f….
-- =====================================================================================

-- ── 1. Settings: the new interest keys, and the new knobs (explicit, so admins can tune them) ──
UPDATE public.recommendation_settings
   SET profile_interest_map = jsonb_set(jsonb_set(
         profile_interest_map,
         '{topics}', COALESCE(profile_interest_map->'topics', '{}'::jsonb) || jsonb_build_object(
           'interestvisas',         jsonb_build_array('visa', 'legal'),
           'interestdocuments',     jsonb_build_array('documents', 'legal'),
           'interestaccommodation', jsonb_build_array('accommodation', 'neighbourhoods', 'cost_of_living'),
           'interestintegration',   jsonb_build_array('community', 'culture', 'language'),
           'interesttourism',       jsonb_build_array('travel', 'culture', 'transport'),
           'interestfamily',        jsonb_build_array('visa', 'documents', 'community'),
           'interestbusiness',      jsonb_build_array('business', 'banking', 'taxes', 'contracts'))),
         '{goals}', COALESCE(profile_interest_map->'goals', '{}'::jsonb) || jsonb_build_object(
           'interestvisas',         'understand_visa',
           'interestdocuments',     'prepare_documents',
           'interestaccommodation', 'find_accommodation',
           'interestintegration',   'integrate_locally')),
       weights = weights || jsonb_build_object(
         'shared', COALESCE(weights->'shared', '{}'::jsonb)
                   || jsonb_build_object('profile_destination', 0.8),
         'people', COALESCE(weights->'people', '{}'::jsonb)
                   || jsonb_build_object('w_same_origin', 1.5, 'w_same_city', 2.0,
                                         'w_diaspora', 2.0, 'w_shared_destination', 2.5),
         'communities', COALESCE(weights->'communities', '{}'::jsonb)
                   || jsonb_build_object('w_same_origin', 2.0, 'w_diaspora', 3.0))
 WHERE id;

-- ── 2. The viewer: the destination as a floor, and the places the rails compare ────────────
CREATE OR REPLACE FUNCTION public.rec_viewer_profile(p_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  s public.recommendation_settings;
  prefs public.user_content_preferences;
  pr public.profiles;
  sw jsonb;
  imap jsonb;
  v_w_long numeric;
  v_w_short numeric;
  v_min numeric;

  v_topic jsonb := '{}'::jsonb;
  v_country jsonb := '{}'::jsonb;
  v_city jsonb := '{}'::jsonb;
  v_intent jsonb := '{}'::jsonb;
  v_industry jsonb := '{}'::jsonb;
  v_language jsonb := '{}'::jsonb;

  v_followed uuid[] := '{}';
  v_groups uuid[] := '{}';
  v_following uuid[] := '{}';
  v_supp_author text[] := '{}';
  v_supp_country text[] := '{}';
  v_supp_topic text[] := '{}';
  v_supp_entity text[] := '{}';
  v_excluded uuid[] := '{}';
  v_behavioural integer := 0;
  v_dest_id uuid;
BEGIN
  IF p_user_id IS NULL THEN RETURN jsonb_build_object('personalized', false, 'cold', true); END IF;

  SELECT * INTO s FROM public.recommendation_settings WHERE id;
  prefs := public.rec_effective_preferences(p_user_id);
  SELECT * INTO pr FROM public.profiles WHERE id = p_user_id;

  sw   := COALESCE(s.weights->'shared', '{}'::jsonb);
  imap := COALESCE(s.profile_interest_map, '{}'::jsonb);
  v_w_long  := public.paths_knob(sw, 'w_long', 1.0, 0, 10);
  v_w_short := public.paths_knob(sw, 'w_short', 0.8, 0, 10);
  v_min     := public.paths_knob(sw, 'min_interest', 0.08, 0, 1);

  IF prefs.use_activity THEN
    WITH scored AS (
      SELECT a.dimension, a.value,
             (v_w_long * a.long_score + v_w_short * a.short_score) AS combined
        FROM public.user_affinity_scores a
       WHERE a.user_id = p_user_id
    ),
    normalized AS (
      SELECT dimension, value,
             combined / NULLIF(max(combined) OVER (PARTITION BY dimension), 0) AS w,
             row_number() OVER (PARTITION BY dimension ORDER BY combined DESC) AS rn
        FROM scored
       WHERE combined > 0
    )
    SELECT
      COALESCE(jsonb_object_agg(value, round(w, 4)) FILTER (WHERE dimension = 'topic'), '{}'::jsonb),
      COALESCE(jsonb_object_agg(value, round(w, 4)) FILTER (WHERE dimension = 'country'), '{}'::jsonb),
      COALESCE(jsonb_object_agg(value, round(w, 4)) FILTER (WHERE dimension = 'city'), '{}'::jsonb),
      COALESCE(jsonb_object_agg(value, round(w, 4)) FILTER (WHERE dimension = 'intent'), '{}'::jsonb),
      COALESCE(jsonb_object_agg(value, round(w, 4)) FILTER (WHERE dimension = 'industry'), '{}'::jsonb),
      COALESCE(jsonb_object_agg(value, round(w, 4)) FILTER (WHERE dimension = 'language'), '{}'::jsonb),
      count(*)
      INTO v_topic, v_country, v_city, v_intent, v_industry, v_language, v_behavioural
      FROM normalized
     WHERE w >= v_min AND rn <= 12;
  END IF;

  IF array_length(prefs.destination_country_ids, 1) IS NOT NULL THEN
    v_country := v_country || (
      SELECT COALESCE(jsonb_object_agg(c::text, 1.0), '{}'::jsonb)
        FROM unnest(prefs.destination_country_ids) c);
  END IF;
  IF array_length(prefs.topics, 1) IS NOT NULL THEN
    v_topic := v_topic || (
      SELECT COALESCE(jsonb_object_agg(lower(t), 1.0), '{}'::jsonb)
        FROM unnest(prefs.topics) t WHERE btrim(t) <> '');
  END IF;
  IF array_length(prefs.goals, 1) IS NOT NULL THEN
    v_intent := v_intent || (
      SELECT COALESCE(jsonb_object_agg(g, 1.0), '{}'::jsonb)
        FROM unnest(prefs.goals) g WHERE btrim(g) <> '');
  END IF;
  IF array_length(prefs.destination_cities, 1) IS NOT NULL THEN
    v_city := v_city || (
      SELECT COALESCE(jsonb_object_agg(lower(c), 1.0), '{}'::jsonb)
        FROM unnest(prefs.destination_cities) c WHERE btrim(c) <> '');
  END IF;
  IF array_length(prefs.languages, 1) IS NOT NULL THEN
    v_language := v_language || (
      SELECT COALESCE(jsonb_object_agg(lower(l), 1.0), '{}'::jsonb)
        FROM unnest(prefs.languages) l WHERE btrim(l) <> '');
  END IF;

  IF pr.id IS NOT NULL THEN
    IF v_country = '{}'::jsonb AND pr.country IS NOT NULL THEN
      -- By the profile's ISO code: one lookup by unique key (0.05 ms), where the name scan reads
      -- all 244 countries through paths_normalize_text (1.9 ms per call, measured 2026-10-09 — it
      -- ran on every rail request of every viewer with a country and no learned country). The scan
      -- stays only for a legacy name that never resolved to a code.
      IF pr.country_code IS NOT NULL THEN
        v_country := (
          SELECT COALESCE(jsonb_object_agg(pc.country_id::text, 0.6), '{}'::jsonb)
            FROM public.path_country_codes pc
           WHERE pc.iso2 = pr.country_code);
      ELSE
        v_country := (
          SELECT COALESCE(jsonb_object_agg(c.id::text, 0.6), '{}'::jsonb)
            FROM public.countries c
           WHERE public.paths_normalize_text(c.name::text)
               = public.paths_normalize_text(pr.country));
      END IF;
    END IF;
    IF v_topic = '{}'::jsonb AND array_length(pr.interests, 1) IS NOT NULL THEN
      v_topic := (
        SELECT COALESCE(jsonb_object_agg(t, 0.6), '{}'::jsonb)
          FROM (
            SELECT DISTINCT jsonb_array_elements_text(
                     COALESCE(imap->'topics'->public.paths_normalize_text(i), '[]'::jsonb)) AS t
              FROM unnest(pr.interests) i
             WHERE btrim(COALESCE(i, '')) <> ''
          ) x);
    END IF;
    IF v_intent = '{}'::jsonb AND array_length(pr.interests, 1) IS NOT NULL THEN
      v_intent := (
        SELECT COALESCE(jsonb_object_agg(g, 0.6), '{}'::jsonb)
          FROM (
            SELECT DISTINCT imap->'goals'->>public.paths_normalize_text(i) AS g
              FROM unnest(pr.interests) i
             WHERE btrim(COALESCE(i, '')) <> ''
          ) x WHERE g IS NOT NULL);
    END IF;
    IF v_language = '{}'::jsonb THEN
      v_language := (
        SELECT COALESCE(jsonb_object_agg(code, 0.6), '{}'::jsonb)
          FROM (
            SELECT DISTINCT COALESCE(
                     imap->'languages'->>public.paths_normalize_text(l),
                     CASE WHEN length(btrim(l)) <= 3 THEN lower(btrim(l)) END
                   ) AS code
              FROM unnest(COALESCE(NULLIF(pr.spoken_languages, '{}'), ARRAY[pr.language])) l
             WHERE btrim(COALESCE(l, '')) <> ''
          ) x WHERE code IS NOT NULL);
    END IF;

    -- The destination the member named on their profile is a plan they stated: a FLOOR on their
    -- interest in that country, never a cap — behaviour can only raise it. After the cold start,
    -- so a cold viewer keeps their current country as well.
    IF pr.destination_country_code IS NOT NULL THEN
      SELECT pc.country_id INTO v_dest_id
        FROM public.path_country_codes pc WHERE pc.iso2 = pr.destination_country_code;
      IF v_dest_id IS NOT NULL THEN
        v_country := v_country || jsonb_build_object(v_dest_id::text, greatest(
          COALESCE((v_country->>v_dest_id::text)::numeric, 0),
          public.paths_knob(sw, 'profile_destination', 0.8, 0, 1)));
      END IF;
    END IF;
  END IF;

  SELECT COALESCE(array_agg(bf.business_id), '{}') INTO v_followed
    FROM public.business_followers bf WHERE bf.user_id = p_user_id;
  SELECT COALESCE(array_agg(gm.group_id), '{}') INTO v_groups
    FROM public.group_members gm WHERE gm.user_id = p_user_id;
  SELECT COALESCE(array_agg(uf.followed_id), '{}') INTO v_following
    FROM public.user_follows uf WHERE uf.follower_id = p_user_id;

  SELECT
    COALESCE(array_agg(key) FILTER (WHERE scope = 'author'), '{}'),
    COALESCE(array_agg(key) FILTER (WHERE scope = 'country'), '{}'),
    COALESCE(array_agg(key) FILTER (WHERE scope = 'topic'), '{}'),
    COALESCE((array_agg(key ORDER BY created_at DESC) FILTER (WHERE scope = 'entity'))[1:2000], '{}')
    INTO v_supp_author, v_supp_country, v_supp_topic, v_supp_entity
    FROM public.user_negative_feedback
   WHERE user_id = p_user_id
     AND (expires_at IS NULL OR expires_at > now());

  v_excluded := public.rec_excluded_user_ids(p_user_id);

  RETURN jsonb_build_object(
    'userId', p_user_id,
    'personalized', prefs.personalized_recommendations AND public.rec_is_enabled_for(p_user_id),
    'cold', v_behavioural < 3,
    'topic', v_topic, 'country', v_country, 'city', v_city,
    'intent', v_intent, 'industry', v_industry, 'language', v_language,
    'followedBusinesses', to_jsonb(v_followed),
    'joinedGroups', to_jsonb(v_groups),
    'followedUsers', to_jsonb(v_following),
    'suppressedAuthors', to_jsonb(v_supp_author),
    'suppressedCountries', to_jsonb(v_supp_country),
    'suppressedTopics', to_jsonb(v_supp_topic),
    'suppressedEntities', to_jsonb(v_supp_entity),
    'excludedUsers', to_jsonb(v_excluded),
    'viewerCountry', pr.country,
    'viewerCity', pr.current_city,
    'viewerProfession', pr.profession,
    -- The viewer's places, for the rails to compare with an equality and no further read.
    -- Internal: rec_my_profile, the only path to a client, does not return them.
    'viewerCountryCode', pr.country_code,
    'viewerCityId', pr.current_city_id,
    'viewerOriginCode', pr.origin_country_code,
    'viewerDestinationCode', pr.destination_country_code
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.rec_viewer_profile(uuid) FROM PUBLIC, anon, authenticated;

-- ── 3. People: origin, city, diaspora, destination ────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.rec_surface_people(p_limit integer DEFAULT 12, p_offset integer DEFAULT 0)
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
  v_following uuid[];
  v_fatigued uuid[];
  -- The viewer's places, and the weights of the signals that compare them: read once.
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
           -- The candidate's own country first: classification is lazy, the code is not.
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
     ORDER BY pr.created_at DESC, pr.id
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
        -- The profile's places. Gender is never one of them.
        + v_w_origin * (CASE WHEN c.same_origin THEN 1 ELSE 0 END)
        + v_w_city * (CASE WHEN c.same_city THEN 1 ELSE 0 END)
        + v_w_diaspora * (CASE WHEN c.same_origin AND (c.same_city OR c.in_destination) THEN 1 ELSE 0 END)
        + v_w_destination * (CASE WHEN c.same_destination THEN 1 ELSE 0 END)
        ELSE 0 END)
      + public.paths_knob(w, 'w_activity', 1.0, 0, 20)
        * ((CASE WHEN c.avatar_url IS NOT NULL THEN 0.5 ELSE 0 END)
         + (CASE WHEN COALESCE(btrim(c.bio), '') <> '' THEN 0.5 ELSE 0 END)) AS score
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
                            'personalized', v_personalized, 'items', v_items);
END;
$function$;

REVOKE ALL ON FUNCTION public.rec_surface_people(integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rec_surface_people(integer, integer) TO authenticated;

-- ── 4. Groups: of the viewer's origin, where they live or are going ────────────────────────
CREATE OR REPLACE FUNCTION public.rec_surface_communities(p_limit integer DEFAULT 12, p_offset integer DEFAULT 0)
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
  v_fatigued uuid[];
  -- The viewer's origin, the country where they live and the one they are going to (ISO), and
  -- the weights of the signals that compare them with the groups' links: read once.
  v_origin text; v_here text; v_dest text;
  v_w_origin numeric; v_w_diaspora numeric;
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
  v_origin := p->>'viewerOriginCode';
  v_here := p->>'viewerCountryCode';
  v_dest := p->>'viewerDestinationCode';
  v_w_origin := public.paths_knob(w, 'w_same_origin', 2.0, 0, 20);
  v_w_diaspora := public.paths_knob(w, 'w_diaspora', 3.0, 0, 20);

  SELECT COALESCE(array_agg(gm.group_id), '{}') INTO v_joined
    FROM public.group_members gm WHERE gm.user_id = v_uid;

  -- Once, not per candidate.
  v_peers := public.rec_peer_user_ids(v_uid);

  SELECT COALESCE(array_agg(x.entity_id), '{}'::uuid[]) INTO v_fatigued
    FROM public.recommendation_exposures x
   WHERE x.user_id = v_uid AND x.entity_kind = 'community' AND x.engagements = 0
     AND x.impressions >= v_fatigue
     AND x.last_seen_at > now() - make_interval(hours => v_cooldown);

  WITH candidates AS (
    SELECT g.id, g.name, g.description, g.flag, g.banner_url, g.color, g.category,
           g.country_code, g.created_by, g.created_at,
           COALESCE(g.members_count, g.member_count, 0) AS members,
           t.topics AS topics,
           -- Where the group is: its ISO link first, the keyword classification only without one.
           COALESCE(hc.country_id, t.country_id) AS country_id,
           COALESCE(g.origin_country_code = v_origin, false) AS same_origin,
           COALESCE(g.host_country_code = v_here, false) AS host_here,
           COALESCE(g.host_country_code = v_dest, false) AS host_there,
           COALESCE(act.recent, 0) AS recent_activity,
           COALESCE(peer.n, 0) AS peer_members
      FROM public.community_groups g
      LEFT JOIN public.path_content_tags t ON t.kind = 'community' AND t.target_id = g.id
      LEFT JOIN public.path_country_codes hc ON hc.iso2 = g.host_country_code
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
     -- The viewer's own groups — of their origin, or where they live or are going — enter the
     -- pool before the size cut; nearly every group ties on size, so the cut alone was chance.
     ORDER BY (v_personalized AND (COALESCE(g.origin_country_code = v_origin, false)
                                   OR COALESCE(g.host_country_code IN (v_here, v_dest), false))) DESC,
              COALESCE(g.members_count, g.member_count, 0) DESC, g.created_at DESC, g.id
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
        + v_w_origin * (CASE WHEN c.same_origin THEN 1 ELSE 0 END)
        + v_w_diaspora * (CASE WHEN c.same_origin AND (c.host_here OR c.host_there) THEN 1 ELSE 0 END)
        ELSE 0 END)
      + public.paths_knob(w, 'w_activity', 2.5, 0, 20)
        * least(1.0, c.recent_activity::numeric / 20.0)
      + public.paths_knob(w, 'w_size', 0.4, 0, 20)
        * least(1.0, (ln(1 + greatest(0, c.members)) / ln(1000))::numeric) AS score
      FROM candidates c
     WHERE NOT public.rec_blocked(p, v_uid, c.id, c.created_by, c.country_id, c.topics)
       AND c.id <> ALL (v_fatigued)
  )
  SELECT COALESCE(jsonb_agg(q.obj ORDER BY q.score DESC, q.created_at DESC, q.id), '[]'::jsonb)
    INTO v_items
    FROM (
      SELECT jsonb_build_object(
               'id', r.id, 'score', round(r.score::numeric, 4),
               'reason', CASE
                 WHEN v_personalized AND r.peer_members >= 2 THEN 'shared_community'
                 WHEN v_personalized AND r.same_origin AND r.host_here THEN 'diaspora_here'
                 WHEN v_personalized AND r.same_origin AND r.host_there THEN 'diaspora_there'
                 WHEN v_personalized AND r.host_there THEN 'in_destination'
                 WHEN v_personalized AND r.same_origin THEN 'same_origin'
                 ELSE public.rec_reason(p, 'community', r.topics, r.country_id,
                                        r.created_by, NULL, false, NOT v_personalized)
               END,
               'display', jsonb_build_object(
                 'name', r.name, 'description', left(COALESCE(r.description, ''), 160),
                 'flag', r.flag, 'bannerUrl', r.banner_url, 'color', r.color,
                 'category', r.category, 'members', r.members)
             ) AS obj, r.score, r.created_at, r.id
        FROM scored r
       ORDER BY r.score DESC, r.created_at DESC, r.id
       OFFSET v_offset LIMIT v_limit
    ) q;

  RETURN jsonb_build_object('surface', 'communities',
                            'personalized', v_personalized, 'items', v_items);
END;
$function$;

REVOKE ALL ON FUNCTION public.rec_surface_communities(integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rec_surface_communities(integer, integer) TO authenticated;

NOTIFY pgrst, 'reload schema';
