-- Link HIMMIH Business organizations to Panfilo business tenants, and expose
-- case/regulatory RPCs for Panfilo.ai for business (the Business Agent chat).

ALTER TABLE public.panfilo_tenants
  ADD COLUMN IF NOT EXISTS organization_id uuid REFERENCES public.organizations (id) ON DELETE CASCADE;

CREATE UNIQUE INDEX IF NOT EXISTS panfilo_tenants_organization_uidx
  ON public.panfilo_tenants (organization_id)
  WHERE organization_id IS NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'panfilo_tenants_org_kind_chk'
  ) THEN
    ALTER TABLE public.panfilo_tenants
      ADD CONSTRAINT panfilo_tenants_org_kind_chk
      CHECK (
        (kind = 'personal' AND organization_id IS NULL)
        OR (kind = 'business')
      );
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.panfilo_ensure_business_tenant(p_org_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_role text;
  v_org_name text;
  v_tenant uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;

  v_role := public.business_require(p_org_id, 'panfilo.use');

  SELECT o.name INTO v_org_name FROM public.organizations o WHERE o.id = p_org_id;
  IF v_org_name IS NULL THEN
    RAISE EXCEPTION 'business: not found' USING ERRCODE = 'P0002';
  END IF;

  SELECT t.id INTO v_tenant
  FROM public.panfilo_tenants t
  WHERE t.organization_id = p_org_id AND t.kind = 'business'
  LIMIT 1;

  IF v_tenant IS NULL THEN
    INSERT INTO public.panfilo_tenants (slug, name, kind, organization_id)
    VALUES (
      'biz-' || replace(p_org_id::text, '-', ''),
      left(v_org_name, 120),
      'business',
      p_org_id
    )
    RETURNING id INTO v_tenant;
  END IF;

  INSERT INTO public.panfilo_tenant_members (tenant_id, user_id, role)
  VALUES (
    v_tenant,
    v_uid,
    CASE
      WHEN v_role IN ('OWNER', 'ADMIN') THEN 'manager'
      ELSE 'consultant'
    END
  )
  ON CONFLICT (tenant_id, user_id) DO NOTHING;

  RETURN jsonb_build_object(
    'tenant_id', v_tenant,
    'organization_id', p_org_id,
    'role', v_role
  );
END;
$$;

REVOKE ALL ON FUNCTION public.panfilo_ensure_business_tenant(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.panfilo_ensure_business_tenant(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.business_panfilo_list_cases(p_org_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant uuid;
BEGIN
  PERFORM public.business_require(p_org_id, 'panfilo.use');
  v_tenant := (public.panfilo_ensure_business_tenant(p_org_id)->>'tenant_id')::uuid;

  RETURN COALESCE((
    SELECT jsonb_agg(row_to_json(x)::jsonb ORDER BY x.updated_at DESC)
    FROM (
      SELECT
        c.id,
        c.case_type,
        c.status,
        c.destination_country,
        c.nationality,
        c.visa_category,
        c.title,
        c.updated_at,
        (SELECT count(*)::int FROM public.panfilo_documents d WHERE d.case_id = c.id) AS documents,
        (SELECT count(*)::int FROM public.panfilo_case_checklist_items i WHERE i.case_id = c.id AND i.status = 'pending') AS checklist_pending,
        (SELECT count(*)::int FROM public.panfilo_approvals a WHERE a.case_id = c.id AND a.status = 'pending') AS approvals_pending
      FROM public.panfilo_cases c
      WHERE c.tenant_id = v_tenant
      ORDER BY c.updated_at DESC
      LIMIT 25
    ) x
  ), '[]'::jsonb);
END;
$$;

REVOKE ALL ON FUNCTION public.business_panfilo_list_cases(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.business_panfilo_list_cases(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.business_panfilo_get_case(p_org_id uuid, p_case_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant uuid;
  v_case public.panfilo_cases%ROWTYPE;
BEGIN
  PERFORM public.business_require(p_org_id, 'panfilo.use');
  v_tenant := (public.panfilo_ensure_business_tenant(p_org_id)->>'tenant_id')::uuid;

  SELECT * INTO v_case
  FROM public.panfilo_cases c
  WHERE c.id = p_case_id AND c.tenant_id = v_tenant;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'business: not found' USING ERRCODE = 'P0002';
  END IF;

  RETURN jsonb_build_object(
    'id', v_case.id,
    'case_type', v_case.case_type,
    'status', v_case.status,
    'destination_country', v_case.destination_country,
    'nationality', v_case.nationality,
    'visa_category', v_case.visa_category,
    'title', v_case.title,
    'updated_at', v_case.updated_at,
    'desk_link', '/panfilo/cases',
    'checklist', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'code', i.code,
        'label', i.label,
        'status', i.status,
        'sort_order', i.sort_order
      ) ORDER BY i.sort_order, i.code)
      FROM public.panfilo_case_checklist_items i
      WHERE i.case_id = v_case.id
    ), '[]'::jsonb),
    'documents', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'document_type', d.document_type,
        'status', d.status,
        'confidence', d.confidence,
        'created_at', d.created_at
      ) ORDER BY d.created_at DESC)
      FROM public.panfilo_documents d
      WHERE d.case_id = v_case.id
    ), '[]'::jsonb),
    'approvals', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', a.id,
        'tool_name', a.tool_name,
        'summary', a.summary,
        'status', a.status,
        'created_at', a.created_at
      ) ORDER BY a.created_at DESC)
      FROM public.panfilo_approvals a
      WHERE a.case_id = v_case.id
    ), '[]'::jsonb)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.business_panfilo_get_case(uuid, uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.business_panfilo_get_case(uuid, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.business_panfilo_list_approvals(p_org_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant uuid;
BEGIN
  PERFORM public.business_require(p_org_id, 'panfilo.use');
  v_tenant := (public.panfilo_ensure_business_tenant(p_org_id)->>'tenant_id')::uuid;

  RETURN COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
      'id', a.id,
      'case_id', a.case_id,
      'tool_name', a.tool_name,
      'summary', a.summary,
      'status', a.status,
      'created_at', a.created_at,
      'desk_link', '/panfilo/cases'
    ) ORDER BY a.created_at DESC)
    FROM public.panfilo_approvals a
    WHERE a.tenant_id = v_tenant AND a.status = 'pending'
  ), '[]'::jsonb);
END;
$$;

REVOKE ALL ON FUNCTION public.business_panfilo_list_approvals(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.business_panfilo_list_approvals(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.business_panfilo_search_regulations(
  p_org_id uuid,
  p_jurisdiction text,
  p_query text,
  p_visa_category text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_country text := upper(nullif(trim(p_jurisdiction), ''));
  v_query text := nullif(trim(p_query), '');
  v_visa text := nullif(trim(p_visa_category), '');
  v_hits jsonb;
BEGIN
  PERFORM public.business_require(p_org_id, 'panfilo.use');
  PERFORM public.panfilo_ensure_business_tenant(p_org_id);

  IF v_country IS NULL OR v_country !~ '^[A-Z]{2}$' OR v_query IS NULL THEN
    RAISE EXCEPTION 'business: jurisdiction (ISO-2) and query are required' USING ERRCODE = '22023';
  END IF;

  SELECT COALESCE(jsonb_agg(hit ORDER BY hit->>'rank'), '[]'::jsonb)
  INTO v_hits
  FROM (
    SELECT jsonb_build_object(
      'source_id', s.id,
      'section_id', sec.id,
      'jurisdiction', s.country,
      'authority', s.authority,
      'norm_type', s.norm_type,
      'official_url', s.official_url,
      'version_id', v.id,
      'version_label', v.version_label,
      'effective_from', v.effective_from,
      'heading', sec.heading,
      'excerpt', left(coalesce(sec.body_text, ''), 500),
      'rank', row_number() OVER (ORDER BY
        CASE WHEN v_visa IS NOT NULL AND sec.heading ILIKE '%' || v_visa || '%' THEN 0 ELSE 1 END,
        CASE WHEN sec.heading ILIKE '%' || v_query || '%' THEN 0 ELSE 1 END,
        sec.heading
      )
    ) AS hit
    FROM public.panfilo_regulatory_sources s
    JOIN public.panfilo_regulatory_versions v ON v.source_id = s.id AND v.status = 'active'
    JOIN public.panfilo_regulatory_sections sec ON sec.version_id = v.id
    WHERE s.country = v_country
      AND (
        sec.heading ILIKE '%' || v_query || '%'
        OR coalesce(sec.body_text, '') ILIKE '%' || v_query || '%'
        OR (v_visa IS NOT NULL AND (
          sec.heading ILIKE '%' || v_visa || '%'
          OR coalesce(sec.body_text, '') ILIKE '%' || v_visa || '%'
        ))
      )
    LIMIT 8
  ) q;

  IF v_hits = '[]'::jsonb THEN
    RETURN jsonb_build_object(
      'status', 'unknown_source',
      'message', 'No active official source found for this jurisdiction/query. Refuse a definitive answer and escalate to human review on the case desk.',
      'citations', '[]'::jsonb,
      'confidence', 'unknown',
      'requires_human_review', true,
      'desk_link', '/panfilo/cases'
    );
  END IF;

  RETURN jsonb_build_object(
    'status', 'ok',
    'citations', v_hits,
    'confidence', 'medium',
    'requires_human_review', false,
    'desk_link', '/panfilo/cases',
    'disclaimer', 'General guidance from indexed official sources — not legal advice and not a visa outcome.'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.business_panfilo_search_regulations(uuid, text, text, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.business_panfilo_search_regulations(uuid, text, text, text) TO authenticated;
