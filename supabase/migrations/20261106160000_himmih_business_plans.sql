-- HIMMIH Business — plans: Passaport (1 month), Trip (6 months) and VISA (12 months), in US dollars,
-- with one free month per verified organization.
--
-- What a plan (or the free month) opens, once the switch `business.plans.enabled` is on:
--   * inviting members, up to the plan's member places (members + pending invitations);
--   * publishing jobs (DRAFT/PAUSED -> OPEN), up to the plan's open jobs;
--   * Talents (search and profiles) and, in the next migration, Panfilo.ai for business.
-- With the switch OFF (the state this migration leaves production in) nothing changes for anyone:
-- every check below returns at once.
--
-- The free month: each organization gets it once — when HIMMIH verifies it while plans are on, or,
-- for organizations verified earlier, the moment the switch is first turned on. Its length and the
-- plan whose limits it carries are settings HIMMIH administrators change (business_plan_settings).
--
-- Paying: by bank transfer, the way the platform already sells plans and credits (a request with a
-- reference, the support conversation on immitrip.com, HIMMIH confirms the transfer and approves
-- it here), or by card through Stripe Checkout behind its own switch `business.plans.cardPayments.enabled`
-- (OFF). Card payments follow HIMMIH Ads deposits exactly: the database fixes the amount, the Worker
-- opens the Checkout, and only Stripe's signed webhook (service role, idempotent) records the payment.
-- HIMMIH administrators can also grant a plan (partners, compensation) and end one; every change is
-- in the organization's audit log. Nothing is sold in the native app: plans exist only on
-- business.immitrip.com.
--
-- When a plan ends nothing is deleted: members stay, applications stay readable. A daily task pauses
-- the organization's open jobs and warns its owners, administrators and billing managers 7 days and
-- 1 day before the end. Prices and limits are rows administrators edit; a payment keeps the plan,
-- price and length it was made for.
--
-- Not applied by this commit: rehearse inside BEGIN … ROLLBACK first (AGENTS.md).

-- ---------------------------------------------------------------------------
-- 1. Switches (both OFF) and the billing permission
-- ---------------------------------------------------------------------------
insert into public.business_settings (key, value, is_public, description) values
  ('business.plans.enabled', 'false', true,
   'Plans: inviting members, publishing jobs, Talents and Panfilo.ai need a plan or the free month.'),
  ('business.plans.cardPayments.enabled', 'false', true,
   'Plans can be paid by card (Stripe Checkout). Bank transfer is always offered.')
on conflict (key) do nothing;

-- billing.manage: choosing and paying for a plan. The people who read the bills pay them.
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
    else false
  end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Tables (fail-closed: RLS on, no client grants; everything goes through the functions below)
-- ---------------------------------------------------------------------------

-- The plans on sale. Same features in all three by default; they differ in length and price.
create table if not exists public.business_plans (
  code text primary key check (code ~ '^[a-z][a-z0-9_]{1,30}$'),
  name text not null check (char_length(btrim(name)) between 2 and 40),
  duration_months integer not null check (duration_months between 1 and 36),
  price_cents integer not null check (price_cents between 100 and 10000000),
  currency text not null default 'USD' check (currency = 'USD'),
  -- Members, owner included; a pending invitation holds a place until it is answered or expires.
  max_members integer not null check (max_members between 1 and 1000),
  max_open_jobs integer not null check (max_open_jobs between 0 and 1000),
  includes_talents boolean not null default true,
  includes_panfilo boolean not null default true,
  featured boolean not null default false,
  is_active boolean not null default true,
  sort_order integer not null default 100 check (sort_order between 0 and 1000),
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

insert into public.business_plans (code, name, duration_months, price_cents, max_members, max_open_jobs, featured, sort_order) values
  ('passaport', 'Passaport', 1, 2900, 10, 10, false, 10),
  ('trip', 'Trip', 6, 14900, 10, 10, true, 20),
  ('visa', 'VISA', 12, 24900, 10, 10, false, 30)
on conflict (code) do nothing;

-- One row: the free month and when plans were first switched on.
create table if not exists public.business_plan_settings (
  id boolean primary key default true check (id),
  trial_days integer not null default 30 check (trial_days between 0 and 90),
  -- The free month carries this plan's places and features.
  trial_plan_code text not null references public.business_plans(code),
  launched_at timestamptz,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

insert into public.business_plan_settings (id, trial_days, trial_plan_code) values (true, 30, 'passaport')
on conflict (id) do nothing;

-- Where each organization stands: its free month and how far its paid time reaches.
create table if not exists public.organization_plans (
  organization_id uuid primary key references public.organizations(id) on delete cascade,
  trial_started_at timestamptz,
  trial_ends_at timestamptz,
  trial_plan_code text references public.business_plans(code),
  -- The plan of the latest payment, and the end of all the time paid for.
  plan_code text references public.business_plans(code),
  paid_until timestamptz,
  active_until timestamptz generated always as (greatest(paid_until, trial_ends_at)) stored,
  updated_at timestamptz not null default now(),
  constraint organization_plans_trial_complete check (
    (trial_started_at is null and trial_ends_at is null and trial_plan_code is null)
    or (trial_started_at is not null and trial_ends_at is not null and trial_plan_code is not null)),
  constraint organization_plans_paid_complete check ((paid_until is null) = (plan_code is null))
);

create index if not exists organization_plans_active_until_idx on public.organization_plans (active_until);

-- Every payment and grant, with what it bought. Kept when an organization is deleted.
create table if not exists public.business_plan_payments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references public.organizations(id) on delete set null,
  organization_name text not null,
  plan_code text not null references public.business_plans(code),
  plan_name text not null,
  duration_months integer not null check (duration_months between 1 and 36),
  amount_cents integer not null check (amount_cents >= 0),
  currency text not null default 'USD' check (currency = 'USD'),
  source text not null check (source in ('card', 'transfer', 'staff')),
  period_start timestamptz not null,
  period_end timestamptz not null,
  status text not null default 'paid' check (status in ('paid', 'reversed')),
  request_id uuid,
  checkout_id uuid,
  stripe_payment_intent text check (stripe_payment_intent is null or stripe_payment_intent ~ '^pi_[A-Za-z0-9_]{8,}$'),
  note text check (note is null or char_length(note) <= 500),
  actor_id uuid references auth.users(id) on delete set null,
  reversed_at timestamptz,
  reversal_kind text check (reversal_kind is null or reversal_kind in ('refund', 'dispute')),
  created_at timestamptz not null default now(),
  constraint business_plan_payments_period check (period_end > period_start)
);

create index if not exists business_plan_payments_org_idx on public.business_plan_payments (organization_id, created_at desc);
create index if not exists business_plan_payments_recent_idx on public.business_plan_payments (created_at desc);
create unique index if not exists business_plan_payments_intent_idx on public.business_plan_payments (stripe_payment_intent) where stripe_payment_intent is not null;
create unique index if not exists business_plan_payments_checkout_idx on public.business_plan_payments (checkout_id) where checkout_id is not null;
create unique index if not exists business_plan_payments_request_idx on public.business_plan_payments (request_id) where request_id is not null;

-- Bank transfer: the request, with the price and reference the organization pays against.
create table if not exists public.business_plan_requests (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  plan_code text not null references public.business_plans(code),
  plan_name text not null,
  duration_months integer not null check (duration_months between 1 and 36),
  amount_cents integer not null check (amount_cents > 0),
  currency text not null default 'USD' check (currency = 'USD'),
  reference text not null unique check (reference ~ '^HB-[A-Z0-9]{8}$'),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'cancelled', 'expired')),
  requested_by uuid references auth.users(id) on delete set null,
  reviewed_by uuid references auth.users(id) on delete set null,
  review_note text check (review_note is null or char_length(review_note) <= 500),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz
);

create unique index if not exists business_plan_requests_one_pending on public.business_plan_requests (organization_id) where status = 'pending';
create index if not exists business_plan_requests_queue_idx on public.business_plan_requests (status, created_at);
create index if not exists business_plan_requests_org_idx on public.business_plan_requests (organization_id, created_at desc);

-- Card: the attempt, recorded before the browser leaves for Stripe (the Ads deposit pattern).
create table if not exists public.business_plan_checkouts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  plan_code text not null references public.business_plans(code),
  plan_name text not null,
  duration_months integer not null check (duration_months between 1 and 36),
  amount_cents integer not null check (amount_cents > 0),
  currency text not null default 'USD' check (currency = 'USD'),
  status text not null default 'pending' check (status in ('pending', 'completed', 'expired', 'mismatch')),
  session_id text unique check (session_id is null or session_id ~ '^cs_[A-Za-z0-9_]{8,}$'),
  payment_intent text check (payment_intent is null or payment_intent ~ '^pi_[A-Za-z0-9_]{8,}$'),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists business_plan_checkouts_org_idx on public.business_plan_checkouts (organization_id, created_at desc);
create index if not exists business_plan_checkouts_pending_idx on public.business_plan_checkouts (created_at) where status = 'pending';

alter table public.business_plans enable row level security;
alter table public.business_plan_settings enable row level security;
alter table public.organization_plans enable row level security;
alter table public.business_plan_payments enable row level security;
alter table public.business_plan_requests enable row level security;
alter table public.business_plan_checkouts enable row level security;

revoke all on public.business_plans, public.business_plan_settings, public.organization_plans,
              public.business_plan_payments, public.business_plan_requests, public.business_plan_checkouts
  from public, anon, authenticated;
grant select, insert, update on public.business_plans, public.business_plan_settings, public.organization_plans,
                                public.business_plan_payments, public.business_plan_requests, public.business_plan_checkouts
  to service_role;

comment on table public.business_plans is
  'HIMMIH Business plans on sale (USD). Edited by HIMMIH administrators through business_admin_save_plan; a payment keeps its own copy of the name, price and length.';
comment on table public.organization_plans is
  'One row per organization: its free month (once) and how far its paid time reaches. active_until is the later of the two.';
comment on table public.business_plan_payments is
  'Every plan payment (card, bank transfer) and HIMMIH grant, with the period it bought. A refunded or disputed card payment is marked reversed and its time removed.';

-- ---------------------------------------------------------------------------
-- 3. What an organization is entitled to
-- ---------------------------------------------------------------------------

create or replace function public.business_plans_on()
returns boolean language sql stable security definer
set search_path = pg_catalog, public
as $$
  select public.business_flag('business.plans.enabled');
$$;

/** The plan the organization may use right now — its paid plan, else its free month's — or null. */
create or replace function public.business_plan_current(p_org_id uuid)
returns public.business_plans language sql stable security definer
set search_path = pg_catalog, public
as $$
  select bp.*
    from public.organization_plans op
    join public.business_plans bp
      on bp.code = case when op.paid_until > now() then op.plan_code else op.trial_plan_code end
   where op.organization_id = p_org_id
     and op.active_until > now();
$$;

/**
 * Raises unless the organization may use `p_feature` ('members', 'jobs', 'talents', 'panfilo').
 * With plans switched off it returns null and checks nothing: today's behaviour, unchanged.
 */
create or replace function public.business_plan_require(p_org_id uuid, p_feature text)
returns public.business_plans language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare
  v_plan public.business_plans;
begin
  if not public.business_plans_on() then
    return null;
  end if;
  v_plan := public.business_plan_current(p_org_id);
  if v_plan.code is null then
    raise exception 'business: this needs an active HIMMIH Business plan' using errcode = '42501';
  end if;
  if (p_feature = 'talents' and not v_plan.includes_talents) or (p_feature = 'panfilo' and not v_plan.includes_panfilo) then
    raise exception 'business: your plan does not include this' using errcode = '42501';
  end if;
  return v_plan;
end;
$$;

/** Inviting one more person: a plan, and a free member place (members + pending invitations). */
create or replace function public.business_plan_require_seat(p_org_id uuid)
returns void language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_plan public.business_plans := public.business_plan_require(p_org_id, 'members');
begin
  if v_plan.code is null then
    return;
  end if;
  -- One invitation at a time per organization, so two cannot both take the last place.
  perform 1 from public.organization_plans op where op.organization_id = p_org_id for update;
  if (select count(*) from public.organization_members m where m.organization_id = p_org_id)
     + (select count(*) from public.organization_invitations i
         where i.organization_id = p_org_id and i.status = 'pending' and i.expires_at > now())
     >= v_plan.max_members then
    raise exception 'business: your plan has no free member places; remove a member or a pending invitation' using errcode = '54000';
  end if;
end;
$$;

/** BEFORE INSERT OR UPDATE OF status on talent_jobs: opening a job needs a plan and a free place. */
create or replace function public.business_plan_guard_job_open()
returns trigger language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_plan public.business_plans;
begin
  if new.status is distinct from 'OPEN' or (tg_op = 'UPDATE' and old.status = 'OPEN') then
    return new;
  end if;
  v_plan := public.business_plan_require(new.organization_id, 'jobs');
  if v_plan.code is null then
    return new;
  end if;
  perform 1 from public.organization_plans op where op.organization_id = new.organization_id for update;
  if (select count(*) from public.talent_jobs j
       where j.organization_id = new.organization_id and j.status = 'OPEN' and j.id <> new.id) >= v_plan.max_open_jobs then
    raise exception 'business: your plan has no free places for open jobs; pause or close one first' using errcode = '54000';
  end if;
  return new;
end;
$$;

drop trigger if exists talent_jobs_plan_guard on public.talent_jobs;
create trigger talent_jobs_plan_guard
  before insert or update of status on public.talent_jobs
  for each row execute function public.business_plan_guard_job_open();

/** Where the organization stands, as every screen reads it. Never raises. */
create or replace function public.business_plan_state_json(p_org_id uuid)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare
  v_op public.organization_plans;
  v_plan public.business_plans;
begin
  select * into v_op from public.organization_plans op where op.organization_id = p_org_id;
  v_plan := public.business_plan_current(p_org_id);
  return jsonb_build_object(
    'enabled', public.business_plans_on(),
    'card', public.business_flag('business.plans.cardPayments.enabled'),
    'status', case when v_op.paid_until > now() then 'active' when v_op.trial_ends_at > now() then 'trial' else 'none' end,
    'plan_code', v_plan.code,
    'plan_name', v_plan.name,
    'trial_started_at', v_op.trial_started_at,
    'trial_ends_at', v_op.trial_ends_at,
    'paid_until', v_op.paid_until,
    'active_until', case when v_op.active_until > now() then v_op.active_until end,
    'trial_used', v_op.trial_started_at is not null,
    'trial_days', (select s.trial_days from public.business_plan_settings s where s.id),
    'limits', case when v_plan.code is null then null else jsonb_build_object(
      'members', v_plan.max_members, 'open_jobs', v_plan.max_open_jobs,
      'talents', v_plan.includes_talents, 'panfilo', v_plan.includes_panfilo) end
  );
end;
$$;

/** A HIMMIH notification to the people who look after the plan: owners, administrators, billing. */
create or replace function public.business_plan_notify(p_org_id uuid, p_title text, p_body text, p_dedupe text)
returns void language sql security definer
set search_path = pg_catalog, public
as $$
  insert into public.notifications (user_id, type, title, content, status, link_path, dedupe_key)
  select m.user_id, 'business_plan', left(p_title, 200), left(p_body, 500), 'sent', '/business-sso',
         left(p_dedupe, 200) || ':' || m.user_id::text
    from public.organization_members m
   where m.organization_id = p_org_id and m.role in ('OWNER', 'ADMIN', 'BILLING_MANAGER')
  on conflict (dedupe_key) do nothing;
$$;

/** The free month, once per organization. Returns whether it started now. */
create or replace function public.business_plan_grant_trial(p_org_id uuid)
returns boolean language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_settings public.business_plan_settings;
  v_granted boolean;
begin
  select * into v_settings from public.business_plan_settings s where s.id;
  if coalesce(v_settings.trial_days, 0) <= 0 then
    return false;
  end if;
  insert into public.organization_plans (organization_id, trial_started_at, trial_ends_at, trial_plan_code)
  values (p_org_id, now(), now() + make_interval(days => v_settings.trial_days), v_settings.trial_plan_code)
  on conflict (organization_id) do update
     set trial_started_at = excluded.trial_started_at,
         trial_ends_at = excluded.trial_ends_at,
         trial_plan_code = excluded.trial_plan_code,
         updated_at = now()
   where public.organization_plans.trial_started_at is null;
  v_granted := found;
  if v_granted then
    perform public.business_audit('plan.trial_started', p_org_id, 'organization', p_org_id,
      jsonb_build_object('days', v_settings.trial_days, 'plan', v_settings.trial_plan_code), 'system');
    perform public.business_plan_notify(p_org_id, 'O seu mês grátis do HIMMIH Business começou',
      'Durante ' || v_settings.trial_days || ' dias pode convidar a equipa, publicar empregos, ver talentos e usar o Panfilo.ai para negócio.',
      'business_plan_trial:' || p_org_id::text);
  end if;
  return v_granted;
end;
$$;

/**
 * Adds paid time: the period starts when what the organization already has ends (its free month
 * included), so nothing bought is lost. Records the payment and returns it.
 */
create or replace function public.business_plan_extend(
  p_org_id uuid, p_plan_code text, p_plan_name text, p_months integer, p_amount_cents integer,
  p_source text, p_request_id uuid, p_checkout_id uuid, p_payment_intent text, p_note text
)
returns public.business_plan_payments language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_op public.organization_plans;
  v_start timestamptz;
  v_payment public.business_plan_payments;
begin
  insert into public.organization_plans (organization_id) values (p_org_id) on conflict (organization_id) do nothing;
  select * into v_op from public.organization_plans op where op.organization_id = p_org_id for update;
  v_start := greatest(now(), coalesce(v_op.paid_until, now()), coalesce(v_op.trial_ends_at, now()));
  insert into public.business_plan_payments (
    organization_id, organization_name, plan_code, plan_name, duration_months, amount_cents, source,
    period_start, period_end, request_id, checkout_id, stripe_payment_intent, note, actor_id)
  values (
    p_org_id, (select o.name from public.organizations o where o.id = p_org_id), p_plan_code, p_plan_name, p_months,
    p_amount_cents, p_source, v_start, v_start + make_interval(months => p_months), p_request_id, p_checkout_id,
    p_payment_intent, p_note, auth.uid())
  returning * into v_payment;
  update public.organization_plans
     set plan_code = p_plan_code, paid_until = v_payment.period_end, updated_at = now()
   where organization_id = p_org_id;
  perform public.business_audit('plan.paid', p_org_id, 'business_plan_payment', v_payment.id,
    jsonb_build_object('plan', p_plan_code, 'months', p_months, 'amount_cents', p_amount_cents, 'currency', 'USD',
                       'source', p_source, 'until', v_payment.period_end),
    -- A card payment is recorded by Stripe's webhook; a transfer or a grant by HIMMIH staff.
    case when p_source = 'card' then 'system' else 'staff' end);
  perform public.business_plan_notify(p_org_id, 'Plano ' || p_plan_name || ' ativo',
    'O plano ' || p_plan_name || ' do HIMMIH Business está ativo até ' || to_char(v_payment.period_end at time zone 'UTC', 'DD/MM/YYYY') || '.',
    'business_plan_paid:' || v_payment.id::text);
  return v_payment;
end;
$$;

/** Takes a reversed payment's time back out (a refund or a dispute of a card payment). */
create or replace function public.business_plan_remove_time(p_payment public.business_plan_payments)
returns void language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_latest public.business_plan_payments;
begin
  if p_payment.organization_id is null then
    return;
  end if;
  perform 1 from public.organization_plans op where op.organization_id = p_payment.organization_id for update;
  select * into v_latest from public.business_plan_payments p
   where p.organization_id = p_payment.organization_id and p.status = 'paid'
   order by p.period_end desc limit 1;
  if v_latest.id is null then
    update public.organization_plans set plan_code = null, paid_until = null, updated_at = now()
     where organization_id = p_payment.organization_id;
  else
    update public.organization_plans
       set plan_code = v_latest.plan_code,
           paid_until = paid_until - (p_payment.period_end - p_payment.period_start),
           updated_at = now()
     where organization_id = p_payment.organization_id;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. When the free month starts
-- ---------------------------------------------------------------------------

/** AFTER UPDATE OF verification_status on organizations: verified while plans are on → free month. */
create or replace function public.business_plan_on_verified()
returns trigger language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  if new.verification_status = 'VERIFIED' and old.verification_status is distinct from 'VERIFIED'
     and public.business_plans_on() then
    perform public.business_plan_grant_trial(new.id);
  end if;
  return null;
end;
$$;

drop trigger if exists organizations_plan_trial on public.organizations;
create trigger organizations_plan_trial
  after update of verification_status on public.organizations
  for each row execute function public.business_plan_on_verified();

/** AFTER UPDATE on business_settings: plans switched on → every verified organization without one gets its month. */
create or replace function public.business_plan_on_switch()
returns trigger language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_org uuid;
begin
  if new.key = 'business.plans.enabled' and new.value = 'true'::jsonb and old.value is distinct from 'true'::jsonb then
    update public.business_plan_settings set launched_at = coalesce(launched_at, now()) where id;
    for v_org in
      select o.id from public.organizations o
       where o.verification_status = 'VERIFIED' and o.status <> 'closed'
         and not exists (select 1 from public.organization_plans op
                          where op.organization_id = o.id and op.trial_started_at is not null)
    loop
      perform public.business_plan_grant_trial(v_org);
    end loop;
  end if;
  return null;
end;
$$;

drop trigger if exists business_settings_plan_launch on public.business_settings;
create trigger business_settings_plan_launch
  after update on public.business_settings
  for each row execute function public.business_plan_on_switch();

-- ---------------------------------------------------------------------------
-- 5. The checks, in the two functions that already guard members and Talents
--    (patched in place — read, insert, assert — so everything else they do stays as it is)
-- ---------------------------------------------------------------------------
do $patch_plans$
declare
  v_def text;
  v_anchor text;
  v_check text;
begin
  -- Inviting: before the account is looked up, so the answer still says nothing about who has an account.
  select pg_get_functiondef(p.oid) into strict v_def
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'business_invite_member'
     and pg_get_function_identity_arguments(p.oid) = 'p_org_id uuid, p_email text, p_role text';
  if position('business_plan_require_seat' in v_def) = 0 then
    v_anchor := '  if (select count(*) from public.organization_members m where m.organization_id = p_org_id) >= 500 then';
    if position(v_anchor in v_def) = 0 then
      raise exception 'business_invite_member does not check the member limit where expected, refusing a no-op patch';
    end if;
    execute replace(v_def, v_anchor, '  perform public.business_plan_require_seat(p_org_id);' || chr(10) || v_anchor);
  end if;

  -- Talents (search and profiles): one guard serves both.
  select pg_get_functiondef(p.oid) into strict v_def
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'business_talents_require'
     and pg_get_function_identity_arguments(p.oid) = 'p_org_id uuid';
  if position('business_plan_require' in v_def) = 0 then
    v_anchor := '  return v_role;';
    v_check := '  perform public.business_plan_require(p_org_id, ''talents'');';
    if position(v_anchor in v_def) = 0 then
      raise exception 'business_talents_require does not return where expected, refusing a no-op patch';
    end if;
    execute replace(v_def, v_anchor, v_check || chr(10) || v_anchor);
  end if;
end;
$patch_plans$;

-- ---------------------------------------------------------------------------
-- 6. The organization: its plan, a transfer request, a card checkout
-- ---------------------------------------------------------------------------

/** What every member sees (the banner, the gates): the state and the limits. */
create or replace function public.business_plan_status(p_org_id uuid)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
begin
  perform public.business_require(p_org_id, 'org.read');
  return public.business_plan_state_json(p_org_id);
end;
$$;

/** The plan page: state, places in use, the plans on sale, the pending request and the payments. */
create or replace function public.business_plan_overview(p_org_id uuid)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare
  v_role text := public.business_require(p_org_id, 'org.read');
  v_billing boolean := public.business_role_allows(v_role, 'billing.read');
begin
  return public.business_plan_state_json(p_org_id) || jsonb_build_object(
    'can_buy', public.business_role_allows(v_role, 'billing.manage'),
    'usage', jsonb_build_object(
      'members', (select count(*) from public.organization_members m where m.organization_id = p_org_id),
      'pending_invitations', (select count(*) from public.organization_invitations i
                               where i.organization_id = p_org_id and i.status = 'pending' and i.expires_at > now()),
      'open_jobs', (select count(*) from public.talent_jobs j where j.organization_id = p_org_id and j.status = 'OPEN')),
    'plans', coalesce((
      select jsonb_agg(jsonb_build_object(
        'code', bp.code, 'name', bp.name, 'duration_months', bp.duration_months, 'price_cents', bp.price_cents,
        'currency', bp.currency, 'max_members', bp.max_members, 'max_open_jobs', bp.max_open_jobs,
        'includes_talents', bp.includes_talents, 'includes_panfilo', bp.includes_panfilo, 'featured', bp.featured
      ) order by bp.sort_order, bp.duration_months)
      from public.business_plans bp where bp.is_active), '[]'::jsonb),
    'pending_request', case when v_billing then (
      select jsonb_build_object('id', r.id, 'plan_name', r.plan_name, 'duration_months', r.duration_months,
                                'amount_cents', r.amount_cents, 'currency', r.currency, 'reference', r.reference,
                                'created_at', r.created_at)
        from public.business_plan_requests r where r.organization_id = p_org_id and r.status = 'pending') end,
    'last_request', case when v_billing then (
      select jsonb_build_object('status', r.status, 'plan_name', r.plan_name, 'review_note', r.review_note, 'reviewed_at', r.reviewed_at)
        from public.business_plan_requests r
       where r.organization_id = p_org_id and r.status = 'rejected' and r.reviewed_at > now() - interval '30 days'
       order by r.reviewed_at desc limit 1) end,
    'payments', case when v_billing then coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id, 'plan_name', p.plan_name, 'duration_months', p.duration_months, 'amount_cents', p.amount_cents,
        'currency', p.currency, 'source', p.source, 'period_start', p.period_start, 'period_end', p.period_end,
        'status', p.status, 'created_at', p.created_at) order by p.created_at desc)
      from (select * from public.business_plan_payments p2
             where p2.organization_id = p_org_id order by p2.created_at desc limit 24) p), '[]'::jsonb)
      else '[]'::jsonb end
  );
end;
$$;

/** Checks shared by both ways to pay; returns the plan. */
create or replace function public.business_plan_purchasable(p_org_id uuid, p_plan_code text)
returns public.business_plans language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare
  v_plan public.business_plans;
begin
  perform public.business_require(p_org_id, 'billing.manage');
  if not (public.business_plans_on() or public.business_is_staff()) then
    raise exception 'business: plans are not open yet' using errcode = '42501';
  end if;
  if (select o.verification_status from public.organizations o where o.id = p_org_id) <> 'VERIFIED' then
    raise exception 'business: verify your organization before choosing a plan' using errcode = '42501';
  end if;
  select * into v_plan from public.business_plans bp where bp.code = p_plan_code and bp.is_active;
  if v_plan.code is null then
    raise exception 'business: this plan is not available' using errcode = 'P0002';
  end if;
  return v_plan;
end;
$$;

/**
 * Bank transfer, as the platform already sells plans and credits: the request fixes the price and
 * gives a reference; the organization pays and sends the proof in the support conversation on
 * immitrip.com; HIMMIH confirms the transfer and approves it (business_admin_review_plan_request).
 */
create or replace function public.business_plan_request_transfer(p_org_id uuid, p_plan_code text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_plan public.business_plans := public.business_plan_purchasable(p_org_id, p_plan_code);
  v_request public.business_plan_requests;
  v_attempt integer := 0;
begin
  perform 1 from public.organizations o where o.id = p_org_id for update;
  if exists (select 1 from public.business_plan_requests r where r.organization_id = p_org_id and r.status = 'pending') then
    raise exception 'business: a payment request is already waiting; cancel it to choose another plan' using errcode = '22023';
  end if;
  loop
    v_attempt := v_attempt + 1;
    begin
      insert into public.business_plan_requests (organization_id, plan_code, plan_name, duration_months, amount_cents, reference, requested_by)
      values (p_org_id, v_plan.code, v_plan.name, v_plan.duration_months, v_plan.price_cents,
              'HB-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)), auth.uid())
      returning * into v_request;
      exit;
    exception when unique_violation then
      if v_attempt >= 3 then
        raise;
      end if;
    end;
  end loop;
  perform public.business_audit('plan.transfer_requested', p_org_id, 'business_plan_request', v_request.id,
    jsonb_build_object('plan', v_plan.code, 'amount_cents', v_plan.price_cents, 'currency', 'USD', 'reference', v_request.reference));
  return jsonb_build_object('id', v_request.id, 'reference', v_request.reference, 'plan_name', v_request.plan_name,
                            'duration_months', v_request.duration_months, 'amount_cents', v_request.amount_cents,
                            'currency', v_request.currency);
end;
$$;

create or replace function public.business_plan_cancel_request(p_org_id uuid, p_request_id uuid)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  perform public.business_require(p_org_id, 'billing.manage');
  update public.business_plan_requests
     set status = 'cancelled', reviewed_at = now()
   where id = p_request_id and organization_id = p_org_id and status = 'pending';
  if not found then
    raise exception 'business: not found' using errcode = 'P0002';
  end if;
  perform public.business_audit('plan.transfer_cancelled', p_org_id, 'business_plan_request', p_request_id, '{}'::jsonb);
  return jsonb_build_object('ok', true);
end;
$$;

/**
 * Card (called by the Worker with the member's own token, never from the browser gateway): the
 * attempt and its authoritative amount. The Worker opens Stripe Checkout for exactly this.
 */
create or replace function public.business_plan_begin_checkout(p_org_id uuid, p_plan_code text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_plan public.business_plans := public.business_plan_purchasable(p_org_id, p_plan_code);
  v_id uuid;
begin
  if not (public.business_flag('business.plans.cardPayments.enabled') or public.business_is_staff()) then
    raise exception 'business: card payments are not open yet; pay by bank transfer' using errcode = '42501';
  end if;
  if (select count(*) from public.business_plan_checkouts c
       where c.organization_id = p_org_id and c.created_at > now() - interval '1 hour') >= 10 then
    raise exception 'business: too many payment attempts, try again later' using errcode = '54000';
  end if;
  insert into public.business_plan_checkouts (organization_id, plan_code, plan_name, duration_months, amount_cents, created_by)
  values (p_org_id, v_plan.code, v_plan.name, v_plan.duration_months, v_plan.price_cents, auth.uid())
  returning id into v_id;
  perform public.business_audit('plan.checkout_started', p_org_id, 'business_plan_checkout', v_id,
    jsonb_build_object('plan', v_plan.code, 'amount_cents', v_plan.price_cents, 'currency', 'USD'));
  return jsonb_build_object('checkout_id', v_id, 'plan_name', v_plan.name, 'duration_months', v_plan.duration_months,
                            'amount_cents', v_plan.price_cents, 'currency', 'USD');
end;
$$;

-- ---------------------------------------------------------------------------
-- 7. Stripe (service role only: the Worker after Checkout, and the signed webhook)
-- ---------------------------------------------------------------------------

create or replace function public.business_plan_attach_checkout(p_checkout_id uuid, p_session_id text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  if p_session_id is null or p_session_id !~ '^cs_[A-Za-z0-9_]{8,}$' then
    return jsonb_build_object('ok', false, 'reason', 'invalid_session');
  end if;
  update public.business_plan_checkouts
     set session_id = p_session_id, updated_at = now()
   where id = p_checkout_id and status = 'pending' and session_id is null;
  return jsonb_build_object('ok', found);
end;
$$;

/** checkout.session.completed (paid): the amount must be the one the database fixed. Idempotent. */
create or replace function public.business_plan_complete_checkout(
  p_checkout_id uuid, p_session_id text, p_amount_cents integer, p_currency text, p_payment_intent text
)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_checkout public.business_plan_checkouts;
  v_intent text := case when p_payment_intent ~ '^pi_[A-Za-z0-9_]{8,}$' then p_payment_intent end;
begin
  select * into v_checkout from public.business_plan_checkouts c where c.id = p_checkout_id for update;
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
    update public.business_plan_checkouts set status = 'mismatch', updated_at = now() where id = v_checkout.id;
    perform public.business_audit('plan.checkout_mismatch', v_checkout.organization_id, 'business_plan_checkout', v_checkout.id,
      jsonb_build_object('expected_cents', v_checkout.amount_cents, 'paid_cents', p_amount_cents, 'currency', left(coalesce(p_currency, ''), 3)), 'system');
    return jsonb_build_object('ok', false, 'reason', 'amount_mismatch');
  end if;
  perform public.business_plan_extend(v_checkout.organization_id, v_checkout.plan_code, v_checkout.plan_name,
    v_checkout.duration_months, v_checkout.amount_cents, 'card', null, v_checkout.id, v_intent, null);
  update public.business_plan_checkouts
     set status = 'completed', session_id = coalesce(session_id, p_session_id), payment_intent = v_intent, updated_at = now()
   where id = v_checkout.id;
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.business_plan_expire_checkout(p_session_id text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  update public.business_plan_checkouts set status = 'expired', updated_at = now()
   where session_id = p_session_id and status = 'pending';
  return jsonb_build_object('ok', true, 'updated', found);
end;
$$;

/**
 * charge.refunded / charge.dispute.created: a full refund or a dispute of a plan payment takes its
 * time back; a partial refund is only recorded. 'unknown_payment' tells the webhook it is not ours.
 */
create or replace function public.business_plan_record_reversal(
  p_payment_intent text, p_total_reversed_cents integer, p_kind text, p_provider_ref text
)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_payment public.business_plan_payments;
begin
  if p_payment_intent is null or p_payment_intent !~ '^pi_[A-Za-z0-9_]{8,}$' then
    return jsonb_build_object('ok', false, 'reason', 'unknown_payment');
  end if;
  select * into v_payment from public.business_plan_payments p where p.stripe_payment_intent = p_payment_intent for update;
  if v_payment.id is null then
    return jsonb_build_object('ok', false, 'reason', 'unknown_payment');
  end if;
  if v_payment.status = 'reversed' then
    return jsonb_build_object('ok', true, 'already', true);
  end if;
  if p_kind = 'refund' and coalesce(p_total_reversed_cents, 0) < v_payment.amount_cents then
    perform public.business_audit('plan.partial_refund', v_payment.organization_id, 'business_plan_payment', v_payment.id,
      jsonb_build_object('refunded_cents', p_total_reversed_cents, 'ref', left(coalesce(p_provider_ref, ''), 200)), 'system');
    return jsonb_build_object('ok', true, 'partial', true);
  end if;
  update public.business_plan_payments
     set status = 'reversed', reversed_at = now(), reversal_kind = case when p_kind = 'dispute' then 'dispute' else 'refund' end
   where id = v_payment.id
  returning * into v_payment;
  perform public.business_plan_remove_time(v_payment);
  perform public.business_audit('plan.payment_reversed', v_payment.organization_id, 'business_plan_payment', v_payment.id,
    jsonb_build_object('kind', v_payment.reversal_kind, 'ref', left(coalesce(p_provider_ref, ''), 200)), 'system');
  return jsonb_build_object('ok', true);
end;
$$;

-- ---------------------------------------------------------------------------
-- 8. HIMMIH staff: the plans, the free month, the transfer queue, grants
--    (reviewers read; only Business administrators change anything)
-- ---------------------------------------------------------------------------

create or replace function public.business_admin_plans()
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
begin
  perform public.business_require_staff(false);
  return jsonb_build_object(
    'can_change', public.business_is_admin(),
    'settings', (select jsonb_build_object('trial_days', s.trial_days, 'trial_plan_code', s.trial_plan_code,
                                           'launched_at', s.launched_at, 'enabled', public.business_plans_on(),
                                           'card', public.business_flag('business.plans.cardPayments.enabled'))
                   from public.business_plan_settings s where s.id),
    'plans', coalesce((select jsonb_agg(to_jsonb(bp) - 'updated_by' - 'created_at' order by bp.sort_order, bp.duration_months)
                         from public.business_plans bp), '[]'::jsonb),
    'requests', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', r.id, 'organization_id', r.organization_id, 'organization_name', o.name, 'country_code', o.country_code,
        'plan_name', r.plan_name, 'duration_months', r.duration_months, 'amount_cents', r.amount_cents,
        'currency', r.currency, 'reference', r.reference, 'created_at', r.created_at,
        'requested_by', (select p.full_name from public.profiles p where p.id = r.requested_by)
      ) order by r.created_at)
      from public.business_plan_requests r join public.organizations o on o.id = r.organization_id
     where r.status = 'pending'), '[]'::jsonb),
    'payments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id, 'organization_id', p.organization_id, 'organization_name', p.organization_name,
        'plan_name', p.plan_name, 'duration_months', p.duration_months, 'amount_cents', p.amount_cents,
        'currency', p.currency, 'source', p.source, 'status', p.status, 'period_end', p.period_end,
        'created_at', p.created_at) order by p.created_at desc)
      from (select * from public.business_plan_payments p2 order by p2.created_at desc limit 50) p), '[]'::jsonb),
    'organizations', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', o.id, 'name', o.name, 'country_code', o.country_code,
        'status', case when op.paid_until > now() then 'active' when op.trial_ends_at > now() then 'trial' else 'none' end,
        'active_until', op.active_until, 'plan_code', coalesce(op.plan_code, op.trial_plan_code)
      ) order by op.active_until desc nulls last)
      from (select * from public.organization_plans op2 order by op2.active_until desc nulls last limit 100) op
      join public.organizations o on o.id = op.organization_id), '[]'::jsonb)
  );
end;
$$;

/** Creates or changes a plan. A change applies to the time organizations already have; payments keep their price. */
create or replace function public.business_admin_save_plan(
  p_code text, p_name text, p_duration_months integer, p_price_cents integer, p_max_members integer,
  p_max_open_jobs integer, p_includes_talents boolean, p_includes_panfilo boolean, p_featured boolean,
  p_is_active boolean, p_sort_order integer
)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_old public.business_plans;
  v_new public.business_plans;
begin
  perform public.business_require_staff(true);
  if p_code is null or p_code !~ '^[a-z][a-z0-9_]{1,30}$' then
    raise exception 'business: the plan code must be 2 to 31 lower-case letters, digits or _' using errcode = '22023';
  end if;
  if char_length(btrim(coalesce(p_name, ''))) not between 2 and 40 then
    raise exception 'business: the plan name must be 2 to 40 characters' using errcode = '22023';
  end if;
  if p_duration_months is null or p_duration_months not between 1 and 36 then
    raise exception 'business: the length must be 1 to 36 months' using errcode = '22023';
  end if;
  if p_price_cents is null or p_price_cents not between 100 and 10000000 then
    raise exception 'business: the price must be 1 to 100000 US dollars' using errcode = '22023';
  end if;
  if p_max_members is null or p_max_members not between 1 and 1000 or p_max_open_jobs is null or p_max_open_jobs not between 0 and 1000 then
    raise exception 'business: the places must be 1 to 1000 members and 0 to 1000 open jobs' using errcode = '22023';
  end if;
  select * into v_old from public.business_plans bp where bp.code = p_code for update;
  if v_old.code is not null and not coalesce(p_is_active, true)
     and (select s.trial_plan_code from public.business_plan_settings s where s.id) = p_code then
    raise exception 'business: choose another plan for the free month before hiding this one' using errcode = '22023';
  end if;
  insert into public.business_plans (code, name, duration_months, price_cents, max_members, max_open_jobs,
                                     includes_talents, includes_panfilo, featured, is_active, sort_order, updated_by)
  values (p_code, btrim(p_name), p_duration_months, p_price_cents, p_max_members, p_max_open_jobs,
          coalesce(p_includes_talents, true), coalesce(p_includes_panfilo, true), coalesce(p_featured, false),
          coalesce(p_is_active, true), least(greatest(coalesce(p_sort_order, 100), 0), 1000), auth.uid())
  on conflict (code) do update set
    name = excluded.name, duration_months = excluded.duration_months, price_cents = excluded.price_cents,
    max_members = excluded.max_members, max_open_jobs = excluded.max_open_jobs,
    includes_talents = excluded.includes_talents, includes_panfilo = excluded.includes_panfilo,
    featured = excluded.featured, is_active = excluded.is_active, sort_order = excluded.sort_order,
    updated_by = excluded.updated_by, updated_at = now()
  returning * into v_new;
  perform public.business_audit(case when v_old.code is null then 'plan.created' else 'plan.updated' end, null, 'business_plan', null,
    jsonb_build_object('code', p_code,
                       'from', case when v_old.code is null then null else to_jsonb(v_old) - 'updated_by' - 'created_at' - 'updated_at' end,
                       'to', to_jsonb(v_new) - 'updated_by' - 'created_at' - 'updated_at'), 'staff');
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.business_admin_set_plan_settings(p_trial_days integer, p_trial_plan_code text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_old public.business_plan_settings;
begin
  perform public.business_require_staff(true);
  if p_trial_days is null or p_trial_days not between 0 and 90 then
    raise exception 'business: the free period must be 0 to 90 days' using errcode = '22023';
  end if;
  if not exists (select 1 from public.business_plans bp where bp.code = p_trial_plan_code and bp.is_active) then
    raise exception 'business: this plan is not available' using errcode = 'P0002';
  end if;
  select * into v_old from public.business_plan_settings s where s.id for update;
  update public.business_plan_settings
     set trial_days = p_trial_days, trial_plan_code = p_trial_plan_code, updated_by = auth.uid(), updated_at = now()
   where id;
  perform public.business_audit('plan.settings_updated', null, 'business_plan', null,
    jsonb_build_object('from', jsonb_build_object('trial_days', v_old.trial_days, 'trial_plan_code', v_old.trial_plan_code),
                       'to', jsonb_build_object('trial_days', p_trial_days, 'trial_plan_code', p_trial_plan_code)), 'staff');
  return jsonb_build_object('ok', true);
end;
$$;

/** The transfer arrived (approve: the time is added from the request's own plan and price) or it did not (reject). */
create or replace function public.business_admin_review_plan_request(p_request_id uuid, p_approve boolean, p_note text default null)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_request public.business_plan_requests;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  perform public.business_require_staff(true);
  if v_note is not null and char_length(v_note) > 500 then
    raise exception 'business: the note must be 500 characters or fewer' using errcode = '22023';
  end if;
  select * into v_request from public.business_plan_requests r where r.id = p_request_id for update;
  if v_request.id is null or v_request.status <> 'pending' then
    raise exception 'business: not found' using errcode = 'P0002';
  end if;
  if not coalesce(p_approve, false) and v_note is null then
    raise exception 'business: say why the request is refused' using errcode = '22023';
  end if;
  update public.business_plan_requests
     set status = case when p_approve then 'approved' else 'rejected' end,
         reviewed_by = auth.uid(), reviewed_at = now(), review_note = v_note
   where id = v_request.id;
  if p_approve then
    perform public.business_plan_extend(v_request.organization_id, v_request.plan_code, v_request.plan_name,
      v_request.duration_months, v_request.amount_cents, 'transfer', v_request.id, null, null, v_note);
  else
    perform public.business_audit('plan.transfer_rejected', v_request.organization_id, 'business_plan_request', v_request.id,
      jsonb_build_object('note', v_note), 'staff');
    perform public.business_plan_notify(v_request.organization_id, 'Pedido de pagamento do plano recusado',
      'O pedido do plano ' || v_request.plan_name || ' (referência ' || v_request.reference || ') foi recusado: ' || v_note,
      'business_plan_rejected:' || v_request.id::text);
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

/** A plan given by HIMMIH (a partner, a compensation): recorded at no cost, with the reason. */
create or replace function public.business_admin_grant_plan(p_org_id uuid, p_plan_code text, p_months integer, p_reason text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_plan public.business_plans;
begin
  perform public.business_require_staff(true);
  if p_months is null or p_months not between 1 and 36 then
    raise exception 'business: the length must be 1 to 36 months' using errcode = '22023';
  end if;
  if char_length(btrim(coalesce(p_reason, ''))) not between 3 and 500 then
    raise exception 'business: give a reason of 3 to 500 characters' using errcode = '22023';
  end if;
  select * into v_plan from public.business_plans bp where bp.code = p_plan_code;
  if v_plan.code is null then
    raise exception 'business: this plan is not available' using errcode = 'P0002';
  end if;
  if not exists (select 1 from public.organizations o where o.id = p_org_id and o.status <> 'closed') then
    raise exception 'business: not found' using errcode = 'P0002';
  end if;
  perform public.business_plan_extend(p_org_id, v_plan.code, v_plan.name, p_months, 0, 'staff', null, null, null, btrim(p_reason));
  return jsonb_build_object('ok', true);
end;
$$;

/** Ends the free month and the paid time now (fraud, a refund handled outside Stripe). Recorded with the reason. */
create or replace function public.business_admin_end_plan(p_org_id uuid, p_reason text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_op public.organization_plans;
begin
  perform public.business_require_staff(true);
  if char_length(btrim(coalesce(p_reason, ''))) not between 3 and 500 then
    raise exception 'business: give a reason of 3 to 500 characters' using errcode = '22023';
  end if;
  select * into v_op from public.organization_plans op where op.organization_id = p_org_id for update;
  if v_op.organization_id is null or not (v_op.active_until > now()) then
    raise exception 'business: this organization has no plan running' using errcode = '22023';
  end if;
  update public.organization_plans
     set trial_ends_at = case when trial_ends_at > now() then now() else trial_ends_at end,
         paid_until = case when paid_until > now() then now() else paid_until end,
         updated_at = now()
   where organization_id = p_org_id;
  perform public.business_audit('plan.ended_by_staff', p_org_id, 'organization', p_org_id,
    jsonb_build_object('reason', btrim(p_reason), 'was_until', v_op.active_until), 'staff');
  return jsonb_build_object('ok', true);
end;
$$;

/** Finding an organization to grant a plan to: by name, at most 20. */
create or replace function public.business_admin_find_organizations(p_query text)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare
  v_query text := btrim(coalesce(p_query, ''));
begin
  perform public.business_require_staff(false);
  if char_length(v_query) < 2 or char_length(v_query) > 80 then
    return '[]'::jsonb;
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', o.id, 'name', o.name, 'country_code', o.country_code, 'verification_status', o.verification_status,
      'status', o.status, 'plan', public.business_plan_state_json(o.id) -> 'status',
      'active_until', case when op.active_until > now() then op.active_until end) order by o.name)
    from (select * from public.organizations o2
           where o2.status <> 'closed'
             and o2.name ilike '%' || replace(replace(replace(v_query, '\', '\\'), '%', '\%'), '_', '\_') || '%'
           order by o2.name limit 20) o
    left join public.organization_plans op on op.organization_id = o.id), '[]'::jsonb);
end;
$$;

-- ---------------------------------------------------------------------------
-- 9. The daily task: pause the open jobs of organizations without a plan, warn before the end
-- ---------------------------------------------------------------------------
create or replace function public.business_plans_daily()
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  r record;
  v_paused integer := 0;
  v_reminded integer := 0;
begin
  -- Attempts nobody finished.
  update public.business_plan_checkouts set status = 'expired', updated_at = now()
   where status = 'pending' and created_at < now() - interval '1 day';
  update public.business_plan_requests set status = 'expired', reviewed_at = now()
   where status = 'pending' and created_at < now() - interval '30 days';

  if not public.business_plans_on() then
    return jsonb_build_object('plans', false);
  end if;

  -- Open jobs of organizations with no plan running: paused, never closed or deleted.
  for r in
    select j.organization_id, o.name, count(*) as jobs
      from public.talent_jobs j
      join public.organizations o on o.id = j.organization_id
      left join public.organization_plans op on op.organization_id = j.organization_id
     where j.status = 'OPEN' and (op.active_until is null or op.active_until <= now())
     group by j.organization_id, o.name
  loop
    update public.talent_jobs set status = 'PAUSED', updated_at = now()
     where organization_id = r.organization_id and status = 'OPEN';
    perform public.business_audit('plan.jobs_paused', r.organization_id, 'organization', r.organization_id,
      jsonb_build_object('jobs', r.jobs), 'system');
    perform public.business_plan_notify(r.organization_id, 'Empregos pausados: o plano terminou',
      left(r.name, 80) || ': ' || r.jobs || ' emprego(s) foram pausados porque o plano do HIMMIH Business terminou. Escolha um plano para os voltar a abrir; as candidaturas continuam guardadas.',
      'business_plan_paused:' || r.organization_id::text || ':' || to_char(now() at time zone 'UTC', 'YYYYMMDD'));
    v_paused := v_paused + r.jobs;
  end loop;

  -- 7 days and 1 day before the end of the plan or of the free month.
  for r in
    select op.organization_id, o.name, op.active_until,
           (op.paid_until is null or op.paid_until <= now()) as on_trial,
           case when op.active_until <= now() + interval '1 day' then 1 else 7 end as days
      from public.organization_plans op
      join public.organizations o on o.id = op.organization_id and o.status = 'active'
     where op.active_until > now()
       and (op.active_until <= now() + interval '1 day'
            or (op.active_until > now() + interval '6 days' and op.active_until <= now() + interval '7 days'))
  loop
    perform public.business_plan_notify(r.organization_id,
      case when r.on_trial then 'O mês grátis do HIMMIH Business está a terminar' else 'O plano do HIMMIH Business está a terminar' end,
      left(r.name, 80) || ': ' || case when r.days = 1 then 'termina amanhã' else 'termina dentro de 7 dias' end
        || ' (' || to_char(r.active_until at time zone 'UTC', 'DD/MM/YYYY') || '). Escolha um plano para continuar a convidar a equipa, publicar empregos, ver talentos e usar o Panfilo.ai.',
      'business_plan_ending:' || r.organization_id::text || ':' || to_char(r.active_until at time zone 'UTC', 'YYYYMMDD') || ':' || r.days);
    v_reminded := v_reminded + 1;
  end loop;

  return jsonb_build_object('plans', true, 'paused', v_paused, 'reminded', v_reminded);
end;
$$;

comment on function public.business_plans_daily() is
  'Daily at 08:13 UTC (cron job business-plans-daily): expires unfinished checkouts and month-old transfer requests; with plans on, pauses the open jobs of organizations with no plan running and warns their owners, administrators and billing managers 7 days and 1 day before a plan or free month ends.';

-- Once a day, on a minute no other job uses (20261005313000: minutes ending in 1, 3, 6 or 8; 08:13 is free).
do $cron$
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then
    raise notice 'pg_cron is not installed; business-plans-daily not scheduled';
    return;
  end if;
  if exists (select 1 from cron.job where jobname = 'business-plans-daily') then
    perform cron.unschedule('business-plans-daily');
  end if;
  perform cron.schedule('business-plans-daily', '13 8 * * *', 'select public.business_plans_daily();');
end;
$cron$;

-- The rule, checked against what is scheduled now: no other active job may fire at 08:13.
do $cron_check$
declare
  v_other text;
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then
    return;
  end if;
  with jobs as (
    select jobname, split_part(btrim(schedule), ' ', 1) as m, split_part(btrim(schedule), ' ', 2) as h
      from cron.job
     where active and jobname <> 'business-plans-daily'
  )
  select string_agg(j.jobname, ', ' order by j.jobname) into v_other
    from jobs j
   where (j.h = '*' or (j.h ~ '^\d+$' and j.h::integer = 8) or (j.h ~ '^\*/\d+$' and 8 % split_part(j.h, '/', 2)::integer = 0))
     and (j.m = '*'
       or (j.m ~ '^\d+$' and j.m::integer = 13)
       or (j.m ~ '^\*/\d+$' and 13 % split_part(j.m, '/', 2)::integer = 0)
       or (j.m ~ '^\d+-\d+/\d+$'
           and 13 between split_part(split_part(j.m, '/', 1), '-', 1)::integer and split_part(split_part(j.m, '/', 1), '-', 2)::integer
           and (13 - split_part(split_part(j.m, '/', 1), '-', 1)::integer) % split_part(j.m, '/', 2)::integer = 0));
  if v_other is not null then
    raise exception 'business-plans-daily would share 08:13 with: %', v_other;
  end if;
end;
$cron_check$;

-- ---------------------------------------------------------------------------
-- 10. Grants: members and staff through the Business gateway; Stripe through the service role;
--     everything else internal.
-- ---------------------------------------------------------------------------
revoke all on function public.business_plans_on() from public, anon, authenticated;
revoke all on function public.business_plan_current(uuid) from public, anon, authenticated;
revoke all on function public.business_plan_require(uuid, text) from public, anon, authenticated;
revoke all on function public.business_plan_require_seat(uuid) from public, anon, authenticated;
revoke all on function public.business_plan_guard_job_open() from public, anon, authenticated;
revoke all on function public.business_plan_state_json(uuid) from public, anon, authenticated;
revoke all on function public.business_plan_notify(uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.business_plan_grant_trial(uuid) from public, anon, authenticated;
revoke all on function public.business_plan_extend(uuid, text, text, integer, integer, text, uuid, uuid, text, text) from public, anon, authenticated;
revoke all on function public.business_plan_remove_time(public.business_plan_payments) from public, anon, authenticated;
revoke all on function public.business_plan_on_verified() from public, anon, authenticated;
revoke all on function public.business_plan_on_switch() from public, anon, authenticated;
revoke all on function public.business_plan_purchasable(uuid, text) from public, anon, authenticated;
revoke all on function public.business_plans_daily() from public, anon, authenticated;
grant execute on function public.business_plans_on() to service_role;
grant execute on function public.business_plans_daily() to service_role;

revoke all on function public.business_plan_status(uuid) from public, anon;
revoke all on function public.business_plan_overview(uuid) from public, anon;
revoke all on function public.business_plan_request_transfer(uuid, text) from public, anon;
revoke all on function public.business_plan_cancel_request(uuid, uuid) from public, anon;
revoke all on function public.business_plan_begin_checkout(uuid, text) from public, anon;
grant execute on function public.business_plan_status(uuid) to authenticated;
grant execute on function public.business_plan_overview(uuid) to authenticated;
grant execute on function public.business_plan_request_transfer(uuid, text) to authenticated;
grant execute on function public.business_plan_cancel_request(uuid, uuid) to authenticated;
grant execute on function public.business_plan_begin_checkout(uuid, text) to authenticated;

revoke all on function public.business_plan_attach_checkout(uuid, text) from public, anon, authenticated;
revoke all on function public.business_plan_complete_checkout(uuid, text, integer, text, text) from public, anon, authenticated;
revoke all on function public.business_plan_expire_checkout(text) from public, anon, authenticated;
revoke all on function public.business_plan_record_reversal(text, integer, text, text) from public, anon, authenticated;
grant execute on function public.business_plan_attach_checkout(uuid, text) to service_role;
grant execute on function public.business_plan_complete_checkout(uuid, text, integer, text, text) to service_role;
grant execute on function public.business_plan_expire_checkout(text) to service_role;
grant execute on function public.business_plan_record_reversal(text, integer, text, text) to service_role;

revoke all on function public.business_admin_plans() from public, anon;
revoke all on function public.business_admin_save_plan(text, text, integer, integer, integer, integer, boolean, boolean, boolean, boolean, integer) from public, anon;
revoke all on function public.business_admin_set_plan_settings(integer, text) from public, anon;
revoke all on function public.business_admin_review_plan_request(uuid, boolean, text) from public, anon;
revoke all on function public.business_admin_grant_plan(uuid, text, integer, text) from public, anon;
revoke all on function public.business_admin_end_plan(uuid, text) from public, anon;
revoke all on function public.business_admin_find_organizations(text) from public, anon;
grant execute on function public.business_admin_plans() to authenticated;
grant execute on function public.business_admin_save_plan(text, text, integer, integer, integer, integer, boolean, boolean, boolean, boolean, integer) to authenticated;
grant execute on function public.business_admin_set_plan_settings(integer, text) to authenticated;
grant execute on function public.business_admin_review_plan_request(uuid, boolean, text) to authenticated;
grant execute on function public.business_admin_grant_plan(uuid, text, integer, text) to authenticated;
grant execute on function public.business_admin_end_plan(uuid, text) to authenticated;
grant execute on function public.business_admin_find_organizations(text) to authenticated;

NOTIFY pgrst, 'reload schema';
