-- Fase 2 (2026-12-28): Panfilo proactivity + Business leads.
--
-- PREPARED, NOT APPLIED. Lives in supabase/pending/ by design (see
-- supabase/pending/README.md): move into supabase/migrations/ only in the
-- same change that ships the code that depends on it, then rehearse and
-- apply. Do NOT apply before January: the runtime's SupabaseReminderStore
-- and the Business agent read these tables.
--
-- Tables:
-- 1. panfilo_reminders        — one-shot follow-ups (deadline, missing
--                              document, campaign report due, lead follow-up).
--                              surface = 'social' | 'business'.
-- 2. panfilo_scheduled_tasks — recurring agent tasks (5-field cron, UTC).
-- 3. business_leads          — Business leads. Leads are captured ONLY
--                              inside immitrip.com and shared with a partner
--                              ONLY with the person's consent inside the
--                              platform. No raw contact PII in this table:
--                              only a reference + status + consent flag;
--                              contact details stay in the case / CRM record
--                              they point to.

create table if not exists public.panfilo_reminders (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  user_id uuid not null,
  case_id uuid,
  campaign_id uuid,
  lead_id uuid,
  kind text not null check (kind in (
    'deadline_follow_up', 'missing_document', 'case_digest',
    'campaign_report_due', 'lead_follow_up'
  )),
  surface text not null default 'social' check (surface in ('social', 'business')),
  due_at timestamptz not null,
  message text not null check (char_length(message) between 1 and 2000),
  status text not null default 'pending' check (status in (
    'pending', 'sent', 'cancelled', 'failed'
  )),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.panfilo_scheduled_tasks (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  user_id uuid not null,
  kind text not null check (kind in (
    'deadline_follow_up', 'missing_document', 'case_digest',
    'campaign_report_due', 'lead_follow_up'
  )),
  surface text not null default 'social' check (surface in ('social', 'business')),
  cron text not null,
  message_template text not null check (char_length(message_template) between 1 and 2000),
  active boolean not null default true,
  last_run_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.business_leads (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  organization_id uuid,
  reference text not null,
  source text not null default 'platform',
  status text not null default 'new' check (status in (
    'new', 'contacted', 'qualified', 'converted', 'lost'
  )),
  -- Consent to share this lead with a partner, given inside the platform.
  consent_to_share boolean not null default false,
  campaign_id uuid,
  owner_user_id uuid,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists panfilo_reminders_due_idx
  on public.panfilo_reminders (status, due_at)
  where status = 'pending';
create index if not exists panfilo_reminders_tenant_idx
  on public.panfilo_reminders (tenant_id, user_id);
create index if not exists panfilo_scheduled_tasks_active_idx
  on public.panfilo_scheduled_tasks (active)
  where active;
create index if not exists business_leads_tenant_status_idx
  on public.business_leads (tenant_id, status);

-- updated_at maintenance (same pattern as the Panfilo MVP tables).
create or replace function public.panfilo_fase2_touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists panfilo_reminders_touch on public.panfilo_reminders;
create trigger panfilo_reminders_touch
  before update on public.panfilo_reminders
  for each row execute function public.panfilo_fase2_touch_updated_at();

drop trigger if exists panfilo_scheduled_tasks_touch on public.panfilo_scheduled_tasks;
create trigger panfilo_scheduled_tasks_touch
  before update on public.panfilo_scheduled_tasks
  for each row execute function public.panfilo_fase2_touch_updated_at();

drop trigger if exists business_leads_touch on public.business_leads;
create trigger business_leads_touch
  before update on public.business_leads
  for each row execute function public.panfilo_fase2_touch_updated_at();

-- RLS: fail-closed, tenant membership only (same pattern as
-- panfilo_cases_mvp.sql: panfilo_is_tenant_member(tenant_id)).
alter table public.panfilo_reminders enable row level security;
alter table public.panfilo_scheduled_tasks enable row level security;
alter table public.business_leads enable row level security;

drop policy if exists panfilo_reminders_member on public.panfilo_reminders;
create policy panfilo_reminders_member on public.panfilo_reminders
  for all using (public.panfilo_is_tenant_member(tenant_id))
  with check (public.panfilo_is_tenant_member(tenant_id));

drop policy if exists panfilo_scheduled_tasks_member on public.panfilo_scheduled_tasks;
create policy panfilo_scheduled_tasks_member on public.panfilo_scheduled_tasks
  for all using (public.panfilo_is_tenant_member(tenant_id))
  with check (public.panfilo_is_tenant_member(tenant_id));

drop policy if exists business_leads_member on public.business_leads;
create policy business_leads_member on public.business_leads
  for all using (public.panfilo_is_tenant_member(tenant_id))
  with check (public.panfilo_is_tenant_member(tenant_id));

revoke all on public.panfilo_reminders from public, anon;
revoke all on public.panfilo_scheduled_tasks from public, anon;
revoke all on public.business_leads from public, anon;
grant select, insert, update, delete
  on public.panfilo_reminders, public.panfilo_scheduled_tasks, public.business_leads
  to authenticated;
