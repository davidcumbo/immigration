-- Stripe subscriptions for the AI plans (Immitrip Plus = "passaporte", Premium = "visa"):
-- server-verified, idempotent, and INERT until a plan carries a stripe_price_id.
--
-- With no price id set (the state this migration leaves production in), POST /api/billing/subscribe
-- answers "not available for card payment" and the manual flow (ai_request_subscription → support
-- conversation → ai_admin_activate_subscription) stays exactly as it is. Setting a price id on a
-- plan is the product decision that opens card payment for it — taken outside this migration.
--
-- Money never moves here: the Worker creates a Checkout Session from the plan's price (the client
-- only sends a plan id), Stripe collects, and the webhook — signature-verified, service-role,
-- idempotent by event id — is the only thing that activates, renews or cancels. The entitlement
-- readers (ai_usage_state, immitrip_entitlements) keep reading ai_subscriptions as before.

-- ---------------------------------------------------------------------------
-- 1. Plans and subscriptions learn about Stripe (additive, nullable)
-- ---------------------------------------------------------------------------
alter table public.ai_plans
  add column if not exists stripe_price_id text
    check (stripe_price_id is null or stripe_price_id ~ '^price_[A-Za-z0-9]{8,}$');

create unique index if not exists ai_plans_stripe_price_idx
  on public.ai_plans (stripe_price_id) where stripe_price_id is not null;

alter table public.ai_subscriptions
  add column if not exists source text not null default 'manual' check (source in ('manual', 'stripe')),
  add column if not exists stripe_subscription_id text
    check (stripe_subscription_id is null or stripe_subscription_id ~ '^sub_[A-Za-z0-9]{8,}$'),
  add column if not exists stripe_customer_id text
    check (stripe_customer_id is null or stripe_customer_id ~ '^cus_[A-Za-z0-9]{8,}$'),
  add column if not exists cancel_at_period_end boolean not null default false,
  add column if not exists last_invoice_id text
    check (last_invoice_id is null or last_invoice_id ~ '^in_[A-Za-z0-9]{8,}$');

create unique index if not exists ai_subscriptions_stripe_subscription_idx
  on public.ai_subscriptions (stripe_subscription_id) where stripe_subscription_id is not null;

-- ---------------------------------------------------------------------------
-- 2. Checkout sessions and webhook events
-- ---------------------------------------------------------------------------
-- The attempt, recorded before the browser leaves for Stripe: an abandoned checkout leaves a trace.
create table if not exists public.ai_stripe_checkouts (
  session_id text primary key check (session_id ~ '^cs_[A-Za-z0-9_]{8,}$'),
  user_id uuid not null references public.profiles(id) on delete cascade,
  plan_id uuid not null references public.ai_plans(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'completed', 'expired')),
  stripe_subscription_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists ai_stripe_checkouts_user_idx on public.ai_stripe_checkouts (user_id, created_at desc);

alter table public.ai_stripe_checkouts enable row level security;
revoke all on public.ai_stripe_checkouts from public, anon, authenticated;
grant select on public.ai_stripe_checkouts to authenticated;
grant select, insert, update on public.ai_stripe_checkouts to service_role;

drop policy if exists ai_stripe_checkouts_own_read on public.ai_stripe_checkouts;
create policy ai_stripe_checkouts_own_read on public.ai_stripe_checkouts
  for select to authenticated using ((select auth.uid()) = user_id);

-- Every webhook delivery Stripe makes, by its event id: the second delivery of an event finds the
-- first and does nothing. A delivery that failed half-way (processed_at null) is taken up again.
create table if not exists public.ai_billing_events (
  event_id text primary key check (event_id ~ '^evt_[A-Za-z0-9]{8,}$'),
  type text not null check (char_length(type) between 1 and 80),
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  outcome jsonb
);

alter table public.ai_billing_events enable row level security;
revoke all on public.ai_billing_events from public, anon, authenticated;
grant select, insert, update on public.ai_billing_events to service_role;

-- ---------------------------------------------------------------------------
-- 3. The member starts a checkout (the Worker made the session from the plan's price)
-- ---------------------------------------------------------------------------
create or replace function public.ai_begin_subscription_checkout(p_plan_id uuid, p_session_id text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Sessão inválida.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.ai_plans p where p.id = p_plan_id and p.is_active and p.stripe_price_id is not null) then
    raise exception 'Este plano não está disponível para pagamento com cartão.' using errcode = 'P0002';
  end if;
  if p_session_id is null or p_session_id !~ '^cs_[A-Za-z0-9_]{8,}$' then
    raise exception 'Sessão de pagamento inválida.' using errcode = '22023';
  end if;
  insert into public.ai_stripe_checkouts (session_id, user_id, plan_id)
  values (p_session_id, v_uid, p_plan_id)
  on conflict (session_id) do nothing;
  return jsonb_build_object('success', true);
end;
$$;

revoke all on function public.ai_begin_subscription_checkout(uuid, text) from public, anon;
grant execute on function public.ai_begin_subscription_checkout(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Webhook idempotency (service role only)
-- ---------------------------------------------------------------------------
/** Claims an event: `fresh` is true until a delivery of it has FINISHED, so a failed one is retried. */
create or replace function public.ai_stripe_event_begin(p_event_id text, p_type text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_open boolean;
begin
  if p_event_id is null or p_event_id !~ '^evt_[A-Za-z0-9]{8,}$' then
    raise exception 'Evento inválido.' using errcode = '22023';
  end if;
  insert into public.ai_billing_events (event_id, type)
  values (p_event_id, left(coalesce(nullif(btrim(p_type), ''), 'unknown'), 80))
  on conflict (event_id) do nothing;
  select e.processed_at is null into v_open from public.ai_billing_events e where e.event_id = p_event_id;
  return jsonb_build_object('fresh', coalesce(v_open, false));
end;
$$;

create or replace function public.ai_stripe_event_finish(p_event_id text, p_outcome jsonb default null)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  update public.ai_billing_events
     set processed_at = now(), outcome = coalesce(p_outcome, '{}'::jsonb)
   where event_id = p_event_id and processed_at is null;
  return jsonb_build_object('success', true, 'updated', found);
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. What the webhook may do (service role only, each idempotent on its own)
-- ---------------------------------------------------------------------------
/** The plan's included credits for one period, written straight to the wallet and the ledger. */
create or replace function public.ai_stripe_grant_included_credits(p_user_id uuid, p_plan public.ai_plans, p_reason text)
returns integer language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_new_balance integer;
begin
  if coalesce(p_plan.included_credits, 0) <= 0 then
    return 0;
  end if;
  insert into public.ai_credit_wallets (id) values (p_user_id) on conflict (id) do nothing;
  update public.ai_credit_wallets
     set balance = balance + p_plan.included_credits,
         lifetime_purchased = lifetime_purchased + p_plan.included_credits
   where id = p_user_id
  returning balance into v_new_balance;
  insert into public.ai_credit_transactions (user_id, type, amount, balance_after, reason)
  values (p_user_id, 'purchase', p_plan.included_credits, v_new_balance, left(p_reason, 200));
  return p_plan.included_credits;
end;
$$;

revoke all on function public.ai_stripe_grant_included_credits(uuid, public.ai_plans, text) from public, anon, authenticated;

/**
 * A Checkout Session (mode=subscription) completed and paid. Opens the period: any other active
 * subscription of the member (manual or an older Stripe one) is closed, the member's open AI
 * session block ends so the new allowance applies at once, and the plan's included credits are
 * granted for this first period. Seeing the same Stripe subscription again is a redelivery:
 * nothing is granted twice.
 */
create or replace function public.ai_stripe_activate_subscription(
  p_session_id text,
  p_user_id uuid,
  p_plan_id uuid,
  p_stripe_subscription_id text,
  p_stripe_customer_id text default null,
  p_period_end timestamptz default null
)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_plan public.ai_plans%rowtype;
  v_existing public.ai_subscriptions%rowtype;
  v_end timestamptz;
  v_sub_id uuid;
  v_granted integer := 0;
begin
  if p_stripe_subscription_id is null or p_stripe_subscription_id !~ '^sub_[A-Za-z0-9]{8,}$' then
    raise exception 'Subscrição Stripe inválida.' using errcode = '22023';
  end if;
  select * into v_plan from public.ai_plans where id = p_plan_id;
  if not found then
    raise exception 'Plano não encontrado.' using errcode = 'P0002';
  end if;
  if not exists (select 1 from public.profiles where id = p_user_id) then
    raise exception 'Utilizador não encontrado.' using errcode = 'P0002';
  end if;
  v_end := coalesce(p_period_end, now() + (public.ai_plan_cycle_months(v_plan.billing_interval) * interval '1 month'));

  select * into v_existing from public.ai_subscriptions s where s.stripe_subscription_id = p_stripe_subscription_id for update;
  if found then
    update public.ai_subscriptions
       set current_period_end = greatest(current_period_end, v_end),
           stripe_customer_id = coalesce(stripe_customer_id, p_stripe_customer_id),
           updated_at = now()
     where id = v_existing.id;
    update public.ai_stripe_checkouts
       set status = 'completed', stripe_subscription_id = p_stripe_subscription_id, updated_at = now()
     where session_id = p_session_id and status <> 'completed';
    return jsonb_build_object('success', true, 'already_processed', true, 'subscription_id', v_existing.id);
  end if;

  update public.ai_subscriptions
     set status = 'cancelled', cancelled_at = now(), updated_at = now()
   where user_id = p_user_id and status = 'active';

  insert into public.ai_subscriptions (
    user_id, plan_id, status, started_at, current_period_start, current_period_end, note,
    source, stripe_subscription_id, stripe_customer_id)
  values (
    p_user_id, p_plan_id, 'active', now(), now(), v_end, 'Stripe checkout ' || coalesce(p_session_id, '?'),
    'stripe', p_stripe_subscription_id, p_stripe_customer_id)
  returning id into v_sub_id;

  update public.ai_usage_sessions set expires_at = now() where user_id = p_user_id and expires_at > now();
  v_granted := public.ai_stripe_grant_included_credits(p_user_id, v_plan, 'Créditos incluídos no plano ' || v_plan.name || ' (Stripe)');

  update public.ai_stripe_checkouts
     set status = 'completed', stripe_subscription_id = p_stripe_subscription_id, updated_at = now()
   where session_id = p_session_id;

  return jsonb_build_object('success', true, 'subscription_id', v_sub_id, 'current_period_end', v_end, 'credits_granted', v_granted);
end;
$$;

/**
 * An invoice of a Stripe subscription was paid: the period runs to the invoice's period end and,
 * for a renewal (not the first invoice — the activation above already did), the plan's included
 * credits are granted once per invoice id.
 */
create or replace function public.ai_stripe_renew_subscription(
  p_stripe_subscription_id text,
  p_invoice_id text,
  p_period_end timestamptz,
  p_grant_credits boolean default true
)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_sub public.ai_subscriptions%rowtype;
  v_plan public.ai_plans%rowtype;
  v_granted integer := 0;
begin
  select * into v_sub from public.ai_subscriptions s where s.stripe_subscription_id = p_stripe_subscription_id for update;
  if not found then
    return jsonb_build_object('success', false, 'reason', 'unknown_subscription');
  end if;
  if p_invoice_id is not null and v_sub.last_invoice_id = p_invoice_id then
    return jsonb_build_object('success', true, 'already_processed', true);
  end if;
  if v_sub.status <> 'active' then
    -- A subscription this side already closed does not reopen on a late invoice: the member
    -- would need a new checkout. Stripe is answered 200 so it stops retrying.
    return jsonb_build_object('success', false, 'reason', 'not_active');
  end if;
  select * into v_plan from public.ai_plans where id = v_sub.plan_id;
  update public.ai_subscriptions
     set current_period_end = greatest(current_period_end, coalesce(p_period_end, current_period_end)),
         last_invoice_id = coalesce(p_invoice_id, last_invoice_id),
         cancel_at_period_end = false,
         updated_at = now()
   where id = v_sub.id;
  if p_grant_credits then
    v_granted := public.ai_stripe_grant_included_credits(v_sub.user_id, v_plan, 'Renovação do plano ' || v_plan.name || ' (Stripe)');
  end if;
  return jsonb_build_object('success', true, 'subscription_id', v_sub.id, 'credits_granted', v_granted);
end;
$$;

/**
 * Stripe reports the subscription's state. `canceled`, `unpaid` and `incomplete_expired` end the
 * access now (Stripe sends them when the paid period is over, or when the member cancelled at
 * once); anything else only records whether it ends at the period's end, and the period's end.
 */
create or replace function public.ai_stripe_sync_subscription(
  p_stripe_subscription_id text,
  p_status text,
  p_cancel_at_period_end boolean default null,
  p_period_end timestamptz default null
)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_sub public.ai_subscriptions%rowtype;
begin
  select * into v_sub from public.ai_subscriptions s where s.stripe_subscription_id = p_stripe_subscription_id for update;
  if not found then
    return jsonb_build_object('success', false, 'reason', 'unknown_subscription');
  end if;
  if p_status in ('canceled', 'unpaid', 'incomplete_expired') then
    update public.ai_subscriptions
       set status = 'cancelled', cancelled_at = coalesce(cancelled_at, now()), cancel_at_period_end = false, updated_at = now()
     where id = v_sub.id and status = 'active';
    return jsonb_build_object('success', true, 'status', 'cancelled');
  end if;
  update public.ai_subscriptions
     set cancel_at_period_end = coalesce(p_cancel_at_period_end, cancel_at_period_end),
         current_period_end = coalesce(p_period_end, current_period_end),
         updated_at = now()
   where id = v_sub.id;
  return jsonb_build_object('success', true, 'status', v_sub.status);
end;
$$;

create or replace function public.ai_stripe_expire_checkout(p_session_id text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  update public.ai_stripe_checkouts set status = 'expired', updated_at = now()
   where session_id = p_session_id and status = 'pending';
  return jsonb_build_object('success', true, 'updated', found);
end;
$$;

revoke all on function public.ai_stripe_event_begin(text, text) from public, anon, authenticated;
revoke all on function public.ai_stripe_event_finish(text, jsonb) from public, anon, authenticated;
revoke all on function public.ai_stripe_activate_subscription(text, uuid, uuid, text, text, timestamptz) from public, anon, authenticated;
revoke all on function public.ai_stripe_renew_subscription(text, text, timestamptz, boolean) from public, anon, authenticated;
revoke all on function public.ai_stripe_sync_subscription(text, text, boolean, timestamptz) from public, anon, authenticated;
revoke all on function public.ai_stripe_expire_checkout(text) from public, anon, authenticated;
grant execute on function public.ai_stripe_event_begin(text, text) to service_role;
grant execute on function public.ai_stripe_event_finish(text, jsonb) to service_role;
grant execute on function public.ai_stripe_activate_subscription(text, uuid, uuid, text, text, timestamptz) to service_role;
grant execute on function public.ai_stripe_renew_subscription(text, text, timestamptz, boolean) to service_role;
grant execute on function public.ai_stripe_sync_subscription(text, text, boolean, timestamptz) to service_role;
grant execute on function public.ai_stripe_expire_checkout(text) to service_role;
