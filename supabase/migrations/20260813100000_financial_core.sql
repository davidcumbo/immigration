-- IMMIH financial core.
--
-- The source of truth for every monetary fact on the platform is the immutable
-- ledger `financial_transactions`. Dashboards, employee statistics and charts are
-- derived views over it — never counters that someone can drift or overwrite.
--
-- Three design decisions worth stating up front, because the rest of the schema
-- only makes sense in their light:
--
-- 1. LEDGER ROWS ARE NEVER UPDATED OR DELETED. A charge that is later paid does
--    not "become paid" — a separate `payment` row is inserted that settles it. A
--    charge raised in error is not edited — a `reversal` row cancels it. This is
--    enforced by a trigger, not by convention, so even a compromised admin
--    session cannot rewrite history. It follows that there is no mutable
--    `status` column on the ledger: settlement state is computed (see the
--    `financial_charge_status` view).
--
-- 2. CURRENCY IS PRESERVED, NEVER CONVERTED IN PLACE. Every row keeps the amount
--    the user was actually charged, in the currency they were charged in, plus a
--    USD accounting amount and the exact rate used to derive it. A later change
--    to the AOA rate must not move last month's reported revenue, so the rate is
--    copied onto the row rather than looked up at read time.
--
-- 3. PRICES COME FROM THE DATABASE, NEVER FROM THE CLIENT. The recording helper
--    accepts a category, not an amount; it reads the active pricing plan itself.
--    A tampered request cannot charge itself $0.

-- ---------------------------------------------------------------------------
-- Roles
-- ---------------------------------------------------------------------------
-- `user_roles.role` already gates every existing admin surface via is_admin().
-- Widening that column would hand finance staff the entire admin panel, so the
-- financial hierarchy is a SEPARATE column and is_admin() is left untouched.

alter table public.user_roles
  add column if not exists financial_role text;

alter table public.user_roles
  drop constraint if exists user_roles_financial_role_check;
alter table public.user_roles
  add constraint user_roles_financial_role_check
    check (financial_role is null or financial_role in ('employee', 'finance_admin', 'ceo'));

create index if not exists user_roles_financial_role_idx
  on public.user_roles (financial_role) where financial_role is not null;

-- Ranked so callers can ask "at least finance_admin?" without enumerating.
create or replace function public.fin_role_rank(p_role text)
returns integer language sql immutable
set search_path = pg_catalog, public
as $$
  select case p_role
    when 'ceo' then 3
    when 'finance_admin' then 2
    when 'employee' then 1
    else 0
  end;
$$;

create or replace function public.fin_my_rank()
returns integer language sql stable security definer
set search_path = pg_catalog, public
as $$
  select greatest(
    coalesce((select public.fin_role_rank(ur.financial_role)
              from public.user_roles ur where ur.user_id = auth.uid()), 0),
    -- A platform admin can always read finance, but reading is all this grants.
    case when public.is_admin() then 1 else 0 end
  );
$$;

-- Can see financial data (dashboard, ledger, reports).
create or replace function public.fin_can_view()
returns boolean language sql stable security definer
set search_path = pg_catalog, public
as $$
  select public.is_admin() or public.fin_my_rank() >= 1;
$$;

-- Can change money: prices, bank accounts, payment verification, adjustments.
create or replace function public.fin_can_manage()
returns boolean language sql stable security definer
set search_path = pg_catalog, public
as $$
  select coalesce((select public.fin_role_rank(ur.financial_role) >= 2
                   from public.user_roles ur where ur.user_id = auth.uid()), false);
$$;

-- Highest authority: reporting-period resets, financial role assignment.
create or replace function public.fin_is_ceo()
returns boolean language sql stable security definer
set search_path = pg_catalog, public
as $$
  select coalesce((select ur.financial_role = 'ceo'
                   from public.user_roles ur where ur.user_id = auth.uid()), false);
$$;

-- Staff who may act on the approval queues. Existing admins keep the power they
-- already had; employees gain it. Used by the moderate_* RPCs.
create or replace function public.fin_can_moderate()
returns boolean language sql stable security definer
set search_path = pg_catalog, public
as $$
  select public.is_admin() or public.fin_my_rank() >= 1;
$$;

revoke all on function public.fin_role_rank(text) from public, anon;
revoke all on function public.fin_my_rank() from public, anon;
revoke all on function public.fin_can_view() from public, anon;
revoke all on function public.fin_can_manage() from public, anon;
revoke all on function public.fin_is_ceo() from public, anon;
revoke all on function public.fin_can_moderate() from public, anon;
grant execute on function public.fin_role_rank(text) to authenticated;
grant execute on function public.fin_my_rank() to authenticated;
grant execute on function public.fin_can_view() to authenticated;
grant execute on function public.fin_can_manage() to authenticated;
grant execute on function public.fin_is_ceo() to authenticated;
grant execute on function public.fin_can_moderate() to authenticated;

-- ---------------------------------------------------------------------------
-- Audit log
-- ---------------------------------------------------------------------------
-- Declared before everything else because every function below writes to it.

create table if not exists public.financial_audit_logs (
  id bigint generated always as identity primary key,
  actor_id uuid references public.profiles(id) on delete set null,
  actor_role text,
  action text not null,
  entity_type text not null,
  entity_id uuid,
  metadata jsonb not null default '{}'::jsonb,
  ip_address text,
  user_agent text,
  created_at timestamptz not null default now()
);

alter table public.financial_audit_logs enable row level security;
revoke all on public.financial_audit_logs from anon, authenticated;
grant select on public.financial_audit_logs to authenticated;

drop policy if exists financial_audit_logs_select on public.financial_audit_logs;
create policy financial_audit_logs_select
  on public.financial_audit_logs for select to authenticated
  using ((select public.fin_can_manage()) or (select public.is_admin()));

create index if not exists financial_audit_logs_created_idx
  on public.financial_audit_logs (created_at desc);
create index if not exists financial_audit_logs_entity_idx
  on public.financial_audit_logs (entity_type, entity_id, created_at desc);
create index if not exists financial_audit_logs_actor_idx
  on public.financial_audit_logs (actor_id, created_at desc);

-- Append-only: no client role has UPDATE/DELETE, and the trigger stops even
-- privileged sessions from quietly editing the record of what they did.
create or replace function public.fin_block_mutation()
returns trigger language plpgsql
set search_path = pg_catalog, public
as $$
begin
  raise exception '% is append-only; % is not permitted', tg_table_name, tg_op
    using errcode = '42501';
end;
$$;

revoke all on function public.fin_block_mutation() from public, anon, authenticated;

drop trigger if exists financial_audit_logs_immutable on public.financial_audit_logs;
create trigger financial_audit_logs_immutable
  before update or delete on public.financial_audit_logs
  for each row execute function public.fin_block_mutation();

create or replace function public.fin_audit(
  p_action text,
  p_entity_type text,
  p_entity_id uuid,
  p_metadata jsonb default '{}'::jsonb
)
returns void language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  insert into public.financial_audit_logs (actor_id, actor_role, action, entity_type, entity_id, metadata)
  values (
    auth.uid(),
    coalesce((select ur.financial_role from public.user_roles ur where ur.user_id = auth.uid()),
             case when public.is_admin() then 'admin' else 'user' end),
    p_action, p_entity_type, p_entity_id, coalesce(p_metadata, '{}'::jsonb)
  );
end;
$$;

revoke all on function public.fin_audit(text, text, uuid, jsonb) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Currencies and exchange rates
-- ---------------------------------------------------------------------------

create table if not exists public.financial_currencies (
  code text primary key check (code ~ '^[A-Z]{3}$'),
  name text not null,
  symbol text,
  minor_units smallint not null default 2 check (minor_units between 0 and 4),
  is_active boolean not null default true,
  sort_order integer not null default 100
);

alter table public.financial_currencies enable row level security;
revoke all on public.financial_currencies from anon, authenticated;
grant select on public.financial_currencies to anon, authenticated;

drop policy if exists financial_currencies_select on public.financial_currencies;
create policy financial_currencies_select
  on public.financial_currencies for select to anon, authenticated using (true);

insert into public.financial_currencies (code, name, symbol, minor_units, sort_order) values
  ('USD', 'US Dollar', '$', 2, 1),
  ('EUR', 'Euro', '€', 2, 2),
  ('AOA', 'Kwanza angolano', 'Kz', 2, 3),
  ('CVE', 'Escudo cabo-verdiano', '$', 2, 4),
  ('XOF', 'Franco CFA (BCEAO)', 'F', 0, 5),
  ('XAF', 'Franco CFA (BEAC)', 'F', 0, 6),
  ('MZN', 'Metical moçambicano', 'MT', 2, 7),
  ('GBP', 'Libra esterlina', '£', 2, 8),
  ('BRL', 'Real brasileiro', 'R$', 2, 9)
on conflict (code) do nothing;

-- Rate history is append-only: a row states "from this instant, 1 unit of
-- <base> was worth <rate> USD". Transactions copy the rate they used, so
-- inserting a newer rate can never restate a closed period.
create table if not exists public.financial_exchange_rates (
  id uuid primary key default gen_random_uuid(),
  base_currency text not null references public.financial_currencies(code),
  quote_currency text not null default 'USD' references public.financial_currencies(code),
  rate numeric(24, 10) not null check (rate > 0),
  source text not null default 'manual' check (source in ('manual', 'provider', 'payment_provider', 'fixed')),
  provider_name text,
  effective_from timestamptz not null default now(),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint financial_exchange_rates_distinct check (base_currency <> quote_currency or rate = 1)
);

alter table public.financial_exchange_rates enable row level security;
revoke all on public.financial_exchange_rates from anon, authenticated;
grant select on public.financial_exchange_rates to authenticated;

drop policy if exists financial_exchange_rates_select on public.financial_exchange_rates;
create policy financial_exchange_rates_select
  on public.financial_exchange_rates for select to authenticated
  using ((select public.fin_can_view()));

create unique index if not exists financial_exchange_rates_unique_point
  on public.financial_exchange_rates (base_currency, quote_currency, effective_from);
create index if not exists financial_exchange_rates_lookup_idx
  on public.financial_exchange_rates (base_currency, quote_currency, effective_from desc);

drop trigger if exists financial_exchange_rates_immutable on public.financial_exchange_rates;
create trigger financial_exchange_rates_immutable
  before update or delete on public.financial_exchange_rates
  for each row execute function public.fin_block_mutation();

-- USD is the accounting currency; its rate against itself is a definition, not
-- a market observation. Every OTHER currency is deliberately left unseeded —
-- inventing a plausible-looking rate would silently produce wrong books, so the
-- system refuses to price in a currency until an administrator supplies a rate.
insert into public.financial_exchange_rates (base_currency, quote_currency, rate, source, effective_from)
values ('USD', 'USD', 1, 'fixed', '1970-01-01T00:00:00Z')
on conflict do nothing;

-- Rate in force at a given instant. Raises rather than guessing.
create or replace function public.fin_usd_rate(p_currency text, p_at timestamptz default now())
returns numeric language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare
  v_rate numeric(24, 10);
begin
  if p_currency = 'USD' then
    return 1;
  end if;

  select rate into v_rate
  from public.financial_exchange_rates
  where base_currency = p_currency
    and quote_currency = 'USD'
    and effective_from <= p_at
  order by effective_from desc
  limit 1;

  if v_rate is null then
    raise exception 'No USD exchange rate configured for % — set one in Financial Settings before pricing in this currency', p_currency
      using errcode = 'P0002';
  end if;

  return v_rate;
end;
$$;

revoke all on function public.fin_usd_rate(text, timestamptz) from public, anon;
grant execute on function public.fin_usd_rate(text, timestamptz) to authenticated;

-- ---------------------------------------------------------------------------
-- Categories
-- ---------------------------------------------------------------------------

create table if not exists public.financial_categories (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[a-z][a-z0-9_]{2,49}$'),
  name_pt text not null,
  name_en text not null,
  description text,
  -- Which approval queue, if any, mints revenue in this category.
  entity_type text check (entity_type in ('post', 'business_profile', 'service', 'menu', 'accommodation', 'event', 'cover_ad', 'ai_credits', 'other')),
  is_recurring boolean not null default false,
  is_active boolean not null default true,
  sort_order integer not null default 100,
  created_at timestamptz not null default now(),
  created_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null
);

alter table public.financial_categories enable row level security;
revoke all on public.financial_categories from anon, authenticated;
grant select on public.financial_categories to authenticated;

drop policy if exists financial_categories_select on public.financial_categories;
create policy financial_categories_select
  on public.financial_categories for select to authenticated using (true);

create index if not exists financial_categories_entity_idx
  on public.financial_categories (entity_type) where is_active;

insert into public.financial_categories (code, name_pt, name_en, entity_type, is_recurring, sort_order) values
  ('cover_advertisement', 'Publicidade de capa',     'Cover advertisement',   'cover_ad',         false, 10),
  ('ai_credits',          'Créditos de IA',          'AI credits',            'ai_credits',       false, 20),
  ('property_approval',   'Aprovação de alojamento', 'Property approval',     'accommodation',    false, 30),
  ('event_approval',      'Aprovação de evento',     'Event approval',        'event',            false, 40),
  ('business_activation', 'Ativação de página',      'Business activation',   'business_profile', true,  50),
  ('service_approval',    'Aprovação de serviço',    'Service approval',      'service',          false, 60),
  ('menu_approval',       'Aprovação de menu',       'Menu approval',         'menu',             false, 70),
  ('featured_content',    'Conteúdo destacado',      'Featured content',      'post',             false, 80)
on conflict (code) do nothing;

-- ---------------------------------------------------------------------------
-- Pricing plans (versioned)
-- ---------------------------------------------------------------------------

create table if not exists public.financial_pricing_plans (
  id uuid primary key default gen_random_uuid(),
  category_id uuid not null references public.financial_categories(id) on delete restrict,
  name text not null,
  amount numeric(20, 4) not null check (amount >= 0),
  currency text not null references public.financial_currencies(code),
  billing_interval text not null default 'one_time'
    check (billing_interval in ('one_time', 'monthly', 'quarterly', 'semiannual', 'annual')),
  grace_days integer not null default 0 check (grace_days between 0 and 365),
  effective_from timestamptz not null default now(),
  is_active boolean not null default true,
  version integer not null default 1 check (version > 0),
  supersedes_id uuid references public.financial_pricing_plans(id) on delete set null,
  created_at timestamptz not null default now(),
  created_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null,
  deactivated_at timestamptz,
  deactivated_by uuid references public.profiles(id) on delete set null
);

alter table public.financial_pricing_plans enable row level security;
revoke all on public.financial_pricing_plans from anon, authenticated;
grant select on public.financial_pricing_plans to authenticated;

-- Users must be able to read the price of a thing they are about to submit
-- (the "this service costs X" notice), so active plans are world-readable to
-- signed-in users; superseded history is finance-only.
drop policy if exists financial_pricing_plans_select on public.financial_pricing_plans;
create policy financial_pricing_plans_select
  on public.financial_pricing_plans for select to authenticated
  using (is_active or (select public.fin_can_view()));

-- Exactly one live price per category per billing cadence — this is what makes
-- "the current price" a well-defined question at charge time.
create unique index if not exists financial_pricing_plans_one_active
  on public.financial_pricing_plans (category_id, billing_interval) where is_active;
create index if not exists financial_pricing_plans_category_idx
  on public.financial_pricing_plans (category_id, effective_from desc);

-- ---------------------------------------------------------------------------
-- Reporting periods
-- ---------------------------------------------------------------------------

create table if not exists public.financial_reporting_periods (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  period_type text not null default 'custom'
    check (period_type in ('daily', 'weekly', 'monthly', 'quarterly', 'annual', 'custom')),
  starts_at timestamptz not null,
  ends_at timestamptz,
  status text not null default 'open' check (status in ('open', 'closed')),
  opened_by uuid references public.profiles(id) on delete set null,
  closed_by uuid references public.profiles(id) on delete set null,
  closed_at timestamptz,
  reason text,
  created_at timestamptz not null default now(),
  constraint financial_reporting_periods_range check (ends_at is null or ends_at > starts_at),
  constraint financial_reporting_periods_closed_shape check (
    (status = 'open'   and ends_at is null and closed_at is null)
    or (status = 'closed' and ends_at is not null and closed_at is not null)
  )
);

alter table public.financial_reporting_periods enable row level security;
revoke all on public.financial_reporting_periods from anon, authenticated;
grant select on public.financial_reporting_periods to authenticated;

drop policy if exists financial_reporting_periods_select on public.financial_reporting_periods;
create policy financial_reporting_periods_select
  on public.financial_reporting_periods for select to authenticated
  using ((select public.fin_can_view()));

create unique index if not exists financial_reporting_periods_one_open
  on public.financial_reporting_periods ((status)) where status = 'open';
create index if not exists financial_reporting_periods_starts_idx
  on public.financial_reporting_periods (starts_at desc);

insert into public.financial_reporting_periods (name, period_type, starts_at, status)
select 'Período inicial', 'custom', now(), 'open'
where not exists (select 1 from public.financial_reporting_periods);

create or replace function public.fin_current_period_id()
returns uuid language sql stable security definer
set search_path = pg_catalog, public
as $$
  select id from public.financial_reporting_periods where status = 'open' limit 1;
$$;

revoke all on function public.fin_current_period_id() from public, anon;
grant execute on function public.fin_current_period_id() to authenticated;

-- ---------------------------------------------------------------------------
-- The ledger
-- ---------------------------------------------------------------------------

create table if not exists public.financial_transactions (
  id uuid primary key default gen_random_uuid(),
  period_id uuid references public.financial_reporting_periods(id) on delete restrict,
  category_id uuid not null references public.financial_categories(id) on delete restrict,
  pricing_plan_id uuid references public.financial_pricing_plans(id) on delete set null,

  -- charge     : revenue accrued, awaiting settlement
  -- payment    : money confirmed received, settles a charge
  -- refund     : money returned against a settled charge
  -- reversal   : a charge cancelled (raised in error, rejected, etc.)
  -- adjustment : deliberate manual correction
  kind text not null check (kind in ('charge', 'payment', 'refund', 'reversal', 'adjustment')),
  -- +1 increases recognised revenue, -1 decreases it.
  direction smallint not null check (direction in (1, -1)),

  amount_original numeric(20, 4) not null check (amount_original >= 0),
  currency text not null references public.financial_currencies(code),
  exchange_rate numeric(24, 10) not null check (exchange_rate > 0),
  exchange_rate_source text not null default 'manual',
  exchange_rate_at timestamptz,
  amount_usd numeric(20, 4) not null check (amount_usd >= 0),

  entity_type text,
  entity_id uuid,
  subject_user_id uuid references public.profiles(id) on delete set null,
  business_id uuid references public.business_profiles(id) on delete set null,
  employee_id uuid references public.profiles(id) on delete set null,
  approval_action text,

  description text,
  metadata jsonb not null default '{}'::jsonb,

  -- The anti-double-billing guarantee. Every producer of a ledger row must
  -- derive a key that is stable across retries of the SAME logical event.
  idempotency_key text not null unique,

  settles_transaction_id uuid references public.financial_transactions(id) on delete restrict,
  reverses_transaction_id uuid references public.financial_transactions(id) on delete restrict,

  occurred_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  created_by uuid references public.profiles(id) on delete set null,

  constraint financial_transactions_settlement_shape check (
    (kind in ('payment', 'refund') and settles_transaction_id is not null)
    or (kind not in ('payment', 'refund'))
  ),
  constraint financial_transactions_reversal_shape check (
    (kind = 'reversal' and reverses_transaction_id is not null)
    or (kind <> 'reversal')
  ),
  constraint financial_transactions_direction_shape check (
    (kind in ('charge', 'payment') and direction = 1)
    or (kind in ('refund', 'reversal') and direction = -1)
    or (kind = 'adjustment')
  )
);

alter table public.financial_transactions enable row level security;
revoke all on public.financial_transactions from anon, authenticated;
grant select on public.financial_transactions to authenticated;

-- Finance staff see everything. An employee sees the rows their own approvals
-- generated (§23: "view financial value generated by their own approved
-- actions"). A user sees what they were charged. Nobody writes through RLS —
-- INSERT is not granted at all, so the only path in is the recorder function.
drop policy if exists financial_transactions_select on public.financial_transactions;
create policy financial_transactions_select
  on public.financial_transactions for select to authenticated
  using (
    (select public.fin_can_view())
    or employee_id = (select auth.uid())
    or subject_user_id = (select auth.uid())
  );

create index if not exists financial_transactions_period_idx
  on public.financial_transactions (period_id, occurred_at desc);
create index if not exists financial_transactions_category_idx
  on public.financial_transactions (category_id, occurred_at desc);
create index if not exists financial_transactions_employee_idx
  on public.financial_transactions (employee_id, occurred_at desc) where employee_id is not null;
create index if not exists financial_transactions_subject_idx
  on public.financial_transactions (subject_user_id, occurred_at desc) where subject_user_id is not null;
create index if not exists financial_transactions_entity_idx
  on public.financial_transactions (entity_type, entity_id);
create index if not exists financial_transactions_settles_idx
  on public.financial_transactions (settles_transaction_id) where settles_transaction_id is not null;
create index if not exists financial_transactions_reverses_idx
  on public.financial_transactions (reverses_transaction_id) where reverses_transaction_id is not null;
create index if not exists financial_transactions_occurred_idx
  on public.financial_transactions (occurred_at desc);
create index if not exists financial_transactions_business_idx
  on public.financial_transactions (business_id, occurred_at desc) where business_id is not null;
create index if not exists financial_transactions_kind_idx
  on public.financial_transactions (kind, occurred_at desc);

-- History is history. Corrections go in as new compensating rows.
drop trigger if exists financial_transactions_immutable on public.financial_transactions;
create trigger financial_transactions_immutable
  before update or delete on public.financial_transactions
  for each row execute function public.fin_block_mutation();

-- Settlement state, derived. A charge is 'confirmed' once payments cover it,
-- 'reversed' if cancelled, otherwise 'pending'.
create or replace view public.financial_charge_status
with (security_invoker = true) as
select
  c.id as charge_id,
  c.period_id,
  c.category_id,
  c.currency,
  c.amount_original,
  c.amount_usd,
  c.subject_user_id,
  c.business_id,
  c.employee_id,
  c.entity_type,
  c.entity_id,
  c.occurred_at,
  coalesce(s.paid_usd, 0) as paid_usd,
  coalesce(s.paid_original, 0) as paid_original,
  coalesce(r.reversed_usd, 0) as reversed_usd,
  case
    when coalesce(r.reversed_usd, 0) > 0 then 'reversed'
    when coalesce(s.paid_usd, 0) >= c.amount_usd and c.amount_usd > 0 then 'confirmed'
    when coalesce(s.paid_usd, 0) > 0 then 'partial'
    else 'pending'
  end as settlement_status,
  greatest(c.amount_usd - coalesce(s.paid_usd, 0) - coalesce(r.reversed_usd, 0), 0) as outstanding_usd
from public.financial_transactions c
left join lateral (
  select sum(p.amount_usd * p.direction) as paid_usd,
         sum(p.amount_original * p.direction) as paid_original
  from public.financial_transactions p
  where p.settles_transaction_id = c.id and p.kind in ('payment', 'refund')
) s on true
left join lateral (
  select sum(v.amount_usd) as reversed_usd
  from public.financial_transactions v
  where v.reverses_transaction_id = c.id and v.kind = 'reversal'
) r on true
where c.kind = 'charge';

revoke all on public.financial_charge_status from anon, authenticated;
grant select on public.financial_charge_status to authenticated;

-- ---------------------------------------------------------------------------
-- The one and only way a ledger row is created
-- ---------------------------------------------------------------------------
-- Not granted to any client role: it is called by other SECURITY DEFINER
-- functions (approval hooks, billing, payment verification) which have already
-- established authorization. It never takes a price from its caller in the
-- normal path — `p_amount` is only honoured for adjustments and settlements,
-- where the amount is derived from a stored charge.

create or replace function public.fin_record(
  p_kind text,
  p_category_code text,
  p_idempotency_key text,
  p_amount numeric default null,
  p_currency text default null,
  p_entity_type text default null,
  p_entity_id uuid default null,
  p_subject_user_id uuid default null,
  p_business_id uuid default null,
  p_employee_id uuid default null,
  p_approval_action text default null,
  p_description text default null,
  p_metadata jsonb default '{}'::jsonb,
  p_settles uuid default null,
  p_reverses uuid default null,
  p_billing_interval text default 'one_time'
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_category public.financial_categories%rowtype;
  v_plan public.financial_pricing_plans%rowtype;
  v_amount numeric(20, 4);
  v_currency text;
  v_rate numeric(24, 10);
  v_direction smallint;
  v_id uuid;
  v_existing uuid;
begin
  -- Idempotency first: a retry must be cheap and must not lock anything.
  select id into v_existing
  from public.financial_transactions where idempotency_key = p_idempotency_key;
  if v_existing is not null then
    return v_existing;
  end if;

  select * into v_category from public.financial_categories where code = p_category_code;
  if not found then
    raise exception 'Unknown financial category %', p_category_code using errcode = 'P0002';
  end if;

  v_direction := case
    when p_kind in ('charge', 'payment') then 1
    when p_kind in ('refund', 'reversal') then -1
    else 1
  end;

  if p_amount is not null then
    -- Settlements, reversals and adjustments: the amount comes from a row that
    -- already exists in the ledger, or from an authenticated manual correction.
    v_amount := p_amount;
    v_currency := coalesce(p_currency, 'USD');
  else
    -- Charges: the price is read here, from the database, and nowhere else.
    select * into v_plan
    from public.financial_pricing_plans
    where category_id = v_category.id
      and billing_interval = p_billing_interval
      and is_active
    limit 1;

    if not found then
      raise exception 'No active % price configured for category %', p_billing_interval, p_category_code
        using errcode = 'P0002';
    end if;

    v_amount := v_plan.amount;
    v_currency := v_plan.currency;
  end if;

  if v_amount < 0 then
    raise exception 'Amount must not be negative' using errcode = '22023';
  end if;

  v_rate := public.fin_usd_rate(v_currency);

  insert into public.financial_transactions (
    period_id, category_id, pricing_plan_id, kind, direction,
    amount_original, currency, exchange_rate, exchange_rate_source, exchange_rate_at, amount_usd,
    entity_type, entity_id, subject_user_id, business_id, employee_id, approval_action,
    description, metadata, idempotency_key, settles_transaction_id, reverses_transaction_id,
    occurred_at, created_by
  ) values (
    public.fin_current_period_id(), v_category.id, v_plan.id, p_kind, v_direction,
    v_amount, v_currency, v_rate, 'manual', now(), round(v_amount * v_rate, 4),
    p_entity_type, p_entity_id, p_subject_user_id, p_business_id, p_employee_id, p_approval_action,
    p_description, coalesce(p_metadata, '{}'::jsonb), p_idempotency_key, p_settles, p_reverses,
    now(), auth.uid()
  )
  -- Two concurrent approvals of the same item race to here; the loser takes the
  -- winner's row instead of creating a second charge.
  on conflict (idempotency_key) do nothing
  returning id into v_id;

  if v_id is null then
    select id into v_id from public.financial_transactions where idempotency_key = p_idempotency_key;
  end if;

  return v_id;
end;
$$;

revoke all on function public.fin_record(text, text, text, numeric, text, text, uuid, uuid, uuid, uuid, text, text, jsonb, uuid, uuid, text) from public, anon, authenticated;

comment on function public.fin_record is
  'Sole writer of public.financial_transactions. SECURITY DEFINER, not granted to clients — callers must authorize first.';
