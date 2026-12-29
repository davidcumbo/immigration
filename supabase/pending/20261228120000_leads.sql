-- Fase 1 (Panfilo agent) — generic leads table.
-- PENDING: do NOT apply before January 2027. Apply with the Fase 1 runtime
-- code (apps/ai). There was no generic `leads` table: only `ad_leads` (ad
-- platform) and Business lead cases via RPC. This table models the whole
-- lead path the product promised — capture -> qualify -> send to a partner
-- with consent — for BOTH sides of the platform:
--
-- - immigration leads (kind='immigration'): a person asking about a visa /
--   travel case; links to panfilo_cases once a case exists.
-- - business leads (kind='business' | 'ads'): a company / advertiser /
--   partner lead — organisation, advertiser account, campaign — e.g. Ads
--   lead-form submissions (list_ads_leads) and business-desk captures.
--   `partner_type` says who the lead may be sent to (lawyer / school /
--   advertiser / other); nothing is sent without consent (see the CHECK).
--
-- Consent is enforced at the database level: a row can only reach
-- status='sent_to_partner' when `consent_given` is true AND
-- `sent_to_partner_at` is set. Role enforcement (who may mark a lead sent)
-- is NOT in this migration: it belongs in a SECURITY DEFINER RPC in
-- January, because the tenant-membership RLS below cannot tell a client
-- from a consultant (same gap as panfilo_approvals — see the 2026-12-28
-- Panfilo audit). Until that RPC exists, only the Worker/service role
-- should move leads to 'sent_to_partner'.
-- `lead_events` is the audit trail for every capture and status change.

create table if not exists public.leads (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid references public.panfilo_tenants (id) on delete cascade,
  kind text not null default 'immigration'
    check (kind in ('immigration', 'business', 'ads')),
  source text not null default 'manual'
    check (source in ('ads_lead_form', 'business_desk', 'social', 'manual', 'partner')),
  status text not null default 'new'
    check (status in ('new', 'contacted', 'qualified', 'sent_to_partner', 'converted', 'lost')),
  -- Contact as the lead gave it (no other PII is stored here).
  contact_name text,
  contact_email text,
  contact_phone text,
  -- Immigration side.
  case_id uuid references public.panfilo_cases (id) on delete set null,
  destination_country text,
  visa_category text,
  -- Business side: advertiser / partner company and campaign.
  organization_id uuid,
  organization_name text,
  advertiser_account_id uuid,
  campaign_id uuid,
  campaign_name text,
  partner_type text
    check (partner_type in ('lawyer', 'school', 'advertiser', 'other')),
  partner_id uuid,
  sent_to_partner_at timestamptz,
  -- Consent: mandatory before any send to a partner (enforced by CHECK).
  consent_given boolean not null default false,
  consent_at timestamptz,
  consent_scope text,
  notes text,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint leads_partner_send_requires_consent
    check (status <> 'sent_to_partner' or (consent_given and sent_to_partner_at is not null)),
  constraint leads_business_needs_org
    check (kind <> 'business' or organization_id is not null)
);

create index if not exists leads_tenant_idx
  on public.leads (tenant_id, created_at desc);
create index if not exists leads_status_idx
  on public.leads (status, created_at desc);
create index if not exists leads_kind_idx
  on public.leads (kind, created_at desc);
create index if not exists leads_campaign_idx
  on public.leads (campaign_id, created_at desc);
create index if not exists leads_organization_idx
  on public.leads (organization_id, created_at desc);
create index if not exists leads_contact_email_idx
  on public.leads (contact_email);

create table if not exists public.lead_events (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references public.leads (id) on delete cascade,
  actor_user_id uuid references auth.users (id) on delete set null,
  event text not null
    check (event in ('created', 'status_changed', 'sent_to_partner', 'note')),
  from_status text,
  to_status text,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists lead_events_lead_idx
  on public.lead_events (lead_id, created_at desc);

alter table public.leads enable row level security;
alter table public.lead_events enable row level security;

-- Tenant members work the leads of their tenant (personal or business).
-- Rows without a tenant (e.g. a public ads form capture before a tenant
-- exists) are invisible to PostgREST; the Worker/service role inserts them.
drop policy if exists leads_select on public.leads;
create policy leads_select on public.leads
  for select using (
    tenant_id is not null and public.panfilo_is_tenant_member(tenant_id)
  );

drop policy if exists leads_insert on public.leads;
create policy leads_insert on public.leads
  for insert with check (
    tenant_id is not null and public.panfilo_is_tenant_member(tenant_id)
  );

drop policy if exists leads_update on public.leads;
create policy leads_update on public.leads
  for update using (
    tenant_id is not null and public.panfilo_is_tenant_member(tenant_id)
  );

drop policy if exists leads_delete on public.leads;
create policy leads_delete on public.leads
  for delete using (
    tenant_id is not null and public.panfilo_is_tenant_member(tenant_id)
  );

drop policy if exists lead_events_select on public.lead_events;
create policy lead_events_select on public.lead_events
  for select using (
    exists (
      select 1 from public.leads l
      where l.id = lead_id
        and l.tenant_id is not null
        and public.panfilo_is_tenant_member(l.tenant_id)
    )
  );

drop policy if exists lead_events_insert on public.lead_events;
create policy lead_events_insert on public.lead_events
  for insert with check (
    exists (
      select 1 from public.leads l
      where l.id = lead_id
        and l.tenant_id is not null
        and public.panfilo_is_tenant_member(l.tenant_id)
    )
  );

revoke all on public.leads from public, anon;
revoke all on public.lead_events from public, anon;
grant select, insert, update, delete on public.leads to authenticated;
grant select, insert on public.lead_events to authenticated;

comment on table public.leads is
  'Fase 1: generic leads (immigration + business/ads) — capture -> qualify -> send to partner with consent.';
comment on table public.lead_events is
  'Fase 1: audit trail for lead captures and status changes.';
