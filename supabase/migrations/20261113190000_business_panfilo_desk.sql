-- Business Agent desk: one read of inbox, deadlines, tasks and document gaps,
-- plus opening a case from a lead the member described and queueing a draft.
-- Email, messaging apps, invoices and payment links stay unavailable. Nothing is sent.

CREATE OR REPLACE FUNCTION public.business_panfilo_desk(p_org_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant uuid;
  v_gap numeric;
BEGIN
  PERFORM public.business_require(p_org_id, 'panfilo.use');
  v_tenant := (public.panfilo_ensure_business_tenant(p_org_id)->>'tenant_id')::uuid;

  SELECT CASE WHEN count(*) = 0 THEN NULL
    ELSE round(100.0 * count(*) FILTER (WHERE status = 'pending') / count(*), 0)
  END
  INTO v_gap
  FROM public.panfilo_case_checklist_items
  WHERE tenant_id = v_tenant;

  RETURN jsonb_build_object(
    'inbox', jsonb_build_object(
      'uploads', (SELECT count(*)::int FROM public.panfilo_documents d WHERE d.tenant_id = v_tenant),
      'forms', (SELECT count(*)::int FROM public.panfilo_approvals a
        WHERE a.tenant_id = v_tenant AND a.status = 'pending'
          AND a.tool_name IN ('request_document', 'generate_form_draft', 'form')),
      'email', jsonb_build_object('adapter', 'unavailable', 'messages', '[]'::jsonb),
      'messaging', jsonb_build_object('adapter', 'unavailable', 'messages', '[]'::jsonb)
    ),
    'productivity', jsonb_build_object(
      'cases', (SELECT count(*)::int FROM public.panfilo_cases c WHERE c.tenant_id = v_tenant),
      'open_cases', (SELECT count(*)::int FROM public.panfilo_cases c
        WHERE c.tenant_id = v_tenant AND c.status NOT IN ('closed', 'submitted')),
      'open_tasks', (SELECT count(*)::int FROM public.panfilo_tasks t
        WHERE t.tenant_id = v_tenant AND t.status = 'open'),
      'tasks_with_owner', (SELECT count(*)::int FROM public.panfilo_tasks t
        WHERE t.tenant_id = v_tenant AND t.status = 'open' AND t.assignee_user_id IS NOT NULL),
      'pending_documents', (SELECT count(*)::int FROM public.panfilo_documents d
        WHERE d.tenant_id = v_tenant AND d.status IN ('uploaded', 'processing', 'needs_review')),
      'pending_approvals', (SELECT count(*)::int FROM public.panfilo_approvals a
        WHERE a.tenant_id = v_tenant AND a.status = 'pending'),
      'cycle_time_days', (
        SELECT round(avg(extract(epoch FROM (c.updated_at - c.created_at)) / 86400)::numeric, 1)
        FROM public.panfilo_cases c
        WHERE c.tenant_id = v_tenant AND c.status = 'closed'
      ),
      'revenue', NULL,
      'invoicing', jsonb_build_object('adapter', 'unavailable', 'invoices', '[]'::jsonb, 'payment_links', '[]'::jsonb, 'receipts', '[]'::jsonb)
    ),
    'deadlines', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'title', left(x.title, 160),
        'due_at', x.due_at,
        'status', x.status,
        'overdue', x.due_at < now()
      ) ORDER BY x.due_at)
      FROM (
        SELECT i.label AS title, i.due_at, i.status
        FROM public.panfilo_case_checklist_items i
        WHERE i.tenant_id = v_tenant AND i.due_at IS NOT NULL AND i.status NOT IN ('done', 'waived')
        UNION ALL
        SELECT t.title, t.due_at, t.status
        FROM public.panfilo_tasks t
        WHERE t.tenant_id = v_tenant AND t.due_at IS NOT NULL AND t.status = 'open'
        LIMIT 40
      ) x
    ), '[]'::jsonb),
    'document_issues', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'document_type', left(coalesce(d.document_type, 'document'), 60),
        'status', d.status,
        'issues', d.issues
      ))
      FROM (
        SELECT
          d.document_type,
          d.status,
          (
            CASE WHEN d.status = 'rejected' THEN '["inconsistent"]'::jsonb ELSE '[]'::jsonb END
            || CASE WHEN d.status = 'needs_review' THEN '["unreadable"]'::jsonb ELSE '[]'::jsonb END
            || CASE WHEN d.status IN ('uploaded', 'processing') THEN '["needs_human_review"]'::jsonb ELSE '[]'::jsonb END
            || CASE
              WHEN jsonb_typeof(d.extraction) = 'object'
                AND (d.extraction->>'expires_on') ~ '^\d{4}-\d{2}-\d{2}$'
                AND (d.extraction->>'expires_on')::date < current_date
              THEN '["expired"]'::jsonb ELSE '[]'::jsonb
            END
          ) AS issues
        FROM public.panfilo_documents d
        WHERE d.tenant_id = v_tenant
        ORDER BY d.created_at DESC
        LIMIT 40
      ) d
      WHERE jsonb_array_length(d.issues) > 0
    ), '[]'::jsonb),
    'missing_checklist', (
      SELECT count(*)::int FROM public.panfilo_case_checklist_items i
      WHERE i.tenant_id = v_tenant AND i.status = 'pending'
    ),
    'audit', jsonb_build_object(
      'document_gap_percent', v_gap,
      'visa_probability', NULL,
      'not_a_visa_decision', true,
      'signed', false,
      'signable_report', 'queued_for_a_person'
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.business_panfilo_desk(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.business_panfilo_desk(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.business_panfilo_open_lead_case(
  p_org_id uuid,
  p_case_type text,
  p_title text,
  p_destination_country text DEFAULT NULL,
  p_nationality text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_tenant uuid;
  v_type text := lower(trim(p_case_type));
  v_title text := left(trim(p_title), 120);
  v_case uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  PERFORM public.business_require(p_org_id, 'panfilo.use');
  v_tenant := (public.panfilo_ensure_business_tenant(p_org_id)->>'tenant_id')::uuid;

  IF v_type NOT IN ('tourism', 'study', 'work', 'family', 'investment', 'residence', 'other')
    OR v_title IS NULL OR length(v_title) < 2 THEN
    RAISE EXCEPTION 'business: case type and a short title are required' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.panfilo_cases (
    tenant_id, assignee_user_id, case_type, status, destination_country, nationality, title
  ) VALUES (
    v_tenant,
    v_uid,
    v_type,
    'intake',
    NULLIF(left(trim(p_destination_country), 80), ''),
    NULLIF(left(trim(p_nationality), 80), ''),
    v_title
  )
  RETURNING id INTO v_case;

  INSERT INTO public.panfilo_case_checklist_items (tenant_id, case_id, code, label, sort_order)
  VALUES
    (v_tenant, v_case, 'profile_complete', 'Complete travel / emigration profile', 10),
    (v_tenant, v_case, 'passport_upload', 'Upload passport bio page', 20),
    (v_tenant, v_case, 'docs_review', 'Review uploaded documents', 30),
    (v_tenant, v_case, 'consultant_review', 'Await consultant review before any external send', 90);

  INSERT INTO public.panfilo_audit_logs (tenant_id, case_id, actor_user_id, agent_name, tool_name, input_summary, result)
  VALUES (
    v_tenant, v_case, v_uid, 'business_agent', 'open_case_from_lead',
    jsonb_build_object('case_type', v_type, 'title', left(v_title, 80)),
    'opened'
  );

  RETURN jsonb_build_object(
    'id', v_case,
    'status', 'intake',
    'source', 'lead_note',
    'submitted', false,
    'link', '/panfilo/cases'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.business_panfilo_open_lead_case(uuid, text, text, text, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.business_panfilo_open_lead_case(uuid, text, text, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.business_panfilo_queue_case_draft(
  p_org_id uuid,
  p_case_id uuid,
  p_kind text,
  p_body text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_tenant uuid;
  v_kind text := lower(trim(p_kind));
  v_body text := left(trim(p_body), 2000);
  v_approval uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  PERFORM public.business_require(p_org_id, 'panfilo.use');
  v_tenant := (public.panfilo_ensure_business_tenant(p_org_id)->>'tenant_id')::uuid;

  IF v_kind NOT IN ('form', 'letter', 'email', 'summary', 'sign_report')
    OR v_body IS NULL OR length(v_body) < 2 THEN
    RAISE EXCEPTION 'business: draft kind and text are required' USING ERRCODE = '22023';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.panfilo_cases c WHERE c.id = p_case_id AND c.tenant_id = v_tenant
  ) THEN
    RAISE EXCEPTION 'business: not found' USING ERRCODE = 'P0002';
  END IF;

  INSERT INTO public.panfilo_approvals (tenant_id, case_id, tool_name, summary, payload_redacted, requested_by)
  VALUES (
    v_tenant, p_case_id, v_kind, left(v_body, 240),
    jsonb_build_object('kind', v_kind, 'body', v_body),
    v_uid
  )
  RETURNING id INTO v_approval;

  INSERT INTO public.panfilo_audit_logs (tenant_id, case_id, actor_user_id, agent_name, tool_name, input_summary, approval_id, result)
  VALUES (
    v_tenant, p_case_id, v_uid, 'business_agent', 'queue_case_draft',
    jsonb_build_object('kind', v_kind, 'summary', left(v_body, 200)),
    v_approval, 'queued'
  );

  RETURN jsonb_build_object(
    'approval_id', v_approval,
    'status', 'pending',
    'sent', false,
    'signed', false,
    'link', '/panfilo/cases'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.business_panfilo_queue_case_draft(uuid, uuid, text, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.business_panfilo_queue_case_draft(uuid, uuid, text, text) TO authenticated;
