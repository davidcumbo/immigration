-- The payment surface HIMMIH's bank-transfer references (20261106150300_transfer_references_platform.sql)
-- build on, as production has it — loaded by run_platform_db_tests.sh after platform_local_shim.sql
-- (which already holds financial_currencies):
--   * the finance audit log and categories (20260813100000_financial_core.sql);
--   * bank accounts, the "Pagar" sessions and the payment claims (20260813130000_bank_accounts_and_payments.sql);
--   * AI plans, subscriptions and the plan requests (20260814120000, renamed months -> cycles by 20260814130000);
--   * credit packs (20260726000000, stripe_price_id optional since 20260817120000) and their requests.
-- fin_can_view(), fin_can_manage(), fin_audit() and ai_can_manage() are the real functions, and so are
-- the four functions the migration replaces: the runner extracts them verbatim from their migrations,
-- so the migration's drift guard reads production's definitions.

-- Placeholders with production's signatures, so the policies below can name them; the runner then
-- replaces their bodies with the real ones (real_functions.sql) — the same functions, so the policies hold.
create or replace function public.fin_can_view() returns boolean language sql stable security definer
  set search_path = pg_catalog, public as $$ select false $$;
create or replace function public.fin_can_manage() returns boolean language sql stable security definer
  set search_path = pg_catalog, public as $$ select false $$;
create or replace function public.ai_can_manage() returns boolean language sql stable security definer
  set search_path = pg_catalog, public as $$ select false $$;
create or replace function public.fin_audit(p_action text, p_entity_type text, p_entity_id uuid, p_metadata jsonb default '{}'::jsonb)
  returns void language plpgsql security definer set search_path = pg_catalog, public as $$ begin end $$;

create or replace function public.set_current_timestamp_updated_at() returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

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

create table public.financial_categories (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[a-z][a-z0-9_]{2,49}$'),
  name_pt text not null,
  name_en text not null,
  description text,
  entity_type text,
  is_recurring boolean not null default false,
  is_active boolean not null default true,
  sort_order integer not null default 100,
  created_at timestamptz not null default now()
);
alter table public.financial_categories enable row level security;

create table public.bank_accounts (
  id uuid primary key default gen_random_uuid(),
  bank_name text not null,
  account_number text not null,
  account_holder text not null,
  instructions text,
  currency text not null references public.financial_currencies(code),
  country text,
  is_active boolean not null default true,
  sort_order integer not null default 100,
  created_at timestamptz not null default now(),
  created_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null,
  deactivated_at timestamptz,
  deactivated_by uuid references public.profiles(id) on delete set null
);
alter table public.bank_accounts enable row level security;
revoke all on public.bank_accounts from anon, authenticated;
grant select on public.bank_accounts to authenticated;
create policy bank_accounts_select on public.bank_accounts for select to authenticated
  using (is_active or (select public.fin_can_view()));

create table public.payment_assistance_sessions (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  active boolean not null default false,
  activated_by uuid references public.profiles(id) on delete set null,
  activated_at timestamptz,
  deactivated_by uuid references public.profiles(id) on delete set null,
  deactivated_at timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.payment_assistance_sessions enable row level security;
revoke all on public.payment_assistance_sessions from anon, authenticated;
grant select on public.payment_assistance_sessions to authenticated;
create policy payment_assistance_sessions_select on public.payment_assistance_sessions for select to authenticated
  using (user_id = (select auth.uid()) or (select public.fin_can_view()) or (select public.is_admin()));

create table public.payment_claims (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  bank_account_id uuid references public.bank_accounts(id) on delete set null,
  category_id uuid references public.financial_categories(id) on delete set null,
  amount_claimed numeric(20, 4) not null check (amount_claimed > 0),
  currency text not null references public.financial_currencies(code),
  note text,
  status text not null default 'claimed' check (status in ('claimed', 'verified', 'rejected', 'refunded')),
  charge_transaction_id uuid,
  payment_transaction_id uuid,
  reviewed_by uuid references public.profiles(id) on delete set null,
  reviewed_at timestamptz,
  review_note text,
  created_at timestamptz not null default now()
);
alter table public.payment_claims enable row level security;
revoke all on public.payment_claims from anon, authenticated;
grant select on public.payment_claims to authenticated;
create policy payment_claims_select on public.payment_claims for select to authenticated
  using (user_id = (select auth.uid()) or (select public.fin_can_view()));

create table public.ai_plans (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[a-z0-9_]{2,32}$'),
  name text not null check (char_length(btrim(name)) >= 2),
  description_pt text,
  description_en text,
  price_amount numeric(20, 4) not null default 0 check (price_amount >= 0),
  currency text not null default 'EUR' references public.financial_currencies(code),
  billing_interval text not null default 'monthly' check (billing_interval in ('monthly', 'quarterly', 'semiannual', 'annual')),
  session_window_hours int not null default 5,
  session_limit int not null default 0,
  weekly_limit int not null default 0,
  weekly_advanced_limit int not null default 0,
  included_credits int not null default 0,
  is_default boolean not null default false,
  is_active boolean not null default true,
  sort_order int not null default 100,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.ai_plans enable row level security;
grant select on public.ai_plans to authenticated;
create policy ai_plans_select on public.ai_plans for select to authenticated
  using (is_active or (select public.ai_can_manage()));

create table public.ai_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  plan_id uuid not null references public.ai_plans(id),
  status text not null default 'active' check (status in ('active', 'expired', 'cancelled')),
  current_period_start timestamptz not null default now(),
  current_period_end timestamptz not null
);

create table public.ai_subscription_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  plan_id uuid not null references public.ai_plans(id) on delete cascade,
  cycles int not null default 1 check (cycles between 1 and 24),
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
create trigger set_updated_at_ai_subscription_requests before update on public.ai_subscription_requests
  for each row execute function public.set_current_timestamp_updated_at();
alter table public.ai_subscription_requests enable row level security;
revoke all on public.ai_subscription_requests from public, anon, authenticated;
grant select on public.ai_subscription_requests to authenticated;
create policy ai_subscription_requests_select on public.ai_subscription_requests for select to authenticated
  using (user_id = (select auth.uid()) or (select public.ai_can_manage()) or (select public.fin_can_view()));

create table public.ai_credit_packages (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) >= 2),
  credits_amount int not null check (credits_amount > 0),
  price_cents int not null check (price_cents > 0),
  currency text not null default 'usd',
  stripe_price_id text,
  is_active boolean not null default true,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.ai_credit_packages enable row level security;
grant select on public.ai_credit_packages to authenticated;
create policy ai_credit_packages_select on public.ai_credit_packages for select to authenticated using (is_active);

create table public.ai_credit_purchase_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  package_id uuid not null references public.ai_credit_packages(id) on delete cascade,
  credits_amount int not null check (credits_amount > 0),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  note text,
  handled_by uuid references public.profiles(id) on delete set null,
  handled_at timestamptz,
  handled_note text,
  transaction_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index ai_credit_purchase_requests_one_pending_idx on public.ai_credit_purchase_requests (user_id) where status = 'pending';
create trigger set_updated_at_ai_credit_purchase_requests before update on public.ai_credit_purchase_requests
  for each row execute function public.set_current_timestamp_updated_at();
alter table public.ai_credit_purchase_requests enable row level security;
revoke all on public.ai_credit_purchase_requests from public, anon, authenticated;
grant select on public.ai_credit_purchase_requests to authenticated;
create policy ai_credit_purchase_requests_select on public.ai_credit_purchase_requests for select to authenticated
  using (user_id = (select auth.uid()) or (select public.ai_can_manage()) or (select public.fin_can_view()));
