-- Panfilo AI MVP schema: cases, documents metadata, regulatory sources,
-- embeddings (section-level), HITL approvals, audit + ai_runs.
-- Additive; does not replace journey_* tables. Link via profile/user ids.
-- RLS fail-closed. Apply only after local BEGIN/ROLLBACK rehearsal.

CREATE EXTENSION IF NOT EXISTS "pgcrypto";
-- Supabase keeps vector under the extensions schema (not public).
CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA extensions;

-- ---------------------------------------------------------------------------
-- Tenants (Business orgs map here; Trip self-serve uses a personal tenant)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS panfilo_tenants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  name text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('personal', 'business')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS panfilo_tenant_members (
  tenant_id uuid NOT NULL REFERENCES panfilo_tenants (id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  role text NOT NULL CHECK (
    role IN ('client', 'consultant', 'lawyer', 'manager', 'admin', 'auditor')
  ),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, user_id)
);

-- ---------------------------------------------------------------------------
-- Cases
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS panfilo_cases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES panfilo_tenants (id) ON DELETE CASCADE,
  client_user_id uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  assignee_user_id uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  journey_profile_id uuid NULL REFERENCES public.journey_profiles (id) ON DELETE SET NULL,
  case_type text NOT NULL CHECK (
    case_type IN (
      'tourism', 'study', 'work', 'family', 'investment', 'residence', 'other'
    )
  ),
  status text NOT NULL DEFAULT 'intake'
    CHECK (status IN (
      'intake', 'collecting_documents', 'in_review', 'blocked',
      'ready_for_submission', 'submitted', 'closed'
    )),
  destination_country text,
  nationality text,
  visa_category text,
  title text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS panfilo_cases_tenant_status_idx
  ON panfilo_cases (tenant_id, status, updated_at DESC);

-- ---------------------------------------------------------------------------
-- Documents (R2 object is immutable; row holds metadata + hash)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS panfilo_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES panfilo_tenants (id) ON DELETE CASCADE,
  case_id uuid NOT NULL REFERENCES panfilo_cases (id) ON DELETE CASCADE,
  uploaded_by uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  document_type text,
  r2_bucket text NOT NULL,
  r2_key text NOT NULL,
  sha256 text NOT NULL,
  mime_measured text,
  ocr_text_ref text,
  extraction jsonb NOT NULL DEFAULT '{}'::jsonb,
  confidence text,
  status text NOT NULL DEFAULT 'uploaded'
    CHECK (status IN (
      'uploaded', 'processing', 'needs_review', 'accepted', 'rejected'
    )),
  human_reviewed_by uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  human_reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, sha256)
);

CREATE INDEX IF NOT EXISTS panfilo_documents_case_idx
  ON panfilo_documents (tenant_id, case_id, status);

-- ---------------------------------------------------------------------------
-- Regulatory sources (versioned; never overwrite — close previous effective_to)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS panfilo_regulatory_sources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  country text NOT NULL,
  authority text NOT NULL,
  norm_type text NOT NULL,
  official_url text NOT NULL,
  language text NOT NULL DEFAULT 'en',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS panfilo_regulatory_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id uuid NOT NULL REFERENCES panfilo_regulatory_sources (id) ON DELETE CASCADE,
  version_label text NOT NULL,
  effective_from date,
  effective_to date,
  content_sha256 text NOT NULL,
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'pending_review', 'active', 'superseded', 'rejected')),
  reviewed_by uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (source_id, version_label, content_sha256)
);

CREATE TABLE IF NOT EXISTS panfilo_regulatory_sections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  version_id uuid NOT NULL REFERENCES panfilo_regulatory_versions (id) ON DELETE CASCADE,
  section_anchor text,
  heading text,
  body_hash text NOT NULL,
  body_text text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Section embeddings only; index active versions in application queries.
CREATE TABLE IF NOT EXISTS panfilo_regulatory_embeddings (
  section_id uuid PRIMARY KEY REFERENCES panfilo_regulatory_sections (id) ON DELETE CASCADE,
  embedding extensions.vector(1536) NOT NULL,
  model text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- Checklist + tasks
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS panfilo_case_checklist_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES panfilo_tenants (id) ON DELETE CASCADE,
  case_id uuid NOT NULL REFERENCES panfilo_cases (id) ON DELETE CASCADE,
  code text NOT NULL,
  label text NOT NULL,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'in_progress', 'done', 'blocked', 'waived')),
  due_at timestamptz,
  sort_order int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (case_id, code)
);

CREATE TABLE IF NOT EXISTS panfilo_tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES panfilo_tenants (id) ON DELETE CASCADE,
  case_id uuid NOT NULL REFERENCES panfilo_cases (id) ON DELETE CASCADE,
  assignee_user_id uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  title text NOT NULL,
  status text NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'done', 'cancelled')),
  due_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- Human-in-the-loop approvals (external send / pay / book / submit)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS panfilo_approvals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES panfilo_tenants (id) ON DELETE CASCADE,
  case_id uuid NOT NULL REFERENCES panfilo_cases (id) ON DELETE CASCADE,
  tool_name text NOT NULL,
  summary text NOT NULL,
  payload_redacted jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected', 'expired')),
  requested_by uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  decided_by uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  decided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS panfilo_approvals_pending_idx
  ON panfilo_approvals (tenant_id, status, created_at DESC)
  WHERE status = 'pending';

-- ---------------------------------------------------------------------------
-- Audit + AI runs (no raw PII / document bodies)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS panfilo_ai_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES panfilo_tenants (id) ON DELETE CASCADE,
  case_id uuid REFERENCES panfilo_cases (id) ON DELETE SET NULL,
  user_id uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  thread_id text NOT NULL,
  agent_name text NOT NULL,
  model_name text,
  prompt_version text,
  input_tokens int,
  output_tokens int,
  cost_estimate_usd numeric(12, 6),
  latency_ms int,
  status text NOT NULL,
  schema_validation_ok boolean,
  requires_human_review boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS panfilo_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES panfilo_tenants (id) ON DELETE CASCADE,
  case_id uuid,
  actor_user_id uuid,
  agent_name text,
  model_name text,
  tool_name text,
  input_summary jsonb NOT NULL DEFAULT '{}'::jsonb,
  output_summary jsonb NOT NULL DEFAULT '{}'::jsonb,
  approval_id uuid REFERENCES panfilo_approvals (id) ON DELETE SET NULL,
  result text,
  cost_estimate_usd numeric(12, 6),
  trace_id text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS panfilo_audit_logs_tenant_created_idx
  ON panfilo_audit_logs (tenant_id, created_at DESC);

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
ALTER TABLE panfilo_tenants ENABLE ROW LEVEL SECURITY;
ALTER TABLE panfilo_tenant_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE panfilo_cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE panfilo_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE panfilo_case_checklist_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE panfilo_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE panfilo_approvals ENABLE ROW LEVEL SECURITY;
ALTER TABLE panfilo_ai_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE panfilo_audit_logs ENABLE ROW LEVEL SECURITY;

-- Helper: membership check
CREATE OR REPLACE FUNCTION panfilo_is_tenant_member(p_tenant uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM panfilo_tenant_members m
    WHERE m.tenant_id = p_tenant AND m.user_id = auth.uid()
  );
$$;

CREATE POLICY panfilo_tenants_select ON panfilo_tenants
  FOR SELECT USING (panfilo_is_tenant_member(id));

CREATE POLICY panfilo_members_select ON panfilo_tenant_members
  FOR SELECT USING (panfilo_is_tenant_member(tenant_id));

CREATE POLICY panfilo_cases_all ON panfilo_cases
  FOR ALL USING (panfilo_is_tenant_member(tenant_id))
  WITH CHECK (panfilo_is_tenant_member(tenant_id));

CREATE POLICY panfilo_documents_all ON panfilo_documents
  FOR ALL USING (panfilo_is_tenant_member(tenant_id))
  WITH CHECK (panfilo_is_tenant_member(tenant_id));

CREATE POLICY panfilo_checklist_all ON panfilo_case_checklist_items
  FOR ALL USING (panfilo_is_tenant_member(tenant_id))
  WITH CHECK (panfilo_is_tenant_member(tenant_id));

CREATE POLICY panfilo_tasks_all ON panfilo_tasks
  FOR ALL USING (panfilo_is_tenant_member(tenant_id))
  WITH CHECK (panfilo_is_tenant_member(tenant_id));

CREATE POLICY panfilo_approvals_all ON panfilo_approvals
  FOR ALL USING (panfilo_is_tenant_member(tenant_id))
  WITH CHECK (panfilo_is_tenant_member(tenant_id));

CREATE POLICY panfilo_ai_runs_select ON panfilo_ai_runs
  FOR SELECT USING (panfilo_is_tenant_member(tenant_id));

CREATE POLICY panfilo_audit_select ON panfilo_audit_logs
  FOR SELECT USING (panfilo_is_tenant_member(tenant_id));

-- Regulatory corpus is read-mostly; writes via service role / approved ingest only.
ALTER TABLE panfilo_regulatory_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE panfilo_regulatory_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE panfilo_regulatory_sections ENABLE ROW LEVEL SECURITY;
ALTER TABLE panfilo_regulatory_embeddings ENABLE ROW LEVEL SECURITY;

CREATE POLICY panfilo_reg_sources_read ON panfilo_regulatory_sources
  FOR SELECT TO authenticated USING (true);

CREATE POLICY panfilo_reg_versions_read ON panfilo_regulatory_versions
  FOR SELECT TO authenticated USING (status = 'active');

CREATE POLICY panfilo_reg_sections_read ON panfilo_regulatory_sections
  FOR SELECT TO authenticated USING (
    EXISTS (
      SELECT 1 FROM panfilo_regulatory_versions v
      WHERE v.id = version_id AND v.status = 'active'
    )
  );
