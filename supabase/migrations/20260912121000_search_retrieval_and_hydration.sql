-- =====================================================================================
-- Unified search, part 2 of 3: retrieval, batch hydration and autocomplete.
--
-- THE SPLIT THAT MAKES THIS SAFE
-- ------------------------------
-- Two functions, two different security models, on purpose:
--
--   search_candidates_v1  SECURITY DEFINER   "which rows might match?"
--   search_hydrate_v1     SECURITY INVOKER   "which of them may THIS caller see,
--                                             and what do they say right now?"
--
-- The DEFINER half only ever reads search_documents, and only ever returns
-- {type, id, score} triples — no titles, no bodies, no owner ids. It is the local
-- equivalent of an external search index, and it is DEFINER purely because the projection
-- table is deny-all (see part 1); it is not an authorization decision and must never
-- become one.
--
-- The INVOKER half is where authorization actually happens, and it is INVOKER precisely
-- so that every existing RLS policy on all fifteen source tables applies unchanged, under
-- the caller's own JWT. Nothing here re-implements a visibility rule that RLS already
-- expresses. On top of RLS each branch ALSO forces the public-status predicate explicitly
-- (status='approved', is_published, etc.), which is the same defense-in-depth the cached
-- read RPCs use (20260901133000): RLS would additionally admit the caller's own pending
-- row or a moderator's queue, and search results must not vary by staff role.
--
-- WHY THIS IS ONE ROUND TRIP AND NOT N+1
-- --------------------------------------
-- Hydration takes the WHOLE candidate set at once. Candidates are bucketed by type into
-- uuid[] arrays, and each branch of the UNION ALL is a single `id = ANY(array)` index
-- scan. Authors are resolved by ONE join to profiles for every branch at once, not one
-- lookup per result. Engagement numbers are read from the aggregate columns that already
-- exist on the source rows in that same scan — there is no COUNT(*) over an interaction
-- table anywhere in this file. Blocked/muted relationships are resolved by ONE array
-- comparison against rec_excluded_user_ids().
--
-- So: 20 results cost 15 bounded index scans plus one author join inside ONE statement
-- inside ONE PostgREST call. Adding a 16th content type adds a branch, not a round trip.
-- =====================================================================================


-- =====================================================================================
-- RETRIEVAL (lexical tier)
--
-- Strategy C of the planner, and the permanent fallback for Strategy A: when Cloudflare
-- AI Search is unavailable this is what answers, and it is ONE indexed lookup against ONE
-- table. That is the whole point of the projection — a Cloudflare outage must never turn
-- into a fan-out across fifteen Supabase tables.
-- =====================================================================================
CREATE OR REPLACE FUNCTION public.search_candidates_v1(
  p_query        text,
  p_types        text[]  DEFAULT NULL,
  p_country      text    DEFAULT NULL,
  p_city         text    DEFAULT NULL,
  p_category     text    DEFAULT NULL,
  p_type_weights jsonb   DEFAULT '{}'::jsonb,
  p_limit        integer DEFAULT 40,
  p_offset       integer DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_uid      uuid := (SELECT auth.uid());
  v_term     text;
  v_like     text;
  v_query    tsquery;
  v_excluded uuid[];
  v_limit    integer := greatest(1, least(coalesce(p_limit, 40), 100));
  v_offset   integer := greatest(0, least(coalesce(p_offset, 0), 500));
  v_country  text := nullif(public.paths_normalize_text(coalesce(p_country, '')), '');
  v_city     text := nullif(public.paths_normalize_text(coalesce(p_city, '')), '');
  v_category text := nullif(public.paths_normalize_text(coalesce(p_category, '')), '');
BEGIN
  -- Search is an authenticated surface. anon holds no grants anywhere in this database
  -- (see the 2026-08-27 lockdown), so this is the same answer RLS would give, said early.
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  v_term := public.paths_normalize_text(btrim(coalesce(p_query, '')));
  IF length(v_term) < 2 THEN RETURN '[]'::jsonb; END IF;
  v_term := left(v_term, 200);

  -- LIKE pattern built from an ESCAPED literal. Passing the raw term would let '%' and
  -- '_' turn a search into an enumeration of the whole projection — the same escaping
  -- search_profiles() already does, for the same reason.
  v_like := replace(replace(replace(v_term, '\', '\\'), '%', '\%'), '_', '\_');

  -- websearch_to_tsquery never raises on malformed input (unlike to_tsquery), so a
  -- pathological query string degrades to "no lexemes" instead of an error the caller
  -- could use to probe the backend.
  v_query := websearch_to_tsquery('simple'::regconfig, v_term);

  v_excluded := public.rec_excluded_user_ids(v_uid);

  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object('t', x.entity_type, 'id', x.entity_id, 's', round(x.score, 5))
                     ORDER BY x.score DESC, x.entity_type, x.entity_id)
      FROM (
        SELECT d.entity_type, d.entity_id,
               (
                 -- Exact name match dominates everything. "Maria Fernandes" must return
                 -- Maria Fernandes, not a viral post that mentions her.
                 CASE WHEN d.title_norm = v_term THEN 6.0 ELSE 0 END
                 -- Name prefix: the autocomplete-style intent, still very strong.
               + CASE WHEN d.title_norm LIKE v_like || '%' THEN 3.0 ELSE 0 END
                 -- Name contains.
               + CASE WHEN d.title_norm LIKE '%' || v_like || '%' THEN 1.5 ELSE 0 END
                 -- Body phrase match.
               + CASE WHEN d.search_text LIKE '%' || v_like || '%' THEN 1.0 ELSE 0 END
                 -- Token relevance over the whole haystack.
               + CASE WHEN v_query IS NOT NULL THEN coalesce(ts_rank_cd(d.lexeme, v_query), 0) * 4.0 ELSE 0 END
                 -- Fuzzy: misspellings and partial words.
               + coalesce(public.similarity(d.title_norm, v_term), 0) * 2.0
                 -- The query planner's per-type weight. Server-controlled, never a raw
                 -- caller value: the Worker builds it from a closed registry.
               + coalesce((p_type_weights ->> d.entity_type)::numeric, 0)
                 -- Mild freshness tiebreak, capped at 0.5 so recency can never outrank
                 -- relevance. A viral unrelated post must not beat a matching job.
               + least(0.5, greatest(0, 0.5 - (extract(epoch FROM (now() - d.source_updated_at)) / 31536000.0) * 0.5))
               ) AS score
          FROM public.search_documents d
         WHERE d.deleted_at IS NULL
           AND d.visibility = 'public'
           AND (p_types IS NULL OR array_length(p_types, 1) IS NULL OR d.entity_type = ANY (p_types))
           AND (v_country  IS NULL OR public.paths_normalize_text(coalesce(d.country, ''))  = v_country)
           AND (v_city     IS NULL OR public.paths_normalize_text(coalesce(d.city, ''))     = v_city)
           AND (v_category IS NULL OR public.paths_normalize_text(coalesce(d.category, '')) = v_category)
           -- Blocked and muted people's content never becomes a candidate. Hydration
           -- repeats this check, because AI Search candidates do not pass through here.
           AND (d.owner_id IS NULL OR NOT (d.owner_id = ANY (v_excluded)))
           AND (
                (v_query IS NOT NULL AND d.lexeme @@ v_query)
             OR d.title_norm LIKE '%' || v_like || '%'
             OR d.search_text LIKE '%' || v_like || '%'
             OR d.title_norm % v_term
           )
         ORDER BY score DESC, d.entity_type, d.entity_id
         LIMIT v_limit OFFSET v_offset
      ) x
  ), '[]'::jsonb);
END;
$function$;

REVOKE ALL ON FUNCTION public.search_candidates_v1(text, text[], text, text, text, jsonb, integer, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.search_candidates_v1(text, text[], text, text, text, jsonb, integer, integer) FROM anon;
GRANT EXECUTE ON FUNCTION public.search_candidates_v1(text, text[], text, text, text, jsonb, integer, integer) TO authenticated;

COMMENT ON FUNCTION public.search_candidates_v1(text, text[], text, text, text, jsonb, integer, integer) IS
  'Lexical candidate retrieval over the search projection. Returns {type,id,score} references ONLY - never content, never an authorization decision. DEFINER solely because the projection table is deny-all.';


-- =====================================================================================
-- BATCH AUTHORIZATION + HYDRATION.
--
-- The single authoritative database operation of a search request. Everything a result
-- page needs - current records, RLS, visibility, block state, authors, engagement - comes
-- out of this one statement.
--
-- SECURITY INVOKER (the default, stated by omission of SECURITY DEFINER) is the whole
-- point: the caller's JWT drives every RLS policy below. Do not convert this to DEFINER.
-- =====================================================================================
CREATE OR REPLACE FUNCTION public.search_hydrate_v1(p_candidates jsonb)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_excluded uuid[];
  v_result jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  IF p_candidates IS NULL OR jsonb_typeof(p_candidates) <> 'array' THEN
    RETURN '[]'::jsonb;
  END IF;

  v_excluded := public.rec_excluded_user_ids(v_uid);

  WITH cand AS (
    -- Bounded before anything else touches it. 200 is well above any legitimate page's
    -- oversampled candidate set and stops a crafted payload becoming a bulk read.
    SELECT (c.value ->> 't')::text AS t,
           (c.value ->> 'id')::uuid AS id,
           coalesce((c.value ->> 's')::numeric, 0) AS retrieval_score
      FROM jsonb_array_elements(p_candidates) WITH ORDINALITY AS c(value, ord)
     WHERE jsonb_typeof(c.value) = 'object'
       AND c.value ? 't' AND c.value ? 'id'
     ORDER BY c.ord
     LIMIT 200
  ),
  ids AS (
    SELECT t, array_agg(DISTINCT id) AS id_list FROM cand GROUP BY t
  ),
  bucket AS (
    SELECT
      (SELECT id_list FROM ids WHERE t = 'profile')         AS profile_ids,
      (SELECT id_list FROM ids WHERE t = 'post')            AS post_ids,
      (SELECT id_list FROM ids WHERE t = 'community_group') AS group_ids,
      (SELECT id_list FROM ids WHERE t = 'business')        AS business_ids,
      (SELECT id_list FROM ids WHERE t = 'service')         AS service_ids,
      (SELECT id_list FROM ids WHERE t = 'job')             AS job_ids,
      (SELECT id_list FROM ids WHERE t = 'accommodation')   AS accommodation_ids,
      (SELECT id_list FROM ids WHERE t = 'scholarship')     AS scholarship_ids,
      (SELECT id_list FROM ids WHERE t = 'event')           AS event_ids,
      (SELECT id_list FROM ids WHERE t = 'market_item')     AS market_ids,
      (SELECT id_list FROM ids WHERE t = 'short')           AS short_ids,
      (SELECT id_list FROM ids WHERE t = 'blog_post')       AS blog_ids,
      (SELECT id_list FROM ids WHERE t = 'help_request')    AS help_ids,
      (SELECT id_list FROM ids WHERE t = 'turismo_journey') AS journey_ids,
      (SELECT id_list FROM ids WHERE t = 'country')         AS country_ids
  ),
  hydrated AS (
    SELECT 'profile'::text AS t, p.id, p.full_name AS title, p.bio AS description,
           p.avatar_url AS thumbnail, '/profile/' || p.id::text AS link,
           nullif(concat_ws(', ', p.current_city, p.country), '') AS location,
           p.profession AS category, p.created_at,
           p.id AS author_id,
           jsonb_build_object('companions', p.companions_count,
                              'accompanying', p.accompanying_count) AS metrics,
           '{}'::jsonb AS meta
      FROM public.profiles p, bucket b
     WHERE p.id = ANY (coalesce(b.profile_ids, '{}'::uuid[]))
       AND NOT coalesce(p.is_banned, false)
       AND coalesce(p.status, 'active') = 'active'
       AND (p.deactivated_until IS NULL OR p.deactivated_until < now())

    UNION ALL
    SELECT 'post', po.id,
           coalesce(nullif(btrim(po.title), ''), left(coalesce(po.content, ''), 120)),
           left(coalesce(po.content, ''), 400), po.image_url,
           '/post/' || po.id::text, NULL, NULL, po.created_at, po.author_id,
           jsonb_build_object('likes', po.likes_count, 'comments', po.comments_count,
                              'reposts', po.reposts_count),
           jsonb_build_object('isTurismo', coalesce(po.is_turismo, false))
      FROM public.posts po, bucket b
     WHERE po.id = ANY (coalesce(b.post_ids, '{}'::uuid[]))
       AND po.status = 'approved'

    UNION ALL
    SELECT 'community_group', g.id, g.name, g.description, g.banner_url,
           '/chat-group/' || g.id::text, g.country_code, g.category, g.created_at,
           g.created_by,
           jsonb_build_object('members', coalesce(g.members_count, g.member_count, 0)),
           jsonb_build_object('flag', g.flag)
      FROM public.community_groups g, bucket b
     WHERE g.id = ANY (coalesce(b.group_ids, '{}'::uuid[]))

    UNION ALL
    SELECT 'business', bp.id, coalesce(bp.business_name, bp.name), bp.bio, bp.logo_url,
           '/specialists/' || bp.id::text, bp.address,
           coalesce(bp.category, bp.categories[1]), bp.created_at, bp.owner_id,
           jsonb_build_object('followers', bp.followers_count, 'reviews', bp.reviews_count),
           jsonb_build_object('verified', coalesce(bp.is_verified, false),
                              'publicId', bp.public_id)
      FROM public.business_profiles bp, bucket b
     WHERE bp.id = ANY (coalesce(b.business_ids, '{}'::uuid[]))
       AND bp.status = 'active'
       AND (bp.deactivated_until IS NULL OR bp.deactivated_until < now())

    UNION ALL
    SELECT 'service', s.id, coalesce(nullif(btrim(s.title), ''), s.name), s.description,
           NULL, '/specialists/' || coalesce(s.business_id::text, '') || '?tab=menu',
           NULL, NULL, s.created_at, bp2.owner_id,
           '{}'::jsonb,
           jsonb_build_object('price', s.price, 'currency', s.currency,
                              'duration', s.duration, 'businessId', s.business_id)
      FROM public.services s
      LEFT JOIN public.business_profiles bp2 ON bp2.id = s.business_id
      CROSS JOIN bucket b
     WHERE s.id = ANY (coalesce(b.service_ids, '{}'::uuid[]))
       AND s.status = 'active'

    UNION ALL
    SELECT 'job', j.id, j.title, left(coalesce(j.description, ''), 400), NULL,
           '/jobs/' || j.id::text, nullif(concat_ws(', ', j.location, j.country), ''),
           NULL, j.created_at, j.author_id, '{}'::jsonb, '{}'::jsonb
      FROM public.jobs j, bucket b
     WHERE j.id = ANY (coalesce(b.job_ids, '{}'::uuid[]))

    UNION ALL
    SELECT 'accommodation', a.id, a.title, left(coalesce(a.description, ''), 400),
           (coalesce(a.images, '{}'::text[]))[1], '/accommodations/' || a.id::text,
           nullif(concat_ws(', ', a.location_city, a.location_country), ''),
           a.property_type, a.created_at, a.owner_id, '{}'::jsonb,
           jsonb_build_object('price', a.price, 'currency', a.currency,
                              'rooms', a.rooms, 'bathrooms', a.bathrooms)
      FROM public.accommodations a, bucket b
     WHERE a.id = ANY (coalesce(b.accommodation_ids, '{}'::uuid[]))
       AND a.status = 'active'

    UNION ALL
    SELECT 'scholarship', sc.id, sc.title, left(coalesce(sc.requirements, ''), 400), NULL,
           '/statistics/' || sc.id::text, sc.country, sc.education_level, sc.created_at,
           NULL, '{}'::jsonb,
           jsonb_build_object('provider', sc.provider, 'deadline', sc.deadline,
                              'fundingType', sc.funding_type)
      FROM public.scholarships sc, bucket b
     WHERE sc.id = ANY (coalesce(b.scholarship_ids, '{}'::uuid[]))

    UNION ALL
    SELECT 'event', e.id, e.title, left(coalesce(e.description, ''), 400), NULL,
           '/eventos/' || e.id::text, nullif(concat_ws(', ', e.city, co.name), ''),
           e.category, e.created_at, e.organizer_id,
           jsonb_build_object('participants', e.participant_count),
           jsonb_build_object('eventDate', e.event_date, 'venue', e.venue_name)
      FROM public.events e
      LEFT JOIN public.countries co ON co.id = e.country_id
      CROSS JOIN bucket b
     WHERE e.id = ANY (coalesce(b.event_ids, '{}'::uuid[]))

    UNION ALL
    SELECT 'market_item', m.id, m.name, left(coalesce(m.description, ''), 400), m.image,
           '/market', NULL, m.category, m.created_at, m.seller_id,
           jsonb_build_object('sales', m.sales_count, 'rating', m.rating),
           jsonb_build_object('price', m.price, 'isDigital', coalesce(m.is_digital, false))
      FROM public.market_items m, bucket b
     WHERE m.id = ANY (coalesce(b.market_ids, '{}'::uuid[]))
       AND m.status = 'active'

    UNION ALL
    SELECT 'short', sh.id, coalesce(nullif(btrim(sh.caption), ''), 'Short'),
           left(coalesce(sh.caption, ''), 400), NULL, '/shorts/' || sh.id::text,
           co2.name, sh.category, sh.created_at, sh.author_user_id,
           jsonb_build_object('views', sh.views_count, 'likes', sh.likes_count,
                              'comments', sh.comments_count),
           jsonb_build_object('durationSeconds', sh.duration_seconds)
      FROM public.shorts sh
      LEFT JOIN public.countries co2 ON co2.id = sh.country_id
      CROSS JOIN bucket b
     WHERE sh.id = ANY (coalesce(b.short_ids, '{}'::uuid[]))
       AND sh.status = 'published'
       AND sh.moderation_status = 'approved'
       AND sh.deleted_at IS NULL
       AND sh.visibility = 'public'

    UNION ALL
    SELECT 'blog_post', bl.id, bl.title,
           coalesce(bl.summary, left(coalesce(bl.content, ''), 400)), bl.cover_image,
           '/blog?slug=' || coalesce(bl.slug, bl.id::text), NULL, bl.category,
           bl.created_at, bl.author_id, '{}'::jsonb,
           jsonb_build_object('isNews', coalesce(bl.is_news, false),
                              'readTime', bl.read_time, 'authorName', bl.author_name)
      FROM public.blog_posts bl, bucket b
     WHERE bl.id = ANY (coalesce(b.blog_ids, '{}'::uuid[]))
       AND bl.is_published = true

    UNION ALL
    SELECT 'help_request', h.id, h.title, left(coalesce(h.description, ''), 400), NULL,
           '/ajuda-comunidade/' || h.id::text, NULL,
           coalesce(h.category, h.category_other), h.created_at, h.requester_id,
           '{}'::jsonb,
           jsonb_build_object('targetAmount', h.target_amount, 'currency', h.currency,
                              'status', h.status)
      FROM public.community_help_requests h, bucket b
     WHERE h.id = ANY (coalesce(b.help_ids, '{}'::uuid[]))
       AND h.status IN ('active', 'goal_reached')
       -- Soft delete is NOT expressed in this table's RLS policy (which admits any
       -- active/goal_reached row), so hydration has to state it. Without this line a
       -- leader-deleted help request stays searchable even though its page is gone.
       AND h.deleted_at IS NULL

    UNION ALL
    SELECT 'turismo_journey', tj.id, tj.title, left(coalesce(tj.description, ''), 400),
           tj.media_url, '/turismo/jornada/' || tj.id::text, NULL, NULL, tj.created_at,
           tj.user_id,
           jsonb_build_object('likes', tj.likes_count, 'comments', tj.comments_count),
           '{}'::jsonb
      FROM public.turismo_journeys tj, bucket b
     WHERE tj.id = ANY (coalesce(b.journey_ids, '{}'::uuid[]))
       AND tj.status = 'published'

    UNION ALL
    SELECT 'country', c.id, c.name, NULL, NULL, '/countries/' || c.id::text, c.name,
           NULL, NULL, NULL, '{}'::jsonb, '{}'::jsonb
      FROM public.countries c, bucket b
     WHERE c.id = ANY (coalesce(b.country_ids, '{}'::uuid[]))
  )
  SELECT coalesce(jsonb_agg(row_to_json(r)::jsonb ORDER BY r.relevance DESC, r.t, r.id), '[]'::jsonb)
    INTO v_result
    FROM (
      SELECT h.t AS type, h.id, h.title, h.description, h.thumbnail, h.link,
             h.location, h.category, h.created_at AS "createdAt", h.metrics, h.meta,
             c.retrieval_score AS relevance,
             -- ONE author join for every content type at once. This is the line that
             -- replaces "20 results -> 20 profile requests".
             CASE WHEN au.id IS NULL THEN NULL ELSE
               jsonb_build_object('id', au.id, 'name', au.full_name, 'avatar', au.avatar_url)
             END AS author,
             h.t, h.id AS raw_id
        FROM hydrated h
        JOIN cand c ON c.t = h.t AND c.id = h.id
        LEFT JOIN public.profiles au
               ON au.id = h.author_id
              AND NOT coalesce(au.is_banned, false)
              AND coalesce(au.status, 'active') = 'active'
       -- Repeated here, not only in retrieval: candidates supplied by Cloudflare AI Search
       -- never pass through search_candidates_v1, so this is the layer that actually
       -- guarantees a blocked or muted person's content cannot be returned.
       WHERE h.author_id IS NULL OR NOT (h.author_id = ANY (v_excluded))
    ) r;

  RETURN v_result;
END;
$function$;

REVOKE ALL ON FUNCTION public.search_hydrate_v1(jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.search_hydrate_v1(jsonb) FROM anon;
GRANT EXECUTE ON FUNCTION public.search_hydrate_v1(jsonb) TO authenticated;

COMMENT ON FUNCTION public.search_hydrate_v1(jsonb) IS
  'The ONE authoritative database operation of a search request. SECURITY INVOKER so every source table RLS policy applies under the caller JWT; additionally forces each public-status predicate. Set-based: candidates bucketed into uuid[] per type, one index scan per type, one author join, engagement read from existing aggregate columns. Never convert to SECURITY DEFINER.';


-- =====================================================================================
-- Strategy A/C entry point: candidate retrieval AND hydration in ONE round trip.
--
-- The Worker calls exactly this when Cloudflare AI Search is unavailable or when the
-- planner chose the structured/vertical strategy. When AI Search IS used, the Worker
-- calls search_hydrate_v1 directly with the candidates the index returned - still one
-- database round trip.
-- =====================================================================================
CREATE OR REPLACE FUNCTION public.search_query_v1(
  p_query        text,
  p_types        text[]  DEFAULT NULL,
  p_country      text    DEFAULT NULL,
  p_city         text    DEFAULT NULL,
  p_category     text    DEFAULT NULL,
  p_type_weights jsonb   DEFAULT '{}'::jsonb,
  p_limit        integer DEFAULT 40,
  p_offset       integer DEFAULT 0
)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT public.search_hydrate_v1(
    public.search_candidates_v1(
      p_query, p_types, p_country, p_city, p_category, p_type_weights, p_limit, p_offset
    )
  );
$function$;

REVOKE ALL ON FUNCTION public.search_query_v1(text, text[], text, text, text, jsonb, integer, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.search_query_v1(text, text[], text, text, text, jsonb, integer, integer) FROM anon;
GRANT EXECUTE ON FUNCTION public.search_query_v1(text, text[], text, text, text, jsonb, integer, integer) TO authenticated;


-- =====================================================================================
-- AUTOCOMPLETE.
--
-- Deliberately NOT the search pipeline with a small limit. It touches ONE table, does no
-- hydration, no source-table joins, no author resolution and no engagement reads — a
-- prefix/fuzzy scan of title_norm on search_documents_title_trgm_idx and nothing else.
-- That is what makes it affordable at typing speed.
--
-- It is safe to serve straight from the projection because the projection is maintained
-- transactionally (part 1): a row that stops being publicly visible leaves it in the same
-- transaction, so a suggestion cannot outlive its subject. Blocked and muted owners are
-- still excluded here, which is also why the result is per-viewer and is NOT placed in a
-- shared cache.
-- =====================================================================================
CREATE OR REPLACE FUNCTION public.search_suggest_v1(
  p_prefix text,
  p_types  text[]  DEFAULT NULL,
  p_limit  integer DEFAULT 8
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_term text;
  v_like text;
  v_excluded uuid[];
  v_limit integer := greatest(1, least(coalesce(p_limit, 8), 10));
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  v_term := left(public.paths_normalize_text(btrim(coalesce(p_prefix, ''))), 80);
  IF length(v_term) < 2 THEN RETURN '[]'::jsonb; END IF;
  v_like := replace(replace(replace(v_term, '\', '\\'), '%', '\%'), '_', '\_');

  v_excluded := public.rec_excluded_user_ids(v_uid);

  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object(
             'type', x.entity_type, 'id', x.entity_id, 'title', x.title,
             'thumbnail', x.thumbnail, 'link', x.link_path, 'category', x.category)
           ORDER BY x.rank, x.title)
      FROM (
        SELECT d.entity_type, d.entity_id, d.title, d.thumbnail, d.link_path, d.category,
               CASE WHEN d.title_norm = v_term THEN 0
                    WHEN d.title_norm LIKE v_like || '%' THEN 1
                    WHEN d.title_norm LIKE '%' || v_like || '%' THEN 2
                    ELSE 3 END AS rank
          FROM public.search_documents d
         WHERE d.deleted_at IS NULL
           AND d.visibility = 'public'
           AND (p_types IS NULL OR array_length(p_types, 1) IS NULL OR d.entity_type = ANY (p_types))
           AND (d.owner_id IS NULL OR NOT (d.owner_id = ANY (v_excluded)))
           AND (d.title_norm LIKE '%' || v_like || '%' OR d.title_norm % v_term)
         ORDER BY rank, d.title
         LIMIT v_limit
      ) x
  ), '[]'::jsonb);
END;
$function$;

REVOKE ALL ON FUNCTION public.search_suggest_v1(text, text[], integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.search_suggest_v1(text, text[], integer) FROM anon;
GRANT EXECUTE ON FUNCTION public.search_suggest_v1(text, text[], integer) TO authenticated;

COMMENT ON FUNCTION public.search_suggest_v1(text, text[], integer) IS
  'Autocomplete. ONE index scan over the search projection - no hydration, no source joins, no author or engagement reads. Per-viewer (blocked/muted owners excluded), therefore deliberately not shared-cached.';

NOTIFY pgrst, 'reload schema';
