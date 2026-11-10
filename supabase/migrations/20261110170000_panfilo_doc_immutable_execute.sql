-- Panfilo MVP close-out: immutable document bytes + post-approval execute for in-app request_document.

-- ---------------------------------------------------------------------------
-- Original bytes are immutable: r2_bucket / r2_key / sha256 cannot change.
-- Status, extraction, confidence and review columns remain mutable.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.panfilo_documents_protect_immutable()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.r2_bucket IS DISTINCT FROM OLD.r2_bucket
       OR NEW.r2_key IS DISTINCT FROM OLD.r2_key
       OR NEW.sha256 IS DISTINCT FROM OLD.sha256
       OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
       OR NEW.case_id IS DISTINCT FROM OLD.case_id THEN
      RAISE EXCEPTION 'panfilo_documents_immutable';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS panfilo_documents_immutable_trg ON public.panfilo_documents;
CREATE TRIGGER panfilo_documents_immutable_trg
  BEFORE UPDATE ON public.panfilo_documents
  FOR EACH ROW
  EXECUTE FUNCTION public.panfilo_documents_protect_immutable();

-- ---------------------------------------------------------------------------
-- After a consultant approves request_document (in_app), seed a checklist item.
-- External channels stay blocked until a dedicated send adapter ships.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.panfilo_execute_approved_tool(
  p_approval_id uuid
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
  v_channel text;
  v_doc_type text;
  v_code text;
  v_label text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated';
  END IF;

  SELECT * INTO v_row FROM panfilo_approvals WHERE id = p_approval_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'not_found';
  END IF;
  IF v_row.status <> 'approved' THEN
    RAISE EXCEPTION 'not_approved';
  END IF;

  SELECT m.role INTO v_role
  FROM panfilo_tenant_members m
  WHERE m.tenant_id = v_row.tenant_id AND m.user_id = v_uid;

  IF v_role IS NULL OR v_role NOT IN ('consultant', 'lawyer', 'manager', 'admin') THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  IF v_row.tool_name <> 'request_document' THEN
    INSERT INTO panfilo_audit_logs (
      tenant_id, case_id, actor_user_id, tool_name, input_summary, approval_id, result
    ) VALUES (
      v_row.tenant_id, v_row.case_id, v_uid, 'execute_approved_tool',
      jsonb_build_object('tool_name', v_row.tool_name, 'skipped', true),
      p_approval_id, 'no_executor'
    );
    RETURN jsonb_build_object(
      'approval_id', p_approval_id,
      'executed', false,
      'reason', 'no_executor'
    );
  END IF;

  v_channel := coalesce(v_row.payload_redacted->>'channel', 'in_app');
  v_doc_type := coalesce(nullif(trim(v_row.payload_redacted->>'document_type'), ''), 'document');

  IF v_channel <> 'in_app' THEN
    INSERT INTO panfilo_audit_logs (
      tenant_id, case_id, actor_user_id, tool_name, input_summary, approval_id, result
    ) VALUES (
      v_row.tenant_id, v_row.case_id, v_uid, 'execute_approved_tool',
      jsonb_build_object('tool_name', v_row.tool_name, 'channel', v_channel),
      p_approval_id, 'external_channel_blocked'
    );
    RETURN jsonb_build_object(
      'approval_id', p_approval_id,
      'executed', false,
      'reason', 'external_channel_blocked'
    );
  END IF;

  v_code := 'request_' || lower(regexp_replace(v_doc_type, '[^a-zA-Z0-9]+', '_', 'g'));
  v_code := left(v_code, 80);
  v_label := 'Upload requested document: ' || v_doc_type;

  INSERT INTO panfilo_case_checklist_items (
    tenant_id, case_id, code, label, sort_order, status
  ) VALUES (
    v_row.tenant_id, v_row.case_id, v_code, v_label, 50, 'pending'
  )
  ON CONFLICT (case_id, code) DO UPDATE
    SET label = EXCLUDED.label,
        status = CASE
          WHEN panfilo_case_checklist_items.status = 'done' THEN panfilo_case_checklist_items.status
          ELSE 'pending'
        END;

  INSERT INTO panfilo_audit_logs (
    tenant_id, case_id, actor_user_id, tool_name, input_summary, approval_id, result
  ) VALUES (
    v_row.tenant_id, v_row.case_id, v_uid, 'execute_approved_tool',
    jsonb_build_object(
      'tool_name', v_row.tool_name,
      'channel', v_channel,
      'document_type', v_doc_type,
      'checklist_code', v_code
    ),
    p_approval_id, 'checklist_seeded'
  );

  RETURN jsonb_build_object(
    'approval_id', p_approval_id,
    'executed', true,
    'channel', v_channel,
    'checklist_code', v_code
  );
END;
$$;

REVOKE ALL ON FUNCTION public.panfilo_execute_approved_tool(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.panfilo_execute_approved_tool(uuid) TO authenticated;
