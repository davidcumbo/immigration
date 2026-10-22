-- The slice of the platform the Immitrip relocation foundation migration reads and extends, on top
-- of ads_local_shim.sql. Used ONLY by supabase/tests/run_relocation_db_tests.sh against a
-- disposable *_test database.
--
-- The journey tables, their policies and grants are written AS THEY ARE IN PRODUCTION (read from
-- information_schema and pg_policies on 2026-10-22): one "manage own" ALL policy per table and
-- SELECT/INSERT/UPDATE/DELETE granted to authenticated — so the suite proves the migration keeps
-- the journey page's direct reads and writes working on the real starting point.

-- The two platform schemas the signed assessment reads: pgcrypto's hmac() under `extensions`,
-- and Vault's decrypted view, stood in by a plain table holding one throwaway key.
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
create schema if not exists vault;
create table vault.decrypted_secrets (name text primary key, decrypted_secret text not null);
insert into vault.decrypted_secrets (name, decrypted_secret)
values ('journey_ai_review_signing_key', 'test-only-signing-key-0123456789abcdef0123456789');
revoke all on vault.decrypted_secrets from public, anon, authenticated;

-- Staff: the same shape ai_can_manage() has in production (is_admin() or the ai_credits permission).
create or replace function public.ai_can_manage() returns boolean language sql stable security definer
set search_path = pg_catalog, public as $$ select public.is_admin(); $$;

create table public.journey_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  origin_country text,
  destination_country text,
  nationality text,
  visa_type text,
  current_status text,
  purpose text,
  goal_type text,
  timeline text,
  travel_date date,
  initial_budget numeric default 0,
  budget_currency text,
  current_stage text check (current_stage is null or current_stage in (
    'planning', 'passport', 'gather_documents', 'apply_visa', 'interview_biometrics', 'consular_review',
    'receive_visa', 'prepare_trip', 'checkin_boarding', 'immigration_destination', 'country_entry')),
  planning_stage text check (planning_stage is null or planning_stage in ('has_plans', 'exploring')),
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
alter table public.journey_profiles enable row level security;
create policy "Users can manage their own journey profile" on public.journey_profiles
  for all using ((select auth.uid()) = id) with check ((select auth.uid()) = id);
grant select, insert, update, delete on public.journey_profiles to authenticated;

create table public.journey_documents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  title text not null,
  description text,
  level integer default 1,
  is_completed boolean default false,
  image_url text,
  analysis_result text,
  status text,
  storage_key text,
  ai_verified boolean not null default false,
  created_at timestamptz default now()
);
alter table public.journey_documents enable row level security;
create policy "Users can manage their own journey documents" on public.journey_documents
  for all using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
grant select, insert, update, delete on public.journey_documents to authenticated;

create table public.journey_expenses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  description text not null,
  category text,
  amount numeric not null,
  currency text default 'USD',
  date date default current_date,
  created_at timestamptz default now()
);
alter table public.journey_expenses enable row level security;
create policy "Users can manage their own journey expenses" on public.journey_expenses
  for all using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
grant select, insert, update, delete on public.journey_expenses to authenticated;

create table public.journey_tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  title text not null,
  due_date date,
  is_completed boolean default false,
  created_at timestamptz default now()
);
alter table public.journey_tasks enable row level security;
create policy "Users can manage their own journey tasks" on public.journey_tasks
  for all using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
grant select, insert, update, delete on public.journey_tasks to authenticated;

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  type text not null,
  title text,
  content text,
  status text not null default 'pending',
  link_path text,
  is_read boolean not null default false,
  dedupe_key text not null unique,
  created_at timestamptz not null default now()
);
alter table public.notifications enable row level security;
create policy notifications_select_own on public.notifications for select to authenticated using (user_id = (select auth.uid()));
grant select on public.notifications to authenticated;

-- The AI plans and subscriptions the entitlements read (20260814120000_ai_plans_session_and_weekly_limits.sql).
create table public.ai_plans (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  is_default boolean not null default false,
  is_active boolean not null default true
);
create table public.ai_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  plan_id uuid not null references public.ai_plans(id),
  status text not null default 'active' check (status in ('active', 'expired', 'cancelled')),
  current_period_start timestamptz not null default now(),
  current_period_end timestamptz not null
);
alter table public.ai_plans enable row level security;
alter table public.ai_subscriptions enable row level security;
revoke all on public.ai_plans, public.ai_subscriptions from anon, authenticated;
insert into public.ai_plans (code, name) values ('passaporte', 'Passaporte'), ('visa', 'Visa');

-- HIMMIH Business organizations and memberships (20261004200000_himmih_business_core.sql), the
-- columns the entitlements read.
create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  status text not null default 'active' check (status in ('active', 'suspended', 'closed')),
  created_by uuid references auth.users(id)
);
create table public.organization_members (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null,
  primary key (organization_id, user_id)
);
alter table public.organizations enable row level security;
alter table public.organization_members enable row level security;
revoke all on public.organizations, public.organization_members from anon, authenticated;

-- What the Stripe subscription migration (20261022120000_ai_subscription_stripe.sql) touches, as
-- production has it: the plan's interval and included credits, the subscription's bookkeeping
-- columns, the wallet, the ledger and the AI session blocks (20260726000000, 20260814120000/130000).
alter table public.ai_plans add column if not exists billing_interval text not null default 'monthly';
alter table public.ai_plans add column if not exists included_credits integer not null default 0;
alter table public.ai_subscriptions add column if not exists started_at timestamptz not null default now();
alter table public.ai_subscriptions add column if not exists note text;
alter table public.ai_subscriptions add column if not exists cancelled_at timestamptz;
alter table public.ai_subscriptions add column if not exists updated_at timestamptz not null default now();
create unique index if not exists ai_subscriptions_one_active_per_user_idx on public.ai_subscriptions (user_id) where status = 'active';
create or replace function public.ai_plan_cycle_months(p_billing_interval text) returns integer language sql immutable
set search_path = pg_catalog as $$
  select case p_billing_interval when 'monthly' then 1 when 'quarterly' then 3 when 'semiannual' then 6 when 'annual' then 12 else 1 end;
$$;
create table public.ai_credit_wallets (
  id uuid primary key references public.profiles(id) on delete cascade,
  balance integer not null default 20 check (balance >= 0),
  lifetime_purchased integer not null default 0 check (lifetime_purchased >= 0),
  lifetime_used integer not null default 0 check (lifetime_used >= 0)
);
create table public.ai_credit_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  type text not null check (type in ('purchase', 'usage', 'admin_grant', 'admin_adjustment', 'refund')),
  amount integer not null,
  balance_after integer not null check (balance_after >= 0),
  reason text,
  created_at timestamptz not null default now()
);
create table public.ai_usage_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  started_at timestamptz not null default now(),
  expires_at timestamptz not null
);
alter table public.ai_credit_wallets enable row level security;
alter table public.ai_credit_transactions enable row level security;
alter table public.ai_usage_sessions enable row level security;
revoke all on public.ai_credit_wallets, public.ai_credit_transactions, public.ai_usage_sessions from anon, authenticated;
