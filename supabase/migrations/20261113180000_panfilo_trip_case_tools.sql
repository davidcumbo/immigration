-- Trip Agent reads and in-app approvals for the member's personal case.
-- Queued actions never send, pay, book or file anything outside the app.

CREATE OR REPLACE FUNCTION public.panfilo_member_case_view()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_case panfilo_cases%ROWTYPE;
  v_plan jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated';
  END IF;

  v_plan := jsonb_build_object(
    'profile', COALESCE((
      SELECT jsonb_build_object(
        'destination_country', p.destination_country,
        'origin_country', p.origin_country,
        'visa_type', p.visa_type,
        'travel_date', p.travel_date,
        'goal_type', p.goal_type
      )
      FROM journey_profiles p
      WHERE p.id = v_uid
    ), '{}'::jsonb),
    'documents', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', d.id,
        'title', left(d.title, 120),
        'status', d.status,
        'level', d.level,
        'has_file', (d.storage_key IS NOT NULL OR d.image_url IS NOT NULL),
        'ai_verified', d.ai_verified,
        'issues', (
          CASE WHEN d.storage_key IS NULL AND d.image_url IS NULL THEN '["missing"]'::jsonb ELSE '[]'::jsonb END
          || CASE WHEN d.status = 'needs_correction' THEN '["unreadable"]'::jsonb ELSE '[]'::jsonb END
          || CASE WHEN d.status = 'rejected' THEN '["inconsistent"]'::jsonb ELSE '[]'::jsonb END
        )
      ) ORDER BY d.level, d.created_at)
      FROM journey_documents d
      WHERE d.user_id = v_uid
    ), '[]'::jsonb),
    'tasks', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', k.id,
        'title', left(k.title, 120),
        'status', k.status,
        'due_at', k.due_date
      ) ORDER BY k.due_date NULLS LAST)
      FROM journey_tasks k
      WHERE k.user_id = v_uid
        AND k.status IN ('todo', 'in_progress', 'blocked')
    ), '[]'::jsonb)
  );

  SELECT c.* INTO v_case
  FROM panfilo_cases c
  JOIN panfilo_tenants t ON t.id = c.tenant_id
  JOIN panfilo_tenant_members m ON m.tenant_id = t.id
  WHERE m.user_id = v_uid
    AND t.kind = 'personal'
    AND c.client_user_id = v_uid
    AND c.status NOT IN ('closed', 'submitted')
  ORDER BY c.created_at DESC
  LIMIT 1;

  IF NOT FOUND OR v_case.id IS NULL THEN
    RETURN jsonb_build_object('case', NULL, 'checklist', '[]'::jsonb, 'tasks', '[]'::jsonb, 'documents', '[]'::jsonb, 'approvals', '[]'::jsonb, 'plan', v_plan);
  END IF;

  RETURN jsonb_build_object(
    'case', jsonb_build_object(
      'id', v_case.id,
      'case_type', v_case.case_type,
      'status', v_case.status,
      'destination_country', v_case.destination_country,
      'nationality', v_case.nationality,
      'visa_category', v_case.visa_category,
      'title', v_case.title
    ),
    'checklist', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'code', i.code, 'label', i.label, 'status', i.status, 'due_at', i.due_at
      ) ORDER BY i.sort_order)
      FROM panfilo_case_checklist_items i
      WHERE i.case_id = v_case.id
    ), '[]'::jsonb),
    'tasks', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', k.id, 'title', k.title, 'status', k.status, 'due_at', k.due_at
      ) ORDER BY k.created_at)
      FROM panfilo_tasks k
      WHERE k.case_id = v_case.id
    ), '[]'::jsonb),
    'documents', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', d.id,
        'document_type', d.document_type,
        'status', d.status,
        'confidence', d.confidence,
        'has_extraction', d.extraction <> '{}'::jsonb
      ) ORDER BY d.created_at)
      FROM panfilo_documents d
      WHERE d.case_id = v_case.id
    ), '[]'::jsonb),
    'approvals', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', a.id, 'tool_name', a.tool_name, 'summary', left(a.summary, 240), 'status', a.status
      ) ORDER BY a.created_at DESC)
      FROM panfilo_approvals a
      WHERE a.case_id = v_case.id AND a.status = 'pending'
    ), '[]'::jsonb),
    'plan', v_plan
  );
END;
$$;

REVOKE ALL ON FUNCTION public.panfilo_member_case_view() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.panfilo_member_case_view() TO authenticated;

CREATE OR REPLACE FUNCTION public.panfilo_queue_member_action(
  p_tool text,
  p_summary text,
  p_payload jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_ensured jsonb;
  v_case uuid;
  v_tenant uuid;
  v_summary text := left(trim(coalesce(p_summary, '')), 240);
  v_clean jsonb := '{}'::jsonb;
  v_key text;
  v_val text;
  v_task uuid;
  v_approval uuid;
  v_due timestamptz;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated';
  END IF;
  IF p_tool NOT IN (
    'request_document', 'generate_form_draft', 'send_client_message',
    'create_booking_draft', 'create_calendar_event', 'escalate_to_human'
  ) THEN
    RAISE EXCEPTION 'invalid_tool';
  END IF;
  IF char_length(v_summary) < 2 THEN
    RAISE EXCEPTION 'invalid_summary';
  END IF;
  IF p_payload IS NOT NULL AND jsonb_typeof(p_payload) = 'object' THEN
    FOR v_key IN SELECT jsonb_object_keys(p_payload) LOOP
      IF v_key ~ '^[a-z_]{1,40}$' AND jsonb_typeof(p_payload -> v_key) = 'string' THEN
        v_val := left(trim(p_payload ->> v_key), 400);
        IF v_val <> '' THEN
          v_clean := v_clean || jsonb_build_object(v_key, v_val);
        END IF;
      END IF;
    END LOOP;
  END IF;

  v_ensured := public.panfilo_ensure_personal_case('residence', NULL, NULL, NULL, NULL);
  v_case := (v_ensured ->> 'case_id')::uuid;
  v_tenant := (v_ensured ->> 'tenant_id')::uuid;

  INSERT INTO panfilo_approvals (tenant_id, case_id, tool_name, summary, payload_redacted, requested_by)
  VALUES (v_tenant, v_case, p_tool, v_summary, v_clean, v_uid)
  RETURNING id INTO v_approval;

  IF p_tool = 'create_calendar_event' THEN
    v_due := NULL;
    IF (v_clean ->> 'due_on') ~ '^\d{4}-\d{2}-\d{2}$' THEN
      v_due := ((v_clean ->> 'due_on') || 'T00:00:00Z')::timestamptz;
    END IF;
    INSERT INTO panfilo_tasks (tenant_id, case_id, assignee_user_id, title, due_at)
    VALUES (v_tenant, v_case, v_uid, v_summary, v_due)
    RETURNING id INTO v_task;
  END IF;

  INSERT INTO panfilo_audit_logs (tenant_id, case_id, actor_user_id, agent_name, tool_name, input_summary, approval_id, result)
  VALUES (
    v_tenant, v_case, v_uid, 'trip_agent', p_tool,
    jsonb_build_object('summary', left(v_summary, 200)),
    v_approval, 'queued'
  );

  RETURN jsonb_build_object(
    'approval_id', v_approval,
    'task_id', v_task,
    'status', 'pending',
    'external', false
  );
END;
$$;

REVOKE ALL ON FUNCTION public.panfilo_queue_member_action(text, text, jsonb) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.panfilo_queue_member_action(text, text, jsonb) TO authenticated;
