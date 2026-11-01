-- The MANUAL payment flows exactly as production has them TODAY: a member asks for a plan or a
-- credit pack, staff confirm the bank transfer, the subscription or the credits appear. This suite
-- PINS that behaviour with fixed expectations (rows, results, messages, ACLs). It was written and
-- run before the card migration (20261101090000_payments_core.sql) existed, against the manual
-- functions copied "as production has them" into relocation_local_shim.sql, so the "before" is not
-- authored together with the "after". It runs again after the migration: the card work must not
-- change what a member or a staff member sees from these flows (owner requirement R1).
-- Runs in BEGIN ... ROLLBACK on a DISPOSABLE database (supabase/tests/run_relocation_db_tests.sh).
-- A change to an expectation here needs a written justification in the commit that changes it.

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
create function pg_temp.j(p_key text) returns jsonb language sql as $$ select current_setting('test.' || p_key)::jsonb $$;
create function pg_temp.wallet(p_user text) returns integer language sql as $$
  select coalesce((select w.balance from public.ai_credit_wallets w where w.id = pg_temp.id(p_user)), 0);
$$;
create function pg_temp.active_rows(p_user text) returns integer language sql as $$
  select count(*)::integer from public.ai_subscriptions where user_id = pg_temp.id(p_user) and status = 'active';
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

-- A, B: members of the plan flows; C, D: members of the credit flows. S: staff (profile role admin). W: a worker holding the ai_credits permission. N: a
-- member with no rights at all. The plans: Passaporte (monthly, 14.99, 100 credits included) and
-- Visa (quarterly, 74.99, none). Two active packs and one inactive.
do $$
declare
  n text;
  v uuid;
begin
  foreach n in array array['A', 'B', 'C', 'D', 'S', 'W', 'N'] loop
    v := gen_random_uuid();
    perform set_config('test.' || n, v::text, false);
    insert into auth.users (id, email) values (v, lower(n) || '-' || left(v::text, 8) || '@characterization.invalid');
    insert into public.profiles (id, full_name, role) values (v, 'User ' || n, case when n = 'S' then 'admin' else 'user' end);
  end loop;
  insert into public.workers (id, permissions) values (current_setting('test.W')::uuid, '["ai_credits"]'::jsonb);
  update public.ai_plans set included_credits = 100 where code = 'passaporte';
  perform set_config('test.PASS', (select id::text from public.ai_plans where code = 'passaporte'), false);
  perform set_config('test.VISA', (select id::text from public.ai_plans where code = 'visa'), false);
  insert into public.ai_plans (code, name, price_amount, is_active) values ('retired', 'Retired', 9.99, false);
  insert into public.ai_plans (code, name, price_amount, is_default) values ('gratuito', 'Gratuito', 0, true);
  perform set_config('test.RETIRED', (select id::text from public.ai_plans where code = 'retired'), false);
  perform set_config('test.FREE', (select id::text from public.ai_plans where code = 'gratuito'), false);
  insert into public.ai_credit_packages (name, credits_amount, price_cents, currency, sort_order) values ('Panfilos 1', 20, 300, 'eur', 1);
  insert into public.ai_credit_packages (name, credits_amount, price_cents, currency, sort_order) values ('Panfilos 2', 40, 600, 'eur', 2);
  insert into public.ai_credit_packages (name, credits_amount, price_cents, currency, is_active, sort_order) values ('Panfilos 3', 60, 900, 'eur', false, 3);
  perform set_config('test.P1', (select id::text from public.ai_credit_packages where name = 'Panfilos 1'), false);
  perform set_config('test.P2', (select id::text from public.ai_credit_packages where name = 'Panfilos 2'), false);
  perform set_config('test.P3', (select id::text from public.ai_credit_packages where name = 'Panfilos 3'), false);
  insert into public.payment_claims (user_id, amount_claimed, currency, status)
  values (current_setting('test.A')::uuid, 14.99, 'EUR', 'verified');
  perform set_config('test.CLAIM', (select id::text from public.payment_claims limit 1), false);
end $$;

-- ───────────────────────────── 1. Plans: the member asks (ai_request_subscription) ──────────────
select pg_temp.act('A'); set local role authenticated;
select set_config('test.R1', public.ai_request_subscription(pg_temp.id('PASS'), 2, '  quero o plano  ')::text, false);
reset role;
select pg_temp.check((pg_temp.j('R1') ->> 'success')::boolean, 'the request answers success');
select pg_temp.check(pg_temp.j('R1') ->> 'plan_code' = 'passaporte' and pg_temp.j('R1') ->> 'plan_name' = 'Passaporte'
  and (pg_temp.j('R1') ->> 'price_amount')::numeric = 14.99 and pg_temp.j('R1') ->> 'currency' = 'EUR'
  and pg_temp.j('R1') ->> 'billing_interval' = 'monthly' and (pg_temp.j('R1') ->> 'cycles')::int = 2,
  'the answer names the plan, its price, currency, interval and the cycles asked');
select pg_temp.check((select status = 'pending' and plan_id = pg_temp.id('PASS') and cycles = 2 and note = 'quero o plano'
  and handled_at is null and handled_by is null from public.ai_subscription_requests where id = (pg_temp.j('R1') ->> 'request_id')::uuid),
  'a pending request holds the plan, the cycles and the trimmed note');
-- Asking again REPLACES the pending request in place (one pending request per member).
select pg_temp.act('A'); set local role authenticated;
select set_config('test.R2', public.ai_request_subscription(pg_temp.id('VISA'), 1)::text, false);
reset role;
select pg_temp.check(pg_temp.j('R2') ->> 'request_id' = pg_temp.j('R1') ->> 'request_id', 'asking again keeps the same request');
select pg_temp.check((select count(*) = 1 and bool_and(plan_id = pg_temp.id('VISA') and cycles = 1 and note is null)
  from public.ai_subscription_requests where user_id = pg_temp.id('A') and status = 'pending'), 'the pending request now holds the new plan, cycles 1, no note');
-- Refusals.
select pg_temp.act('A'); set local role authenticated;
select pg_temp.expect_error(format($$ select public.ai_request_subscription(%L, 0) $$, pg_temp.id('PASS')), 'Duração inválida');
select pg_temp.expect_error(format($$ select public.ai_request_subscription(%L, 25) $$, pg_temp.id('PASS')), 'Duração inválida');
select pg_temp.expect_error(format($$ select public.ai_request_subscription(%L, null) $$, pg_temp.id('PASS')), 'Duração inválida');
select pg_temp.expect_error(format($$ select public.ai_request_subscription(%L, 1) $$, pg_temp.id('RETIRED')), 'Plano não encontrado ou inativo');
select pg_temp.expect_error($$ select public.ai_request_subscription(gen_random_uuid(), 1) $$, 'Plano não encontrado ou inativo');
select pg_temp.expect_error(format($$ select public.ai_request_subscription(%L, 1) $$, pg_temp.id('FREE')), 'não requer subscrição');
-- The request table is read-only for members, and a member reads only their own request.
select pg_temp.expect_error($$ insert into public.ai_subscription_requests (user_id, plan_id) select id, plan_id from public.ai_subscription_requests limit 1 $$, 'permission denied');
select pg_temp.check((select count(*) = 1 from public.ai_subscription_requests), 'A reads A''s request');
select pg_temp.act('B');
select pg_temp.check((select count(*) = 0 from public.ai_subscription_requests), 'B does not read A''s request');
select set_config('request.jwt.claim.sub', '', true);
select pg_temp.expect_error(format($$ select public.ai_request_subscription(%L, 1) $$, pg_temp.id('PASS')), 'Não autorizado');
reset role;

-- ───────────────────────────── 2. Plans: the member cancels the request ─────────────────────────
select pg_temp.act('A'); set local role authenticated;
select set_config('test.R3', public.ai_cancel_my_request()::text, false);
reset role;
select pg_temp.check((pg_temp.j('R3') ->> 'success')::boolean, 'cancelling answers success');
select pg_temp.check((select status = 'cancelled' and handled_at is not null from public.ai_subscription_requests where id = (pg_temp.j('R1') ->> 'request_id')::uuid), 'the request is cancelled and stamped');
select pg_temp.act('A'); set local role authenticated;
select pg_temp.check((public.ai_cancel_my_request() ->> 'success')::boolean, 'cancelling with nothing pending still answers success');
select set_config('request.jwt.claim.sub', '', true);
select pg_temp.expect_error($$ select public.ai_cancel_my_request() $$, 'Não autorizado');
reset role;

-- ───────────────────────────── 3. Plans: staff activate after the bank transfer ─────────────────
-- A has an open AI session block: a new plan ends it, so the new allowance applies at once.
insert into public.ai_usage_sessions (user_id, expires_at) values (pg_temp.id('A'), now() + interval '4 hours');
select pg_temp.act('A'); set local role authenticated;
select set_config('test.R4', public.ai_request_subscription(pg_temp.id('PASS'), 2, 'transferência feita')::text, false);
select pg_temp.expect_error(format($$ select public.ai_admin_activate_subscription(%L, %L, 2) $$, pg_temp.id('A'), pg_temp.id('PASS')), 'Apenas administradores');
reset role;
select pg_temp.check(pg_temp.active_rows('A') = 0 and pg_temp.tier('A') = 'free', 'nothing is active before staff activate');
select pg_temp.act('S'); set local role authenticated;
select pg_temp.expect_error(format($$ select public.ai_admin_activate_subscription(%L, %L, 0) $$, pg_temp.id('A'), pg_temp.id('PASS')), 'Duração inválida');
select pg_temp.expect_error(format($$ select public.ai_admin_activate_subscription(%L, %L, 25) $$, pg_temp.id('A'), pg_temp.id('PASS')), 'Duração inválida');
select pg_temp.expect_error(format($$ select public.ai_admin_activate_subscription(%L, gen_random_uuid(), 1) $$, pg_temp.id('A')), 'Plano não encontrado');
select pg_temp.expect_error(format($$ select public.ai_admin_activate_subscription(gen_random_uuid(), %L, 1) $$, pg_temp.id('PASS')), 'Utilizador não encontrado');
select set_config('test.R5', public.ai_admin_activate_subscription(pg_temp.id('A'), pg_temp.id('PASS'), 2,
  (pg_temp.j('R4') ->> 'request_id')::uuid, pg_temp.id('CLAIM'), 'verificado')::text, false);
reset role;
select pg_temp.check((pg_temp.j('R5') ->> 'success')::boolean and (pg_temp.j('R5') ->> 'current_period_end')::timestamptz = now() + interval '2 months',
  'activation answers success and the end of the period: two monthly cycles from now');
select pg_temp.check((select status = 'active' and source = 'manual' and plan_id = pg_temp.id('PASS') and activated_by = pg_temp.id('S')
  and payment_claim_id = pg_temp.id('CLAIM') and note = 'verificado' and started_at = now() and current_period_start = now()
  and current_period_end = now() + interval '2 months' and stripe_subscription_id is null and cancel_at_period_end = false
  from public.ai_subscriptions where id = (pg_temp.j('R5') ->> 'subscription_id')::uuid),
  'the new row is an active manual subscription naming staff, the verified claim and the note');
select pg_temp.check((select status = 'approved' and handled_by = pg_temp.id('S') and handled_at is not null
  and subscription_id = (pg_temp.j('R5') ->> 'subscription_id')::uuid and handled_note = 'verificado'
  from public.ai_subscription_requests where id = (pg_temp.j('R4') ->> 'request_id')::uuid), 'the cited request is approved and linked to the subscription');
select pg_temp.check((select expires_at <= now() from public.ai_usage_sessions where user_id = pg_temp.id('A')), 'the open AI session block ends so the plan applies at once');
select pg_temp.check(pg_temp.wallet('A') = 120 and (select lifetime_purchased = 100 from public.ai_credit_wallets where id = pg_temp.id('A')), 'the included credits reach the wallet (20 free + 100)');
select pg_temp.check((select type = 'admin_grant' and amount = 100 and balance_after = 120 and reason = 'Créditos incluídos no plano Passaporte' and actor_id = pg_temp.id('S')
  from public.ai_credit_transactions where user_id = pg_temp.id('A')), 'the included credits are one admin_grant ledger row');
select pg_temp.check((select count(*) = 1 and bool_and(entity_type = 'ai_subscription' and entity_id = (pg_temp.j('R5') ->> 'subscription_id')::uuid
  and metadata ->> 'plan' = 'passaporte' and (metadata ->> 'cycles')::int = 2 and metadata ->> 'payment_claim_id' = pg_temp.id('CLAIM')::text and actor_id = pg_temp.id('S') and actor_role = 'admin')
  from public.financial_audit_logs where action = 'ai_subscription_activated'), 'the activation is audited with the plan, the cycles and the claim');
select pg_temp.check((select count(*) = 0 from public.worker_action_log), 'an admin is not a worker: nothing in the worker log');
select pg_temp.check(pg_temp.tier('A') = 'plus', 'entitlements: plus');

-- The same plan again while it runs EXTENDS the row (and grants the included credits again).
select set_config('test.END1', (select current_period_end::text from public.ai_subscriptions where id = (pg_temp.j('R5') ->> 'subscription_id')::uuid), false);
select pg_temp.act('S'); set local role authenticated;
select set_config('test.R6', public.ai_admin_activate_subscription(pg_temp.id('A'), pg_temp.id('PASS'), 1)::text, false);
reset role;
select pg_temp.check(pg_temp.j('R6') ->> 'subscription_id' = pg_temp.j('R5') ->> 'subscription_id', 'the same row is extended');
select pg_temp.check((select current_period_end = current_setting('test.END1')::timestamptz + interval '1 month' and note = 'verificado' and payment_claim_id = pg_temp.id('CLAIM')
  and activated_by = pg_temp.id('S') from public.ai_subscriptions where id = (pg_temp.j('R5') ->> 'subscription_id')::uuid),
  'one more cycle is added to the end; the note and the claim are kept');
select pg_temp.check(pg_temp.active_rows('A') = 1 and (select count(*) = 1 from public.ai_subscriptions where user_id = pg_temp.id('A')), 'still one row');
select pg_temp.check(pg_temp.wallet('A') = 220, 'the included credits are granted on the extension too');

-- Another plan CANCELS the running one and opens a new row; its length follows ITS interval (quarterly = 3 months).
select pg_temp.act('S'); set local role authenticated;
select set_config('test.R7', public.ai_admin_activate_subscription(pg_temp.id('A'), pg_temp.id('VISA'), 1)::text, false);
reset role;
select pg_temp.check((select status = 'cancelled' and cancelled_at = now() and cancelled_by = pg_temp.id('S')
  from public.ai_subscriptions where id = (pg_temp.j('R5') ->> 'subscription_id')::uuid), 'the old row is cancelled and stamped');
select pg_temp.check((select status = 'active' and plan_id = pg_temp.id('VISA') and current_period_end = now() + interval '3 months' and payment_claim_id is null and note is null
  from public.ai_subscriptions where id = (pg_temp.j('R7') ->> 'subscription_id')::uuid), 'the new row runs one quarterly cycle: three months');
select pg_temp.check(pg_temp.active_rows('A') = 1 and pg_temp.wallet('A') = 220 and pg_temp.tier('A') = 'premium', 'one active row, no included credits on Visa, entitlements: premium');

-- A lapsed period is not extended: a new row replaces it. A pending request for the plan is approved without being cited.
update public.ai_subscriptions set current_period_end = now() - interval '1 day' where id = (pg_temp.j('R7') ->> 'subscription_id')::uuid;
select pg_temp.act('A'); set local role authenticated;
select set_config('test.R8', public.ai_request_subscription(pg_temp.id('VISA'), 1)::text, false);
reset role;
select pg_temp.act('S'); set local role authenticated;
select set_config('test.R9', public.ai_admin_activate_subscription(pg_temp.id('A'), pg_temp.id('VISA'), 1)::text, false);
reset role;
select pg_temp.check(pg_temp.j('R9') ->> 'subscription_id' <> pg_temp.j('R7') ->> 'subscription_id', 'a lapsed row is replaced, not extended');
select pg_temp.check((select status = 'cancelled' from public.ai_subscriptions where id = (pg_temp.j('R7') ->> 'subscription_id')::uuid) and pg_temp.active_rows('A') = 1, 'the lapsed row is cancelled; one active row');
select pg_temp.check((select status = 'approved' and subscription_id = (pg_temp.j('R9') ->> 'subscription_id')::uuid from public.ai_subscription_requests
  where id = (pg_temp.j('R8') ->> 'request_id')::uuid), 'the member''s pending request for the plan is approved without being cited');

-- A worker holding ai_credits manages plans like an admin, and the worker log records it.
select pg_temp.act('W'); set local role authenticated;
select pg_temp.check((public.ai_admin_activate_subscription(pg_temp.id('N'), pg_temp.id('PASS'), 1) ->> 'success')::boolean, 'a worker with ai_credits activates');
reset role;
select pg_temp.check((select count(*) = 1 and bool_and(worker_id = pg_temp.id('W') and permission = 'ai_credits' and entity_type = 'ai_subscription')
  from public.worker_action_log where action = 'ai_subscription_activated'), 'the worker log records the activation');
select pg_temp.check((select actor_role = 'user' from public.financial_audit_logs where action = 'ai_subscription_activated' order by id desc limit 1), 'the audit names the worker as a plain user role');
select pg_temp.act('N'); set local role authenticated;
select pg_temp.expect_error(format($$ select public.ai_admin_activate_subscription(%L, %L, 1) $$, pg_temp.id('N'), pg_temp.id('PASS')), 'Apenas administradores');
reset role;

-- ───────────────────────────── 4. Plans: staff reject a request, staff cancel a subscription ─────
select pg_temp.act('B'); set local role authenticated;
select set_config('test.R10', public.ai_request_subscription(pg_temp.id('VISA'), 1)::text, false);
select pg_temp.expect_error(format($$ select public.ai_admin_reject_request(%L, 'x') $$, pg_temp.j('R10') ->> 'request_id'), 'Apenas administradores');
reset role;
select pg_temp.act('S'); set local role authenticated;
select pg_temp.check((public.ai_admin_reject_request((pg_temp.j('R10') ->> 'request_id')::uuid, 'sem pagamento') ->> 'success')::boolean, 'staff reject a pending request');
select set_config('test.R11', public.ai_admin_reject_request((pg_temp.j('R10') ->> 'request_id')::uuid)::text, false);
reset role;
select pg_temp.check((select status = 'rejected' and handled_by = pg_temp.id('S') and handled_at is not null and handled_note = 'sem pagamento'
  from public.ai_subscription_requests where id = (pg_temp.j('R10') ->> 'request_id')::uuid), 'the request is rejected with the note');
select pg_temp.check(not (pg_temp.j('R11') ->> 'success')::boolean and pg_temp.j('R11') ->> 'reason' = 'not_pending', 'rejecting twice answers not_pending (no error)');

select pg_temp.act('A'); set local role authenticated;
select pg_temp.expect_error(format($$ select public.ai_admin_cancel_subscription(%L, 'x') $$, pg_temp.id('A')), 'Apenas administradores');
reset role;
select pg_temp.act('S'); set local role authenticated;
select set_config('test.R12', public.ai_admin_cancel_subscription(pg_temp.id('A'), 'reembolso')::text, false);
reset role;
select pg_temp.check((pg_temp.j('R12') ->> 'success')::boolean and pg_temp.j('R12') ->> 'subscription_id' = pg_temp.j('R9') ->> 'subscription_id', 'staff cancel answers the subscription id');
select pg_temp.check((select status = 'cancelled' and cancelled_by = pg_temp.id('S') and cancelled_at = now() and note = 'reembolso'
  from public.ai_subscriptions where id = (pg_temp.j('R9') ->> 'subscription_id')::uuid), 'the row is cancelled, stamped, and the reason becomes the note');
select pg_temp.check((select count(*) = 1 and bool_and(metadata ->> 'reason' = 'reembolso' and entity_id = (pg_temp.j('R9') ->> 'subscription_id')::uuid)
  from public.financial_audit_logs where action = 'ai_subscription_cancelled'), 'the cancellation is audited');
select pg_temp.check(pg_temp.active_rows('A') = 0 and pg_temp.tier('A') = 'free', 'entitlements fall back to free at once');
select pg_temp.act('S'); set local role authenticated;
select set_config('test.R13', public.ai_admin_cancel_subscription(pg_temp.id('A'))::text, false);
reset role;
select pg_temp.check(not (pg_temp.j('R13') ->> 'success')::boolean and pg_temp.j('R13') ->> 'reason' = 'no_active_subscription', 'cancelling with nothing active answers no_active_subscription (no error)');
-- The staff cancel does not look at where the subscription came from, and calls no processor.
select pg_temp.act('S'); set local role authenticated;
select set_config('test.R14', public.ai_admin_activate_subscription(pg_temp.id('B'), pg_temp.id('PASS'), 1)::text, false);
reset role;
update public.ai_subscriptions set source = 'stripe', stripe_subscription_id = 'sub_1Test000009', stripe_customer_id = 'cus_1Test000009' where id = (pg_temp.j('R14') ->> 'subscription_id')::uuid;
select pg_temp.act('S'); set local role authenticated;
select pg_temp.check((public.ai_admin_cancel_subscription(pg_temp.id('B')) ->> 'success')::boolean, 'a row of any source is cancelled the same way');
reset role;
select pg_temp.check((select status = 'cancelled' and note is not distinct from null from public.ai_subscriptions where id = (pg_temp.j('R14') ->> 'subscription_id')::uuid), 'a null reason leaves the note as it was');

-- ───────────────────────────── 5. Credit packs: the member asks and cancels ─────────────────────
select pg_temp.act('C'); set local role authenticated;
select set_config('test.C1', public.ai_request_credit_purchase(pg_temp.id('P1'), '  quero créditos ')::text, false);
reset role;
select pg_temp.check((pg_temp.j('C1') ->> 'success')::boolean and pg_temp.j('C1') ->> 'package_name' = 'Panfilos 1'
  and (pg_temp.j('C1') ->> 'credits_amount')::int = 20 and (pg_temp.j('C1') ->> 'price_cents')::int = 300 and pg_temp.j('C1') ->> 'currency' = 'eur',
  'the answer names the pack, its credits, price and currency');
select pg_temp.check((select status = 'pending' and package_id = pg_temp.id('P1') and credits_amount = 20 and note = 'quero créditos' and transaction_id is null
  from public.ai_credit_purchase_requests where id = (pg_temp.j('C1') ->> 'request_id')::uuid), 'a pending request snapshots the credits and trims the note');
-- Asking again replaces the pending request in place.
select pg_temp.act('C'); set local role authenticated;
select set_config('test.C2', public.ai_request_credit_purchase(pg_temp.id('P2'))::text, false);
reset role;
select pg_temp.check(pg_temp.j('C2') ->> 'request_id' = pg_temp.j('C1') ->> 'request_id', 'asking again keeps the same request');
select pg_temp.check((select count(*) = 1 and bool_and(package_id = pg_temp.id('P2') and credits_amount = 40 and note is null)
  from public.ai_credit_purchase_requests where user_id = pg_temp.id('C') and status = 'pending'), 'the pending request now holds the other pack and its credits');
select pg_temp.act('C'); set local role authenticated;
select pg_temp.expect_error(format($$ select public.ai_request_credit_purchase(%L) $$, pg_temp.id('P3')), 'Pacote não encontrado ou inativo');
select pg_temp.expect_error($$ select public.ai_request_credit_purchase(gen_random_uuid()) $$, 'Pacote não encontrado ou inativo');
select pg_temp.expect_error($$ insert into public.ai_credit_purchase_requests (user_id, package_id, credits_amount) select user_id, package_id, 20 from public.ai_credit_purchase_requests limit 1 $$, 'permission denied');
select pg_temp.check((select count(*) = 1 from public.ai_credit_purchase_requests), 'A reads C''s request');
select pg_temp.act('D');
select pg_temp.check((select count(*) = 0 from public.ai_credit_purchase_requests), 'B does not read C''s request');
select set_config('request.jwt.claim.sub', '', true);
select pg_temp.expect_error(format($$ select public.ai_request_credit_purchase(%L) $$, pg_temp.id('P1')), 'Não autorizado');
reset role;

select pg_temp.act('C'); set local role authenticated;
select set_config('test.C3', public.ai_cancel_my_credit_request()::text, false);
select set_config('test.C4', public.ai_cancel_my_credit_request()::text, false);
reset role;
select pg_temp.check((pg_temp.j('C3') ->> 'success')::boolean and (pg_temp.j('C3') ->> 'cancelled')::boolean, 'cancelling a pending request answers cancelled true');
select pg_temp.check((pg_temp.j('C4') ->> 'success')::boolean and not (pg_temp.j('C4') ->> 'cancelled')::boolean, 'cancelling with nothing pending answers cancelled false');
select pg_temp.check((select status = 'cancelled' from public.ai_credit_purchase_requests where id = (pg_temp.j('C1') ->> 'request_id')::uuid), 'the request is cancelled');
select pg_temp.act('C'); set local role authenticated;
select set_config('request.jwt.claim.sub', '', true);
select pg_temp.expect_error($$ select public.ai_cancel_my_credit_request() $$, 'Não autorizado');
reset role;

-- ───────────────────────────── 6. Credit packs: staff fulfil after the bank transfer ────────────
-- C asks for Panfilos 1 (20 credits); the pack is then EDITED to 60. The request's snapshot is what is credited.
select pg_temp.act('C'); set local role authenticated;
select set_config('test.C5', public.ai_request_credit_purchase(pg_temp.id('P1'))::text, false);
select pg_temp.expect_error(format($$ select public.ai_admin_fulfill_credit_purchase(%L, %L, %L) $$, pg_temp.id('C'), pg_temp.id('P1'), pg_temp.j('C5') ->> 'request_id'), 'Apenas administradores');
reset role;
update public.ai_credit_packages set credits_amount = 60 where id = pg_temp.id('P1');
select pg_temp.act('S'); set local role authenticated;
select pg_temp.expect_error(format($$ select public.ai_admin_fulfill_credit_purchase(%L, gen_random_uuid(), null) $$, pg_temp.id('C')), 'Pacote não encontrado');
select pg_temp.expect_error(format($$ select public.ai_admin_fulfill_credit_purchase(gen_random_uuid(), %L, null) $$, pg_temp.id('P1')), 'Utilizador não encontrado');
select pg_temp.expect_error(format($$ select public.ai_admin_fulfill_credit_purchase(%L, %L, gen_random_uuid()) $$, pg_temp.id('C'), pg_temp.id('P1')), 'Pedido não encontrado, já processado ou cancelado');
select set_config('test.C6', public.ai_admin_fulfill_credit_purchase(pg_temp.id('C'), pg_temp.id('P1'), (pg_temp.j('C5') ->> 'request_id')::uuid, 'transferência ok')::text, false);
reset role;
select pg_temp.check((pg_temp.j('C6') ->> 'success')::boolean and (pg_temp.j('C6') ->> 'new_balance')::int = 40 and pg_temp.wallet('C') = 40
  and (select lifetime_purchased = 20 from public.ai_credit_wallets where id = pg_temp.id('C')), 'the quoted 20 credits are credited, not the edited 60');
select pg_temp.check((select type = 'purchase' and amount = 20 and balance_after = 40 and reason = 'Compra manual: Panfilos 1' and actor_id = pg_temp.id('S') and related_purchase_id is null
  from public.ai_credit_transactions where id = (pg_temp.j('C6') ->> 'transaction_id')::uuid), 'one purchase ledger row names staff and the pack');
select pg_temp.check((select status = 'approved' and handled_by = pg_temp.id('S') and handled_at is not null and handled_note = 'transferência ok'
  and transaction_id = (pg_temp.j('C6') ->> 'transaction_id')::uuid from public.ai_credit_purchase_requests where id = (pg_temp.j('C5') ->> 'request_id')::uuid),
  'the request is approved and linked to the ledger row');
select pg_temp.check((select count(*) = 1 and bool_and((metadata ->> 'credits_amount')::int = 20 and metadata ->> 'package_id' = pg_temp.id('P1')::text and entity_id = (pg_temp.j('C6') ->> 'transaction_id')::uuid)
  from public.financial_audit_logs where action = 'ai_credit_purchase_fulfilled'), 'the fulfilment is audited with the credited amount');
-- A second fulfilment of the same request is refused and credits nothing.
select pg_temp.act('S'); set local role authenticated;
select pg_temp.expect_error(format($$ select public.ai_admin_fulfill_credit_purchase(%L, %L, %L) $$, pg_temp.id('C'), pg_temp.id('P1'), pg_temp.j('C5') ->> 'request_id'), 'Pedido não encontrado, já processado ou cancelado');
reset role;
select pg_temp.check(pg_temp.wallet('C') = 40 and (select count(*) = 1 from public.ai_credit_transactions where user_id = pg_temp.id('C') and type = 'purchase'), 'nothing was credited twice');

-- A direct grant (no request cited, none pending) credits the pack as it is NOW.
select pg_temp.act('S'); set local role authenticated;
select set_config('test.C7', public.ai_admin_fulfill_credit_purchase(pg_temp.id('D'), pg_temp.id('P1'))::text, false);
reset role;
select pg_temp.check((pg_temp.j('C7') ->> 'success')::boolean and pg_temp.wallet('D') = 80, 'a direct grant credits the live pack (60) on top of the 20 free');
-- A direct grant with a matching pending request honours the request's snapshot and approves it.
select pg_temp.act('D'); set local role authenticated;
select set_config('test.C8', public.ai_request_credit_purchase(pg_temp.id('P2'))::text, false);
reset role;
update public.ai_credit_packages set credits_amount = 80 where id = pg_temp.id('P2');
select pg_temp.act('S'); set local role authenticated;
select set_config('test.C9', public.ai_admin_fulfill_credit_purchase(pg_temp.id('D'), pg_temp.id('P2'))::text, false);
reset role;
select pg_temp.check(pg_temp.wallet('D') = 120, 'the matching pending request''s snapshot (40) is credited, not the edited 80');
select pg_temp.check((select status = 'approved' and transaction_id = (pg_temp.j('C9') ->> 'transaction_id')::uuid
  from public.ai_credit_purchase_requests where id = (pg_temp.j('C8') ->> 'request_id')::uuid), 'and that request is approved');
-- A worker with ai_credits fulfils like an admin; the worker log records it.
select pg_temp.act('W'); set local role authenticated;
select pg_temp.check((public.ai_admin_fulfill_credit_purchase(pg_temp.id('N'), pg_temp.id('P2')) ->> 'success')::boolean, 'a worker with ai_credits fulfils');
reset role;
select pg_temp.check((select count(*) = 1 and bool_and(worker_id = pg_temp.id('W') and entity_type = 'ai_credit_transaction')
  from public.worker_action_log where action = 'ai_credit_purchase_fulfilled'), 'the worker log records the fulfilment');
select pg_temp.act('N'); set local role authenticated;
select pg_temp.expect_error(format($$ select public.ai_admin_fulfill_credit_purchase(%L, %L) $$, pg_temp.id('N'), pg_temp.id('P1')), 'Apenas administradores');
reset role;

-- ───────────────────────────── 7. Credit packs: staff reject a request ──────────────────────────
select pg_temp.act('D'); set local role authenticated;
select set_config('test.C10', public.ai_request_credit_purchase(pg_temp.id('P1'))::text, false);
select pg_temp.expect_error(format($$ select public.ai_admin_reject_credit_request(%L) $$, pg_temp.j('C10') ->> 'request_id'), 'Apenas administradores');
reset role;
select pg_temp.act('S'); set local role authenticated;
select pg_temp.check((public.ai_admin_reject_credit_request((pg_temp.j('C10') ->> 'request_id')::uuid, 'sem pagamento') ->> 'success')::boolean, 'staff reject a pending credit request');
select pg_temp.expect_error(format($$ select public.ai_admin_reject_credit_request(%L) $$, pg_temp.j('C10') ->> 'request_id'), 'Pedido não encontrado ou já processado');
reset role;
select pg_temp.check((select status = 'rejected' and handled_by = pg_temp.id('S') and handled_at is not null and handled_note = 'sem pagamento' and transaction_id is null
  from public.ai_credit_purchase_requests where id = (pg_temp.j('C10') ->> 'request_id')::uuid), 'the request is rejected with the note and credits nothing');
select pg_temp.check(pg_temp.wallet('D') = 120, 'D''s wallet is untouched by the rejection');

-- ───────────────────────────── 8. Who may call what ─────────────────────────────────────────────
-- The nine manual functions: members and staff reach them through the signed-in role, nobody else.
select pg_temp.check((select count(*) = 9 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in
  ('ai_request_subscription', 'ai_cancel_my_request', 'ai_admin_activate_subscription', 'ai_admin_cancel_subscription', 'ai_admin_reject_request',
   'ai_request_credit_purchase', 'ai_cancel_my_credit_request', 'ai_admin_fulfill_credit_purchase', 'ai_admin_reject_credit_request')
  and has_function_privilege('authenticated', p.oid, 'execute') and not has_function_privilege('anon', p.oid, 'execute')),
  'authenticated can execute and anon cannot');
select pg_temp.check((select count(*) = 0 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in
  ('ai_request_subscription', 'ai_cancel_my_request', 'ai_admin_activate_subscription', 'ai_admin_cancel_subscription', 'ai_admin_reject_request',
   'ai_request_credit_purchase', 'ai_cancel_my_credit_request', 'ai_admin_fulfill_credit_purchase', 'ai_admin_reject_credit_request')
  and (not p.prosecdef or not coalesce(p.proconfig, '{}'::text[]) @> array['search_path=pg_catalog, public'])),
  'all nine are security definers with the fixed search path');
set local role anon;
select pg_temp.expect_error($$ select public.ai_request_subscription(gen_random_uuid(), 1) $$, 'permission denied');
select pg_temp.expect_error($$ select public.ai_request_credit_purchase(gen_random_uuid()) $$, 'permission denied');
select pg_temp.expect_error($$ select * from public.ai_credit_purchase_requests $$, 'permission denied');
reset role;

select 'ALL MANUAL CHARACTERIZATION TESTS PASSED';
rollback;
