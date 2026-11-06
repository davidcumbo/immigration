-- HIMMIH Business — Panfilo.ai for business: the same assistant, for an organization.
--
-- What this adds (the Worker's side is worker/business/panfilo/, the page src/business/panfilo/):
--   * the switch `business.panfilo.enabled` (OFF; HIMMIH staff may use it before) and the permission
--     `panfilo.use` (every role but a plain MEMBER);
--   * the SAME session and weekly caps the platform's Panfilo.ai plans already have: each business
--     plan points at one of them (business_plans.ai_plan_code, VISA's by default) — a cap changed
--     there changes here too;
--   * the organization's own allowance, the way the member's works (20261003120000): a turn reserves
--     the most it can cost before the model runs (business_ai_begin_turn), is charged what the
--     provider reported, never more (business_ai_settle_turn), or gets everything back
--     (business_ai_release_turn). The plan's caps first, then the organization's credit wallet;
--     a hold nobody settles is settled lazily at the reserved amount on the next turn (no cron);
--   * credits for when the caps run out, bought as the platform already sells them — packs in US
--     dollars, by bank transfer (a request with an HC-… reference approved by HIMMIH) or by card
--     (Stripe Checkout behind `business.plans.cardPayments.enabled`, the HIMMIH Ads deposit pattern);
--   * business_panfilo_context: what the assistant reads about the organization each turn — only
--     what the member's role may read, aggregates only;
--   * HIMMIH staff: credit packs, which caps each plan uses, the credit transfer queue, grants.
--
-- Panfilo.ai for business needs a plan (or the free month) once plans are on
-- (business_plan_require(…, 'panfilo')). It never writes on its own: every change it proposes waits
-- for the member's confirmation (worker/business/panfilo/tools.ts), and it never decides about a
-- person in a hiring process.
--
-- Not applied by this commit: rehearse inside BEGIN … ROLLBACK first (AGENTS.md).

-- ---------------------------------------------------------------------------
-- 1. The switch and the permission
-- ---------------------------------------------------------------------------
insert into public.business_settings (key, value, is_public, description) values
  ('business.panfilo.enabled', 'false', true,
   'Panfilo.ai for business: the organization''s assistant (sales, talents, jobs, relocation, reports, hiring documents).')
on conflict (key) do nothing;

-- panfilo.use: everyone who works in the organization's products; a plain MEMBER does not spend its allowance.
create or replace function public.business_role_allows(p_role text, p_perm text)
returns boolean language sql immutable
set search_path = pg_catalog
as $$
  select case p_perm
    when 'org.read'            then p_role is not null
    when 'members.read'        then p_role is not null
    when 'org.manage'          then p_role in ('OWNER', 'ADMIN')
    when 'org.close'           then p_role = 'OWNER'
    when 'members.manage'      then p_role in ('OWNER', 'ADMIN')
    when 'taxid.reveal'        then p_role in ('OWNER', 'ADMIN')
    when 'taxid.manage'        then p_role = 'OWNER'
    when 'verification.manage' then p_role in ('OWNER', 'ADMIN')
    when 'audit.read'          then p_role in ('OWNER', 'ADMIN')
    when 'talent.read'         then p_role in ('OWNER', 'ADMIN', 'RECRUITER', 'HIRING_MANAGER')
    when 'talent.manage'       then p_role in ('OWNER', 'ADMIN', 'RECRUITER')
    when 'talent.review'       then p_role in ('OWNER', 'ADMIN', 'RECRUITER', 'HIRING_MANAGER')
    when 'partners.read'       then p_role in ('OWNER', 'ADMIN', 'PARTNER_MANAGER', 'ANALYST')
    when 'partners.manage'     then p_role in ('OWNER', 'ADMIN', 'PARTNER_MANAGER')
    when 'billing.read'        then p_role in ('OWNER', 'ADMIN', 'BILLING_MANAGER')
    when 'billing.manage'      then p_role in ('OWNER', 'ADMIN', 'BILLING_MANAGER')
    when 'analytics.read'      then p_role in ('OWNER', 'ADMIN', 'ANALYST')
    when 'ads.link'            then p_role in ('OWNER', 'ADMIN')
    when 'market.read'         then p_role in ('OWNER', 'ADMIN', 'SALES_MANAGER', 'BILLING_MANAGER', 'ANALYST')
    when 'market.manage'       then p_role in ('OWNER', 'ADMIN', 'SALES_MANAGER')
    when 'relocation.read'     then p_role in ('OWNER', 'ADMIN', 'RECRUITER', 'HIRING_MANAGER', 'BILLING_MANAGER', 'ANALYST')
    when 'relocation.manage'   then p_role in ('OWNER', 'ADMIN', 'RECRUITER', 'HIRING_MANAGER')
    when 'panfilo.use'         then p_role in ('OWNER', 'ADMIN', 'RECRUITER', 'HIRING_MANAGER', 'PARTNER_MANAGER', 'SALES_MANAGER', 'BILLING_MANAGER', 'ANALYST')
    else false
  end;
$$;

-- ---------------------------------------------------------------------------
-- 2. The caps: the platform's own Panfilo.ai plans
-- ---------------------------------------------------------------------------
alter table public.business_plans
  add column if not exists ai_plan_code text not null default 'visa' references public.ai_plans(code) on update cascade;

comment on column public.business_plans.ai_plan_code is
  'The Panfilo.ai plan (ai_plans) whose session window, session cap, weekly cap and advanced cap this business plan gives the organization''s Panfilo.ai for business — the same caps as the platform''s.';

/** The Panfilo.ai plan whose caps apply to the organization now: its plan's, else the free month's. */
create or replace function public.business_ai_caps(p_org_id uuid)
returns public.ai_plans language sql stable security definer
set search_path = pg_catalog, public
as $$
  select ap.*
    from public.ai_plans ap
   where ap.code = coalesce(
           (select bp.ai_plan_code from public.business_plans bp where bp.code = (public.business_plan_current(p_org_id)).code),
           (select bp.ai_plan_code from public.business_plan_settings s join public.business_plans bp on bp.code = s.trial_plan_code where s.id))
   limit 1;
$$;

-- ---------------------------------------------------------------------------
-- 3. The organization's allowance and wallet (fail-closed; only the functions below touch them)
-- ---------------------------------------------------------------------------
create table if not exists public.business_ai_sessions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  started_at timestamptz not null default now(),
  expires_at timestamptz not null,
  units_used integer not null default 0 check (units_used >= 0),
  advanced_units_used integer not null default 0 check (advanced_units_used >= 0)
);

create index if not exists business_ai_sessions_org_idx on public.business_ai_sessions (organization_id, expires_at desc);

create table if not exists public.business_ai_weeks (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  week_start timestamptz not null,
  week_end timestamptz not null,
  units_used integer not null default 0 check (units_used >= 0),
  advanced_units_used integer not null default 0 check (advanced_units_used >= 0),
  primary key (organization_id, week_start)
);

create table if not exists public.business_ai_wallets (
  organization_id uuid primary key references public.organizations(id) on delete cascade,
  balance integer not null default 0 check (balance >= 0),
  lifetime_purchased integer not null default 0 check (lifetime_purchased >= 0),
  lifetime_used integer not null default 0 check (lifetime_used >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.business_ai_wallet_entries (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  kind text not null check (kind in ('purchase', 'grant', 'usage', 'refund', 'reversal')),
  amount integer not null,
  balance_after integer not null check (balance_after >= 0),
  reason text check (reason is null or char_length(reason) <= 200),
  reservation_id uuid,
  purchase_id uuid,
  actor_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists business_ai_wallet_entries_org_idx on public.business_ai_wallet_entries (organization_id, created_at desc);
-- One refund per reservation, whatever retries do.
create unique index if not exists business_ai_wallet_entries_one_refund on public.business_ai_wallet_entries (reservation_id) where kind = 'refund';

create table if not exists public.business_ai_turns (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid references auth.users(id) on delete set null,
  feature text not null references public.ai_credit_costs(feature_key),
  model_id text not null references public.ai_model_prices(model_id),
  is_advanced boolean not null default false,
  held_units integer not null check (held_units > 0),
  source text not null check (source in ('plan', 'credits')),
  session_id uuid references public.business_ai_sessions(id) on delete set null,
  week_start timestamptz,
  estimated_input_tokens integer not null check (estimated_input_tokens >= 0),
  max_output_tokens integer not null check (max_output_tokens > 0),
  status text not null default 'held' check (status in ('held', 'settled', 'released', 'expired')),
  settled_model_id text references public.ai_model_prices(model_id),
  input_tokens integer check (input_tokens >= 0),
  output_tokens integer check (output_tokens >= 0),
  settled_units integer check (settled_units >= 0),
  tokens_estimated boolean not null default false,
  prompt_version text check (prompt_version is null or char_length(prompt_version) <= 64),
  release_reason text check (release_reason is null or char_length(release_reason) <= 200),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  settled_at timestamptz,
  constraint business_ai_turns_settlement_consistent check (
    (status = 'held' and settled_at is null and settled_units is null)
    or (status <> 'held' and settled_at is not null and settled_units is not null and settled_units <= held_units))
);

create index if not exists business_ai_turns_org_idx on public.business_ai_turns (organization_id, created_at desc);
create index if not exists business_ai_turns_held_idx on public.business_ai_turns (organization_id, expires_at) where status = 'held';
create index if not exists business_ai_turns_user_idx on public.business_ai_turns (user_id, created_at desc);

-- ---------------------------------------------------------------------------
-- 4. Credit packs and how they are bought (bank transfer, card), with every purchase kept
-- ---------------------------------------------------------------------------
create table if not exists public.business_ai_credit_packs (
  code text primary key check (code ~ '^[a-z][a-z0-9_]{1,30}$'),
  name text not null check (char_length(btrim(name)) between 2 and 40),
  credits integer not null check (credits between 100 and 10000000),
  price_cents integer not null check (price_cents between 100 and 10000000),
  currency text not null default 'USD' check (currency = 'USD'),
  is_active boolean not null default true,
  sort_order integer not null default 100 check (sort_order between 0 and 1000),
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- One credit covers US$0.001 of model cost (ai_settings.credit_value_usd): a typical turn is a few.
insert into public.business_ai_credit_packs (code, name, credits, price_cents, sort_order) values
  ('starter', 'Starter', 2500, 500, 10),
  ('growth', 'Growth', 10000, 1800, 20),
  ('scale', 'Scale', 30000, 4900, 30)
on conflict (code) do nothing;

create table if not exists public.business_credit_purchases (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references public.organizations(id) on delete set null,
  organization_name text not null,
  pack_code text references public.business_ai_credit_packs(code) on update cascade,
  pack_name text not null,
  credits integer not null check (credits > 0),
  amount_cents integer not null check (amount_cents >= 0),
  currency text not null default 'USD' check (currency = 'USD'),
  source text not null check (source in ('card', 'transfer', 'staff')),
  status text not null default 'paid' check (status in ('paid', 'reversed')),
  request_id uuid,
  checkout_id uuid,
  stripe_payment_intent text check (stripe_payment_intent is null or stripe_payment_intent ~ '^pi_[A-Za-z0-9_]{8,}$'),
  note text check (note is null or char_length(note) <= 500),
  actor_id uuid references auth.users(id) on delete set null,
  reversed_at timestamptz,
  reversal_kind text check (reversal_kind is null or reversal_kind in ('refund', 'dispute')),
  created_at timestamptz not null default now()
);

create index if not exists business_credit_purchases_org_idx on public.business_credit_purchases (organization_id, created_at desc);
create index if not exists business_credit_purchases_recent_idx on public.business_credit_purchases (created_at desc);
create unique index if not exists business_credit_purchases_intent_idx on public.business_credit_purchases (stripe_payment_intent) where stripe_payment_intent is not null;
create unique index if not exists business_credit_purchases_checkout_idx on public.business_credit_purchases (checkout_id) where checkout_id is not null;
create unique index if not exists business_credit_purchases_request_idx on public.business_credit_purchases (request_id) where request_id is not null;

create table if not exists public.business_credit_requests (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  pack_code text references public.business_ai_credit_packs(code) on update cascade,
  pack_name text not null,
  credits integer not null check (credits > 0),
  amount_cents integer not null check (amount_cents > 0),
  currency text not null default 'USD' check (currency = 'USD'),
  reference text not null unique check (reference ~ '^HC-[A-Z0-9]{8}$'),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'cancelled', 'expired')),
  requested_by uuid references auth.users(id) on delete set null,
  reviewed_by uuid references auth.users(id) on delete set null,
  review_note text check (review_note is null or char_length(review_note) <= 500),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz
);

create unique index if not exists business_credit_requests_one_pending on public.business_credit_requests (organization_id) where status = 'pending';
create index if not exists business_credit_requests_queue_idx on public.business_credit_requests (status, created_at);

create table if not exists public.business_credit_checkouts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  pack_code text references public.business_ai_credit_packs(code) on update cascade,
  pack_name text not null,
  credits integer not null check (credits > 0),
  amount_cents integer not null check (amount_cents > 0),
  currency text not null default 'USD' check (currency = 'USD'),
  status text not null default 'pending' check (status in ('pending', 'completed', 'expired', 'mismatch')),
  session_id text unique check (session_id is null or session_id ~ '^cs_[A-Za-z0-9_]{8,}$'),
  payment_intent text check (payment_intent is null or payment_intent ~ '^pi_[A-Za-z0-9_]{8,}$'),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists business_credit_checkouts_org_idx on public.business_credit_checkouts (organization_id, created_at desc);

alter table public.business_ai_sessions enable row level security;
alter table public.business_ai_weeks enable row level security;
alter table public.business_ai_wallets enable row level security;
alter table public.business_ai_wallet_entries enable row level security;
alter table public.business_ai_turns enable row level security;
alter table public.business_ai_credit_packs enable row level security;
alter table public.business_credit_purchases enable row level security;
alter table public.business_credit_requests enable row level security;
alter table public.business_credit_checkouts enable row level security;

revoke all on public.business_ai_sessions, public.business_ai_weeks, public.business_ai_wallets, public.business_ai_wallet_entries,
              public.business_ai_turns, public.business_ai_credit_packs, public.business_credit_purchases,
              public.business_credit_requests, public.business_credit_checkouts
  from public, anon, authenticated;
grant select, insert, update on public.business_ai_sessions, public.business_ai_weeks, public.business_ai_wallets,
                                public.business_ai_wallet_entries, public.business_ai_turns, public.business_ai_credit_packs,
                                public.business_credit_purchases, public.business_credit_requests, public.business_credit_checkouts
  to service_role;

-- ---------------------------------------------------------------------------
-- 5. Reserve → settle → release (the member's mechanism, for the organization)
-- ---------------------------------------------------------------------------

/** The organization's week: seven-day blocks from its free month's start (else its creation). */
create or replace function public.business_ai_week(p_org_id uuid, out week_start timestamptz, out week_end timestamptz)
language sql stable security definer
set search_path = pg_catalog, public
as $$
  with anchor as (
    select coalesce(
      (select op.trial_started_at from public.organization_plans op where op.organization_id = p_org_id),
      (select o.created_at from public.organizations o where o.id = p_org_id),
      now()) as at
  )
  select at + floor(extract(epoch from (now() - at)) / 604800) * interval '7 days',
         at + (floor(extract(epoch from (now() - at)) / 604800) + 1) * interval '7 days'
    from anchor;
$$;

/** Credits into (positive) or out of (negative) the wallet, with its entry. Returns the new balance. */
create or replace function public.business_ai_move_credits(
  p_org_id uuid, p_amount integer, p_kind text, p_reason text, p_reservation_id uuid, p_purchase_id uuid
)
returns integer language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_balance integer;
begin
  insert into public.business_ai_wallets (organization_id) values (p_org_id) on conflict (organization_id) do nothing;
  update public.business_ai_wallets
     set balance = balance + p_amount,
         lifetime_purchased = lifetime_purchased + case when p_kind in ('purchase', 'grant') then p_amount else 0 end,
         lifetime_used = greatest(lifetime_used + case when p_kind = 'usage' then -p_amount when p_kind = 'refund' then -p_amount else 0 end, 0),
         updated_at = now()
   where organization_id = p_org_id
  returning balance into v_balance;
  insert into public.business_ai_wallet_entries (organization_id, kind, amount, balance_after, reason, reservation_id, purchase_id, actor_id)
  values (p_org_id, p_kind, p_amount, v_balance, left(p_reason, 200), p_reservation_id, p_purchase_id, auth.uid());
  return v_balance;
end;
$$;

/** Gives units back to whichever allowance a hold came from: the same session and week, or the wallet. */
create or replace function public.business_ai_return_units(p_turn public.business_ai_turns, p_units integer, p_reason text)
returns void language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  if p_units is null or p_units <= 0 then
    return;
  end if;
  if p_turn.source = 'plan' then
    update public.business_ai_sessions
       set units_used = greatest(units_used - p_units, 0),
           advanced_units_used = greatest(advanced_units_used - case when p_turn.is_advanced then p_units else 0 end, 0)
     where id = p_turn.session_id;
    update public.business_ai_weeks
       set units_used = greatest(units_used - p_units, 0),
           advanced_units_used = greatest(advanced_units_used - case when p_turn.is_advanced then p_units else 0 end, 0)
     where organization_id = p_turn.organization_id and week_start = p_turn.week_start;
  else
    perform 1 from public.business_ai_wallets w where w.organization_id = p_turn.organization_id for update;
    perform public.business_ai_move_credits(p_turn.organization_id, p_units, 'refund',
      coalesce(p_reason, 'Reserva do Panfilo.ai não utilizada'), p_turn.id, null);
  end if;
end;
$$;

/** Holds nobody settled (the Worker died mid-answer) count at the reserved amount. Lazy, never a cron. */
create or replace function public.business_ai_settle_expired(p_org_id uuid)
returns integer language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_count integer;
begin
  update public.business_ai_turns
     set status = 'expired', settled_units = held_units, settled_at = now(), tokens_estimated = true
   where organization_id = p_org_id and status = 'held' and expires_at <= now();
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

/** The organization's allowance as the chat reads it (the usage line, the notices). Never raises. */
create or replace function public.business_ai_usage_state(p_org_id uuid)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare
  v_ai public.ai_plans := public.business_ai_caps(p_org_id);
  v_session public.business_ai_sessions;
  v_week record;
  v_week_row public.business_ai_weeks;
  v_balance integer;
begin
  select * into v_session from public.business_ai_sessions s
   where s.organization_id = p_org_id and s.expires_at > now() order by s.started_at desc limit 1;
  select * into v_week from public.business_ai_week(p_org_id);
  select * into v_week_row from public.business_ai_weeks w where w.organization_id = p_org_id and w.week_start = v_week.week_start;
  select w.balance into v_balance from public.business_ai_wallets w where w.organization_id = p_org_id;
  return jsonb_build_object(
    'plan', case when v_ai.id is null then null else jsonb_build_object(
      'code', v_ai.code, 'name', v_ai.name, 'session_window_hours', v_ai.session_window_hours,
      'session_limit', v_ai.session_limit, 'weekly_limit', v_ai.weekly_limit, 'weekly_advanced_limit', v_ai.weekly_advanced_limit) end,
    'session', jsonb_build_object(
      'used', coalesce(v_session.units_used, 0), 'limit', coalesce(v_ai.session_limit, 0),
      'remaining', greatest(coalesce(v_ai.session_limit, 0) - coalesce(v_session.units_used, 0), 0),
      'percent', case when coalesce(v_ai.session_limit, 0) > 0 then least(100, round(coalesce(v_session.units_used, 0) * 100.0 / v_ai.session_limit)) else 0 end,
      'resets_at', v_session.expires_at),
    'week', jsonb_build_object(
      'used', coalesce(v_week_row.units_used, 0), 'limit', coalesce(v_ai.weekly_limit, 0),
      'remaining', greatest(coalesce(v_ai.weekly_limit, 0) - coalesce(v_week_row.units_used, 0), 0),
      'percent', case when coalesce(v_ai.weekly_limit, 0) > 0 then least(100, round(coalesce(v_week_row.units_used, 0) * 100.0 / v_ai.weekly_limit)) else 0 end,
      'resets_at', v_week.week_end),
    'advanced', jsonb_build_object(
      'used', coalesce(v_week_row.advanced_units_used, 0), 'limit', coalesce(v_ai.weekly_advanced_limit, 0),
      'remaining', greatest(coalesce(v_ai.weekly_advanced_limit, 0) - coalesce(v_week_row.advanced_units_used, 0), 0),
      'percent', case when coalesce(v_ai.weekly_advanced_limit, 0) > 0 then least(100, round(coalesce(v_week_row.advanced_units_used, 0) * 100.0 / v_ai.weekly_advanced_limit)) else 0 end,
      'resets_at', v_week.week_end),
    'credits', jsonb_build_object('balance', coalesce(v_balance, 0))
  );
end;
$$;

/** Everything a Panfilo.ai for business turn needs before it may cost anything. Returns the caller's role. */
create or replace function public.business_panfilo_require(p_org_id uuid)
returns text language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare
  v_role text := public.business_require(p_org_id, 'panfilo.use');
begin
  if not (public.business_flag('business.panfilo.enabled') or public.business_is_staff()) then
    raise exception 'business: Panfilo.ai for business is not open yet' using errcode = '42501';
  end if;
  if public.business_account_blocked(auth.uid()) then
    raise exception 'business: this account cannot use HIMMIH Business' using errcode = '42501';
  end if;
  perform public.business_plan_require(p_org_id, 'panfilo');
  return v_role;
end;
$$;

create or replace function public.business_ai_begin_turn(
  p_org_id uuid, p_feature text, p_model_id text, p_estimated_input_tokens integer, p_max_output_tokens integer
)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_settings public.ai_settings;
  v_is_advanced boolean;
  v_held integer;
  v_ai public.ai_plans;
  v_session public.business_ai_sessions;
  v_week record;
  v_week_row public.business_ai_weeks;
  v_session_ok boolean;
  v_week_ok boolean;
  v_advanced_ok boolean;
  v_limit_hit text;
  v_resets_at timestamptz;
  v_source text;
  v_balance integer;
  v_turn_id uuid := gen_random_uuid();
  v_expires_at timestamptz;
begin
  perform public.business_panfilo_require(p_org_id);
  -- The member's own veto before any paid call: an account with a verification pending.
  if public.has_pending_compliance() then
    raise exception 'business: complete the pending account verification on HIMMIH first' using errcode = 'D0006';
  end if;
  select c.is_advanced into v_is_advanced from public.ai_credit_costs c where c.feature_key = p_feature;
  if not found or not exists (select 1 from public.ai_model_prices m where m.model_id = p_model_id and m.is_active) then
    raise exception 'business: Panfilo.ai is not available right now' using errcode = 'P0002';
  end if;
  select * into v_settings from public.ai_settings s where s.id;
  if p_estimated_input_tokens is null or p_estimated_input_tokens < 0 or p_max_output_tokens is null or p_max_output_tokens <= 0
     or p_estimated_input_tokens > v_settings.max_input_tokens or p_max_output_tokens > v_settings.max_output_tokens then
    raise exception 'business: this request to Panfilo.ai is too large' using errcode = '22023';
  end if;

  perform public.business_ai_settle_expired(p_org_id);
  v_held := public.ai_credits_for_tokens(p_model_id, p_estimated_input_tokens, p_max_output_tokens);
  v_ai := public.business_ai_caps(p_org_id);

  -- One organization's turns are counted one at a time.
  perform 1 from public.organizations o where o.id = p_org_id for update;
  select * into v_session from public.business_ai_sessions s
   where s.organization_id = p_org_id and s.expires_at > now() order by s.started_at desc limit 1 for update;
  if v_session.id is null then
    insert into public.business_ai_sessions (organization_id, started_at, expires_at)
    values (p_org_id, now(), now() + make_interval(hours => coalesce(v_ai.session_window_hours, 5)))
    returning * into v_session;
  end if;
  select * into v_week from public.business_ai_week(p_org_id);
  insert into public.business_ai_weeks (organization_id, week_start, week_end) values (p_org_id, v_week.week_start, v_week.week_end)
  on conflict (organization_id, week_start) do nothing;
  select * into v_week_row from public.business_ai_weeks w where w.organization_id = p_org_id and w.week_start = v_week.week_start for update;

  v_session_ok := v_ai.id is not null and v_session.units_used + v_held <= v_ai.session_limit;
  v_week_ok := v_ai.id is not null and v_week_row.units_used + v_held <= v_ai.weekly_limit;
  v_advanced_ok := not v_is_advanced or (v_ai.id is not null and v_week_row.advanced_units_used + v_held <= v_ai.weekly_advanced_limit);

  if v_session_ok and v_week_ok and v_advanced_ok then
    update public.business_ai_sessions
       set units_used = units_used + v_held, advanced_units_used = advanced_units_used + case when v_is_advanced then v_held else 0 end
     where id = v_session.id;
    update public.business_ai_weeks
       set units_used = units_used + v_held, advanced_units_used = advanced_units_used + case when v_is_advanced then v_held else 0 end
     where organization_id = p_org_id and week_start = v_week.week_start;
    v_source := 'plan';
  else
    if v_ai.id is null then
      v_limit_hit := 'credits';
    elsif not v_advanced_ok then
      v_limit_hit := 'advanced'; v_resets_at := v_week.week_end;
    elsif not v_week_ok then
      v_limit_hit := 'week'; v_resets_at := v_week.week_end;
    elsif not v_session_ok then
      v_limit_hit := 'session'; v_resets_at := v_session.expires_at;
    else
      v_limit_hit := 'credits';
    end if;
    insert into public.business_ai_wallets (organization_id) values (p_org_id) on conflict (organization_id) do nothing;
    select w.balance into v_balance from public.business_ai_wallets w where w.organization_id = p_org_id for update;
    if v_balance < v_held then
      -- The member's own refusal shape (worker/ai/usage.ts reads it), so the chat shows the same notice.
      raise exception 'business: the Panfilo.ai allowance of this organization is used up'
        using errcode = 'D0005',
              detail = jsonb_build_object(
                'limit_type', v_limit_hit, 'resets_at', v_resets_at, 'plan_code', v_ai.code, 'plan_name', v_ai.name,
                'session_limit', coalesce(v_ai.session_limit, 0), 'weekly_limit', coalesce(v_ai.weekly_limit, 0),
                'weekly_advanced_limit', coalesce(v_ai.weekly_advanced_limit, 0), 'cost', v_held, 'balance', coalesce(v_balance, 0))::text;
    end if;
    perform public.business_ai_move_credits(p_org_id, -v_held, 'usage', 'Reserva de turno do Panfilo.ai', v_turn_id, null);
    v_source := 'credits';
  end if;

  v_expires_at := now() + make_interval(mins => v_settings.reservation_ttl_minutes);
  insert into public.business_ai_turns (id, organization_id, user_id, feature, model_id, is_advanced, held_units, source, session_id,
                                        week_start, estimated_input_tokens, max_output_tokens, expires_at)
  values (v_turn_id, p_org_id, auth.uid(), p_feature, p_model_id, v_is_advanced, v_held, v_source, v_session.id,
          v_week.week_start, p_estimated_input_tokens, p_max_output_tokens, v_expires_at);

  return jsonb_build_object('success', true, 'reservation_id', v_turn_id, 'held_units', v_held, 'source', v_source,
                            'limit_hit', v_limit_hit, 'expires_at', v_expires_at, 'status', public.business_ai_usage_state(p_org_id));
end;
$$;

/** Charges what the provider reported, never more than was held; gives the rest back. Idempotent. */
create or replace function public.business_ai_settle_turn(
  p_reservation_id uuid, p_input_tokens integer, p_output_tokens integer, p_model_id text default null,
  p_tokens_estimated boolean default false, p_prompt_version text default null
)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_turn public.business_ai_turns;
  v_model text;
  v_units integer;
begin
  if auth.uid() is null then
    raise exception 'business: authentication required' using errcode = '42501';
  end if;
  select * into v_turn from public.business_ai_turns t where t.id = p_reservation_id and t.user_id = auth.uid() for update;
  if v_turn.id is null then
    raise exception 'business: not found' using errcode = 'P0002';
  end if;
  if v_turn.status <> 'held' then
    return jsonb_build_object('success', true, 'already_settled', true, 'settled_units', v_turn.settled_units,
                              'returned_units', 0, 'usage', public.business_ai_usage_state(v_turn.organization_id));
  end if;
  v_model := case when p_model_id is not null and exists (select 1 from public.ai_model_prices m where m.model_id = p_model_id)
                  then p_model_id else v_turn.model_id end;
  v_units := least(public.ai_credits_for_tokens(v_model, greatest(coalesce(p_input_tokens, 0), 0), greatest(coalesce(p_output_tokens, 0), 0)), v_turn.held_units);
  perform public.business_ai_return_units(v_turn, v_turn.held_units - v_units, 'Diferença do turno do Panfilo.ai');
  update public.business_ai_turns
     set status = 'settled', settled_units = v_units, settled_at = now(), settled_model_id = v_model,
         input_tokens = greatest(coalesce(p_input_tokens, 0), 0), output_tokens = greatest(coalesce(p_output_tokens, 0), 0),
         tokens_estimated = coalesce(p_tokens_estimated, false), prompt_version = left(p_prompt_version, 64)
   where id = v_turn.id;
  return jsonb_build_object('success', true, 'already_settled', false, 'settled_units', v_units,
                            'returned_units', v_turn.held_units - v_units, 'usage', public.business_ai_usage_state(v_turn.organization_id));
end;
$$;

/** The model produced nothing: everything goes back. Idempotent. */
create or replace function public.business_ai_release_turn(p_reservation_id uuid, p_reason text default null)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_turn public.business_ai_turns;
begin
  if auth.uid() is null then
    raise exception 'business: authentication required' using errcode = '42501';
  end if;
  select * into v_turn from public.business_ai_turns t where t.id = p_reservation_id and t.user_id = auth.uid() for update;
  if v_turn.id is null then
    raise exception 'business: not found' using errcode = 'P0002';
  end if;
  if v_turn.status <> 'held' then
    return jsonb_build_object('success', true, 'already_settled', true, 'returned_units', 0,
                              'usage', public.business_ai_usage_state(v_turn.organization_id));
  end if;
  perform public.business_ai_return_units(v_turn, v_turn.held_units, left(coalesce(p_reason, 'Turno do Panfilo.ai sem resposta'), 200));
  update public.business_ai_turns
     set status = 'released', settled_units = 0, settled_at = now(), release_reason = left(p_reason, 200)
   where id = v_turn.id;
  return jsonb_build_object('success', true, 'already_settled', false, 'returned_units', v_turn.held_units,
                            'usage', public.business_ai_usage_state(v_turn.organization_id));
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. What the page reads, and what the assistant reads about the organization
-- ---------------------------------------------------------------------------

/** The Panfilo.ai page: whether it is open for this member, the allowance, the packs, a request waiting. */
create or replace function public.business_panfilo_status(p_org_id uuid)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare
  v_role text := public.business_require(p_org_id, 'org.read');
  v_open boolean := public.business_flag('business.panfilo.enabled') or public.business_is_staff();
  v_can_use boolean := public.business_role_allows(v_role, 'panfilo.use');
  v_billing boolean := public.business_role_allows(v_role, 'billing.read');
  v_plan public.business_plans;
  v_planned boolean := true;
begin
  if public.business_plans_on() then
    v_plan := public.business_plan_current(p_org_id);
    v_planned := v_plan.code is not null and v_plan.includes_panfilo;
  end if;
  return jsonb_build_object(
    'enabled', v_open,
    'can_use', v_can_use,
    'planned', v_planned,
    'usage', case when v_can_use then public.business_ai_usage_state(p_org_id) end,
    'can_buy', public.business_role_allows(v_role, 'billing.manage'),
    'card', public.business_flag('business.plans.cardPayments.enabled'),
    'packs', coalesce((
      select jsonb_agg(jsonb_build_object('code', p.code, 'name', p.name, 'credits', p.credits, 'price_cents', p.price_cents, 'currency', p.currency)
                       order by p.sort_order, p.credits)
        from public.business_ai_credit_packs p where p.is_active), '[]'::jsonb),
    'pending_request', case when v_billing then (
      select jsonb_build_object('id', r.id, 'pack_name', r.pack_name, 'credits', r.credits, 'amount_cents', r.amount_cents,
                                'currency', r.currency, 'reference', r.reference, 'created_at', r.created_at)
        from public.business_credit_requests r where r.organization_id = p_org_id and r.status = 'pending') end
  );
end;
$$;

/**
 * What Panfilo.ai for business reads about the organization at every turn (worker/business/panfilo/):
 * only what the caller's role may read, and aggregates only — never a candidate's or a buyer's details.
 */
create or replace function public.business_panfilo_context(p_org_id uuid)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare
  v_role text := public.business_panfilo_require(p_org_id);
  v_org public.organizations;
  v_talent boolean;
  v_market boolean;
  v_relocation boolean;
begin
  select * into v_org from public.organizations o where o.id = p_org_id;
  v_talent := public.business_role_allows(v_role, 'talent.read') and (public.business_flag('business.talent.enabled') or public.business_is_staff());
  v_market := public.business_role_allows(v_role, 'market.read') and (public.business_flag('business.market.enabled') or public.business_is_staff());
  v_relocation := public.business_role_allows(v_role, 'relocation.read') and (public.business_flag('business.relocation.enabled') or public.business_is_staff());
  return jsonb_build_object(
    'organization', jsonb_build_object(
      'name', v_org.name, 'type', v_org.org_type, 'industry', v_org.industry, 'size', v_org.size_band,
      'country', v_org.country_code, 'city', v_org.city, 'verified', v_org.verification_status = 'VERIFIED',
      'on_himmih_since', v_org.created_at::date),
    'my_role', v_role,
    'plan', public.business_plan_state_json(p_org_id) - 'card' - 'trial_started_at',
    'team', jsonb_build_object(
      'members', (select count(*) from public.organization_members m where m.organization_id = p_org_id),
      'by_role', (select coalesce(jsonb_object_agg(r.role, r.n), '{}'::jsonb)
                    from (select m.role, count(*) as n from public.organization_members m where m.organization_id = p_org_id group by m.role) r)),
    'talent', case when v_talent then jsonb_build_object(
      'jobs_by_status', (select coalesce(jsonb_object_agg(j.status, j.n), '{}'::jsonb)
                           from (select status, count(*) as n from public.talent_jobs where organization_id = p_org_id group by status) j),
      'applications_by_stage', (select coalesce(jsonb_object_agg(a.stage, a.n), '{}'::jsonb)
                                  from (select stage, count(*) as n from public.talent_applications where organization_id = p_org_id group by stage) a),
      'open_jobs', (select coalesce(jsonb_agg(jsonb_build_object('id', j.id, 'title', j.title, 'country', j.country_code, 'city', j.city,
                                                                 'applications', j.applications_count, 'published_at', j.published_at::date)
                                              order by j.published_at desc), '[]'::jsonb)
                      from (select * from public.talent_jobs where organization_id = p_org_id and status = 'OPEN' order by published_at desc limit 10) j)) end,
    'market', case when v_market then jsonb_build_object(
      'products_by_status', (select coalesce(jsonb_object_agg(l.status, l.n), '{}'::jsonb)
                               from (select status, count(*) as n from public.market_items where organization_id = p_org_id group by status) l),
      'orders_by_status', (select coalesce(jsonb_object_agg(l.status, l.n), '{}'::jsonb)
                             from (select status, count(*) as n from public.market_purchases where organization_id = p_org_id group by status) l),
      'last_30_days', (select jsonb_build_object(
                         'orders', count(*) filter (where p.status <> 'cancelled' and p.created_at > now() - interval '30 days'),
                         'units', coalesce(sum(p.quantity) filter (where p.status <> 'cancelled' and p.created_at > now() - interval '30 days'), 0),
                         'revenue', coalesce(sum(p.price_paid) filter (where p.status <> 'cancelled' and p.created_at > now() - interval '30 days'), 0))
                         from public.market_purchases p where p.organization_id = p_org_id),
      'top_products', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'name', m.name, 'sold', m.sales_count, 'price', m.price,
                                                                    'currency', m.currency, 'stock', m.stock) order by m.sales_count desc), '[]'::jsonb)
                         from (select * from public.market_items where organization_id = p_org_id and status <> 'archived'
                                order by sales_count desc, updated_at desc limit 5) m)) end,
    'relocation', case when v_relocation then jsonb_build_object(
      'open_cases_by_stage', (select coalesce(jsonb_object_agg(c.stage, c.n), '{}'::jsonb)
                                from (select stage, count(*) as n from public.organization_relocation_cases
                                       where organization_id = p_org_id and status <> 'closed' group by stage) c),
      'tasks_overdue', (select count(*) from public.organization_relocation_tasks t
                          join public.organization_relocation_cases c on c.id = t.case_id
                         where c.organization_id = p_org_id and c.status <> 'closed' and t.status <> 'done' and t.due_date < current_date)) end,
    'products_on', jsonb_build_object('talent', v_talent, 'market', v_market, 'relocation', v_relocation,
                                      'ads', public.business_flag('business.adsIntegration.enabled'))
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 7. Buying credits: by bank transfer (as the platform sells them) and by card
-- ---------------------------------------------------------------------------

/** Checks shared by both ways to pay; returns the pack. */
create or replace function public.business_credit_purchasable(p_org_id uuid, p_pack_code text)
returns public.business_ai_credit_packs language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare
  v_pack public.business_ai_credit_packs;
begin
  perform public.business_require(p_org_id, 'billing.manage');
  if not (public.business_flag('business.panfilo.enabled') or public.business_is_staff()) then
    raise exception 'business: Panfilo.ai for business is not open yet' using errcode = '42501';
  end if;
  if (select o.verification_status from public.organizations o where o.id = p_org_id) <> 'VERIFIED' then
    raise exception 'business: verify your organization before buying credits' using errcode = '42501';
  end if;
  perform public.business_plan_require(p_org_id, 'panfilo');
  select * into v_pack from public.business_ai_credit_packs p where p.code = p_pack_code and p.is_active;
  if v_pack.code is null then
    raise exception 'business: this credit pack is not available' using errcode = 'P0002';
  end if;
  return v_pack;
end;
$$;

/** Records a paid purchase and puts its credits in the wallet. Returns the purchase id. */
create or replace function public.business_credit_record_purchase(
  p_org_id uuid, p_pack_code text, p_pack_name text, p_credits integer, p_amount_cents integer, p_source text,
  p_request_id uuid, p_checkout_id uuid, p_payment_intent text, p_note text
)
returns uuid language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_id uuid;
begin
  insert into public.business_credit_purchases (organization_id, organization_name, pack_code, pack_name, credits, amount_cents, source,
                                                request_id, checkout_id, stripe_payment_intent, note, actor_id)
  values (p_org_id, (select o.name from public.organizations o where o.id = p_org_id), p_pack_code, p_pack_name, p_credits, p_amount_cents,
          p_source, p_request_id, p_checkout_id, p_payment_intent, p_note, auth.uid())
  returning id into v_id;
  perform public.business_ai_move_credits(p_org_id, p_credits, case when p_source = 'staff' then 'grant' else 'purchase' end,
    'Créditos do Panfilo.ai: ' || p_pack_name, null, v_id);
  perform public.business_audit('panfilo.credits_added', p_org_id, 'business_credit_purchase', v_id,
    jsonb_build_object('credits', p_credits, 'amount_cents', p_amount_cents, 'currency', 'USD', 'source', p_source),
    case when p_source = 'card' then 'system' else 'staff' end);
  perform public.business_plan_notify(p_org_id, 'Créditos do Panfilo.ai adicionados',
    p_credits || ' créditos foram adicionados ao Panfilo.ai para negócio da sua organização.', 'business_credits_added:' || v_id::text);
  return v_id;
end;
$$;

create or replace function public.business_credit_request_transfer(p_org_id uuid, p_pack_code text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_pack public.business_ai_credit_packs := public.business_credit_purchasable(p_org_id, p_pack_code);
  v_request public.business_credit_requests;
  v_attempt integer := 0;
begin
  perform 1 from public.organizations o where o.id = p_org_id for update;
  if exists (select 1 from public.business_credit_requests r where r.organization_id = p_org_id and r.status = 'pending') then
    raise exception 'business: a credit request is already waiting; cancel it to choose another pack' using errcode = '22023';
  end if;
  loop
    v_attempt := v_attempt + 1;
    begin
      insert into public.business_credit_requests (organization_id, pack_code, pack_name, credits, amount_cents, reference, requested_by)
      values (p_org_id, v_pack.code, v_pack.name, v_pack.credits, v_pack.price_cents,
              'HC-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)), auth.uid())
      returning * into v_request;
      exit;
    exception when unique_violation then
      if v_attempt >= 3 then
        raise;
      end if;
    end;
  end loop;
  perform public.business_audit('panfilo.credits_requested', p_org_id, 'business_credit_request', v_request.id,
    jsonb_build_object('pack', v_pack.code, 'credits', v_pack.credits, 'amount_cents', v_pack.price_cents, 'currency', 'USD', 'reference', v_request.reference));
  return jsonb_build_object('id', v_request.id, 'reference', v_request.reference, 'pack_name', v_request.pack_name, 'credits', v_request.credits,
                            'amount_cents', v_request.amount_cents, 'currency', v_request.currency);
end;
$$;

create or replace function public.business_credit_cancel_request(p_org_id uuid, p_request_id uuid)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  perform public.business_require(p_org_id, 'billing.manage');
  update public.business_credit_requests set status = 'cancelled', reviewed_at = now()
   where id = p_request_id and organization_id = p_org_id and status = 'pending';
  if not found then
    raise exception 'business: not found' using errcode = 'P0002';
  end if;
  perform public.business_audit('panfilo.credits_request_cancelled', p_org_id, 'business_credit_request', p_request_id, '{}'::jsonb);
  return jsonb_build_object('ok', true);
end;
$$;

/** Card (called by the Worker with the member's own token): the attempt and its authoritative amount. */
create or replace function public.business_credit_begin_checkout(p_org_id uuid, p_pack_code text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_pack public.business_ai_credit_packs := public.business_credit_purchasable(p_org_id, p_pack_code);
  v_id uuid;
begin
  if not (public.business_flag('business.plans.cardPayments.enabled') or public.business_is_staff()) then
    raise exception 'business: card payments are not open yet; pay by bank transfer' using errcode = '42501';
  end if;
  update public.business_credit_checkouts set status = 'expired', updated_at = now()
   where organization_id = p_org_id and status = 'pending' and created_at < now() - interval '1 day';
  if (select count(*) from public.business_credit_checkouts c where c.organization_id = p_org_id and c.created_at > now() - interval '1 hour') >= 10 then
    raise exception 'business: too many payment attempts, try again later' using errcode = '54000';
  end if;
  insert into public.business_credit_checkouts (organization_id, pack_code, pack_name, credits, amount_cents, created_by)
  values (p_org_id, v_pack.code, v_pack.name, v_pack.credits, v_pack.price_cents, auth.uid())
  returning id into v_id;
  perform public.business_audit('panfilo.credits_checkout_started', p_org_id, 'business_credit_checkout', v_id,
    jsonb_build_object('pack', v_pack.code, 'amount_cents', v_pack.price_cents, 'currency', 'USD'));
  return jsonb_build_object('checkout_id', v_id, 'pack_name', v_pack.name, 'credits', v_pack.credits, 'amount_cents', v_pack.price_cents, 'currency', 'USD');
end;
$$;

create or replace function public.business_credit_attach_checkout(p_checkout_id uuid, p_session_id text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  if p_session_id is null or p_session_id !~ '^cs_[A-Za-z0-9_]{8,}$' then
    return jsonb_build_object('ok', false, 'reason', 'invalid_session');
  end if;
  update public.business_credit_checkouts set session_id = p_session_id, updated_at = now()
   where id = p_checkout_id and status = 'pending' and session_id is null;
  return jsonb_build_object('ok', found);
end;
$$;

create or replace function public.business_credit_complete_checkout(
  p_checkout_id uuid, p_session_id text, p_amount_cents integer, p_currency text, p_payment_intent text
)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_checkout public.business_credit_checkouts;
  v_intent text := case when p_payment_intent ~ '^pi_[A-Za-z0-9_]{8,}$' then p_payment_intent end;
begin
  select * into v_checkout from public.business_credit_checkouts c where c.id = p_checkout_id for update;
  if v_checkout.id is null then
    return jsonb_build_object('ok', false, 'reason', 'unknown_checkout');
  end if;
  if v_checkout.status = 'completed' then
    return jsonb_build_object('ok', true, 'already', true);
  end if;
  if v_checkout.session_id is not null and v_checkout.session_id is distinct from p_session_id then
    return jsonb_build_object('ok', false, 'reason', 'session_mismatch');
  end if;
  if p_amount_cents is distinct from v_checkout.amount_cents or lower(coalesce(p_currency, '')) <> lower(v_checkout.currency) then
    update public.business_credit_checkouts set status = 'mismatch', updated_at = now() where id = v_checkout.id;
    perform public.business_audit('panfilo.credits_checkout_mismatch', v_checkout.organization_id, 'business_credit_checkout', v_checkout.id,
      jsonb_build_object('expected_cents', v_checkout.amount_cents, 'paid_cents', p_amount_cents, 'currency', left(coalesce(p_currency, ''), 3)), 'system');
    return jsonb_build_object('ok', false, 'reason', 'amount_mismatch');
  end if;
  perform public.business_credit_record_purchase(v_checkout.organization_id, v_checkout.pack_code, v_checkout.pack_name, v_checkout.credits,
    v_checkout.amount_cents, 'card', null, v_checkout.id, v_intent, null);
  update public.business_credit_checkouts
     set status = 'completed', session_id = coalesce(session_id, p_session_id), payment_intent = v_intent, updated_at = now()
   where id = v_checkout.id;
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.business_credit_expire_checkout(p_session_id text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  update public.business_credit_checkouts set status = 'expired', updated_at = now()
   where session_id = p_session_id and status = 'pending';
  return jsonb_build_object('ok', true, 'updated', found);
end;
$$;

/**
 * A full refund or a dispute of a credit purchase takes back the credits it bought — as many as are
 * still in the wallet (what was already spent on answers cannot be unspent). A partial refund is
 * recorded only. 'unknown_payment' tells the webhook it is not a credit purchase.
 */
create or replace function public.business_credit_record_reversal(
  p_payment_intent text, p_total_reversed_cents integer, p_kind text, p_provider_ref text
)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_purchase public.business_credit_purchases;
  v_balance integer;
  v_taken integer;
begin
  if p_payment_intent is null or p_payment_intent !~ '^pi_[A-Za-z0-9_]{8,}$' then
    return jsonb_build_object('ok', false, 'reason', 'unknown_payment');
  end if;
  select * into v_purchase from public.business_credit_purchases p where p.stripe_payment_intent = p_payment_intent for update;
  if v_purchase.id is null then
    return jsonb_build_object('ok', false, 'reason', 'unknown_payment');
  end if;
  if v_purchase.status = 'reversed' then
    return jsonb_build_object('ok', true, 'already', true);
  end if;
  if p_kind = 'refund' and coalesce(p_total_reversed_cents, 0) < v_purchase.amount_cents then
    perform public.business_audit('panfilo.credits_partial_refund', v_purchase.organization_id, 'business_credit_purchase', v_purchase.id,
      jsonb_build_object('refunded_cents', p_total_reversed_cents, 'ref', left(coalesce(p_provider_ref, ''), 200)), 'system');
    return jsonb_build_object('ok', true, 'partial', true);
  end if;
  update public.business_credit_purchases
     set status = 'reversed', reversed_at = now(), reversal_kind = case when p_kind = 'dispute' then 'dispute' else 'refund' end
   where id = v_purchase.id;
  if v_purchase.organization_id is not null then
    select w.balance into v_balance from public.business_ai_wallets w where w.organization_id = v_purchase.organization_id for update;
    v_taken := least(coalesce(v_balance, 0), v_purchase.credits);
    if v_taken > 0 then
      perform public.business_ai_move_credits(v_purchase.organization_id, -v_taken, 'reversal', 'Pagamento de créditos devolvido ou contestado', null, v_purchase.id);
    end if;
    perform public.business_audit('panfilo.credits_reversed', v_purchase.organization_id, 'business_credit_purchase', v_purchase.id,
      jsonb_build_object('kind', p_kind, 'credits_taken', coalesce(v_taken, 0), 'ref', left(coalesce(p_provider_ref, ''), 200)), 'system');
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

-- ---------------------------------------------------------------------------
-- 8. HIMMIH staff: packs, the caps each plan uses, the credit transfer queue, grants
-- ---------------------------------------------------------------------------

create or replace function public.business_admin_panfilo()
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  perform public.business_require_staff(false);
  -- Transfer requests nobody answered in a month expire (no cron for this).
  update public.business_credit_requests set status = 'expired', reviewed_at = now()
   where status = 'pending' and created_at < now() - interval '30 days';
  return jsonb_build_object(
    'can_change', public.business_is_admin(),
    'enabled', public.business_flag('business.panfilo.enabled'),
    'packs', coalesce((select jsonb_agg(to_jsonb(p) - 'updated_by' - 'created_at' order by p.sort_order, p.credits)
                         from public.business_ai_credit_packs p), '[]'::jsonb),
    'caps', coalesce((select jsonb_agg(jsonb_build_object('code', a.code, 'name', a.name, 'session_window_hours', a.session_window_hours,
                                                          'session_limit', a.session_limit, 'weekly_limit', a.weekly_limit,
                                                          'weekly_advanced_limit', a.weekly_advanced_limit) order by a.sort_order)
                        from public.ai_plans a where a.is_active), '[]'::jsonb),
    'plans', coalesce((select jsonb_agg(jsonb_build_object('code', bp.code, 'name', bp.name, 'ai_plan_code', bp.ai_plan_code) order by bp.sort_order)
                         from public.business_plans bp), '[]'::jsonb),
    'requests', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', r.id, 'organization_id', r.organization_id, 'organization_name', o.name, 'pack_name', r.pack_name, 'credits', r.credits,
        'amount_cents', r.amount_cents, 'currency', r.currency, 'reference', r.reference, 'created_at', r.created_at,
        'requested_by', (select p.full_name from public.profiles p where p.id = r.requested_by)) order by r.created_at)
        from public.business_credit_requests r join public.organizations o on o.id = r.organization_id
       where r.status = 'pending'), '[]'::jsonb),
    'purchases', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id, 'organization_name', p.organization_name, 'pack_name', p.pack_name, 'credits', p.credits, 'amount_cents', p.amount_cents,
        'currency', p.currency, 'source', p.source, 'status', p.status, 'created_at', p.created_at) order by p.created_at desc)
        from (select * from public.business_credit_purchases p2 order by p2.created_at desc limit 50) p), '[]'::jsonb)
  );
end;
$$;

create or replace function public.business_admin_save_credit_pack(
  p_code text, p_name text, p_credits integer, p_price_cents integer, p_is_active boolean, p_sort_order integer
)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_old public.business_ai_credit_packs;
  v_new public.business_ai_credit_packs;
begin
  perform public.business_require_staff(true);
  if p_code is null or p_code !~ '^[a-z][a-z0-9_]{1,30}$' then
    raise exception 'business: the pack code must be 2 to 31 lower-case letters, digits or _' using errcode = '22023';
  end if;
  if char_length(btrim(coalesce(p_name, ''))) not between 2 and 40 then
    raise exception 'business: the pack name must be 2 to 40 characters' using errcode = '22023';
  end if;
  if p_credits is null or p_credits not between 100 and 10000000 then
    raise exception 'business: a pack holds 100 to 10000000 credits' using errcode = '22023';
  end if;
  if p_price_cents is null or p_price_cents not between 100 and 10000000 then
    raise exception 'business: the price must be 1 to 100000 US dollars' using errcode = '22023';
  end if;
  select * into v_old from public.business_ai_credit_packs p where p.code = p_code for update;
  insert into public.business_ai_credit_packs (code, name, credits, price_cents, is_active, sort_order, updated_by)
  values (p_code, btrim(p_name), p_credits, p_price_cents, coalesce(p_is_active, true), least(greatest(coalesce(p_sort_order, 100), 0), 1000), auth.uid())
  on conflict (code) do update set
    name = excluded.name, credits = excluded.credits, price_cents = excluded.price_cents, is_active = excluded.is_active,
    sort_order = excluded.sort_order, updated_by = excluded.updated_by, updated_at = now()
  returning * into v_new;
  perform public.business_audit(case when v_old.code is null then 'panfilo.pack_created' else 'panfilo.pack_updated' end, null, 'business_credit_pack', null,
    jsonb_build_object('code', p_code,
                       'from', case when v_old.code is null then null else to_jsonb(v_old) - 'updated_by' - 'created_at' - 'updated_at' end,
                       'to', to_jsonb(v_new) - 'updated_by' - 'created_at' - 'updated_at'), 'staff');
  return jsonb_build_object('ok', true);
end;
$$;

/** Which of the platform's Panfilo.ai plans gives a business plan its caps. */
create or replace function public.business_admin_set_plan_ai(p_plan_code text, p_ai_plan_code text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_old text;
begin
  perform public.business_require_staff(true);
  if not exists (select 1 from public.ai_plans a where a.code = p_ai_plan_code and a.is_active) then
    raise exception 'business: choose one of the Panfilo.ai plans' using errcode = '22023';
  end if;
  select bp.ai_plan_code into v_old from public.business_plans bp where bp.code = p_plan_code for update;
  if v_old is null then
    raise exception 'business: not found' using errcode = 'P0002';
  end if;
  update public.business_plans set ai_plan_code = p_ai_plan_code, updated_by = auth.uid(), updated_at = now() where code = p_plan_code;
  perform public.business_audit('panfilo.caps_changed', null, 'business_plan', null,
    jsonb_build_object('plan', p_plan_code, 'from', v_old, 'to', p_ai_plan_code), 'staff');
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.business_admin_review_credit_request(p_request_id uuid, p_approve boolean, p_note text default null)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_request public.business_credit_requests;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  perform public.business_require_staff(true);
  if v_note is not null and char_length(v_note) > 500 then
    raise exception 'business: the note must be 500 characters or fewer' using errcode = '22023';
  end if;
  select * into v_request from public.business_credit_requests r where r.id = p_request_id for update;
  if v_request.id is null or v_request.status <> 'pending' then
    raise exception 'business: not found' using errcode = 'P0002';
  end if;
  if not coalesce(p_approve, false) and v_note is null then
    raise exception 'business: say why the request is refused' using errcode = '22023';
  end if;
  update public.business_credit_requests
     set status = case when p_approve then 'approved' else 'rejected' end, reviewed_by = auth.uid(), reviewed_at = now(), review_note = v_note
   where id = v_request.id;
  if p_approve then
    perform public.business_credit_record_purchase(v_request.organization_id, v_request.pack_code, v_request.pack_name, v_request.credits,
      v_request.amount_cents, 'transfer', v_request.id, null, null, v_note);
  else
    perform public.business_audit('panfilo.credits_request_rejected', v_request.organization_id, 'business_credit_request', v_request.id,
      jsonb_build_object('note', v_note), 'staff');
    perform public.business_plan_notify(v_request.organization_id, 'Pedido de créditos recusado',
      'O pedido de créditos (referência ' || v_request.reference || ') foi recusado: ' || v_note, 'business_credits_rejected:' || v_request.id::text);
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

/** Credits given by HIMMIH (a partner, a compensation): recorded at no cost, with the reason. */
create or replace function public.business_admin_grant_credits(p_org_id uuid, p_credits integer, p_reason text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  perform public.business_require_staff(true);
  if p_credits is null or p_credits not between 1 and 10000000 then
    raise exception 'business: give 1 to 10000000 credits' using errcode = '22023';
  end if;
  if char_length(btrim(coalesce(p_reason, ''))) not between 3 and 500 then
    raise exception 'business: give a reason of 3 to 500 characters' using errcode = '22023';
  end if;
  if not exists (select 1 from public.organizations o where o.id = p_org_id and o.status <> 'closed') then
    raise exception 'business: not found' using errcode = 'P0002';
  end if;
  perform public.business_credit_record_purchase(p_org_id, null, 'Oferta da HIMMIH', p_credits, 0, 'staff', null, null, null, btrim(p_reason));
  return jsonb_build_object('ok', true);
end;
$$;

-- ---------------------------------------------------------------------------
-- 9. Grants
-- ---------------------------------------------------------------------------
revoke all on function public.business_ai_caps(uuid) from public, anon, authenticated;
revoke all on function public.business_ai_week(uuid) from public, anon, authenticated;
revoke all on function public.business_ai_move_credits(uuid, integer, text, text, uuid, uuid) from public, anon, authenticated;
revoke all on function public.business_ai_return_units(public.business_ai_turns, integer, text) from public, anon, authenticated;
revoke all on function public.business_ai_settle_expired(uuid) from public, anon, authenticated;
revoke all on function public.business_ai_usage_state(uuid) from public, anon, authenticated;
revoke all on function public.business_panfilo_require(uuid) from public, anon, authenticated;
revoke all on function public.business_credit_purchasable(uuid, text) from public, anon, authenticated;
revoke all on function public.business_credit_record_purchase(uuid, text, text, integer, integer, text, uuid, uuid, text, text) from public, anon, authenticated;

-- As the member, through the Worker (the turn route, the gateway, the card checkout).
revoke all on function public.business_ai_begin_turn(uuid, text, text, integer, integer) from public, anon;
revoke all on function public.business_ai_settle_turn(uuid, integer, integer, text, boolean, text) from public, anon;
revoke all on function public.business_ai_release_turn(uuid, text) from public, anon;
revoke all on function public.business_panfilo_status(uuid) from public, anon;
revoke all on function public.business_panfilo_context(uuid) from public, anon;
revoke all on function public.business_credit_request_transfer(uuid, text) from public, anon;
revoke all on function public.business_credit_cancel_request(uuid, uuid) from public, anon;
revoke all on function public.business_credit_begin_checkout(uuid, text) from public, anon;
grant execute on function public.business_ai_begin_turn(uuid, text, text, integer, integer) to authenticated;
grant execute on function public.business_ai_settle_turn(uuid, integer, integer, text, boolean, text) to authenticated;
grant execute on function public.business_ai_release_turn(uuid, text) to authenticated;
grant execute on function public.business_panfilo_status(uuid) to authenticated;
grant execute on function public.business_panfilo_context(uuid) to authenticated;
grant execute on function public.business_credit_request_transfer(uuid, text) to authenticated;
grant execute on function public.business_credit_cancel_request(uuid, uuid) to authenticated;
grant execute on function public.business_credit_begin_checkout(uuid, text) to authenticated;

-- Stripe, through the service role.
revoke all on function public.business_credit_attach_checkout(uuid, text) from public, anon, authenticated;
revoke all on function public.business_credit_complete_checkout(uuid, text, integer, text, text) from public, anon, authenticated;
revoke all on function public.business_credit_expire_checkout(text) from public, anon, authenticated;
revoke all on function public.business_credit_record_reversal(text, integer, text, text) from public, anon, authenticated;
grant execute on function public.business_credit_attach_checkout(uuid, text) to service_role;
grant execute on function public.business_credit_complete_checkout(uuid, text, integer, text, text) to service_role;
grant execute on function public.business_credit_expire_checkout(text) to service_role;
grant execute on function public.business_credit_record_reversal(text, integer, text, text) to service_role;

-- HIMMIH staff, through the Business gateway.
revoke all on function public.business_admin_panfilo() from public, anon;
revoke all on function public.business_admin_save_credit_pack(text, text, integer, integer, boolean, integer) from public, anon;
revoke all on function public.business_admin_set_plan_ai(text, text) from public, anon;
revoke all on function public.business_admin_review_credit_request(uuid, boolean, text) from public, anon;
revoke all on function public.business_admin_grant_credits(uuid, integer, text) from public, anon;
grant execute on function public.business_admin_panfilo() to authenticated;
grant execute on function public.business_admin_save_credit_pack(text, text, integer, integer, boolean, integer) to authenticated;
grant execute on function public.business_admin_set_plan_ai(text, text) to authenticated;
grant execute on function public.business_admin_review_credit_request(uuid, boolean, text) to authenticated;
grant execute on function public.business_admin_grant_credits(uuid, integer, text) to authenticated;

NOTIFY pgrst, 'reload schema';
