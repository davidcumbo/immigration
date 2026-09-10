-- Community Help / Community Support Requests -- core schema.
--
-- A member asks the community for financial support; an authorized Country
-- or City Leader (the existing leadership hierarchy, via community_can())
-- approves it before it becomes public. Money moves through a generalized
-- version of the existing event contribution ledger (next migration).

-- ---------------------------------------------------------------------------
-- Configuration -- so the 40% platform share and the min/max target amounts
-- are tunable data, not constants scattered through application code.
-- ---------------------------------------------------------------------------

create table if not exists public.community_help_settings (
  id smallint primary key default 1 check (id = 1),
  platform_fee_bps integer not null default 4000 check (platform_fee_bps between 0 and 10000),
  default_min_target numeric(14,2) not null default 20 check (default_min_target > 0),
  default_max_target numeric(14,2) not null default 50000 check (default_max_target > 0),
  max_active_requests_per_member integer not null default 1 check (max_active_requests_per_member between 1 and 10),
  creation_cooldown_hours integer not null default 72 check (creation_cooldown_hours between 0 and 8760),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null
);

comment on table public.community_help_settings is
  'Singleton config row for the Community Help feature: platform fee (basis points) and default fundraising target bounds.';

insert into public.community_help_settings (id) values (1) on conflict (id) do nothing;

create table if not exists public.community_help_currency_limits (
  currency text primary key references public.financial_currencies(code),
  min_target_amount numeric(14,2) not null check (min_target_amount > 0),
  max_target_amount numeric(14,2) not null check (max_target_amount > min_target_amount),
  updated_at timestamptz not null default now()
);

comment on table public.community_help_currency_limits is
  'Per-currency fundraising target bounds for Community Help requests. A currency with no row here falls back to community_help_settings.default_min_target/default_max_target.';

insert into public.community_help_currency_limits (currency, min_target_amount, max_target_amount) values
  ('USD', 20, 50000),
  ('EUR', 20, 50000),
  ('GBP', 20, 50000),
  ('BRL', 100, 250000),
  ('AOA', 15000, 40000000),
  ('CVE', 2000, 5000000),
  ('XOF', 12000, 30000000),
  ('XAF', 12000, 30000000),
  ('MZN', 1200, 3000000)
on conflict (currency) do nothing;

-- ---------------------------------------------------------------------------
-- The request itself
-- ---------------------------------------------------------------------------

create table if not exists public.community_help_requests (
  id uuid primary key default gen_random_uuid(),
  community_id uuid not null references public.communities(id) on delete restrict,
  local_chapter_id uuid,
  requester_id uuid not null references public.profiles(id) on delete restrict,

  title text not null,
  category text not null check (category in (
    'medical', 'housing', 'education', 'legal', 'funeral', 'emergency', 'business_recovery', 'other'
  )),
  description text not null,
  objective text not null,

  currency text not null references public.financial_currencies(code),
  target_amount numeric(14,2) not null check (target_amount > 0 and target_amount <= 999999999.99),

  status text not null default 'draft' check (status in (
    'draft', 'pending_review', 'active', 'rejected', 'suspended', 'goal_reached', 'closed', 'cancelled'
  )),

  rejection_reason text,
  suspension_reason text,
  leader_note text,

  submitted_at timestamptz,
  reviewed_by uuid references public.profiles(id) on delete set null,
  reviewed_at timestamptz,
  closed_at timestamptz,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint community_help_requests_title_not_blank check (btrim(title) <> ''),
  constraint community_help_requests_description_not_blank check (btrim(description) <> ''),
  constraint community_help_requests_objective_not_blank check (btrim(objective) <> ''),

  -- A chapter can only ever belong to the SAME community the request itself
  -- declares -- Postgres enforces this via the (id, community_id) composite
  -- unique index on community_local_chapters, so a request can never borrow a
  -- chapter from a different country's community by id alone.
  constraint community_help_requests_chapter_fk
    foreign key (local_chapter_id, community_id)
    references public.community_local_chapters (id, community_id)
);

comment on table public.community_help_requests is
  'Member-created fundraising requests. Not public until an authorized Country/City Leader approves them (status=active). See community_help_review().';

-- Object-level authorization convenience: dependent rows (contributions) carry
-- (request_id, community_id, local_chapter_id) and get the same Postgres-enforced
-- guarantee against a mismatched chapter/community pairing.
create unique index if not exists uq_community_help_request_identity
  on public.community_help_requests (id, community_id, local_chapter_id);

create index if not exists idx_help_requests_community_status
  on public.community_help_requests (community_id, status, created_at desc);
create index if not exists idx_help_requests_chapter_status
  on public.community_help_requests (local_chapter_id, status) where local_chapter_id is not null;
create index if not exists idx_help_requests_requester_status
  on public.community_help_requests (requester_id, status);
create index if not exists idx_help_requests_status_created
  on public.community_help_requests (status, created_at desc);

drop trigger if exists community_help_requests_updated_at on public.community_help_requests;
create trigger community_help_requests_updated_at
  before update on public.community_help_requests
  for each row execute function public.set_updated_at();

drop trigger if exists enforce_platform_text_safety_trigger on public.community_help_requests;
create trigger enforce_platform_text_safety_trigger
  before insert or update on public.community_help_requests
  for each row execute function public.enforce_platform_text_safety(
    'title', '200',
    'category', '100',
    'description', '5000',
    'objective', '2000',
    'currency', '10',
    'status', '100',
    'rejection_reason', '1000',
    'suspension_reason', '1000',
    'leader_note', '2000'
  );

-- ---------------------------------------------------------------------------
-- Immutability of decided fields
--
-- Once a request leaves 'draft', the money-shape of the campaign (community,
-- chapter, requester, currency, target) can never change -- mirrors
-- community_contribution_immutable()'s guarantee for the ledger. Status/notes
-- still move through the lifecycle via the RPCs below.
-- ---------------------------------------------------------------------------

create or replace function public.community_help_request_immutable()
returns trigger
language plpgsql
set search_path to 'pg_catalog', 'public'
as $$
begin
  if old.status <> 'draft' then
    if new.community_id is distinct from old.community_id
       or new.local_chapter_id is distinct from old.local_chapter_id
       or new.requester_id is distinct from old.requester_id
       or new.currency is distinct from old.currency
       or new.target_amount is distinct from old.target_amount
       or new.created_at is distinct from old.created_at then
      raise exception 'A submitted help request''s community, chapter, requester, currency and target are immutable'
        using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_community_help_request_immutable on public.community_help_requests;
create trigger trg_community_help_request_immutable
  before update on public.community_help_requests
  for each row execute function public.community_help_request_immutable();

-- ---------------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------------

revoke all on public.community_help_settings from anon, authenticated;
revoke all on public.community_help_currency_limits from anon, authenticated;
revoke all on public.community_help_requests from anon, authenticated;

-- The fee/limits config is safe to read (it is exactly what the creation
-- form's live 40/60 preview and min/max validation need), never to write --
-- writes go through an admin-only RPC added alongside the review RPCs.
grant select on public.community_help_settings to authenticated;
grant select on public.community_help_currency_limits to authenticated;

alter table public.community_help_settings enable row level security;
alter table public.community_help_currency_limits enable row level security;
alter table public.community_help_requests enable row level security;

drop policy if exists community_help_settings_select on public.community_help_settings;
create policy community_help_settings_select on public.community_help_settings
  for select to authenticated using (true);

drop policy if exists community_help_currency_limits_select on public.community_help_currency_limits;
create policy community_help_currency_limits_select on public.community_help_currency_limits
  for select to authenticated using (true);

-- community_help_requests has NO direct write grant at all -- every mutation
-- goes through a SECURITY DEFINER RPC (next migration) so authorization,
-- validation and audit logging can never be bypassed by a direct table call.
-- SELECT is split: the owner always sees their own row regardless of status;
-- everyone else only sees rows that are genuinely public (active/goal_reached);
-- leaders/admin see everything in their governed scope via community_can().
-- NOTE on the leader branch below: community_can()'s city_leader path only
-- restricts by city when a city is actually supplied (p_city is not null).
-- A country-scoped request (local_chapter_id is null) therefore also becomes
-- visible to any City Leader of that same country, not just the Country
-- Leader -- this mirrors the exact pre-existing behavior events already have
-- for a national (no-city) event, so it is reused as-is rather than patched
-- here; see the completion report's "Remaining risks" section.
drop policy if exists community_help_requests_select on public.community_help_requests;
create policy community_help_requests_select on public.community_help_requests
  for select to authenticated
  using (
    requester_id = (select auth.uid())
    or status in ('active', 'goal_reached')
    or exists (
      select 1 from public.community_scope_of(community_id, local_chapter_id) s
       where public.community_can('community.help.read', s.country_id, s.city, null)
    )
  );
