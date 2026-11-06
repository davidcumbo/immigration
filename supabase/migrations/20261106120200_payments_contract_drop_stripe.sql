-- Card payments (HandyPay), slice S3, the CONTRACT migration: the Stripe objects leave the database.
--
-- M1 (20261106120000_payments_core.sql) EXPANDED: it added the provider-neutral objects next to the Stripe ones.
-- This file is the other half. It is destructive and NOT reversible (docs/runbooks/payments-rollback.sql cannot bring
-- a dropped column back), so it is applied LAST: after one release in which the Worker, Pages AND the console all run
-- the code that no longer touches these objects (the console still wrote ai_credit_packages.stripe_price_id until its
-- build was replaced; check the deployed console version before applying, DESIGN-FINAL 4.9).
--
-- What goes, and why it is safe to drop: Stripe was never switched on in production, so every table below holds no
-- row. The first statement PROVES that instead of assuming it: if any Stripe-related row exists, the whole migration
-- raises before it changes anything, and the people who own the data decide what happens to it.
-- Re-running this file on a database that already took it is a no-op (every drop is "if exists", every guard looks
-- at the catalog first).

-- The drops below take ACCESS EXCLUSIVE on the hot AI tables: a lock that is not granted in five seconds fails the
-- migration cleanly (it is transactional and can be run again) instead of stalling every AI request behind it (L5-7).
set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 1. Precondition: no row to lose
-- ---------------------------------------------------------------------------
do $$
declare
  v_rows bigint;
begin
  if to_regclass('public.ai_stripe_checkouts') is not null then
    select count(*) into v_rows from public.ai_stripe_checkouts;
    if v_rows > 0 then
      raise exception 'payments contract precondition: ai_stripe_checkouts still holds % row(s); nothing was dropped', v_rows;
    end if;
  end if;
  if to_regclass('public.ai_billing_events') is not null then
    select count(*) into v_rows from public.ai_billing_events;
    if v_rows > 0 then
      raise exception 'payments contract precondition: ai_billing_events still holds % row(s); nothing was dropped', v_rows;
    end if;
  end if;
  -- The Stripe session id of a purchase is the column that goes: a purchase that still carries one would lose it.
  if exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'ai_credit_purchases' and column_name = 'stripe_session_id') then
    select count(*) into v_rows from public.ai_credit_purchases where stripe_session_id is not null;
    if v_rows > 0 then
      raise exception 'payments contract precondition: % ai_credit_purchases row(s) still carry a stripe_session_id; nothing was dropped', v_rows;
    end if;
  end if;
  -- A Stripe-sourced subscription cannot survive the narrowed CHECK, and its Stripe ids go with their columns.
  select count(*) into v_rows from public.ai_subscriptions where source = 'stripe';
  if v_rows > 0 then
    raise exception 'payments contract precondition: % ai_subscriptions row(s) have source stripe; nothing was dropped', v_rows;
  end if;
  -- provider_session_id becomes NOT NULL below, which also needs every purchase to have one (card purchases always do).
  select count(*) into v_rows from public.ai_credit_purchases where provider_session_id is null;
  if v_rows > 0 then
    raise exception 'payments contract precondition: % ai_credit_purchases row(s) have no provider_session_id; nothing was dropped', v_rows;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 2. Functions (by name, so a different overload would go too; no CASCADE: a dependent object stops the migration)
-- ---------------------------------------------------------------------------
-- ai_stripe_*: event_begin, event_finish, grant_included_credits, activate_subscription, renew_subscription,
-- sync_subscription, expire_checkout. Then the member-facing and webhook-facing Stripe functions of the credits system.
do $$
declare
  v_function regprocedure;
begin
  for v_function in
    select p.oid::regprocedure
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and (p.proname like 'ai\_stripe\_%'
            or p.proname in ('ai_begin_subscription_checkout', 'create_pending_credit_purchase', 'complete_credit_purchase',
                             'expire_credit_purchase', 'apply_credit_chargeback'))
     order by p.proname
  loop
    execute format('drop function %s', v_function);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 3. Tables (their policies and indexes go with them)
-- ---------------------------------------------------------------------------
drop table if exists public.ai_stripe_checkouts;
drop table if exists public.ai_billing_events;

-- ---------------------------------------------------------------------------
-- 4. Columns (an index or CHECK on a single dropped column goes with it; the two indexes are named for the reader)
-- ---------------------------------------------------------------------------
drop index if exists public.ai_plans_stripe_price_idx;
drop index if exists public.ai_subscriptions_stripe_subscription_idx;
alter table public.ai_credit_packages drop column if exists stripe_price_id;
alter table public.ai_plans drop column if exists stripe_price_id;
alter table public.ai_subscriptions
  drop column if exists stripe_subscription_id,
  drop column if exists stripe_customer_id,
  drop column if exists last_invoice_id;
alter table public.ai_credit_purchases drop column if exists stripe_session_id;

-- ---------------------------------------------------------------------------
-- 5. Constraints that narrow. The CHECK is found by what it constrains, never by its name (the same lookup as M1).
-- ---------------------------------------------------------------------------
do $$
declare
  v_name name;
begin
  for v_name in
    select con.conname from pg_constraint con
      join pg_attribute att on att.attrelid = con.conrelid and att.attnum = any (con.conkey)
     where con.conrelid = 'public.ai_subscriptions'::regclass and con.contype = 'c' and att.attname = 'source'
       and cardinality(con.conkey) = 1
  loop
    execute format('alter table public.ai_subscriptions drop constraint %I', v_name);
  end loop;
  alter table public.ai_subscriptions
    add constraint ai_subscriptions_source_check check (source in ('manual', 'card'));
end $$;

alter table public.ai_credit_purchases alter column provider_session_id set not null;
