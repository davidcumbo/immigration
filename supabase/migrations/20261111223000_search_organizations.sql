-- =====================================================================================
-- HIMMIH Business organizations were never projected into search_documents, so company
-- names (e.g. "The Kubiiko", "BUY buy") never appeared in /api/search. Add entity type
-- `organization`, project active orgs, hydrate them, and keep the index in sync.
-- Link path matches the public page: /organization/<id>.
-- Never index tax IDs, invitations, or private relocation case data.
-- =====================================================================================

-- 1) Projection branch ---------------------------------------------------------------
DO $patch_project$
DECLARE
  v_def text := pg_get_functiondef('public.search_project_entity(text, uuid)'::regprocedure);
  v_anchor text := $q$    WHEN 'business' THEN$q$;
  v_org text := $q$    WHEN 'organization' THEN
      SELECT o.created_by,
             o.status = 'active',
             o.name,
             left(coalesce(o.description, ''), 400),
             concat_ws(' ', o.legal_name, o.org_type, o.industry, o.size_band,
                       o.city, o.country_code, 'organizacao organizacoes organization company empresa'),
             coalesce(o.industry, o.org_type),
             o.country_code,
             o.city,
             NULL,
             o.logo_url,
             '/organization/' || o.id::text,
             o.created_at,
             coalesce(o.updated_at, o.created_at)
        INTO v_owner, v_visible, v_title, v_summary, v_extra, v_category, v_country,
             v_city, v_language, v_thumb, v_link, v_created, v_updated
        FROM public.organizations o WHERE o.id = p_entity_id;

    WHEN 'business' THEN$q$;
BEGIN
  IF position('WHEN ''organization'' THEN' IN v_def) > 0 THEN
    RAISE NOTICE 'search_project_entity already has organization';
    RETURN;
  END IF;
  IF position(v_anchor IN v_def) = 0 THEN
    RAISE EXCEPTION 'search_project_entity business anchor not found';
  END IF;
  v_def := replace(v_def, v_anchor, v_org);
  EXECUTE v_def;
END
$patch_project$;

-- 2) Trigger adapter -----------------------------------------------------------------
DO $patch_sync$
DECLARE
  v_def text := pg_get_functiondef('public.search_sync_row()'::regprocedure);
  v_old text := $q$    WHEN 'countries' THEN 'country'
    ELSE NULL$q$;
  v_new text := $q$    WHEN 'countries' THEN 'country'
    WHEN 'organizations' THEN 'organization'
    ELSE NULL$q$;
BEGIN
  IF position('''organizations''' IN v_def) > 0 THEN
    RAISE NOTICE 'search_sync_row already maps organizations';
    RETURN;
  END IF;
  IF position(v_old IN v_def) = 0 THEN
    RAISE EXCEPTION 'search_sync_row countries→country arm not found';
  END IF;
  v_def := replace(v_def, v_old, v_new);
  EXECUTE v_def;
END
$patch_sync$;

DROP TRIGGER IF EXISTS search_sync_organizations ON public.organizations;
CREATE TRIGGER search_sync_organizations AFTER INSERT OR DELETE OR UPDATE OF
  name, legal_name, org_type, industry, size_band, country_code, city,
  description, status, logo_url, updated_at, created_by
  ON public.organizations
  FOR EACH ROW EXECUTE FUNCTION public.search_sync_row();

-- 3) Hydration -----------------------------------------------------------------------
DO $patch_hydrate$
DECLARE
  v_def text := pg_get_functiondef('public.search_hydrate_v1(jsonb)'::regprocedure);
  v_bucket_old text := $q$      (SELECT id_list FROM ids WHERE t = 'country')         AS country_ids
  )$q$;
  v_bucket_new text := $q$      (SELECT id_list FROM ids WHERE t = 'country')         AS country_ids,
      (SELECT id_list FROM ids WHERE t = 'organization')    AS organization_ids
  )$q$;
  -- Countries is the last UNION arm inside `hydrated`; append organizations before the CTE closes.
  v_union_old text := $q$      FROM public.countries c, bucket b
     WHERE c.id = ANY (coalesce(b.country_ids, '{}'::uuid[]))
  ),$q$;
  v_union_new text := $q$      FROM public.countries c, bucket b
     WHERE c.id = ANY (coalesce(b.country_ids, '{}'::uuid[]))

    UNION ALL
    SELECT 'organization', o.id, o.name, left(coalesce(o.description, ''), 400), o.logo_url,
           '/organization/' || o.id::text,
           nullif(concat_ws(', ', o.city, o.country_code), ''),
           coalesce(o.industry, o.org_type), o.created_at, o.created_by,
           '{}'::jsonb,
           jsonb_build_object('orgType', o.org_type, 'verified', o.verification_status)
      FROM public.organizations o, bucket b
     WHERE o.id = ANY (coalesce(b.organization_ids, '{}'::uuid[]))
       AND o.status = 'active'
  ),$q$;
BEGIN
  IF position('organization_ids' IN v_def) > 0 THEN
    RAISE NOTICE 'search_hydrate_v1 already has organization_ids';
    RETURN;
  END IF;
  IF position(v_bucket_old IN v_def) = 0 THEN
    RAISE EXCEPTION 'search_hydrate_v1 country_ids bucket arm not found';
  END IF;
  IF position(v_union_old IN v_def) = 0 THEN
    RAISE EXCEPTION 'search_hydrate_v1 countries hydration arm not found';
  END IF;
  v_def := replace(v_def, v_bucket_old, v_bucket_new);
  v_def := replace(v_def, v_union_old, v_union_new);
  EXECUTE v_def;
END
$patch_hydrate$;

-- 4) Backfill active organizations ---------------------------------------------------
DO $backfill$
DECLARE
  r record;
  n int := 0;
BEGIN
  FOR r IN SELECT id FROM public.organizations WHERE status = 'active' LOOP
    PERFORM public.search_project_entity('organization', r.id);
    n := n + 1;
  END LOOP;
  RAISE NOTICE 'projected % organizations into search_documents', n;
END
$backfill$;
