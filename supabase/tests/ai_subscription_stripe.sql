-- Stripe subscriptions for the AI plans: the checkout record, the webhook's idempotency and what
-- it may do — activate, renew, sync, cancel — never twice, never from a client.
-- Runs in BEGIN ... ROLLBACK on a DISPOSABLE database (supabase/tests/run_relocation_db_tests.sh).

\set QUIET on
\pset tuples_only on
\pset format unaligned
begin;

create function pg_temp.act(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(current_setting('test.' || p_user, true), ''), true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', current_setting('test.' || p_user, true), 'role', 'authenticated', 'aal', 'aal1')::text, true);
end $$;
create function pg_temp.id(p_name text) returns uuid language sql as $$ select current_setting('test.' || p_name)::uuid $$;
create function pg_temp.expect_error(p_sql text, p_pattern text) returns void language plpgsql as $$
begin
  execute p_sql;
  raise exception 'EXPECTED_ERROR_MISSING /%/ for: %', p_pattern, p_sql;
exception when others then
  if sqlerrm like 'EXPECTED_ERROR_MISSING%' then raise; end if;
  if sqlerrm !~* p_pattern then raise exception 'WRONG ERROR for: %  got "%" wanted /%/', p_sql, sqlerrm, p_pattern; end if;
end $$;
create function pg_temp.check(p_ok boolean, p_label text) returns void language plpgsql as $$
begin
  if p_ok is not true then raise exception 'ASSERTION FAILED: %', p_label; end if;
end $$;
create function pg_temp.wallet(p_user text) returns integer language sql as $$
  select coalesce((select w.balance from public.ai_credit_wallets w where w.id = pg_temp.id(p_user)), 0);
$$;
create function pg_temp.tier(p_user text) returns text language plpgsql as $$
declare v text;
begin
  perform pg_temp.act(p_user);
  set local role authenticated;
  v := public.immitrip_entitlements() ->> 'tier';
  reset role;
  return v;
end $$;
grant execute on all functions in schema pg_temp to authenticated, service_role;

-- U: the member who pays. V: another member. The two plans: passaporte (monthly, 100 credits
-- included) and visa (quarterly, 300).
do $$
declare
  n text;
  v uuid;
begin
  foreach n in array array['U', 'V'] loop
    v := gen_random_uuid();
    perform set_config('test.' || n, v::text, false);
    insert into auth.users (id, email) values (v, lower(n) || '-' || left(v::text, 8) || '@stripe-test.invalid');
    insert into public.profiles (id, full_name) values (v, 'User ' || n);
  end loop;
  update public.ai_plans set billing_interval = 'monthly', included_credits = 100 where code = 'passaporte';
  update public.ai_plans set billing_interval = 'quarterly', included_credits = 300 where code = 'visa';
  perform set_config('test.PLUS', (select id::text from public.ai_plans where code = 'passaporte'), false);
  perform set_config('test.PREMIUM', (select id::text from public.ai_plans where code = 'visa'), false);
end $$;

-- ── 1. Inert until a price is set; the checkout record is the member's own ────────────────
select pg_temp.check((select count(*) from public.ai_plans where stripe_price_id is not null) = 0, 'no plan carries a Stripe price after the migration');
select pg_temp.act('U'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.ai_begin_subscription_checkout(%L, 'cs_test_abc12345')$q$, pg_temp.id('PLUS')), 'não está disponível para pagamento com cartão');
reset role;
update public.ai_plans set stripe_price_id = 'price_1TestPlus00001' where id = pg_temp.id('PLUS');
update public.ai_plans set stripe_price_id = 'price_1TestPremium01' where id = pg_temp.id('PREMIUM');
select pg_temp.expect_error($q$update public.ai_plans set stripe_price_id = 'not-a-price' where code = 'passaporte'$q$, 'check');
select pg_temp.act('U'); set local role authenticated;
select pg_temp.check((public.ai_begin_subscription_checkout(pg_temp.id('PLUS'), 'cs_test_abc12345') ->> 'success')::boolean, 'the checkout is recorded');
select pg_temp.check((public.ai_begin_subscription_checkout(pg_temp.id('PLUS'), 'cs_test_abc12345') ->> 'success')::boolean, 'recording it again is harmless');
select pg_temp.expect_error(format($q$select public.ai_begin_subscription_checkout(%L, 'nope')$q$, pg_temp.id('PLUS')), 'inválida');
select pg_temp.check((select count(*) from public.ai_stripe_checkouts) = 1, 'one pending checkout, readable by its owner');
select pg_temp.check((select status from public.ai_stripe_checkouts where session_id = 'cs_test_abc12345') = 'pending', 'pending until Stripe says otherwise');
-- The webhook's functions are the service role's alone.
select pg_temp.expect_error($q$select public.ai_stripe_event_begin('evt_1Test0000000001', 'x')$q$, 'permission denied');
select pg_temp.expect_error(format($q$select public.ai_stripe_activate_subscription('cs_test_abc12345', %L, %L, 'sub_1Test000001', null, null)$q$, pg_temp.id('U'), pg_temp.id('PLUS')), 'permission denied');
select pg_temp.expect_error($q$select public.ai_stripe_sync_subscription('sub_1Test000001', 'canceled')$q$, 'permission denied');
select pg_temp.expect_error($q$insert into public.ai_stripe_checkouts (session_id, user_id, plan_id) values ('cs_test_direct001', pg_temp.id('U'), pg_temp.id('PLUS'))$q$, 'permission denied');
reset role;
select pg_temp.act('V'); set local role authenticated;
select pg_temp.check((select count(*) from public.ai_stripe_checkouts) = 0, 'another member sees no checkout of U');
reset role;

-- ── 2. One event, one effect ──────────────────────────────────────────────────────────────
select pg_temp.check((public.ai_stripe_event_begin('evt_1Test0000000001', 'checkout.session.completed') ->> 'fresh')::boolean, 'a new event is fresh');
select pg_temp.check((public.ai_stripe_event_begin('evt_1Test0000000001', 'checkout.session.completed') ->> 'fresh')::boolean, 'still fresh while nobody finished it (a failed delivery is retried)');
select public.ai_stripe_event_finish('evt_1Test0000000001', '{"ok": true}'::jsonb);
select pg_temp.check(not (public.ai_stripe_event_begin('evt_1Test0000000001', 'checkout.session.completed') ->> 'fresh')::boolean, 'a finished event is never fresh again');
select pg_temp.expect_error($q$select public.ai_stripe_event_begin('event-1', 'x')$q$, 'Evento inválido');

-- ── 3. Activation from a paid checkout ────────────────────────────────────────────────────
insert into public.ai_usage_sessions (user_id, expires_at) values (pg_temp.id('U'), now() + interval '1 hour');
select pg_temp.check(pg_temp.tier('U') = 'free', 'U starts on the free tier');
select set_config('test.A1', public.ai_stripe_activate_subscription('cs_test_abc12345', pg_temp.id('U'), pg_temp.id('PLUS'), 'sub_1Test000001', 'cus_1Test000001', now() + interval '30 days')::text, false);
select pg_temp.check((current_setting('test.A1')::jsonb ->> 'success')::boolean and (current_setting('test.A1')::jsonb ->> 'credits_granted')::int = 100, 'activated with the plan''s included credits');
select pg_temp.check((select count(*) from public.ai_subscriptions s where s.user_id = pg_temp.id('U') and s.status = 'active' and s.source = 'stripe' and s.stripe_subscription_id = 'sub_1Test000001') = 1, 'one active Stripe subscription');
select pg_temp.check(pg_temp.wallet('U') = 120, 'the wallet holds the welcome 20 plus the plan''s 100');
select pg_temp.check((select status = 'completed' and stripe_subscription_id = 'sub_1Test000001' from public.ai_stripe_checkouts where session_id = 'cs_test_abc12345'), 'the checkout is completed');
select pg_temp.check((select bool_and(expires_at <= now()) from public.ai_usage_sessions where user_id = pg_temp.id('U')), 'the open AI session block ended so the new allowance applies');
select pg_temp.check(pg_temp.tier('U') = 'plus', 'the entitlements read the Stripe subscription: plus');
-- Stripe delivers the same completion again.
select set_config('test.A2', public.ai_stripe_activate_subscription('cs_test_abc12345', pg_temp.id('U'), pg_temp.id('PLUS'), 'sub_1Test000001', 'cus_1Test000001', now() + interval '30 days')::text, false);
select pg_temp.check((current_setting('test.A2')::jsonb ->> 'already_processed')::boolean, 'a redelivery is recognised');
select pg_temp.check(pg_temp.wallet('U') = 120 and (select count(*) from public.ai_subscriptions where user_id = pg_temp.id('U')) = 1, 'and grants nothing twice');
select pg_temp.expect_error(format($q$select public.ai_stripe_activate_subscription('cs_test_abc12345', %L, %L, 'bad', null, null)$q$, pg_temp.id('U'), pg_temp.id('PLUS')), 'Subscrição Stripe inválida');
select pg_temp.expect_error(format($q$select public.ai_stripe_activate_subscription('cs_test_abc12345', %L, %L, 'sub_1Test000009', null, null)$q$, pg_temp.id('U'), gen_random_uuid()), 'Plano não encontrado');

-- ── 4. Renewals: the invoice decides the period, credits once per invoice ────────────────
select set_config('test.R1', public.ai_stripe_renew_subscription('sub_1Test000001', 'in_1Test00000001', now() + interval '60 days', true)::text, false);
select pg_temp.check((current_setting('test.R1')::jsonb ->> 'success')::boolean and (current_setting('test.R1')::jsonb ->> 'credits_granted')::int = 100, 'a renewal grants the period''s credits');
select pg_temp.check(pg_temp.wallet('U') = 220, 'wallet after renewal');
select pg_temp.check((select current_period_end > now() + interval '59 days' and last_invoice_id = 'in_1Test00000001' from public.ai_subscriptions where stripe_subscription_id = 'sub_1Test000001'), 'the period runs to the invoice''s end');
select pg_temp.check((public.ai_stripe_renew_subscription('sub_1Test000001', 'in_1Test00000001', now() + interval '60 days', true) ->> 'already_processed')::boolean and pg_temp.wallet('U') = 220, 'the same invoice again grants nothing');
select pg_temp.check((public.ai_stripe_renew_subscription('sub_1Test000001', 'in_1Test00000002', now() + interval '61 days', false) ->> 'credits_granted')::int = 0 and pg_temp.wallet('U') = 220, 'the first invoice of a subscription (already granted at activation) grants nothing');
select pg_temp.check((public.ai_stripe_renew_subscription('sub_1Nobody00001', 'in_1Test00000003', now(), true) ->> 'reason') = 'unknown_subscription', 'an unknown subscription is reported, not invented');

-- ── 5. Stripe's view of the subscription ──────────────────────────────────────────────────
select pg_temp.check((public.ai_stripe_sync_subscription('sub_1Test000001', 'active', true, now() + interval '61 days') ->> 'success')::boolean, 'sync accepted');
select pg_temp.check((select cancel_at_period_end and status = 'active' from public.ai_subscriptions where stripe_subscription_id = 'sub_1Test000001'), 'cancelling at the period''s end keeps the access until then');
select pg_temp.check(pg_temp.tier('U') = 'plus', 'still plus until the period ends');
select pg_temp.check((public.ai_stripe_sync_subscription('sub_1Test000001', 'past_due', null, null) ->> 'status') = 'active', 'past due does not cut the paid period');
select pg_temp.check((public.ai_stripe_sync_subscription('sub_1Test000001', 'canceled', null, null) ->> 'status') = 'cancelled', 'canceled ends it');
select pg_temp.check((select status = 'cancelled' and cancelled_at is not null from public.ai_subscriptions where stripe_subscription_id = 'sub_1Test000001'), 'the row is cancelled');
select pg_temp.check(pg_temp.tier('U') = 'free', 'and the entitlements fall back to free');
select pg_temp.check((public.ai_stripe_renew_subscription('sub_1Test000001', 'in_1Test00000004', now() + interval '90 days', true) ->> 'reason') = 'not_active', 'a late invoice does not reopen a cancelled subscription');
select pg_temp.check((public.ai_stripe_sync_subscription('sub_1Nobody00001', 'active') ->> 'reason') = 'unknown_subscription', 'unknown subscription on sync');

-- ── 6. A new checkout after the cancellation, for the other plan ──────────────────────────
select pg_temp.act('U'); set local role authenticated;
select public.ai_begin_subscription_checkout(pg_temp.id('PREMIUM'), 'cs_test_second001');
reset role;
select set_config('test.A3', public.ai_stripe_activate_subscription('cs_test_second001', pg_temp.id('U'), pg_temp.id('PREMIUM'), 'sub_1Test000002', 'cus_1Test000001', null)::text, false);
select pg_temp.check((current_setting('test.A3')::jsonb ->> 'credits_granted')::int = 300, 'the premium plan grants its own credits');
select pg_temp.check((select count(*) from public.ai_subscriptions where user_id = pg_temp.id('U') and status = 'active') = 1, 'exactly one active subscription');
select pg_temp.check((select current_period_end > now() + interval '80 days' from public.ai_subscriptions where stripe_subscription_id = 'sub_1Test000002'), 'without a period from Stripe, the plan''s own interval (quarterly) opens the period');
select pg_temp.check(pg_temp.tier('U') = 'premium', 'entitlements: premium');

-- ── 7. An abandoned checkout ──────────────────────────────────────────────────────────────
select pg_temp.act('U'); set local role authenticated;
select public.ai_begin_subscription_checkout(pg_temp.id('PLUS'), 'cs_test_expire001');
reset role;
select pg_temp.check((public.ai_stripe_expire_checkout('cs_test_expire001') ->> 'updated')::boolean, 'an abandoned checkout is marked expired');
select pg_temp.check(not (public.ai_stripe_expire_checkout('cs_test_expire001') ->> 'updated')::boolean, 'only once');
select pg_temp.check(not (public.ai_stripe_expire_checkout('cs_test_second001') ->> 'updated')::boolean, 'a completed checkout never expires');

do $$ begin raise notice 'ALL STRIPE SUBSCRIPTION TESTS PASSED'; end $$;
