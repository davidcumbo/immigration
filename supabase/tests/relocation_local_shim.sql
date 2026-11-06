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

-- ============================================================================================
-- The MANUAL payment flows, as production has them (read from the migrations named at each
-- block on 2026-11-01). This block exists so supabase/tests/payments_manual_characterization.sql
-- can pin what the manual plans and credit packs do TODAY, before the card migration
-- (20261106120000_payments_core.sql) restates three of them. Shapes are production's, not what
-- they should be: the ledger columns are signed, the currency columns are free text, the request
-- tables know four statuses (the card migration adds the fifth).
-- ============================================================================================

alter table public.profiles add column if not exists created_at timestamptz not null default now();

-- 20260813100000_financial_core.sql: the currency table (minor_units: XOF/XAF have none), the
-- append-only audit log and fin_audit() itself, byte for byte.
create table public.financial_currencies (
  code text primary key check (code ~ '^[A-Z]{3}$'),
  name text not null,
  symbol text,
  minor_units smallint not null default 2 check (minor_units between 0 and 4),
  is_active boolean not null default true,
  sort_order integer not null default 100
);
revoke all on public.financial_currencies from anon, authenticated;
grant select on public.financial_currencies to anon, authenticated;
insert into public.financial_currencies (code, name, symbol, minor_units, sort_order) values
  ('USD', 'US Dollar', '$', 2, 1), ('EUR', 'Euro', '€', 2, 2), ('AOA', 'Kwanza angolano', 'Kz', 2, 3),
  ('CVE', 'Escudo cabo-verdiano', '$', 2, 4), ('XOF', 'Franco CFA (BCEAO)', 'F', 0, 5),
  ('XAF', 'Franco CFA (BEAC)', 'F', 0, 6), ('MZN', 'Metical moçambicano', 'MT', 2, 7),
  ('GBP', 'Libra esterlina', '£', 2, 8), ('BRL', 'Real brasileiro', 'R$', 2, 9);

create table public.financial_audit_logs (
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
create trigger financial_audit_logs_immutable before update or delete on public.financial_audit_logs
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
-- fin_can_view() in production also admits finance employees (user_roles.financial_role rank >= 1);
-- the shim has no ranks, so staff = admin here.
create or replace function public.fin_can_view() returns boolean language sql stable security definer
set search_path = pg_catalog, public as $$ select public.is_admin(); $$;
revoke all on function public.fin_can_view() from public, anon;
grant execute on function public.fin_can_view() to authenticated;

-- 20260813140000_workers_rbac.sql: workers with permissions, and the action log the staff
-- functions write to (a no-op for admins, who are not workers).
create table public.workers (
  id uuid primary key references public.profiles(id) on delete cascade,
  permissions jsonb not null default '[]'::jsonb,
  is_active boolean not null default true,
  constraint workers_permissions_is_array check (jsonb_typeof(permissions) = 'array')
);
create table public.worker_action_log (
  id bigint generated always as identity primary key,
  worker_id uuid not null references public.profiles(id) on delete cascade,
  permission text not null,
  action text not null,
  entity_type text,
  entity_id uuid,
  created_at timestamptz not null default now()
);
alter table public.workers enable row level security;
alter table public.worker_action_log enable row level security;
revoke all on public.workers, public.worker_action_log from anon, authenticated;
create or replace function public.worker_has_permission(p_permission text)
returns boolean language sql stable security definer
set search_path = pg_catalog, public
as $$
  select exists (
    select 1 from public.workers
    where id = auth.uid() and is_active
      and permissions @> to_jsonb(array[p_permission])
  );
$$;
revoke all on function public.worker_has_permission(text) from public, anon;
grant execute on function public.worker_has_permission(text) to authenticated;
create or replace function public.worker_log_action(
  p_permission text,
  p_action text,
  p_entity_type text default null,
  p_entity_id uuid default null
)
returns void language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  insert into public.worker_action_log (worker_id, permission, action, entity_type, entity_id)
  select auth.uid(), p_permission, p_action, p_entity_type, p_entity_id
  where exists (select 1 from public.workers where id = auth.uid() and is_active);
end;
$$;
revoke all on function public.worker_log_action(text, text, text, uuid) from public, anon, authenticated;
-- 20260814120000_ai_plans_session_and_weekly_limits.sql:199: staff of the AI credits screen.
create or replace function public.ai_can_manage() returns boolean language sql stable security definer
set search_path = pg_catalog, public as $$ select public.is_admin() or public.worker_has_permission('ai_credits'); $$;
revoke all on function public.ai_can_manage() from public, anon;
grant execute on function public.ai_can_manage() to authenticated;

-- 20260711000000_create_market_system.sql:78, the updated_at trigger function.
create or replace function public.set_current_timestamp_updated_at() returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql;

-- 20260813130000_bank_accounts_and_payments.sql:298: the bank-transfer claim staff verify before they
-- activate a plan. The bank account, category and transaction links are left out (those tables are
-- not in this shim); nothing here reads them.
create table public.payment_claims (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  amount_claimed numeric(20, 4) not null check (amount_claimed > 0),
  currency text not null references public.financial_currencies(code),
  note text,
  status text not null default 'claimed' check (status in ('claimed', 'verified', 'rejected', 'refunded')),
  reviewed_by uuid references public.profiles(id) on delete set null,
  reviewed_at timestamptz,
  review_note text,
  created_at timestamptz not null default now()
);
alter table public.payment_claims enable row level security;
revoke all on public.payment_claims from anon, authenticated;

-- "Pagar" and the "Já paguei" claim (20260813130000:22, :224, :298 and 20260813100000_financial_core.sql:307), for the
-- HT- references and the claim that names one (payments_transfer_references.sql): the bank accounts, the categories
-- and the per-member assistance switch, with the columns the claim writes.
create table public.bank_accounts (
  id uuid primary key default gen_random_uuid(),
  bank_name text not null,
  account_number text not null,
  account_holder text not null,
  currency text not null references public.financial_currencies(code),
  is_active boolean not null default true
);
alter table public.bank_accounts enable row level security;
revoke all on public.bank_accounts from anon, authenticated;
create table public.financial_categories (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[a-z][a-z0-9_]{2,49}$'),
  name_pt text not null,
  name_en text not null
);
alter table public.financial_categories enable row level security;
revoke all on public.financial_categories from anon, authenticated;
alter table public.payment_claims
  add column bank_account_id uuid references public.bank_accounts(id) on delete set null,
  add column category_id uuid references public.financial_categories(id) on delete set null;
create table public.payment_assistance_sessions (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  active boolean not null default false,
  activated_by uuid references public.profiles(id) on delete set null,
  activated_at timestamptz,
  deactivated_by uuid references public.profiles(id) on delete set null,
  deactivated_at timestamptz,
  updated_at timestamptz not null default now()
);
-- Production's own-row select policy (payment_assistance_sessions_select) is left out: nothing here reads the sessions
-- as a member, and payments_core.sql pins "no policy" on the card tables by their payment_ prefix.
alter table public.payment_assistance_sessions enable row level security;
revoke all on public.payment_assistance_sessions from anon, authenticated;

-- Plans and subscriptions: the columns the two plan files and 20260814130000 added beyond the
-- minimal slice above.
alter table public.ai_plans
  add column if not exists description_pt text,
  add column if not exists description_en text,
  add column if not exists perks_pt text,
  add column if not exists perks_en text,
  add column if not exists price_amount numeric(20, 4) not null default 0 check (price_amount >= 0),
  add column if not exists currency text not null default 'EUR' references public.financial_currencies(code),
  add column if not exists session_window_hours integer not null default 5 check (session_window_hours between 1 and 24),
  add column if not exists session_limit integer not null default 0 check (session_limit >= 0),
  add column if not exists weekly_limit integer not null default 0 check (weekly_limit >= 0),
  add column if not exists weekly_advanced_limit integer not null default 0 check (weekly_advanced_limit >= 0),
  add column if not exists sort_order integer not null default 100,
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists updated_at timestamptz not null default now();
create unique index if not exists ai_plans_single_default_idx on public.ai_plans ((is_default)) where is_default;
-- The two live plans, at their live prices (Passaporte 14.99 monthly, Visa 74.99 quarterly).
update public.ai_plans set price_amount = 14.99, billing_interval = 'monthly', sort_order = 10 where code = 'passaporte';
update public.ai_plans set price_amount = 74.99, billing_interval = 'quarterly', sort_order = 20 where code = 'visa';

alter table public.ai_subscriptions
  add column if not exists activated_by uuid references public.profiles(id) on delete set null,
  add column if not exists payment_claim_id uuid references public.payment_claims(id) on delete set null,
  add column if not exists cancelled_by uuid references public.profiles(id) on delete set null,
  add column if not exists created_at timestamptz not null default now();

-- 20260814120000_ai_plans_session_and_weekly_limits.sql:106 (+ the months -> cycles rename of
-- 20260814130000:27): "I want this plan", one pending request per member.
create table public.ai_subscription_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  plan_id uuid not null references public.ai_plans(id) on delete cascade,
  cycles integer not null default 1 check (cycles between 1 and 24),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  note text,
  handled_by uuid references public.profiles(id) on delete set null,
  handled_at timestamptz,
  handled_note text,
  subscription_id uuid references public.ai_subscriptions(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index ai_subscription_requests_one_pending_idx on public.ai_subscription_requests (user_id) where status = 'pending';
create index ai_subscription_requests_status_idx on public.ai_subscription_requests (status, created_at desc);
alter table public.ai_subscription_requests enable row level security;
create policy ai_subscription_requests_select on public.ai_subscription_requests for select to authenticated
  using (user_id = (select auth.uid()) or (select public.ai_can_manage()));
revoke all on public.ai_subscription_requests from public, anon, authenticated;
grant select on public.ai_subscription_requests to authenticated;

-- Credit packs: 20260726000000_ai_credits_system.sql:44 and :59, with stripe_price_id nullable
-- (20260817120000:10) and the 20-credit floor (20260817130000), then the manual request table
-- (20260817120000:14).
create table public.ai_credit_packages (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) >= 2),
  credits_amount integer not null constraint ai_credit_packages_credits_amount_check check (credits_amount >= 20),
  price_cents integer not null check (price_cents > 0),
  currency text not null default 'usd',
  stripe_price_id text,
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.ai_credit_purchases (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  package_id uuid references public.ai_credit_packages(id) on delete set null,
  credits_amount integer not null check (credits_amount > 0),
  amount_cents integer not null check (amount_cents > 0),
  currency text not null default 'usd',
  stripe_session_id text not null unique,
  status text not null default 'pending' check (status in ('pending', 'completed', 'failed', 'expired', 'refunded')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index idx_ai_credit_purchases_user on public.ai_credit_purchases (user_id);
create index idx_ai_credit_purchases_status on public.ai_credit_purchases (status);
alter table public.ai_credit_transactions
  add column if not exists feature text,
  add column if not exists related_purchase_id uuid references public.ai_credit_purchases(id) on delete set null,
  add column if not exists related_transaction_id uuid references public.ai_credit_transactions(id) on delete set null,
  add column if not exists actor_id uuid references public.profiles(id) on delete set null;
alter table public.ai_credit_packages enable row level security;
alter table public.ai_credit_purchases enable row level security;
create policy ai_credit_packages_select on public.ai_credit_packages for select to authenticated
  using (is_active or (select public.ai_can_manage()));
create policy ai_credit_purchases_select on public.ai_credit_purchases for select to authenticated
  using ((select auth.uid()) = user_id or (select public.is_admin()));
revoke all on public.ai_credit_packages, public.ai_credit_purchases from public, anon, authenticated;
grant select on public.ai_credit_packages, public.ai_credit_purchases to authenticated;

create table public.ai_credit_purchase_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  package_id uuid not null references public.ai_credit_packages(id) on delete cascade,
  credits_amount integer not null check (credits_amount > 0),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  note text,
  handled_by uuid references public.profiles(id) on delete set null,
  handled_at timestamptz,
  handled_note text,
  transaction_id uuid references public.ai_credit_transactions(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index ai_credit_purchase_requests_one_pending_idx on public.ai_credit_purchase_requests (user_id) where status = 'pending';
create index ai_credit_purchase_requests_status_idx on public.ai_credit_purchase_requests (status, created_at desc);
create trigger set_updated_at_ai_credit_purchase_requests before update on public.ai_credit_purchase_requests
  for each row execute function set_current_timestamp_updated_at();
alter table public.ai_credit_purchase_requests enable row level security;
create policy ai_credit_purchase_requests_select on public.ai_credit_purchase_requests for select
  using (user_id = (select auth.uid()) or (select public.ai_can_manage()) or (select public.fin_can_view()));
revoke all on public.ai_credit_purchase_requests from public, anon, authenticated;
grant select on public.ai_credit_purchase_requests to authenticated;

-- The manual functions, copied from the LAST migration that defines each (a CREATE OR REPLACE keeps
-- the ACL, so each one is revoked and granted the way production has it: authenticated only).
-- ai_request_subscription (20260814130000_ai_plans_named_tiers_and_billing_cycle_fix.sql:173-223)
CREATE OR REPLACE FUNCTION public.ai_request_subscription(
    p_plan_id UUID,
    p_cycles INT DEFAULT 1,
    p_note TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_plan public.ai_plans%ROWTYPE;
    v_request_id UUID;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Não autorizado.' USING ERRCODE = '42501';
    END IF;

    SELECT * INTO v_plan FROM public.ai_plans WHERE id = p_plan_id AND is_active;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Plano não encontrado ou inativo.' USING ERRCODE = 'P0002';
    END IF;
    IF v_plan.is_default OR v_plan.price_amount <= 0 THEN
        RAISE EXCEPTION 'Este plano não requer subscrição.' USING ERRCODE = '22023';
    END IF;
    IF p_cycles IS NULL OR p_cycles < 1 OR p_cycles > 24 THEN
        RAISE EXCEPTION 'Duração inválida.' USING ERRCODE = '22023';
    END IF;

    INSERT INTO public.ai_subscription_requests (user_id, plan_id, cycles, note)
    VALUES (v_uid, p_plan_id, p_cycles, nullif(btrim(coalesce(p_note, '')), ''))
    ON CONFLICT (user_id) WHERE status = 'pending'
    DO UPDATE SET plan_id = EXCLUDED.plan_id,
                  cycles = EXCLUDED.cycles,
                  note = EXCLUDED.note,
                  updated_at = now()
    RETURNING id INTO v_request_id;

    RETURN jsonb_build_object(
        'success', true,
        'request_id', v_request_id,
        'plan_code', v_plan.code,
        'plan_name', v_plan.name,
        'price_amount', v_plan.price_amount,
        'currency', v_plan.currency,
        'billing_interval', v_plan.billing_interval,
        'cycles', p_cycles
    );
END;
$$;

-- ai_cancel_my_request (20260814120000_ai_plans_session_and_weekly_limits.sql:665-684)
CREATE OR REPLACE FUNCTION public.ai_cancel_my_request()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_uid UUID := auth.uid();
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Não autorizado.' USING ERRCODE = '42501';
    END IF;

    UPDATE public.ai_subscription_requests
    SET status = 'cancelled', handled_at = now()
    WHERE user_id = v_uid AND status = 'pending';

    RETURN jsonb_build_object('success', true);
END;
$$;

-- ai_admin_activate_subscription (20260814130000_ai_plans_named_tiers_and_billing_cycle_fix.sql:233-341)
CREATE OR REPLACE FUNCTION public.ai_admin_activate_subscription(
    p_user_id UUID,
    p_plan_id UUID,
    p_cycles INT DEFAULT 1,
    p_request_id UUID DEFAULT NULL,
    p_payment_claim_id UUID DEFAULT NULL,
    p_note TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_plan public.ai_plans%ROWTYPE;
    v_existing public.ai_subscriptions%ROWTYPE;
    v_start TIMESTAMPTZ := now();
    v_end TIMESTAMPTZ;
    v_duration INTERVAL;
    v_sub_id UUID;
    v_new_balance INT;
BEGIN
    IF NOT public.ai_can_manage() THEN
        RAISE EXCEPTION 'Apenas administradores ou funcionários com permissão de créditos de IA.' USING ERRCODE = '42501';
    END IF;
    IF p_cycles IS NULL OR p_cycles < 1 OR p_cycles > 24 THEN
        RAISE EXCEPTION 'Duração inválida.' USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_plan FROM public.ai_plans WHERE id = p_plan_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Plano não encontrado.' USING ERRCODE = 'P0002';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = p_user_id) THEN
        RAISE EXCEPTION 'Utilizador não encontrado.' USING ERRCODE = 'P0002';
    END IF;

    -- Cycles are counted in the PLAN's own billing interval: 1 cycle of a quarterly plan is 3
    -- months, not 1 — this is the bug this migration exists to fix.
    v_duration := (p_cycles * public.ai_plan_cycle_months(v_plan.billing_interval)) * INTERVAL '1 month';

    SELECT * INTO v_existing
    FROM public.ai_subscriptions
    WHERE user_id = p_user_id AND status = 'active'
    FOR UPDATE;

    IF FOUND THEN
        IF v_existing.plan_id = p_plan_id AND v_existing.current_period_end > now() THEN
            v_end := v_existing.current_period_end + v_duration;
            UPDATE public.ai_subscriptions
            SET current_period_end = v_end,
                payment_claim_id = COALESCE(p_payment_claim_id, payment_claim_id),
                activated_by = v_uid,
                note = COALESCE(p_note, note)
            WHERE id = v_existing.id
            RETURNING id INTO v_sub_id;
        ELSE
            UPDATE public.ai_subscriptions
            SET status = 'cancelled', cancelled_at = now(), cancelled_by = v_uid
            WHERE id = v_existing.id;
        END IF;
    END IF;

    IF v_sub_id IS NULL THEN
        v_end := v_start + v_duration;
        INSERT INTO public.ai_subscriptions (
            user_id, plan_id, status, started_at, current_period_start, current_period_end,
            activated_by, payment_claim_id, note
        ) VALUES (
            p_user_id, p_plan_id, 'active', v_start, v_start, v_end, v_uid, p_payment_claim_id, p_note
        )
        RETURNING id INTO v_sub_id;

        UPDATE public.ai_usage_sessions SET expires_at = now()
        WHERE user_id = p_user_id AND expires_at > now();
    END IF;

    IF v_plan.included_credits > 0 THEN
        INSERT INTO public.ai_credit_wallets (id) VALUES (p_user_id) ON CONFLICT (id) DO NOTHING;

        UPDATE public.ai_credit_wallets
        SET balance = balance + v_plan.included_credits,
            lifetime_purchased = lifetime_purchased + v_plan.included_credits
        WHERE id = p_user_id
        RETURNING balance INTO v_new_balance;

        INSERT INTO public.ai_credit_transactions (user_id, type, amount, balance_after, reason, actor_id)
        VALUES (p_user_id, 'admin_grant', v_plan.included_credits, v_new_balance,
                'Créditos incluídos no plano ' || v_plan.name, v_uid);
    END IF;

    IF p_request_id IS NOT NULL THEN
        UPDATE public.ai_subscription_requests
        SET status = 'approved', handled_by = v_uid, handled_at = now(), subscription_id = v_sub_id, handled_note = p_note
        WHERE id = p_request_id AND status = 'pending';
    ELSE
        UPDATE public.ai_subscription_requests
        SET status = 'approved', handled_by = v_uid, handled_at = now(), subscription_id = v_sub_id, handled_note = p_note
        WHERE user_id = p_user_id AND plan_id = p_plan_id AND status = 'pending';
    END IF;

    PERFORM public.worker_log_action('ai_credits', 'ai_subscription_activated', 'ai_subscription', v_sub_id);
    PERFORM public.fin_audit('ai_subscription_activated', 'ai_subscription', v_sub_id,
        jsonb_build_object('user_id', p_user_id, 'plan', v_plan.code, 'cycles', p_cycles, 'payment_claim_id', p_payment_claim_id));

    RETURN jsonb_build_object('success', true, 'subscription_id', v_sub_id, 'current_period_end', COALESCE(v_end, now()));
END;
$$;

-- ai_admin_cancel_subscription (20260814120000_ai_plans_session_and_weekly_limits.sql:918-947)
CREATE OR REPLACE FUNCTION public.ai_admin_cancel_subscription(p_user_id UUID, p_reason TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_sub_id UUID;
BEGIN
    IF NOT public.ai_can_manage() THEN
        RAISE EXCEPTION 'Apenas administradores ou funcionários com permissão de créditos de IA.' USING ERRCODE = '42501';
    END IF;

    UPDATE public.ai_subscriptions
    SET status = 'cancelled', cancelled_at = now(), cancelled_by = v_uid, note = COALESCE(p_reason, note)
    WHERE user_id = p_user_id AND status = 'active'
    RETURNING id INTO v_sub_id;

    IF v_sub_id IS NULL THEN
        RETURN jsonb_build_object('success', false, 'reason', 'no_active_subscription');
    END IF;

    PERFORM public.worker_log_action('ai_credits', 'ai_subscription_cancelled', 'ai_subscription', v_sub_id);
    PERFORM public.fin_audit('ai_subscription_cancelled', 'ai_subscription', v_sub_id,
        jsonb_build_object('user_id', p_user_id, 'reason', p_reason));

    RETURN jsonb_build_object('success', true, 'subscription_id', v_sub_id);
END;
$$;

-- ai_admin_reject_request (20260814120000_ai_plans_session_and_weekly_limits.sql:952-976)
CREATE OR REPLACE FUNCTION public.ai_admin_reject_request(p_request_id UUID, p_note TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_uid UUID := auth.uid();
BEGIN
    IF NOT public.ai_can_manage() THEN
        RAISE EXCEPTION 'Apenas administradores ou funcionários com permissão de créditos de IA.' USING ERRCODE = '42501';
    END IF;

    UPDATE public.ai_subscription_requests
    SET status = 'rejected', handled_by = v_uid, handled_at = now(), handled_note = p_note
    WHERE id = p_request_id AND status = 'pending';

    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', false, 'reason', 'not_pending');
    END IF;

    PERFORM public.worker_log_action('ai_credits', 'ai_subscription_request_rejected', 'ai_subscription_request', p_request_id);
    RETURN jsonb_build_object('success', true);
END;
$$;

-- ai_request_credit_purchase (20260817120000_manual_credit_purchase_requests.sql:48-87)
CREATE OR REPLACE FUNCTION public.ai_request_credit_purchase(
    p_package_id UUID,
    p_note TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_pkg public.ai_credit_packages%ROWTYPE;
    v_request_id UUID;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Não autorizado.' USING ERRCODE = '42501';
    END IF;

    SELECT * INTO v_pkg FROM public.ai_credit_packages WHERE id = p_package_id AND is_active;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Pacote não encontrado ou inativo.' USING ERRCODE = 'P0002';
    END IF;

    INSERT INTO public.ai_credit_purchase_requests (user_id, package_id, credits_amount, note)
    VALUES (v_uid, p_package_id, v_pkg.credits_amount, nullif(btrim(coalesce(p_note, '')), ''))
    ON CONFLICT (user_id) WHERE status = 'pending'
    DO UPDATE SET package_id = EXCLUDED.package_id, credits_amount = EXCLUDED.credits_amount,
        note = EXCLUDED.note, updated_at = now()
    RETURNING id INTO v_request_id;

    RETURN jsonb_build_object(
        'success', true,
        'request_id', v_request_id,
        'package_name', v_pkg.name,
        'credits_amount', v_pkg.credits_amount,
        'price_cents', v_pkg.price_cents,
        'currency', v_pkg.currency
    );
END;
$$;

-- ai_cancel_my_credit_request (20260817120000_manual_credit_purchase_requests.sql:93-114)
CREATE OR REPLACE FUNCTION public.ai_cancel_my_credit_request()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_count INT;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Não autorizado.' USING ERRCODE = '42501';
    END IF;

    UPDATE public.ai_credit_purchase_requests
    SET status = 'cancelled', updated_at = now()
    WHERE user_id = v_uid AND status = 'pending';

    GET DIAGNOSTICS v_count = ROW_COUNT;
    RETURN jsonb_build_object('success', true, 'cancelled', v_count > 0);
END;
$$;

-- ai_admin_fulfill_credit_purchase (20260820120000_fix_credit_purchase_fulfillment_race_and_snapshot.sql:17-98)
CREATE OR REPLACE FUNCTION public.ai_admin_fulfill_credit_purchase(
    p_user_id UUID,
    p_package_id UUID,
    p_request_id UUID DEFAULT NULL,
    p_note TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_req_id UUID;
    v_credits INT;
    v_pkg_name TEXT;
    v_new_balance INT;
    v_transaction_id UUID;
BEGIN
    IF NOT public.ai_can_manage() THEN
        RAISE EXCEPTION 'Apenas administradores ou funcionários com permissão de créditos de IA.' USING ERRCODE = '42501';
    END IF;

    IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = p_user_id) THEN
        RAISE EXCEPTION 'Utilizador não encontrado.' USING ERRCODE = 'P0002';
    END IF;

    SELECT name INTO v_pkg_name FROM public.ai_credit_packages WHERE id = p_package_id;
    IF v_pkg_name IS NULL THEN
        RAISE EXCEPTION 'Pacote não encontrado.' USING ERRCODE = 'P0002';
    END IF;

    IF p_request_id IS NOT NULL THEN
        -- A specific request was cited (the normal admin-UI path): it must still be pending,
        -- and locking it here is what makes a concurrent duplicate call safe (see header comment).
        SELECT id, credits_amount INTO v_req_id, v_credits
        FROM public.ai_credit_purchase_requests
        WHERE id = p_request_id AND status = 'pending'
        FOR UPDATE;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'Pedido não encontrado, já processado ou cancelado.' USING ERRCODE = 'P0002';
        END IF;
    ELSE
        -- No specific request cited (a direct manual grant) - best-effort match+lock a pending
        -- request for this user/package so its snapshotted amount is still honoured if one exists.
        SELECT id, credits_amount INTO v_req_id, v_credits
        FROM public.ai_credit_purchase_requests
        WHERE user_id = p_user_id AND package_id = p_package_id AND status = 'pending'
        FOR UPDATE;

        IF NOT FOUND THEN
            SELECT credits_amount INTO v_credits FROM public.ai_credit_packages WHERE id = p_package_id;
        END IF;
    END IF;

    INSERT INTO public.ai_credit_wallets (id) VALUES (p_user_id) ON CONFLICT (id) DO NOTHING;

    UPDATE public.ai_credit_wallets
    SET balance = balance + v_credits,
        lifetime_purchased = lifetime_purchased + v_credits
    WHERE id = p_user_id
    RETURNING balance INTO v_new_balance;

    INSERT INTO public.ai_credit_transactions (user_id, type, amount, balance_after, reason, actor_id)
    VALUES (p_user_id, 'purchase', v_credits, v_new_balance, 'Compra manual: ' || v_pkg_name, v_uid)
    RETURNING id INTO v_transaction_id;

    IF v_req_id IS NOT NULL THEN
        UPDATE public.ai_credit_purchase_requests
        SET status = 'approved', handled_by = v_uid, handled_at = now(),
            transaction_id = v_transaction_id, handled_note = p_note
        WHERE id = v_req_id;
    END IF;

    PERFORM public.worker_log_action('ai_credits', 'ai_credit_purchase_fulfilled', 'ai_credit_transaction', v_transaction_id);
    PERFORM public.fin_audit('ai_credit_purchase_fulfilled', 'ai_credit_transaction', v_transaction_id,
        jsonb_build_object('user_id', p_user_id, 'package_id', p_package_id, 'credits_amount', v_credits));

    RETURN jsonb_build_object('success', true, 'transaction_id', v_transaction_id, 'new_balance', v_new_balance);
END;
$$;

-- ai_admin_reject_credit_request (20260817120000_manual_credit_purchase_requests.sql:190-217)
CREATE OR REPLACE FUNCTION public.ai_admin_reject_credit_request(
    p_request_id UUID,
    p_note TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_uid UUID := auth.uid();
BEGIN
    IF NOT public.ai_can_manage() THEN
        RAISE EXCEPTION 'Apenas administradores ou funcionários com permissão de créditos de IA.' USING ERRCODE = '42501';
    END IF;

    UPDATE public.ai_credit_purchase_requests
    SET status = 'rejected', handled_by = v_uid, handled_at = now(), handled_note = p_note
    WHERE id = p_request_id AND status = 'pending';

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Pedido não encontrado ou já processado.' USING ERRCODE = 'P0002';
    END IF;

    PERFORM public.worker_log_action('ai_credits', 'ai_credit_purchase_rejected', 'ai_credit_purchase_request', p_request_id);
    RETURN jsonb_build_object('success', true);
END;
$$;

do $$
declare
  v_sig text;
begin
  for v_sig in select p.oid::regprocedure::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('ai_request_subscription', 'ai_cancel_my_request', 'ai_admin_activate_subscription',
      'ai_admin_cancel_subscription', 'ai_admin_reject_request', 'ai_request_credit_purchase', 'ai_cancel_my_credit_request',
      'ai_admin_fulfill_credit_purchase', 'ai_admin_reject_credit_request')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', v_sig);
    execute format('grant execute on function %s to authenticated', v_sig);
  end loop;
end $$;

-- 20260731180000_post_moderation_toggle.sql:40-62: the security code staff type to open a risky switch, and the
-- attempts that lock it after five failures in 15 minutes. The card switch ('card_payments') reads both; no client
-- role has a grant or a policy on either, exactly as in production.
create table public.platform_security_codes (
  key text primary key,
  code_hash text not null,
  updated_at timestamptz not null default now()
);
alter table public.platform_security_codes enable row level security;
revoke all on public.platform_security_codes from anon, authenticated;
create table public.platform_security_attempts (
  id uuid primary key default gen_random_uuid(),
  key text not null,
  user_id uuid,
  succeeded boolean not null,
  created_at timestamptz not null default now()
);
alter table public.platform_security_attempts enable row level security;
revoke all on public.platform_security_attempts from anon, authenticated;
create index platform_security_attempts_key_time_idx on public.platform_security_attempts (key, created_at desc);

-- ============================================================================================
-- What account_delete_self (20261105140000, the native app's, already production's) writes: the
-- profile columns it anonymises and the auth.users columns it tombstones, in production's shapes.
-- All nullable or defaulted, so nothing else in these suites notices them. The member-facing guards
-- of production (enforce_admin_status_changes, the leadership CHECKs) are not copied: the suite
-- payments_account_deletion.sql is about the card tables, not about those guards.
-- ============================================================================================
alter table public.profiles
  add column if not exists username text,
  add column if not exists email text,
  add column if not exists avatar_url text,
  add column if not exists poster_url text,
  add column if not exists poster_background_id text,
  add column if not exists bio text,
  add column if not exists gender text,
  add column if not exists profession text,
  add column if not exists interests text[] not null default '{}',
  add column if not exists spoken_languages text[] not null default '{}',
  add column if not exists language text,
  add column if not exists preferred_language text,
  add column if not exists continent text,
  add column if not exists country text,
  add column if not exists country_code text,
  add column if not exists current_city text,
  add column if not exists current_city_id integer,
  add column if not exists origin_continent text,
  add column if not exists origin_country text,
  add column if not exists origin_country_code text,
  add column if not exists origin_city text,
  add column if not exists origin_city_id integer,
  add column if not exists destination_country text,
  add column if not exists destination_country_code text,
  add column if not exists leadership_city text,
  add column if not exists leadership_country_id uuid,
  add column if not exists platform_role text not null default 'user',
  add column if not exists appointed_at timestamptz,
  add column if not exists appointed_by uuid,
  add column if not exists deactivated_until timestamptz,
  add column if not exists deactivation_reason text;
alter table auth.users
  add column if not exists encrypted_password text,
  add column if not exists email_change text,
  add column if not exists email_change_token_new text,
  add column if not exists email_change_token_current text,
  add column if not exists phone text,
  add column if not exists phone_change text,
  add column if not exists raw_user_meta_data jsonb not null default '{}'::jsonb,
  add column if not exists raw_app_meta_data jsonb not null default '{}'::jsonb,
  add column if not exists banned_until timestamptz,
  add column if not exists updated_at timestamptz not null default now();

-- ============================================================================================
-- The scheduling feature that the specialist exit guard (20261106110000_account_exit_guard.sql) reads. Only what the guard and the cascade
-- touch: the columns of bookings it filters on and the two foreign keys that make a booking vanish with its customer or its business
-- (20240328 + 20261017130000), and booking_refuse() byte for byte (the refusal of the bookings feature: SQLSTATE PGRST becomes HTTP
-- p_status). The triggers, grants and every other column of bookings belong to the platform chain (run_platform_db_tests.sh).
-- ============================================================================================
create table public.bookings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete cascade,
  business_id uuid references public.business_profiles(id) on delete cascade,
  status text default 'pending',
  starts_at timestamptz,
  ends_at timestamptz
);

create function public.booking_refuse(p_status integer, p_hint text, p_message text, p_details text default null)
returns void
language plpgsql
set search_path = public, pg_temp
as $$
begin
  raise sqlstate 'PGRST' using
    message = (jsonb_build_object('code', p_status::text, 'message', p_message, 'hint', p_hint)
               || case when p_details is null then '{}'::jsonb else jsonb_build_object('details', p_details) end)::text,
    detail  = json_build_object('status', p_status, 'headers', json_build_object())::text;
end;
$$;
revoke all on function public.booking_refuse(integer, text, text, text) from public, anon, authenticated;
grant execute on function public.booking_refuse(integer, text, text, text) to service_role;
