-- The slice of the platform that the card-payments core (20261106120000_payments_core.sql) alters and reads, for the
-- HIMMIH Business database the business suites build (ads_local_shim.sql, business_local_shim.sql and every Ads and
-- Business migration are already in place). Used ONLY by supabase/tests/run_business_db_tests.sh against a disposable
-- *_test database, so that the Business card purposes (20261106170300_business_card_payments.sql) run against the REAL
-- payment functions and the REAL Business functions in one database.
--
-- Production's shapes, cut down to the columns the payment functions touch; the full shapes, and the manual flows that
-- read them, are pinned by relocation_local_shim.sql and the payments suites of run_relocation_db_tests.sh.
-- business_local_shim.sql already created ai_plans (the Panfilo.ai caps): only the price columns are added here.

alter table public.profiles add column if not exists created_at timestamptz not null default now();

-- 20260813100000_financial_core.sql: the currency table, the append-only audit log and fin_audit().
create table if not exists public.financial_currencies (
  code text primary key check (code ~ '^[A-Z]{3}$'),
  name text not null,
  minor_units smallint not null default 2 check (minor_units between 0 and 4)
);
revoke all on public.financial_currencies from anon, authenticated;
insert into public.financial_currencies (code, name, minor_units) values ('USD', 'US Dollar', 2), ('EUR', 'Euro', 2), ('XOF', 'Franco CFA (BCEAO)', 0)
on conflict (code) do nothing;
create table if not exists public.financial_audit_logs (
  id bigint generated always as identity primary key,
  actor_id uuid references public.profiles(id) on delete set null,
  actor_role text,
  action text not null,
  entity_type text not null,
  entity_id uuid,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
alter table public.financial_audit_logs enable row level security;
revoke all on public.financial_audit_logs from anon, authenticated;
create or replace function public.fin_audit(p_action text, p_entity_type text, p_entity_id uuid, p_metadata jsonb default '{}'::jsonb)
returns void language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  insert into public.financial_audit_logs (actor_id, actor_role, action, entity_type, entity_id, metadata)
  values (auth.uid(), case when public.is_admin() then 'admin' else 'user' end, p_action, p_entity_type, p_entity_id, coalesce(p_metadata, '{}'::jsonb));
end;
$$;
revoke all on function public.fin_audit(text, text, uuid, jsonb) from public, anon, authenticated;
create or replace function public.fin_can_view() returns boolean language sql stable security definer
set search_path = pg_catalog, public as $$ select public.is_admin(); $$;
revoke all on function public.fin_can_view() from public, anon;
create or replace function public.ai_can_manage() returns boolean language sql stable security definer
set search_path = pg_catalog, public as $$ select public.is_admin(); $$;
revoke all on function public.ai_can_manage() from public, anon;
-- 20260813140000_workers_rbac.sql: the staff action log (a no-op for admins, who are not workers).
create or replace function public.worker_log_action(p_permission text, p_action text, p_entity_type text default null, p_entity_id uuid default null)
returns void language plpgsql security definer set search_path = pg_catalog, public as $$ begin null; end; $$;
revoke all on function public.worker_log_action(text, text, text, uuid) from public, anon, authenticated;

-- The security code staff type to open a risky switch (20260731180000_post_moderation_toggle.sql).
create table if not exists public.platform_security_codes (key text primary key, code_hash text not null, updated_at timestamptz not null default now());
create table if not exists public.platform_security_attempts (
  id uuid primary key default gen_random_uuid(), key text not null, user_id uuid, succeeded boolean not null, created_at timestamptz not null default now()
);
alter table public.platform_security_codes enable row level security;
alter table public.platform_security_attempts enable row level security;
revoke all on public.platform_security_codes, public.platform_security_attempts from anon, authenticated;

-- The HIMMIH AI plans, subscriptions, packs, purchases, requests, wallet and ledger the payment functions alter and
-- read (20260726000000, 20260814120000/130000, 20260817120000 and 20261022120000, the columns they touch).
alter table public.ai_plans
  add column if not exists billing_interval text not null default 'monthly',
  add column if not exists included_credits integer not null default 0,
  add column if not exists price_amount numeric(20, 4) not null default 0,
  add column if not exists currency text not null default 'USD';
create or replace function public.ai_plan_cycle_months(p_billing_interval text) returns integer language sql immutable
set search_path = pg_catalog as $$
  select case p_billing_interval when 'monthly' then 1 when 'quarterly' then 3 when 'semiannual' then 6 when 'annual' then 12 else 1 end;
$$;
create table if not exists public.ai_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  plan_id uuid not null references public.ai_plans(id),
  status text not null default 'active' check (status in ('active', 'expired', 'cancelled')),
  started_at timestamptz not null default now(),
  current_period_start timestamptz not null default now(),
  current_period_end timestamptz not null,
  note text,
  cancelled_at timestamptz,
  updated_at timestamptz not null default now(),
  source text not null default 'manual' check (source in ('manual', 'stripe')),
  cancel_at_period_end boolean not null default false
);
create table if not exists public.ai_subscription_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  plan_id uuid not null references public.ai_plans(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  handled_at timestamptz,
  handled_note text,
  subscription_id uuid references public.ai_subscriptions(id) on delete set null,
  created_at timestamptz not null default now()
);
create table if not exists public.ai_credit_packages (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  credits_amount integer not null check (credits_amount >= 20),
  price_cents integer not null check (price_cents > 0),
  currency text not null default 'usd',
  is_active boolean not null default true,
  sort_order integer not null default 0
);
create table if not exists public.ai_credit_purchases (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  package_id uuid references public.ai_credit_packages(id) on delete set null,
  credits_amount integer not null check (credits_amount > 0),
  amount_cents integer not null check (amount_cents > 0),
  currency text not null default 'usd',
  stripe_session_id text not null unique,
  status text not null default 'pending' check (status in ('pending', 'completed', 'failed', 'expired', 'refunded')),
  created_at timestamptz not null default now()
);
create table if not exists public.ai_credit_purchase_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  package_id uuid not null references public.ai_credit_packages(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  handled_at timestamptz,
  handled_note text,
  created_at timestamptz not null default now()
);
create table if not exists public.ai_credit_wallets (
  id uuid primary key references public.profiles(id) on delete cascade,
  balance integer not null default 20 check (balance >= 0),
  lifetime_purchased integer not null default 0 check (lifetime_purchased >= 0)
);
create table if not exists public.ai_credit_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  type text not null,
  amount integer not null,
  balance_after integer not null check (balance_after >= 0),
  reason text,
  related_purchase_id uuid references public.ai_credit_purchases(id) on delete set null,
  created_at timestamptz not null default now()
);
create table if not exists public.ai_usage_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  expires_at timestamptz not null
);
-- 20260813130000_bank_accounts_and_payments.sql: the bank-transfer claim the payments list looks for.
create table if not exists public.payment_claims (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'claimed',
  created_at timestamptz not null default now()
);
do $$
declare
  v_table text;
begin
  foreach v_table in array array['ai_subscriptions', 'ai_subscription_requests', 'ai_credit_packages', 'ai_credit_purchases',
    'ai_credit_purchase_requests', 'ai_credit_wallets', 'ai_credit_transactions', 'ai_usage_sessions', 'payment_claims']
  loop
    execute format('alter table public.%I enable row level security', v_table);
    execute format('revoke all on public.%I from anon, authenticated', v_table);
  end loop;
end $$;
