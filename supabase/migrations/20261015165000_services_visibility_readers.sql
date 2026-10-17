-- Services and scheduling v2, the readers whose definitions need objects the platform CI database
-- does not carry (recommendation_settings, paths_settings, shorts, path_content_tags): the
-- recommendations rail and the Shorts hub stop surfacing paused or archived services and
-- unlisted businesses, through the two predicates 20261015160000 defines once
-- (service_is_listed, business_is_listed). Nothing else in either function changes.
--
-- Production applies this file in the same transaction as 20261015160000, right after it.
-- run_platform_db_tests.sh does not list it (its shim cannot compile these functions); the live
-- suites inject it, and recommendations_authorization.mjs and scheduling_authorization.mjs prove
-- its predicates. Both functions keep their live signature, mode, volatility, search_path and
-- privileges (CREATE OR REPLACE with the identical signature), so neither carries a REVOKE or
-- GRANT here.

-- The services rail of the recommendations surface.
CREATE OR REPLACE FUNCTION public.rec_surface_services(p_limit integer DEFAULT 12, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  s public.recommendation_settings;
  p jsonb; w jsonb; lim jsonb;
  v_limit integer := greatest(1, least(COALESCE(p_limit, 12), 50));
  v_offset integer := greatest(0, least(COALESCE(p_offset, 0), 500));
  v_pool integer; v_fatigue integer; v_cooldown integer; v_per_author integer;
  v_personalized boolean; v_items jsonb;
  v_fatigued uuid[];
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501'; END IF;
  SELECT * INTO s FROM public.recommendation_settings WHERE id;
  p := public.rec_viewer_profile(v_uid);
  w := COALESCE(s.weights->'services', '{}'::jsonb);
  lim := COALESCE(s.limits, '{}'::jsonb);
  v_pool := greatest(20, least(COALESCE((lim->>'candidate_pool')::integer, 300), 1000));
  v_fatigue := COALESCE((lim->>'max_impressions_before_fatigue')::integer, 4);
  v_cooldown := COALESCE((lim->>'fatigue_cooldown_hours')::integer, 72);
  -- Diversity by provider: one business must not fill a services rail.
  v_per_author := greatest(1, COALESCE((lim->>'max_per_author')::integer, 2));
  v_personalized := COALESCE((p->>'personalized')::boolean, false)
                    AND COALESCE((s.surfaces->>'services')::boolean, true);

  SELECT COALESCE(array_agg(x.entity_id), '{}'::uuid[]) INTO v_fatigued
    FROM public.recommendation_exposures x
   WHERE x.user_id = v_uid AND x.entity_kind = 'service' AND x.engagements = 0
     AND x.impressions >= v_fatigue
     AND x.last_seen_at > now() - make_interval(hours => v_cooldown);

  WITH candidates AS (
    SELECT sv.id, sv.title, sv.name, sv.price, sv.amount, sv.currency, sv.duration,
           sv.business_id, sv.created_at,
           b.business_name, b.logo_url, b.is_verified, b.owner_id, b.country_id,
           t.topics AS topics, t.language AS lang
      FROM public.services sv
      JOIN public.business_profiles b ON b.id = sv.business_id
      LEFT JOIN public.path_content_tags t ON t.kind = 'service' AND t.target_id = sv.id
     WHERE public.service_is_listed(sv.status, sv.paused, sv.archived_at)
       AND public.business_is_listed(b.status, b.deactivated_until)
       -- Already booked (approved or pending — a rejected booking never received the
       -- service, so it does not suppress). A one-off consultation the viewer already has
       -- an active booking for is not a useful "you might want this" suggestion; the
       -- entity can still surface through other surfaces (e.g. the specialist's own page).
       AND NOT EXISTS (
         SELECT 1 FROM public.bookings bk
          WHERE bk.service_id = sv.id AND bk.user_id = v_uid
            AND bk.status IN ('approved', 'pending')
       )
     ORDER BY sv.created_at DESC
     LIMIT v_pool
  ),
  scored AS (
    SELECT c.*,
      (CASE WHEN v_personalized THEN
          public.paths_knob(w, 'w_interest', 3.0, 0, 20) * public.rec_topic_match(p, c.topics)
        + public.paths_knob(w, 'w_country', 3.0, 0, 20)
          * COALESCE((p->'country'->>c.country_id::text)::numeric, 0)
        + public.paths_knob(w, 'w_language', 1.0, 0, 20)
          * public.rec_dim_match(p, 'language', c.lang)
        ELSE 0 END)
      + public.paths_knob(w, 'w_provider_trust', 2.0, 0, 20)
        * (CASE WHEN c.is_verified THEN 1 ELSE 0.35 END)
      + public.paths_knob(w, 'w_freshness', 1.0, 0, 20)
        * public.rec_freshness(c.created_at, 720) AS score
      FROM candidates c
     WHERE NOT public.rec_blocked(p, v_uid, c.id, c.owner_id, c.country_id, c.topics)
       AND c.id <> ALL (v_fatigued)
  ),
  ranked AS (
    SELECT sc.*, row_number() OVER (
             PARTITION BY sc.business_id ORDER BY sc.score DESC, sc.created_at DESC
           ) AS provider_rank
      FROM scored sc
  )
  SELECT COALESCE(jsonb_agg(q.obj ORDER BY q.diverse DESC, q.score DESC, q.created_at DESC),
                  '[]'::jsonb)
    INTO v_items
    FROM (
      SELECT jsonb_build_object(
               'id', r.id, 'score', round(r.score::numeric, 4),
               'reason', public.rec_reason(p, 'service', r.topics, r.country_id,
                                           r.owner_id, r.business_id, false, NOT v_personalized),
               'display', jsonb_build_object(
                 'title', COALESCE(r.title, r.name),
                 'price', COALESCE(r.price, r.amount), 'currency', r.currency,
                 'duration', r.duration, 'businessId', r.business_id,
                 'businessName', r.business_name, 'businessLogo', r.logo_url,
                 'isVerified', r.is_verified)
             ) AS obj,
             (r.provider_rank <= v_per_author) AS diverse,
             r.score, r.created_at
        FROM ranked r
       ORDER BY diverse DESC, r.score DESC, r.created_at DESC
       OFFSET v_offset LIMIT v_limit
    ) q;

  RETURN jsonb_build_object('surface', 'services',
                            'personalized', v_personalized, 'items', v_items);
END;
$function$;

-- The Shorts hub: the specialists and services found by the video's destination, and the
-- publishing page, state the listed predicates themselves.
CREATE OR REPLACE FUNCTION public.get_cached_short_hub(p_short_id uuid, p_semantic jsonb DEFAULT '[]'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  s public.paths_settings;
  v_short public.shorts;
  t public.path_content_tags;

  c_types constant text[] := ARRAY['job','business','service','accommodation','community_group',
                                   'blog_post','post','event','scholarship','short'];
  -- Types whose `country` column is the DESTINATION (a code or a name). community_group's
  -- is the ORIGIN of its members and is matched separately.
  c_struct_types constant text[] := ARRAY['job','accommodation','event','scholarship','short'];
  c_lex_types constant text[] := ARRAY['community_group','business','service','blog_post','post','short'];
  c_sem_floor constant numeric := 3.6;   -- of 8: a semantic hit alone counts as related above this

  v_dest uuid;
  v_dest_from text;
  v_dest_scale numeric := 1.0;
  v_dest_code text;
  v_dest_names text[] := '{}';
  v_dest_forms text[] := '{}';
  v_dest_tsq tsquery;
  v_origin uuid;
  v_origin_code text;
  v_city text;
  v_topics text[];
  v_pub_topics text[];
  v_eff_topics text[];
  v_topic_scale numeric := 1.0;
  v_basis text;
  v_terms text[];
  v_terms_tsq tsquery;
  v_sem_strong boolean := false;
  v_sections jsonb;
  v_publisher jsonb;
  v_path jsonb;
  v_name text;
  q tsquery;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  IF p_short_id IS NULL THEN RETURN jsonb_build_object('found', false); END IF;

  SELECT * INTO s FROM public.paths_settings WHERE id;
  IF NOT FOUND OR NOT s.paths_enabled OR NOT s.contextual_paths_enabled THEN
    RETURN jsonb_build_object('found', false, 'reason', 'disabled');
  END IF;

  SELECT * INTO v_short FROM public.shorts WHERE id = p_short_id;
  IF NOT FOUND
     OR v_short.status <> 'published'
     OR v_short.moderation_status <> 'approved'
     OR v_short.deleted_at IS NOT NULL
     OR v_short.visibility <> 'public' THEN
    RETURN jsonb_build_object('found', false);
  END IF;

  SELECT * INTO t FROM public.path_content_tags WHERE kind = 'short' AND target_id = p_short_id;
  IF NOT FOUND THEN RETURN jsonb_build_object('found', false, 'reason', 'unclassified'); END IF;

  -- ---- context ----------------------------------------------------------------------
  v_topics := COALESCE(t.topics, '{}'::text[]);
  v_pub_topics := COALESCE(t.publisher_topics, '{}'::text[]);
  v_city := NULLIF(btrim(COALESCE(t.city, '')), '');

  IF t.country_id IS NOT NULL THEN
    v_dest := t.country_id; v_dest_from := 'video';
  ELSIF t.publisher_country_id IS NOT NULL THEN
    v_dest := t.publisher_country_id; v_dest_from := 'publisher'; v_dest_scale := 0.7;
  END IF;

  IF cardinality(v_topics) > 0 THEN
    v_eff_topics := v_topics;
  ELSE
    v_eff_topics := v_pub_topics; v_topic_scale := 0.5;
  END IF;

  v_basis := CASE
    WHEN t.country_id IS NOT NULL OR cardinality(v_topics) > 0 THEN 'video'
    WHEN v_dest IS NOT NULL OR cardinality(v_pub_topics) > 0 THEN 'publisher'
    ELSE 'popular'
  END;

  IF v_dest IS NOT NULL THEN
    SELECT lower(pc.iso2) INTO v_dest_code FROM public.path_country_codes pc WHERE pc.country_id = v_dest;
    SELECT COALESCE(array_agg(DISTINCT f), '{}'::text[]) INTO v_dest_names
    FROM (
      SELECT public.paths_normalize_text(c.name::text) AS f FROM public.countries c WHERE c.id = v_dest
      UNION
      SELECT public.paths_normalize_text(k.keyword) FROM public.path_keywords k
       WHERE k.country_id = v_dest AND k.is_active
    ) x
    WHERE length(f) >= 3;
    v_dest_forms := v_dest_names || CASE WHEN v_dest_code IS NULL THEN '{}'::text[] ELSE ARRAY[v_dest_code] END;
    FOREACH v_name IN ARRAY v_dest_names LOOP
      q := phraseto_tsquery('simple', v_name);
      CONTINUE WHEN q IS NULL OR numnode(q) = 0;
      v_dest_tsq := CASE WHEN v_dest_tsq IS NULL THEN q ELSE v_dest_tsq || q END;
    END LOOP;
  END IF;

  v_origin := t.origin_country_id;
  IF v_origin IS NOT NULL THEN
    SELECT lower(pc.iso2) INTO v_origin_code FROM public.path_country_codes pc WHERE pc.country_id = v_origin;
  END IF;

  v_terms := public.paths_caption_terms(
    COALESCE(v_short.caption, '') || ' ' || COALESCE(v_short.category, '') || ' ' ||
      array_to_string(COALESCE(v_short.hashtags, '{}'::text[]), ' ') || ' ' || COALESCE(v_short.route_phrase, ''), v_dest_names);
  FOREACH v_name IN ARRAY v_terms LOOP
    q := plainto_tsquery('simple', v_name);
    CONTINUE WHEN q IS NULL OR numnode(q) = 0;
    v_terms_tsq := CASE WHEN v_terms_tsq IS NULL THEN q ELSE v_terms_tsq || q END;
  END LOOP;

  -- ---- the publishing page (public row only) ------------------------------------------
  IF v_short.business_page_id IS NOT NULL THEN
    SELECT jsonb_build_object(
             'id', b.id,
             'name', COALESCE(NULLIF(btrim(b.business_name), ''), b.name),
             'logo', b.logo_url,
             'category', COALESCE(b.category, b.categories[1]),
             'verified', COALESCE(b.is_verified, false),
             'link', '/specialists/' || b.id::text,
             'owner', b.owner_id)
      INTO v_publisher
      FROM public.business_profiles b
     WHERE b.id = v_short.business_page_id
       AND public.business_is_listed(b.status, b.deactivated_until);
  END IF;

  -- ---- the Path (same rule as the contextual card) -----------------------------------
  v_path := public.paths_match_for_tags(t.country_id, t.intent_types, t.industry);

  -- ---- candidates → score → sections --------------------------------------------------
  WITH sem AS (
    SELECT (e ->> 't') AS entity_type, (e ->> 'id')::uuid AS entity_id,
           least(8, greatest(0, (e ->> 's')::numeric)) AS s, ord
    FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p_semantic) = 'array' THEN p_semantic ELSE '[]'::jsonb END)
         WITH ORDINALITY AS x(e, ord)
    WHERE ord <= 40
      AND jsonb_typeof(e) = 'object'
      AND (e ->> 't') = ANY (c_types)
      AND (e ->> 'id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      AND (e ->> 's') ~ '^[0-9]+(\.[0-9]+)?$'
  ),
  c_sem AS (
    SELECT entity_type, entity_id FROM sem
  ),
  c_dest_struct AS (
    SELECT d.entity_type, d.entity_id
    FROM unnest(c_struct_types) AS ty, unnest(v_dest_forms) AS f,
    LATERAL (
      SELECT d.entity_type, d.entity_id
      FROM public.search_documents d
      WHERE d.entity_type = ty
        AND public.paths_normalize_text(COALESCE(d.country, '')) = f
        AND d.deleted_at IS NULL AND d.visibility = 'public'
      ORDER BY d.source_created_at DESC
      LIMIT 25
    ) d
    WHERE v_dest IS NOT NULL
  ),
  c_dest_lex AS (
    SELECT d.entity_type, d.entity_id
    FROM unnest(c_lex_types) AS ty,
    LATERAL (
      SELECT d.entity_type, d.entity_id
      FROM public.search_documents d
      WHERE d.entity_type = ty
        AND d.lexeme @@ v_dest_tsq
        AND d.deleted_at IS NULL AND d.visibility = 'public'
      ORDER BY d.source_created_at DESC
      LIMIT 40
    ) d
    WHERE v_dest_tsq IS NOT NULL
  ),
  c_biz AS (
    SELECT 'business'::text AS entity_type, b.id AS entity_id
    FROM public.business_profiles b
    WHERE v_dest IS NOT NULL AND b.country_id = v_dest AND public.business_is_listed(b.status, b.deactivated_until)
    ORDER BY b.is_verified DESC NULLS LAST, b.created_at DESC
    LIMIT 30
  ),
  c_biz_services AS (
    SELECT 'service'::text AS entity_type, sv.id AS entity_id
    FROM public.services sv
    JOIN public.business_profiles b ON b.id = sv.business_id
    WHERE v_dest IS NOT NULL AND b.country_id = v_dest
      AND public.business_is_listed(b.status, b.deactivated_until) AND public.service_is_listed(sv.status, sv.paused, sv.archived_at)
    ORDER BY sv.created_at DESC
    LIMIT 30
  ),
  c_origin_groups AS (
    SELECT d.entity_type, d.entity_id
    FROM public.search_documents d
    WHERE v_origin_code IS NOT NULL
      AND d.entity_type = 'community_group'
      AND public.paths_normalize_text(COALESCE(d.country, '')) = v_origin_code
      AND d.deleted_at IS NULL AND d.visibility = 'public'
    ORDER BY d.source_created_at DESC
    LIMIT 20
  ),
  c_terms AS (
    SELECT d.entity_type, d.entity_id
    FROM unnest(c_types) AS ty,
    LATERAL (
      SELECT d.entity_type, d.entity_id
      FROM public.search_documents d
      WHERE d.entity_type = ty
        AND d.lexeme @@ v_terms_tsq
        AND d.deleted_at IS NULL AND d.visibility = 'public'
      ORDER BY d.source_created_at DESC
      LIMIT 20
    ) d
    WHERE v_terms_tsq IS NOT NULL
  ),
  affinity AS (
    -- Which document types a topic points at, and how strongly (0..2).
    SELECT a.topic, a.entity_type, a.w
    FROM (VALUES
      ('jobs','job',2.0), ('cv','job',2.0), ('interviews','job',2.0), ('salaries','job',2.0),
      ('jobs','business',0.5), ('salaries','blog_post',0.5),
      ('accommodation','accommodation',2.0), ('neighbourhoods','accommodation',2.0),
      ('contracts','accommodation',2.0), ('cost_of_living','accommodation',1.5),
      ('visa','business',2.0), ('visa','service',1.5), ('visa','blog_post',0.5),
      ('documents','business',2.0), ('documents','service',1.5), ('documents','blog_post',0.5),
      ('legal','business',2.0), ('legal','service',1.5),
      ('taxes','business',1.0), ('banking','business',1.0), ('health','business',1.0), ('health','blog_post',0.5),
      ('business','business',1.5), ('business','service',1.0),
      ('universities','scholarship',2.0), ('scholarships','scholarship',2.0), ('student_life','scholarship',1.5),
      ('universities','blog_post',0.5), ('scholarships','blog_post',0.5),
      ('community','community_group',2.0), ('culture','community_group',1.0), ('culture','event',1.5),
      ('language','community_group',1.0), ('language','service',1.0),
      ('community','event',1.5), ('getting_started','blog_post',1.0), ('getting_started','business',1.0),
      ('getting_started','community_group',0.5), ('travel','accommodation',1.0), ('travel','event',1.0),
      ('travel','business',1.0), ('transport','blog_post',0.5)
    ) AS a(topic, entity_type, w)
    WHERE a.topic = ANY (v_eff_topics)
  ),
  type_affinity AS (
    SELECT entity_type, least(2.0, max(w)) * v_topic_scale AS w FROM affinity GROUP BY entity_type
  ),
  c_topic_latest AS (
    -- Only when the video names no destination: the newest documents of the types the
    -- topics point at. With a destination these would fail the relation gate anyway.
    SELECT d.entity_type, d.entity_id
    FROM type_affinity ta,
    LATERAL (
      SELECT d.entity_type, d.entity_id
      FROM public.search_documents d
      WHERE d.entity_type = ta.entity_type
        AND d.deleted_at IS NULL AND d.visibility = 'public'
      ORDER BY d.source_updated_at DESC
      LIMIT 12
    ) d
    WHERE v_dest IS NULL AND ta.w > 0
  ),
  c_popular AS (
    SELECT d.entity_type, d.entity_id
    FROM unnest(ARRAY['job','business','accommodation','community_group','blog_post','event','scholarship','short']) AS ty,
    LATERAL (
      SELECT d.entity_type, d.entity_id
      FROM public.search_documents d
      WHERE d.entity_type = ty
        AND d.deleted_at IS NULL AND d.visibility = 'public'
      ORDER BY d.source_updated_at DESC
      LIMIT 6
    ) d
    WHERE v_basis = 'popular'
  ),
  cand AS (
    SELECT entity_type, entity_id FROM c_sem
    UNION SELECT entity_type, entity_id FROM c_dest_struct
    UNION SELECT entity_type, entity_id FROM c_dest_lex
    UNION SELECT entity_type, entity_id FROM c_biz
    UNION SELECT entity_type, entity_id FROM c_biz_services
    UNION SELECT entity_type, entity_id FROM c_origin_groups
    UNION SELECT entity_type, entity_id FROM c_terms
    UNION SELECT entity_type, entity_id FROM c_topic_latest
    UNION SELECT entity_type, entity_id FROM c_popular
  ),
  hydrated AS (
    SELECT d.entity_type, d.entity_id, d.owner_id, d.title, d.summary, d.category, d.country, d.city,
           d.thumbnail, d.link_path, d.source_created_at,
           public.paths_normalize_text(COALESCE(d.country, '')) AS country_norm,
           -- The country a structured-country document is about, in canonical form. For a
           -- group it is the members' ORIGIN, so it is not read as "about".
           CASE WHEN d.entity_type = ANY (c_struct_types) AND d.country IS NOT NULL
                THEN public.paths_resolve_country(d.country) END AS item_country,
           (v_dest IS NOT NULL AND d.entity_type = ANY (c_struct_types)
              AND public.paths_normalize_text(COALESCE(d.country, '')) = ANY (v_dest_forms)) AS dest_struct,
           -- Named anywhere in the indexed text …
           (v_dest_tsq IS NOT NULL AND d.lexeme @@ v_dest_tsq) AS dest_lex_any,
           -- … and named in the title or summary. A long article mentions many countries in
           -- passing; only the head of the document says what it is ABOUT.
           (v_dest_tsq IS NOT NULL
              AND to_tsvector('simple', d.title_norm || ' ' || public.paths_normalize_text(COALESCE(d.summary, ''))) @@ v_dest_tsq) AS dest_lex_head,
           (v_dest IS NOT NULL AND (
                 (d.entity_type = 'business' AND EXISTS (SELECT 1 FROM c_biz x WHERE x.entity_id = d.entity_id))
              OR (d.entity_type = 'service'  AND EXISTS (SELECT 1 FROM c_biz_services x WHERE x.entity_id = d.entity_id))
           )) AS biz_country,
           (v_origin_code IS NOT NULL AND d.entity_type = 'community_group'
              AND public.paths_normalize_text(COALESCE(d.country, '')) = v_origin_code) AS origin_match,
           (v_city IS NOT NULL AND public.paths_normalize_text(COALESCE(d.city, '')) = public.paths_normalize_text(v_city)) AS city_match,
           CASE WHEN v_terms_tsq IS NOT NULL THEN COALESCE(ts_rank_cd(d.lexeme, v_terms_tsq), 0) ELSE 0 END AS term_rank,
           (SELECT count(*) FROM unnest(v_terms) tm WHERE d.lexeme @@ plainto_tsquery('simple', tm)) AS term_hits,
           COALESCE((SELECT max(sm.s) FROM sem sm WHERE sm.entity_type = d.entity_type AND sm.entity_id = d.entity_id), 0) AS sem_s,
           COALESCE((SELECT ta.w FROM type_affinity ta WHERE ta.entity_type = d.entity_type), 0) AS affinity
    FROM cand c
    JOIN public.search_documents d ON d.entity_type = c.entity_type AND d.entity_id = c.entity_id
    WHERE d.deleted_at IS NULL
      AND d.visibility = 'public'
      AND d.entity_type = ANY (c_types)
      AND NOT (d.entity_type = 'short' AND d.entity_id = p_short_id)
      AND (d.entity_type <> 'business' OR v_short.business_page_id IS NULL OR d.entity_id <> v_short.business_page_id)
  ),
  judged AS (
    SELECT h.*,
      -- "About the destination": structurally, by location, or named in the head of the
      -- document. For short texts (a group's name, a specialist's page, a caption) any
      -- mention counts; for articles and posts only the head does.
      (h.dest_struct OR h.biz_country OR h.dest_lex_head
        OR (h.dest_lex_any AND h.entity_type NOT IN ('blog_post', 'post'))) AS dest_hit,
      -- A document that is plainly about ANOTHER country than the one the video names is
      -- not related to it, whatever words they share: a job in Angola is not "trabalho em
      -- Portugal". Only when the destination comes from the video itself — the publisher's
      -- location is a hint, not a statement.
      (v_dest_from = 'video' AND (
           (h.item_country IS NOT NULL AND h.item_country <> v_dest)
        OR (h.entity_type = 'community_group' AND NOT h.dest_lex_any)
      )) AS conflict
    FROM hydrated h
  ),
  scored AS (
    SELECT j.*,
      (CASE WHEN j.dest_struct THEN 3.0
            WHEN j.biz_country THEN 2.5
            WHEN j.entity_type = 'community_group' AND j.dest_lex_any THEN 3.0
            WHEN j.dest_lex_head THEN 2.0
            WHEN j.dest_lex_any THEN (CASE WHEN j.entity_type IN ('blog_post', 'post') THEN 0.8 ELSE 2.0 END)
            ELSE 0 END) * v_dest_scale
      + CASE WHEN j.origin_match THEN (CASE WHEN j.dest_hit THEN 1.5 ELSE 0.8 END) ELSE 0 END
      + CASE WHEN j.city_match THEN 1.0 ELSE 0 END
      + j.affinity
      + least(1.0, j.term_rank * 10) * 1.5
      + (j.sem_s / 8.0) * 3.0
      + 0.5 * exp(-ln(2) * greatest(0, extract(epoch FROM (now() - COALESCE(j.source_created_at, now()))) / 86400.0) / 90.0)
      AS score,
      (NOT j.conflict AND (
           j.dest_hit
        OR j.origin_match
        OR j.sem_s >= c_sem_floor
        -- Shared words: two of them when the video names a destination the document does
        -- not, one when there is no destination to disagree with.
        OR j.term_hits >= (CASE WHEN v_dest_from = 'video' THEN 2 ELSE 1 END)
        OR (j.affinity > 0 AND v_dest IS NULL)
      )) AS related,
      CASE WHEN j.dest_hit THEN 'destination'
           WHEN j.origin_match THEN 'origin'
           WHEN j.sem_s >= c_sem_floor THEN 'semantic'
           WHEN j.term_hits > 0 THEN 'terms'
           WHEN j.affinity > 0 THEN 'topic'
           ELSE 'popular' END AS why
    FROM judged j
  ),
  capped AS (
    SELECT sc.*,
           row_number() OVER (PARTITION BY sc.entity_type ORDER BY sc.score DESC, sc.source_created_at DESC, sc.entity_id) AS rn
    FROM scored sc
    WHERE (v_basis = 'popular' AND NOT sc.conflict) OR sc.related
  ),
  items AS (
    SELECT c.*
    FROM capped c
    WHERE c.rn <= CASE c.entity_type
      WHEN 'community_group' THEN 8
      WHEN 'job' THEN 4 WHEN 'business' THEN 4 WHEN 'accommodation' THEN 4
      WHEN 'blog_post' THEN 4 WHEN 'post' THEN 4 WHEN 'short' THEN 4
      WHEN 'service' THEN 3 WHEN 'event' THEN 3 WHEN 'scholarship' THEN 3
      ELSE 0 END
  ),
  sections AS (
    SELECT i.entity_type,
           max(i.score) AS top,
           jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
             't', i.entity_type,
             'id', i.entity_id,
             'title', left(i.title, 140),
             'summary', NULLIF(left(btrim(regexp_replace(regexp_replace(
                 replace(replace(replace(COALESCE(i.summary, ''), '&nbsp;', ' '), '&amp;', '&'), '&quot;', '"'),
                 '<[^>]*>', ' ', 'g'), '\s+', ' ', 'g')), 140), ''),
             'category', NULLIF(left(i.category, 60), ''),
             -- For a group the stored country is its members' ORIGIN, so it is sent as
             -- `origin` (the code) and never as the place the group is about.
             'country', CASE WHEN i.item_country IS NOT NULL
                             THEN (SELECT c.name FROM public.countries c WHERE c.id = i.item_country) END,
             'city', NULLIF(left(i.city, 60), ''),
             'thumbnail', i.thumbnail,
             'link', i.link_path,
             'owner', i.owner_id,
             'why', i.why,
             'origin', CASE WHEN i.entity_type = 'community_group' THEN i.country_norm END,
             'created', i.source_created_at
           )) ORDER BY i.score DESC, i.source_created_at DESC, i.entity_id) AS items
    FROM items i
    GROUP BY i.entity_type
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object('key', s2.entity_type, 'items', s2.items)
           ORDER BY s2.top DESC,
                    array_position(ARRAY['job','business','accommodation','community_group','blog_post',
                                         'service','event','scholarship','post','short'], s2.entity_type)),
         '[]'::jsonb)
    INTO v_sections
  FROM sections s2;

  -- A strong semantic hit is a relation to the video's meaning even when no keyword fired.
  SELECT EXISTS (
    SELECT 1
    FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p_semantic) = 'array' THEN p_semantic ELSE '[]'::jsonb END) e
    WHERE jsonb_typeof(e) = 'object'
      AND (e ->> 's') ~ '^[0-9]+(\.[0-9]+)?$'
      AND (e ->> 's')::numeric >= c_sem_floor
  ) INTO v_sem_strong;
  IF v_basis = 'popular' AND v_sem_strong AND v_sections <> '[]'::jsonb THEN v_basis := 'video'; END IF;

  RETURN jsonb_build_object(
    'found', true,
    'v', 1,
    'basis', v_basis,
    'short', jsonb_build_object('id', v_short.id, 'author', v_short.author_user_id),
    'context', jsonb_build_object(
      'destination', CASE WHEN v_dest IS NULL THEN NULL ELSE jsonb_build_object(
        'id', v_dest, 'name', (SELECT c.name FROM public.countries c WHERE c.id = v_dest),
        'iso2', upper(v_dest_code), 'from', v_dest_from, 'link', '/countries/' || v_dest::text) END,
      'origin', CASE WHEN v_origin IS NULL THEN NULL ELSE jsonb_build_object(
        'id', v_origin, 'name', (SELECT c.name FROM public.countries c WHERE c.id = v_origin),
        'iso2', upper(v_origin_code)) END,
      'city', v_city,
      'topics', to_jsonb(v_topics),
      'publisher_topics', to_jsonb(v_pub_topics)
    ),
    'path', v_path,
    'publisher', v_publisher,
    'sections', v_sections,
    'generated_at', now()
  );
END;
$function$;

notify pgrst, 'reload schema';
