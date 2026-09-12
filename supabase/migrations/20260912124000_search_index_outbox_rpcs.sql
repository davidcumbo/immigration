-- =====================================================================================
-- Unified search, part 3 of 3: the indexing outbox RPCs.
--
-- THE OUTBOX IS NOT A TABLE. search_documents.doc_version vs indexed_version IS the queue:
-- a row whose current version is not the version the external index holds is, by
-- definition, pending. No second table, no second source of truth, and the enqueue happens
-- inside the same transaction as the content write (the registry triggers in part 1).
--
-- SERVICE-ROLE ONLY. These two functions are the INDEXING path, deliberately separated
-- from the QUERY path: indexing must read rows with no user session, so it runs with a
-- privileged credential. Neither is EXECUTE-able by anon or authenticated, so no browser
-- can reach them, and nothing on the query path calls them.
-- =====================================================================================

CREATE OR REPLACE FUNCTION public.search_index_pending(p_limit integer DEFAULT 100)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'entity_type', d.entity_type,
           'entity_id',   d.entity_id,
           'doc_version', d.doc_version,
           'deleted',     d.deleted_at IS NOT NULL,
           -- Discovery text only. No owner id, no status, no counters, no contact details,
           -- no moderation notes: the external index gets what is needed to FIND a record
           -- and nothing that would matter if the index were read by the wrong party.
           'title',       d.title,
           'summary',     d.summary,
           'search_text', d.search_text,
           'category',    d.category,
           'country',     d.country,
           'city',        d.city,
           'language',    d.language,
           'visibility',  d.visibility,
           'updated_at',  d.source_updated_at
         ) ORDER BY d.doc_version), '[]'::jsonb)
    FROM (
      SELECT s.*
        FROM public.search_documents s
       WHERE s.indexed_version IS DISTINCT FROM s.doc_version
          OR s.deleted_at IS NOT NULL
       -- Oldest version first, so a backlog drains in the order the changes happened.
       ORDER BY s.doc_version
       LIMIT greatest(1, least(coalesce(p_limit, 100), 500))
    ) d;
$function$;

REVOKE ALL ON FUNCTION public.search_index_pending(integer) FROM PUBLIC, anon, authenticated;

COMMENT ON FUNCTION public.search_index_pending(integer) IS
  'Indexing path (service_role only): the next batch of search documents whose indexed_version lags doc_version, plus tombstones. Returns discovery text only - never owner ids, status, counters or moderation data.';

-- Version-pinned acknowledgement, which is what makes the pipeline idempotent and
-- order-safe:
--   * indexed_version only advances to the version actually written;
--   * a row edited between claim and ack keeps doc_version > indexed_version, so it stays
--     pending and is re-indexed rather than marked current with stale content;
--   * a duplicated ack is a no-op;
--   * a tombstone is hard-deleted ONLY if it is still deleted at ack time, so a
--     delete-then-recreate cannot lose the recreated document.
CREATE OR REPLACE FUNCTION public.search_index_ack(p_done jsonb)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_acked integer := 0;
  v_removed integer := 0;
BEGIN
  IF p_done IS NULL OR jsonb_typeof(p_done) <> 'array' THEN RETURN 0; END IF;

  WITH done AS (
    SELECT (e ->> 't')::text AS t,
           (e ->> 'id')::uuid AS id,
           (e ->> 'v')::bigint AS v,
           coalesce((e ->> 'deleted')::boolean, false) AS deleted
      FROM jsonb_array_elements(p_done) e
     WHERE jsonb_typeof(e) = 'object' AND e ? 't' AND e ? 'id' AND e ? 'v'
     LIMIT 500
  ),
  purged AS (
    DELETE FROM public.search_documents d
     USING done
     WHERE d.entity_type = done.t
       AND d.entity_id = done.id
       AND done.deleted
       AND d.doc_version = done.v
       AND d.deleted_at IS NOT NULL
    RETURNING 1
  ),
  marked AS (
    UPDATE public.search_documents d
       SET indexed_version = done.v, indexed_at = now()
      FROM done
     WHERE d.entity_type = done.t
       AND d.entity_id = done.id
       AND NOT done.deleted
       AND d.doc_version = done.v
    RETURNING 1
  )
  SELECT (SELECT count(*) FROM purged), (SELECT count(*) FROM marked)
    INTO v_removed, v_acked;

  RETURN v_acked + v_removed;
END;
$function$;

REVOKE ALL ON FUNCTION public.search_index_ack(jsonb) FROM PUBLIC, anon, authenticated;

COMMENT ON FUNCTION public.search_index_ack(jsonb) IS
  'Indexing path (service_role only): version-pinned acknowledgement. A row changed since it was claimed stays pending; a duplicated ack is a no-op; a tombstone is hard-deleted only if still deleted at ack time.';

NOTIFY pgrst, 'reload schema';
