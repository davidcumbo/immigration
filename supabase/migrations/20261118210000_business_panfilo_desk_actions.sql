-- Business case desk: decide/execute HITL through org-scoped RPCs so the Business
-- gateway (cookie session, /api/biz/rpc) never needs the social Supabase client.
-- list_cases / list_approvals already exist; this adds the write path with the same
-- panfilo.use + tenant membership pattern.

CREATE OR REPLACE FUNCTION public.business_panfilo_decide_approval(
  p_org_id uuid,
  p_approval_id uuid,
  p_decision text
)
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

  IF NOT EXISTS (
    SELECT 1 FROM public.panfilo_approvals a
    WHERE a.id = p_approval_id AND a.tenant_id = v_tenant
  ) THEN
    RAISE EXCEPTION 'business: not found' USING ERRCODE = 'P0002';
  END IF;

  RETURN public.panfilo_decide_approval(p_approval_id, p_decision);
END;
$$;

REVOKE ALL ON FUNCTION public.business_panfilo_decide_approval(uuid, uuid, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.business_panfilo_decide_approval(uuid, uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.business_panfilo_execute_approved(
  p_org_id uuid,
  p_approval_id uuid
)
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

  IF NOT EXISTS (
    SELECT 1 FROM public.panfilo_approvals a
    WHERE a.id = p_approval_id AND a.tenant_id = v_tenant
  ) THEN
    RAISE EXCEPTION 'business: not found' USING ERRCODE = 'P0002';
  END IF;

  RETURN public.panfilo_execute_approved_tool(p_approval_id);
END;
$$;

REVOKE ALL ON FUNCTION public.business_panfilo_execute_approved(uuid, uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.business_panfilo_execute_approved(uuid, uuid) TO authenticated;

COMMENT ON FUNCTION public.business_panfilo_decide_approval(uuid, uuid, text) IS
  'Case desk HITL: approve/reject an approval that belongs to this Business org''s Panfilo tenant.';
COMMENT ON FUNCTION public.business_panfilo_execute_approved(uuid, uuid) IS
  'Case desk: run an already-approved tool for this org''s Panfilo tenant (in-app seeds only).';
