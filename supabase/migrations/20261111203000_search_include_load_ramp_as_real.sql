-- Treat load-ramp capacity accounts as real members for Search and the staff people list.
-- They already live in profiles; excluding them hid ~778k people from capacity measurement.
-- Short Search queries stay affordable by skipping body %-substring scans under 4 characters.

-- 1) Index every active profile again (including load-ramp).
DO $patch$
DECLARE
  v_def text := pg_get_functiondef('public.search_project_entity(text, uuid)'::regprocedure);
  v_old text := $old$NOT coalesce(p.is_banned, false)
               AND coalesce(p.status, 'active') = 'active'
               AND (p.deactivated_until IS NULL OR p.deactivated_until < now())
               AND (p.email IS NULL OR p.email NOT LIKE 'load-ramp-%@himmih.internal')$old$;
  v_new text := $new$NOT coalesce(p.is_banned, false)
               AND coalesce(p.status, 'active') = 'active'
               AND (p.deactivated_until IS NULL OR p.deactivated_until < now())$new$;
BEGIN
  IF position(v_old in v_def) = 0 THEN
    IF position('load-ramp-%@himmih.internal' in v_def) = 0 THEN
      RAISE NOTICE 'search_project_entity already indexes load-ramp profiles';
    ELSE
      RAISE EXCEPTION 'search_project_entity load-ramp exclusion clause not found; refusing patch';
    END IF;
  ELSE
    v_def := replace(v_def, v_old, v_new);
    EXECUTE v_def;
  END IF;
END
$patch$;

-- 2) Short queries: prefix + fuzzy + lexeme on title only (uses title_trgm / lexeme indexes).
-- Long queries keep the previous contains/body match behaviour.
CREATE OR REPLACE FUNCTION public.search_candidates_v1(
  p_query text,
  p_types text[] DEFAULT NULL::text[],
  p_country text DEFAULT NULL::text,
  p_city text DEFAULT NULL::text,
  p_category text DEFAULT NULL::text,
  p_type_weights jsonb DEFAULT '{}'::jsonb,
  p_limit integer DEFAULT 40,
  p_offset integer DEFAULT 0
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
  v_short    boolean;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  v_term := public.paths_normalize_text(btrim(coalesce(p_query, '')));
  IF length(v_term) < 2 THEN RETURN '[]'::jsonb; END IF;
  v_term := left(v_term, 200);
  v_short := length(v_term) < 4;

  v_like := replace(replace(replace(v_term, '\', '\\'), '%', '\%'), '_', '\_');
  v_query := websearch_to_tsquery('simple'::regconfig, v_term);
  v_excluded := public.rec_excluded_user_ids(v_uid);

  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object('t', x.entity_type, 'id', x.entity_id,
                                        's', round(x.score::numeric, 5))
                     ORDER BY x.score DESC, x.entity_type, x.entity_id)
      FROM (
        SELECT d.entity_type, d.entity_id,
               (
                 CASE WHEN d.title_norm = v_term THEN 6.0 ELSE 0 END
               + CASE WHEN d.title_norm LIKE v_like || '%' THEN 3.0 ELSE 0 END
               + CASE WHEN (NOT v_short) AND d.title_norm LIKE '%' || v_like || '%' THEN 1.5 ELSE 0 END
               + CASE WHEN (NOT v_short) AND d.search_text LIKE '%' || v_like || '%' THEN 1.0 ELSE 0 END
               + CASE WHEN v_query IS NOT NULL THEN coalesce(ts_rank_cd(d.lexeme, v_query), 0) * 4.0 ELSE 0 END
               + coalesce(public.similarity(d.title_norm, v_term), 0) * 2.0
               + coalesce((p_type_weights ->> d.entity_type)::numeric, 0)
               + least(0.5, greatest(0, 0.5 - (extract(epoch FROM (now() - d.source_updated_at)) / 31536000.0) * 0.5))
               ) AS score
          FROM public.search_documents d
         WHERE d.deleted_at IS NULL
           AND d.visibility = 'public'
           AND (p_types IS NULL OR array_length(p_types, 1) IS NULL OR d.entity_type = ANY (p_types))
           AND (v_country  IS NULL OR public.paths_normalize_text(coalesce(d.country, ''))  = v_country)
           AND (v_city     IS NULL OR public.paths_normalize_text(coalesce(d.city, ''))     = v_city)
           AND (v_category IS NULL OR public.paths_normalize_text(coalesce(d.category, '')) = v_category)
           AND (d.owner_id IS NULL OR NOT (d.owner_id = ANY (v_excluded)))
           AND (
                CASE
                  WHEN v_short THEN
                       (v_query IS NOT NULL AND d.lexeme @@ v_query)
                    OR d.title_norm LIKE v_like || '%'
                    OR d.title_norm % v_term
                  ELSE
                       (v_query IS NOT NULL AND d.lexeme @@ v_query)
                    OR d.title_norm LIKE '%' || v_like || '%'
                    OR d.search_text LIKE '%' || v_like || '%'
                    OR d.title_norm % v_term
                END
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
  'Lexical candidate retrieval over the search projection. Short terms (<4) use title prefix/fuzzy only so ~780k real profiles stay searchable without Worker timeouts.';

-- 3) Staff Utilizadores lists every profile (including load-ramp). Estimated total when unfiltered.
DROP INDEX IF EXISTS public.profiles_console_people_created_at;

CREATE INDEX IF NOT EXISTS profiles_console_people_created_at
  ON public.profiles (created_at DESC NULLS LAST);

CREATE OR REPLACE FUNCTION public.console_list_people(
  p_page int DEFAULT 0,
  p_page_size int DEFAULT 25,
  p_status text DEFAULT 'all',
  p_search text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $fn$
DECLARE
  v_ok boolean;
  v_limit int;
  v_offset int;
  v_term text;
  v_rows jsonb;
  v_unfiltered boolean;
BEGIN
  v_ok := coalesce(public.is_admin(), false)
    OR coalesce(public.worker_has_permission('users'), false)
    OR coalesce(public.worker_has_permission('deactivated'), false);
  IF NOT v_ok THEN
    RAISE EXCEPTION 'not authorized' USING ERRCODE = '42501';
  END IF;

  v_limit := least(greatest(coalesce(p_page_size, 25), 1), 50);
  v_offset := greatest(coalesce(p_page, 0), 0) * v_limit;
  v_term := nullif(trim(both FROM coalesce(p_search, '')), '');
  IF v_term IS NOT NULL AND char_length(v_term) > 80 THEN
    v_term := left(v_term, 80);
  END IF;
  v_unfiltered := (v_term IS NULL AND coalesce(p_status, 'all') = 'all');

  WITH base AS (
    SELECT
      p.id,
      p.full_name,
      p.email,
      p.avatar_url,
      p.status,
      p.is_banned,
      p.created_at,
      p.deactivated_until,
      p.username
    FROM public.profiles p
    WHERE (
        CASE
          WHEN coalesce(p_status, 'all') = 'banned' THEN (p.is_banned IS TRUE OR p.status = 'banned')
          WHEN coalesce(p_status, 'all') = 'all' THEN TRUE
          ELSE (p.status = p_status AND coalesce(p.is_banned, false) IS NOT TRUE)
        END
      )
      AND (
        v_term IS NULL
        OR p.full_name ILIKE '%' || v_term || '%'
        OR p.email ILIKE '%' || v_term || '%'
        OR p.username ILIKE '%' || v_term || '%'
      )
  ),
  counted AS (
    SELECT CASE
      WHEN v_unfiltered THEN (
        SELECT greatest(reltuples::bigint, 0)
        FROM pg_class
        WHERE oid = 'public.profiles'::regclass
      )
      ELSE (SELECT count(*)::bigint FROM base)
    END AS n
  ),
  page AS (
    SELECT
      b.id,
      b.full_name,
      b.email,
      b.avatar_url,
      CASE WHEN b.is_banned IS TRUE THEN 'banned' ELSE coalesce(b.status, 'active') END AS status,
      b.created_at,
      b.deactivated_until
    FROM base b
    ORDER BY b.created_at DESC NULLS LAST, b.id DESC
    LIMIT v_limit
    OFFSET v_offset
  )
  SELECT jsonb_build_object(
    'total', (SELECT n FROM counted),
    'rows', coalesce((SELECT jsonb_agg(to_jsonb(page) ORDER BY created_at DESC NULLS LAST, id DESC) FROM page), '[]'::jsonb)
  )
  INTO v_rows;

  RETURN v_rows;
END;
$fn$;

REVOKE ALL ON FUNCTION public.console_list_people(int, int, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.console_list_people(int, int, text, text) TO authenticated;

COMMENT ON FUNCTION public.console_list_people(int, int, text, text) IS
  'Staff Utilizadores list: all profiles including capacity load-ramp accounts; estimated total when unfiltered; authz via is_admin/worker users|deactivated.';

-- 4) Batched reindex helper for the ~778k profiles purged earlier.
CREATE OR REPLACE FUNCTION public.search_reindex_profiles_batch(
  p_batch_size integer DEFAULT 5000,
  p_after_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $fn$
DECLARE
  v_limit int := least(greatest(coalesce(p_batch_size, 5000), 1), 20000);
  v_inserted int := 0;
  v_next uuid;
BEGIN
  WITH candidates AS (
    SELECT p.id
    FROM public.profiles p
    WHERE NOT coalesce(p.is_banned, false)
      AND coalesce(p.status, 'active') = 'active'
      AND (p.deactivated_until IS NULL OR p.deactivated_until < now())
      AND (p_after_id IS NULL OR p.id > p_after_id)
      AND NOT EXISTS (
        SELECT 1
        FROM public.search_documents d
        WHERE d.entity_type = 'profile'
          AND d.entity_id = p.id
          AND d.deleted_at IS NULL
      )
    ORDER BY p.id
    LIMIT v_limit
  ),
  upserted AS (
    INSERT INTO public.search_documents AS d (
      entity_type, entity_id, owner_id, title, title_norm, summary, search_text,
      category, country, city, language, visibility, thumbnail, link_path,
      source_created_at, source_updated_at, deleted_at
    )
    SELECT
      'profile',
      p.id,
      p.id,
      public.search_doc_clip(coalesce(nullif(btrim(p.full_name), ''), '-'), 200),
      public.search_doc_clip(
        public.search_doc_norm(VARIADIC ARRAY[coalesce(nullif(btrim(p.full_name), ''), '-')]),
        200
      ),
      nullif(public.search_doc_clip(p.bio, 300), ''),
      public.search_doc_norm(VARIADIC ARRAY[
        coalesce(nullif(btrim(p.full_name), ''), '-'),
        coalesce(p.bio, ''),
        concat_ws(
          ' ',
          p.username,
          p.profession,
          array_to_string(coalesce(p.interests, '{}'::text[]), ' '),
          array_to_string(coalesce(p.spoken_languages, '{}'::text[]), ' ')
        ),
        coalesce(p.profession, ''),
        coalesce(p.country, p.origin_country, ''),
        coalesce(p.current_city, p.origin_city, '')
      ]),
      nullif(public.search_doc_clip(p.profession, 120), ''),
      nullif(public.search_doc_clip(coalesce(p.country, p.origin_country), 120), ''),
      nullif(public.search_doc_clip(coalesce(p.current_city, p.origin_city), 120), ''),
      nullif(public.search_doc_clip(p.preferred_language, 40), ''),
      'public',
      nullif(public.search_doc_clip(p.avatar_url, 1000), ''),
      public.search_doc_clip('/profile/' || p.id::text, 400),
      p.created_at,
      p.created_at,
      NULL
    FROM public.profiles p
    JOIN candidates c ON c.id = p.id
    ON CONFLICT (entity_type, entity_id) DO UPDATE SET
      owner_id          = EXCLUDED.owner_id,
      title             = EXCLUDED.title,
      title_norm        = EXCLUDED.title_norm,
      summary           = EXCLUDED.summary,
      search_text       = EXCLUDED.search_text,
      category          = EXCLUDED.category,
      country           = EXCLUDED.country,
      city              = EXCLUDED.city,
      language          = EXCLUDED.language,
      visibility        = EXCLUDED.visibility,
      thumbnail         = EXCLUDED.thumbnail,
      link_path         = EXCLUDED.link_path,
      source_created_at = EXCLUDED.source_created_at,
      source_updated_at = EXCLUDED.source_updated_at,
      doc_version = CASE
        WHEN d.search_text IS DISTINCT FROM EXCLUDED.search_text
          OR d.title      IS DISTINCT FROM EXCLUDED.title
          OR d.thumbnail  IS DISTINCT FROM EXCLUDED.thumbnail
          OR d.link_path  IS DISTINCT FROM EXCLUDED.link_path
          OR d.visibility IS DISTINCT FROM EXCLUDED.visibility
          OR d.deleted_at IS NOT NULL
        THEN nextval('public.search_doc_version_seq')
        ELSE d.doc_version
      END,
      deleted_at = NULL
    RETURNING d.entity_id
  )
  SELECT count(*)::int, max(entity_id::text)::uuid
    INTO v_inserted, v_next
  FROM upserted;

  RETURN jsonb_build_object(
    'inserted', coalesce(v_inserted, 0),
    'next_after_id', to_jsonb(v_next),
    'done', coalesce(v_inserted, 0) = 0
  );
END;
$fn$;

REVOKE ALL ON FUNCTION public.search_reindex_profiles_batch(integer, uuid) FROM PUBLIC, anon, authenticated;
