-- Panfilo case bootstrap + HITL decision RPCs (applied via MCP as panfilo_ensure_personal_case).
-- Kept in git so local/CI stay aligned with production.

CREATE OR REPLACE FUNCTION public.panfilo_ensure_personal_case(
  p_case_type text DEFAULT 'residence',
  p_destination_country text DEFAULT NULL,
  p_nationality text DEFAULT NULL,
  p_visa_category text DEFAULT NULL,
  p_title text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_tenant uuid;
  v_case uuid;
  v_type text := coalesce(nullif(trim(p_case_type), ''), 'residence');
  v_profile uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated';
  END IF;

  IF v_type NOT IN ('tourism', 'study', 'work', 'family', 'investment', 'residence', 'other') THEN
    RAISE EXCEPTION 'invalid_case_type';
  END IF;

  SELECT t.id INTO v_tenant
  FROM panfilo_tenants t
  JOIN panfilo_tenant_members m ON m.tenant_id = t.id
  WHERE m.user_id = v_uid AND t.kind = 'personal'
  ORDER BY t.created_at
  LIMIT 1;

  IF v_tenant IS NULL THEN
    INSERT INTO panfilo_tenants (slug, name, kind)
    VALUES (
      'personal-' || replace(v_uid::text, '-', ''),
      'Personal',
      'personal'
    )
    RETURNING id INTO v_tenant;

    INSERT INTO panfilo_tenant_members (tenant_id, user_id, role)
    VALUES (v_tenant, v_uid, 'client');
  END IF;

  SELECT c.id INTO v_case
  FROM panfilo_cases c
  WHERE c.tenant_id = v_tenant
    AND c.client_user_id = v_uid
    AND c.status NOT IN ('closed', 'submitted')
  ORDER BY c.created_at DESC
  LIMIT 1;

  SELECT jp.id INTO v_profile
  FROM journey_profiles jp
  WHERE jp.id = v_uid;

  IF v_case IS NULL THEN
    INSERT INTO panfilo_cases (
      tenant_id, client_user_id, journey_profile_id, case_type, status,
      destination_country, nationality, visa_category, title
    ) VALUES (
      v_tenant, v_uid, v_profile, v_type, 'intake',
      nullif(trim(p_destination_country), ''),
      nullif(trim(p_nationality), ''),
      nullif(trim(p_visa_category), ''),
      coalesce(nullif(trim(p_title), ''), 'Emigration case')
    )
    RETURNING id INTO v_case;

    INSERT INTO panfilo_case_checklist_items (tenant_id, case_id, code, label, sort_order)
    VALUES
      (v_tenant, v_case, 'profile_complete', 'Complete travel / emigration profile', 10),
      (v_tenant, v_case, 'passport_upload', 'Upload passport bio page', 20),
      (v_tenant, v_case, 'docs_review', 'Review uploaded documents', 30),
      (v_tenant, v_case, 'consultant_review', 'Await consultant review before any external send', 40)
    ON CONFLICT (case_id, code) DO NOTHING;

    INSERT INTO panfilo_audit_logs (tenant_id, case_id, actor_user_id, agent_name, tool_name, input_summary, result)
    VALUES (
      v_tenant, v_case, v_uid, 'trip_agent', 'ensure_personal_case',
      jsonb_build_object('case_type', v_type),
      'created'
    );
  END IF;

  RETURN jsonb_build_object(
    'tenant_id', v_tenant,
    'case_id', v_case,
    'case_type', v_type
  );
END;
$$;

REVOKE ALL ON FUNCTION public.panfilo_ensure_personal_case(text, text, text, text, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.panfilo_ensure_personal_case(text, text, text, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.panfilo_decide_approval(
  p_approval_id uuid,
  p_decision text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_row panfilo_approvals%ROWTYPE;
  v_role text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated';
  END IF;
  IF p_decision NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION 'invalid_decision';
  END IF;

  SELECT * INTO v_row FROM panfilo_approvals WHERE id = p_approval_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'not_found';
  END IF;
  IF v_row.status <> 'pending' THEN
    RAISE EXCEPTION 'not_pending';
  END IF;

  SELECT m.role INTO v_role
  FROM panfilo_tenant_members m
  WHERE m.tenant_id = v_row.tenant_id AND m.user_id = v_uid;

  IF v_role IS NULL OR v_role NOT IN ('consultant', 'lawyer', 'manager', 'admin') THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  UPDATE panfilo_approvals
  SET status = p_decision, decided_by = v_uid, decided_at = now()
  WHERE id = p_approval_id;

  INSERT INTO panfilo_audit_logs (
    tenant_id, case_id, actor_user_id, tool_name, input_summary, approval_id, result
  ) VALUES (
    v_row.tenant_id, v_row.case_id, v_uid, 'decide_approval',
    jsonb_build_object('decision', p_decision, 'tool_name', v_row.tool_name),
    p_approval_id, p_decision
  );

  RETURN jsonb_build_object(
    'approval_id', p_approval_id,
    'status', p_decision
  );
END;
$$;

REVOKE ALL ON FUNCTION public.panfilo_decide_approval(uuid, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.panfilo_decide_approval(uuid, text) TO authenticated;
