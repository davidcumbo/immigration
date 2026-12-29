-- ============================================================================
-- Fase 0 (C-1 + Business) — role-scoped RLS for Panfilo and HIMMIH Business
-- File: supabase/pending/20261228120000_panfilo_role_rls.sql
-- Status: PREPARED ONLY. Do NOT apply before January (see README in this
-- folder). Applying it before the frontend and the Panfilo Worker move off
-- direct PostgREST writes BREAKS the case flow on purpose: after this
-- migration, `authenticated` can no longer INSERT/UPDATE/DELETE Panfilo
-- rows directly — writes go only through SECURITY DEFINER RPCs.
--
-- What changes
--   Panfilo (Social + Business tenants)
--   * `panfilo_tenant_members.role` gains 'advertiser' and 'partner'. A
--     trigger forbids those two roles on any tenant whose kind is not
--     'business' — a business tenant IS the company (one tenant per
--     organization, via panfilo_tenants.organization_id).
--   * The five MVP `FOR ALL` policies (any tenant member could write
--     anything) are replaced by SELECT-only, role-scoped policies:
--     staff (consultant/lawyer/manager/admin) and auditors read everything
--     in the tenant; an advertiser/partner reads everything in THEIR OWN
--     business tenant and nothing of any other company; a client reads only
--     their own cases (client_user_id / assignee_user_id) and the child rows
--     of those cases. No INSERT/UPDATE/DELETE policy for `authenticated`
--     remains on any Panfilo table — writes are RPC-only.
--   * The missing REVOKE/GRANT block the MVP migration never had.
--   * HITL guards in panfilo_decide_approval / panfilo_execute_approved_tool:
--     a member can never decide their own approval request, and on a
--     business tenant the decider/executor must NOT be a member of the
--     owning organization (an external consultant/lawyer decides). This
--     closes the hole where an org OWNER was mapped to tenant 'manager'
--     by panfilo_ensure_business_tenant and could have decided their own
--     company's cases. panfilo_ensure_business_tenant now maps the org
--     PARTNER_MANAGER role to tenant 'partner' instead of 'consultant'.
--
--   HIMMIH Business (business.immitrip.com) — Davi, 2026-12-28
--   Panfilo also runs on Business, so the same tenant rule applies there.
--   The Business tables already carry their own membership-scoped SELECT
--   policies (business_can / ads_can); this migration only ADDS what is
--   missing and VERIFIES the rest — it never drops a Business policy it
--   did not read. Added here:
--   * ad_campaigns / ad_sets / ad_units / ad_creatives / ad_media_assets:
--     INSERT/UPDATE for the account's management roles, with a status
--     guard that makes self-approval impossible: a campaign created or
--     edited through PostgREST can only ever be DRAFT, PENDING_PAYMENT,
--     PENDING_REVIEW, PAUSED or COMPLETED — never APPROVED or ACTIVE.
--     Approval to ACTIVE stays with the staff moderation RPCs. A trigger
--     also forbids moving a campaign between ad accounts. No DELETE
--     policy: campaigns end as PAUSED/COMPLETED, never deleted.
--   * market_purchases: SELECT for the buyer, the seller, and the buying
--     organization's OWNER/ADMIN/BILLING_MANAGER. No INSERT policy:
--     purchases are created by the purchase RPC only.
--   Verified (not redefined) by the self-check at the end: relocation
--   cases/tasks/events, talent jobs/applications/notes/interviews,
--   organizations/organization_members, ad_leads (RPC-only by design:
--   REVOKE ALL, zero policies — the advertiser reads leads through
--   allow-listed RPCs, never directly), the plan/billing tables
--   (RLS on, REVOKE ALL, service-role only), market_items (published-read
--   policy only; seller writes through PostgREST were deliberately
--   revoked — writes go through RPC/service-role) and
--   market_order_events (service-role only, immutable trigger).
--   Open item for January: the org -> marketplace-seller link is not
--   verified in code (market_items.seller_id points at profiles, not at
--   organizations), so no org-scoped policy is added for market_items.
--
-- Preconditions (fail the migration if unmet — see the self-check)
--   * The PR code is deployed (frontend writes via RPC/Worker, not
--     PostgREST; worker/panfilo/runtimeTurn.ts no longer POSTs
--     panfilo_cases directly). Grep before applying:
--       rg "from\('panfilo_(cases|documents|case_checklist_items|tasks|approvals)'\)" src worker
--       rg "\.insert\(|\.upsert\(|\.update\(|\.delete\(\)" src/lib/panfiloCases.ts
--   * supabase/migrations/20261110160000_panfilo_cases_mvp.sql applied
--     (the policies dropped here exist only there).
--   * supabase/migrations/20261110210000_panfilo_business_org_tenant.sql
--     applied (panfilo_tenants.organization_id + panfilo_ensure_business_tenant).
--   * The Business migrations that own the tables verified below.
--
-- Rollback: re-create the five MVP `FOR ALL` policies and drop the new
-- ones (see supabase/pending/README.md, "Rollback"). The HITL guards and
-- the role CHECK extension are safe to keep.
-- ============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Role helpers (same shape as panfilo_is_tenant_member from the MVP)
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.panfilo_member_role(p_tenant uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT m.role
  FROM public.panfilo_tenant_members m
  WHERE m.tenant_id = p_tenant AND m.user_id = auth.uid()
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.panfilo_is_staff(p_tenant uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.panfilo_tenant_members m
    WHERE m.tenant_id = p_tenant
      AND m.user_id = auth.uid()
      AND m.role IN ('consultant', 'lawyer', 'manager', 'admin')
  );
$$;

CREATE OR REPLACE FUNCTION public.panfilo_is_auditor(p_tenant uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.panfilo_tenant_members m
    WHERE m.tenant_id = p_tenant
      AND m.user_id = auth.uid()
      AND m.role = 'auditor'
  );
$$;

-- An advertiser/partner member of a BUSINESS tenant: the tenant is their
-- company, so they see the company's cases — and only those.
CREATE OR REPLACE FUNCTION public.panfilo_is_business_member(p_tenant uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.panfilo_tenant_members m
    JOIN public.panfilo_tenants t ON t.id = m.tenant_id
    WHERE m.tenant_id = p_tenant
      AND m.user_id = auth.uid()
      AND m.role IN ('advertiser', 'partner')
      AND t.kind = 'business'
  );
$$;

-- A client sees a case only when they are its client or its assignee.
CREATE OR REPLACE FUNCTION public.panfilo_case_visible_to_client(p_case uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.panfilo_cases c
    WHERE c.id = p_case
      AND (c.client_user_id = auth.uid() OR c.assignee_user_id = auth.uid())
  );
$$;

-- ---------------------------------------------------------------------------
-- 2. Roles: 'advertiser' and 'partner' join the tenant role set.
--    They are only valid on business tenants (enforced by trigger below).
-- ---------------------------------------------------------------------------

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'panfilo_tenant_members_role_check'
      AND conrelid = 'public.panfilo_tenant_members'::regclass
  ) THEN
    ALTER TABLE public.panfilo_tenant_members
      DROP CONSTRAINT panfilo_tenant_members_role_check;
  END IF;
END $$;

ALTER TABLE public.panfilo_tenant_members
  ADD CONSTRAINT panfilo_tenant_members_role_check CHECK (
    role IN ('client', 'consultant', 'lawyer', 'manager', 'admin', 'auditor',
             'advertiser', 'partner')
  );

CREATE OR REPLACE FUNCTION public.panfilo_check_business_role()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_kind text;
BEGIN
  IF NEW.role IN ('advertiser', 'partner') THEN
    SELECT kind INTO v_kind FROM public.panfilo_tenants WHERE id = NEW.tenant_id;
    IF v_kind IS DISTINCT FROM 'business' THEN
      RAISE EXCEPTION 'panfilo: role % is only allowed on business tenants', NEW.role;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS panfilo_business_role_only ON public.panfilo_tenant_members;
CREATE TRIGGER panfilo_business_role_only
  BEFORE INSERT OR UPDATE OF role, tenant_id ON public.panfilo_tenant_members
  FOR EACH ROW EXECUTE FUNCTION public.panfilo_check_business_role();

-- ---------------------------------------------------------------------------
-- 3. Privileges the MVP migration never set (C-1).
--    Authenticated users get SELECT only, and only where a policy allows it;
--    writes are service-role / SECURITY DEFINER RPCs.
-- ---------------------------------------------------------------------------

REVOKE ALL ON TABLE
  public.panfilo_tenants,
  public.panfilo_tenant_members,
  public.panfilo_cases,
  public.panfilo_documents,
  public.panfilo_case_checklist_items,
  public.panfilo_tasks,
  public.panfilo_approvals,
  public.panfilo_ai_runs,
  public.panfilo_audit_logs
FROM public, anon, authenticated;

GRANT SELECT ON TABLE
  public.panfilo_tenants,
  public.panfilo_tenant_members,
  public.panfilo_cases,
  public.panfilo_documents,
  public.panfilo_case_checklist_items,
  public.panfilo_tasks,
  public.panfilo_approvals,
  public.panfilo_ai_runs,
  public.panfilo_audit_logs
TO authenticated;

GRANT ALL ON TABLE
  public.panfilo_tenants,
  public.panfilo_tenant_members,
  public.panfilo_cases,
  public.panfilo_documents,
  public.panfilo_case_checklist_items,
  public.panfilo_tasks,
  public.panfilo_approvals,
  public.panfilo_ai_runs,
  public.panfilo_audit_logs
TO service_role;

-- ---------------------------------------------------------------------------
-- 4. Role-scoped SELECT policies. The five MVP `FOR ALL` policies go away;
--    no INSERT/UPDATE/DELETE policy for `authenticated` remains.
-- ---------------------------------------------------------------------------

DROP POLICY IF EXISTS panfilo_cases_all ON public.panfilo_cases;
DROP POLICY IF EXISTS panfilo_documents_all ON public.panfilo_documents;
DROP POLICY IF EXISTS panfilo_checklist_all ON public.panfilo_case_checklist_items;
DROP POLICY IF EXISTS panfilo_tasks_all ON public.panfilo_tasks;
DROP POLICY IF EXISTS panfilo_approvals_all ON public.panfilo_approvals;
-- The old membership-scoped reads on runs/audit were too broad for clients:
-- they exposed every case in the tenant. Narrowed to the same scope below.
DROP POLICY IF EXISTS panfilo_ai_runs_select ON public.panfilo_ai_runs;
DROP POLICY IF EXISTS panfilo_audit_select ON public.panfilo_audit_logs;
-- panfilo_tenants_select / panfilo_members_select (membership-scoped) stay:
-- any member may read their own tenant row and its roster.

CREATE POLICY panfilo_cases_select ON public.panfilo_cases
  FOR SELECT TO authenticated USING (
    (SELECT public.panfilo_is_staff(tenant_id))
    OR (SELECT public.panfilo_is_auditor(tenant_id))
    OR (SELECT public.panfilo_is_business_member(tenant_id))
    OR client_user_id = auth.uid()
    OR assignee_user_id = auth.uid()
  );

CREATE POLICY panfilo_documents_select ON public.panfilo_documents
  FOR SELECT TO authenticated USING (
    (SELECT public.panfilo_is_staff(tenant_id))
    OR (SELECT public.panfilo_is_auditor(tenant_id))
    OR (SELECT public.panfilo_is_business_member(tenant_id))
    OR (SELECT public.panfilo_case_visible_to_client(case_id))
  );

CREATE POLICY panfilo_checklist_select ON public.panfilo_case_checklist_items
  FOR SELECT TO authenticated USING (
    (SELECT public.panfilo_is_staff(tenant_id))
    OR (SELECT public.panfilo_is_auditor(tenant_id))
    OR (SELECT public.panfilo_is_business_member(tenant_id))
    OR (SELECT public.panfilo_case_visible_to_client(case_id))
  );

CREATE POLICY panfilo_tasks_select ON public.panfilo_tasks
  FOR SELECT TO authenticated USING (
    (SELECT public.panfilo_is_staff(tenant_id))
    OR (SELECT public.panfilo_is_auditor(tenant_id))
    OR (SELECT public.panfilo_is_business_member(tenant_id))
    OR (SELECT public.panfilo_case_visible_to_client(case_id))
  );

CREATE POLICY panfilo_approvals_select ON public.panfilo_approvals
  FOR SELECT TO authenticated USING (
    (SELECT public.panfilo_is_staff(tenant_id))
    OR (SELECT public.panfilo_is_auditor(tenant_id))
    OR (SELECT public.panfilo_is_business_member(tenant_id))
    OR (SELECT public.panfilo_case_visible_to_client(case_id))
  );

CREATE POLICY panfilo_ai_runs_select ON public.panfilo_ai_runs
  FOR SELECT TO authenticated USING (
    (SELECT public.panfilo_is_staff(tenant_id))
    OR (SELECT public.panfilo_is_auditor(tenant_id))
    OR (SELECT public.panfilo_is_business_member(tenant_id))
    OR (case_id IS NOT NULL AND (SELECT public.panfilo_case_visible_to_client(case_id)))
  );

CREATE POLICY panfilo_audit_select ON public.panfilo_audit_logs
  FOR SELECT TO authenticated USING (
    (SELECT public.panfilo_is_staff(tenant_id))
    OR (SELECT public.panfilo_is_auditor(tenant_id))
    OR (SELECT public.panfilo_is_business_member(tenant_id))
    OR (case_id IS NOT NULL AND (SELECT public.panfilo_case_visible_to_client(case_id)))
  );

-- ---------------------------------------------------------------------------
-- 5. HITL guards: no self-decision, and no decision from inside the
--    company that owns a business case.
-- ---------------------------------------------------------------------------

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
  v_kind text;
  v_org uuid;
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

  -- Fase 0: nobody decides their own approval request.
  IF v_row.requested_by IS NOT NULL AND v_row.requested_by = v_uid THEN
    RAISE EXCEPTION 'cannot_decide_own_request';
  END IF;

  -- Fase 0 (Business): on a business tenant the decider must be external
  -- to the owning organization — an advertiser/partner (or an org OWNER
  -- mapped to tenant 'manager') can never approve their own company's case.
  SELECT t.kind, t.organization_id INTO v_kind, v_org
  FROM panfilo_tenants t WHERE t.id = v_row.tenant_id;
  IF v_kind = 'business' AND v_org IS NOT NULL AND EXISTS (
    SELECT 1 FROM organization_members om
    WHERE om.organization_id = v_org AND om.user_id = v_uid
  ) THEN
    RAISE EXCEPTION 'business_decider_must_be_external';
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
  v_kind text;
  v_org uuid;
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

  -- Fase 0 (Business): same external-decider rule as decide_approval —
  -- executing an approved tool on your own company's case is still a
  -- self-approval. (No cannot_decide_own_request check here: execution
  -- follows a decision someone else already made.)
  SELECT t.kind, t.organization_id INTO v_kind, v_org
  FROM panfilo_tenants t WHERE t.id = v_row.tenant_id;
  IF v_kind = 'business' AND v_org IS NOT NULL AND EXISTS (
    SELECT 1 FROM organization_members om
    WHERE om.organization_id = v_org AND om.user_id = v_uid
  ) THEN
    RAISE EXCEPTION 'business_decider_must_be_external';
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

-- panfilo_ensure_business_tenant: an org PARTNER_MANAGER used to fall
-- through to tenant 'consultant' — a role that can decide approvals.
-- They are now tenant 'partner': read/write their own company's cases,
-- never a HITL decider.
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
      WHEN v_role = 'PARTNER_MANAGER' THEN 'partner'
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

-- ---------------------------------------------------------------------------
-- 6. HIMMIH Business tables.
--    Rule for this section: only ADD what is missing; never drop a policy
--    this migration did not read. The verification block (6a) lists what
--    already exists so the January operator can see it in the apply log.
-- ---------------------------------------------------------------------------

-- 6a. Verify the closures this migration relies on but does not redefine.
DO $$
DECLARE
  v_missing text[] := '{}';
  v_expected text[] := ARRAY[
    'organization_relocation_cases', 'organization_relocation_tasks',
    'organization_relocation_events',
    'talent_jobs', 'talent_applications', 'talent_notes', 'talent_interviews',
    'organizations', 'organization_members',
    'ad_leads',
    'business_plans', 'business_plan_settings', 'organization_plans',
    'business_plan_payments', 'business_plan_requests', 'business_plan_checkouts',
    'market_items', 'market_order_events'
  ];
  v_name text;
  v_row record;
BEGIN
  FOREACH v_name IN ARRAY v_expected LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_class c
      WHERE c.relname = v_name AND c.relnamespace = 'public'::regnamespace
    ) THEN
      v_missing := array_append(v_missing, v_name || ' (table missing)');
    END IF;
  END LOOP;
  FOR v_row IN
    SELECT c.relname AS table_name,
           c.relrowsecurity AS rls,
           count(p.polname) AS policies
    FROM pg_class c
    LEFT JOIN pg_policy p ON p.polrelid = c.oid
    WHERE c.relname = ANY (v_expected)
    AND c.relnamespace = 'public'::regnamespace
    GROUP BY c.relname, c.relrowsecurity
  LOOP
    IF NOT v_row.rls THEN
      v_missing := array_append(v_missing, v_row.table_name || ' (RLS off)');
    ELSIF v_row.policies = 0 AND v_row.table_name <> 'ad_leads'
      AND v_row.table_name NOT LIKE 'business_%'
      AND v_row.table_name NOT LIKE 'organization_plan%'
      AND v_row.table_name <> 'market_order_events' THEN
      -- RLS on with zero policies is fail-closed (deny all) — allowed for
      -- the RPC-only tables, but unexpected for the read tables above.
      v_missing := array_append(v_missing, v_row.table_name || ' (RLS on, zero policies)');
    END IF;
    RAISE NOTICE 'business table %: RLS=%, policies=%', v_row.table_name, v_row.rls, v_row.policies;
  END LOOP;
  -- ad_leads is RPC-only by design: RLS on, REVOKE ALL, zero policies.
  IF EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'ad_leads'
  ) THEN
    RAISE EXCEPTION 'ad_leads must stay RPC-only: unexpected policy found';
  END IF;
  IF array_length(v_missing, 1) > 0 THEN
    RAISE EXCEPTION 'business RLS closure missing: %', array_to_string(v_missing, ', ');
  END IF;
END $$;

-- 6b. Ads campaigns: the missing write path, with self-approval impossible.
--     An advertiser manages ONLY their own account's campaigns (ads_can),
--     and a campaign written through PostgREST can never become APPROVED or
--     ACTIVE — that transition stays with the staff moderation RPCs.
--     (SELECT policies ad_campaigns_read etc. already exist and stay.)
GRANT INSERT, UPDATE ON TABLE
  public.ad_campaigns,
  public.ad_sets,
  public.ad_units,
  public.ad_creatives,
  public.ad_media_assets
TO authenticated;

DROP POLICY IF EXISTS ad_campaigns_write ON public.ad_campaigns;
CREATE POLICY ad_campaigns_write ON public.ad_campaigns
  FOR INSERT TO authenticated
  WITH CHECK (
    (SELECT public.ads_can(ad_account_id, 'campaigns.write'))
    AND status IN ('DRAFT', 'PENDING_PAYMENT')
  );

DROP POLICY IF EXISTS ad_campaigns_update ON public.ad_campaigns;
CREATE POLICY ad_campaigns_update ON public.ad_campaigns
  FOR UPDATE TO authenticated
  USING (
    (SELECT public.ads_can(ad_account_id, 'campaigns.write'))
    AND status IN ('DRAFT', 'REJECTED', 'PAUSED', 'COMPLETED', 'PENDING_PAYMENT')
  )
  WITH CHECK (
    (SELECT public.ads_can(ad_account_id, 'campaigns.write'))
    AND status IN ('DRAFT', 'PENDING_PAYMENT', 'PENDING_REVIEW', 'PAUSED', 'COMPLETED')
  );

-- A campaign never moves between ad accounts, even between two accounts
-- the same advertiser manages (that would dodge the review on the old one).
CREATE OR REPLACE FUNCTION public.ad_campaigns_account_immutable()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.ad_account_id IS DISTINCT FROM NEW.ad_account_id THEN
    RAISE EXCEPTION 'ads: a campaign cannot move between ad accounts';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS ad_campaigns_account_immutable ON public.ad_campaigns;
CREATE TRIGGER ad_campaigns_account_immutable
  BEFORE UPDATE OF ad_account_id ON public.ad_campaigns
  FOR EACH ROW EXECUTE FUNCTION public.ad_campaigns_account_immutable();

DROP POLICY IF EXISTS ad_sets_write ON public.ad_sets;
CREATE POLICY ad_sets_write ON public.ad_sets
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.ads_can(ad_account_id, 'campaigns.write')));
DROP POLICY IF EXISTS ad_sets_update ON public.ad_sets;
CREATE POLICY ad_sets_update ON public.ad_sets
  FOR UPDATE TO authenticated
  USING ((SELECT public.ads_can(ad_account_id, 'campaigns.write')))
  WITH CHECK ((SELECT public.ads_can(ad_account_id, 'campaigns.write')));

DROP POLICY IF EXISTS ad_units_write ON public.ad_units;
CREATE POLICY ad_units_write ON public.ad_units
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.ads_can(ad_account_id, 'campaigns.write')));
DROP POLICY IF EXISTS ad_units_update ON public.ad_units;
CREATE POLICY ad_units_update ON public.ad_units
  FOR UPDATE TO authenticated
  USING ((SELECT public.ads_can(ad_account_id, 'campaigns.write')))
  WITH CHECK ((SELECT public.ads_can(ad_account_id, 'campaigns.write')));

DROP POLICY IF EXISTS ad_creatives_write ON public.ad_creatives;
CREATE POLICY ad_creatives_write ON public.ad_creatives
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.ads_can(ad_account_id, 'creatives.write')));
DROP POLICY IF EXISTS ad_creatives_update ON public.ad_creatives;
CREATE POLICY ad_creatives_update ON public.ad_creatives
  FOR UPDATE TO authenticated
  USING ((SELECT public.ads_can(ad_account_id, 'creatives.write')))
  WITH CHECK ((SELECT public.ads_can(ad_account_id, 'creatives.write')));

DROP POLICY IF EXISTS ad_media_assets_write ON public.ad_media_assets;
CREATE POLICY ad_media_assets_write ON public.ad_media_assets
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.ads_can(ad_account_id, 'creatives.write')));
DROP POLICY IF EXISTS ad_media_assets_update ON public.ad_media_assets;
CREATE POLICY ad_media_assets_update ON public.ad_media_assets
  FOR UPDATE TO authenticated
  USING ((SELECT public.ads_can(ad_account_id, 'creatives.write')))
  WITH CHECK ((SELECT public.ads_can(ad_account_id, 'creatives.write')));

-- No DELETE policy on any ads campaign table: campaigns end as
-- PAUSED/COMPLETED. Deletion stays with the service role.

-- 6c. Marketplace purchases: the buyer, the seller, and the buying
--     organization's billing roles may read a purchase. No INSERT policy:
--     purchases are created by the purchase RPC only.
DROP POLICY IF EXISTS market_purchases_buyer_seller_read ON public.market_purchases;
CREATE POLICY market_purchases_buyer_seller_read ON public.market_purchases
  FOR SELECT TO authenticated USING (
    buyer_id = auth.uid()
    OR seller_id = auth.uid()
    OR (
      organization_id IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM public.organization_members om
        WHERE om.organization_id = market_purchases.organization_id
          AND om.user_id = auth.uid()
          AND om.role IN ('OWNER', 'ADMIN', 'BILLING_MANAGER')
      )
    )
  );

-- ---------------------------------------------------------------------------
-- 7. Self-check. Fail the migration if the old broad policies survived,
--    or if a write policy for `authenticated` remains on approvals.
-- ---------------------------------------------------------------------------

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename IN ('panfilo_cases', 'panfilo_documents',
                        'panfilo_case_checklist_items', 'panfilo_tasks',
                        'panfilo_approvals')
      AND cmd = 'ALL'
  ) THEN
    RAISE EXCEPTION 'panfilo: a FOR ALL policy survived the migration';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'panfilo_approvals'
      AND cmd IN ('INSERT', 'UPDATE', 'DELETE')
  ) THEN
    RAISE EXCEPTION 'panfilo: a write policy for panfilo_approvals survived';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename IN ('panfilo_cases', 'panfilo_documents',
                        'panfilo_case_checklist_items', 'panfilo_tasks')
      AND cmd IN ('INSERT', 'UPDATE', 'DELETE')
  ) THEN
    RAISE EXCEPTION 'panfilo: a write policy for a case table survived';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'panfilo_cases'
      AND policyname = 'panfilo_cases_select' AND cmd = 'SELECT'
  ) THEN
    RAISE EXCEPTION 'panfilo: panfilo_cases_select was not created';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'panfilo_approvals'
      AND policyname = 'panfilo_approvals_select' AND cmd = 'SELECT'
  ) THEN
    RAISE EXCEPTION 'panfilo: panfilo_approvals_select was not created';
  END IF;
  -- List every pre-existing policy on the Business tables this migration
  -- touched, so the January operator can spot a permissive one that
  -- conflicts with the new write policies (policies are OR-ed: a leftover
  -- FOR ALL would silently defeat the status guard).
  RAISE NOTICE 'business policies present at apply time: %',
    (SELECT coalesce(string_agg(tablename || '.' || policyname || ' (' || cmd || ')', ', '), '(none)')
     FROM pg_policies
     WHERE schemaname = 'public'
       AND tablename IN ('ad_campaigns', 'ad_sets', 'ad_units', 'ad_creatives',
                         'ad_media_assets', 'market_purchases'));
END $$;

COMMIT;
