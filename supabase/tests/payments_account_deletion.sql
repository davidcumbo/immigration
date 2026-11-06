-- Card payments and the member's right to delete the account (the native app's account_delete_self, 20261105140000, which the
-- Privacy page promises: "Settings > Account > Delete account"). It is the production function, loaded into the disposable
-- database BEFORE the card migration as it is in production, and called as the member. Two questions:
--   1. What the deletion does to the card records (the cascade, the cleared references, the cancel of a card subscription).
--   2. What a money event that arrives AFTERWARDS does for a checkout whose member is gone: nothing is credited, nothing raises,
--      the event ends in a clear state and the staff are told once where a person must act.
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
create function pg_temp.check(p_ok boolean, p_label text) returns void language plpgsql as $$
begin
  if p_ok is not true then raise exception 'ASSERTION FAILED: %', p_label; end if;
end $$;
create function pg_temp.j(p_key text) returns jsonb language sql as $$ select current_setting('test.' || p_key)::jsonb $$;
create function pg_temp.sess(p_checkout uuid) returns text language sql immutable as $$ select 'cs_' || replace(p_checkout::text, '-', '') $$;
-- Pending provider cancels for one subscription id: the outbox keeps exactly one open row per subscription.
create function pg_temp.tasks(p_sub text) returns integer language sql as $$
  select count(*)::integer from public.payment_tasks where provider_subscription_id = p_sub and status = 'pending';
$$;
-- A checkout row as the begin function and the apply function would have left it. A completed one carries its time and, for a
-- plan, its subscription id; an open one carries its payment page.
create function pg_temp.mk(p_user text, p_purpose text, p_ref uuid, p_amount bigint, p_status text, p_sub text default null,
                           p_snapshot jsonb default '{}'::jsonb) returns uuid language plpgsql as $$
declare v uuid := gen_random_uuid();
begin
  insert into public.payment_checkouts (id, purpose, livemode, user_id, reference_id, amount_minor, currency, snapshot, status,
                                        provider_session_id, checkout_url, opened_at, completed_at, provider_subscription_id)
  values (v, p_purpose, true, pg_temp.id(p_user), p_ref, p_amount, 'usd', p_snapshot, p_status, pg_temp.sess(v),
          case when p_status = 'open' then 'https://pay.example/c/' || v::text end, now(),
          case when p_status = 'completed' then now() end, p_sub);
  return v;
end $$;
-- payment_apply_session with the facts of a paid, exact, live-mode session.
create function pg_temp.apply(p_checkout uuid, p_sub text default null) returns jsonb language plpgsql as $$
declare v_amount bigint := (select amount_minor from public.payment_checkouts where id = p_checkout);
begin
  return public.payment_apply_session(pg_temp.sess(p_checkout), 'paid', 'complete', v_amount, 'usd', true, p_sub, null, null, null, null);
end $$;
-- How many admins were told about one condition (the key carries the admin id: one row per admin).
create function pg_temp.told(p_kind text, p_ref text) returns integer language sql as $$
  select count(*)::integer from public.notifications where type = 'payment_alert' and dedupe_key like 'payment:' || p_kind || ':' || p_ref || ':%';
$$;
-- The member deletes the account: the production function, as the signed-in member.
create function pg_temp.delete_account(p_user text, p_key text) returns void language plpgsql as $$
begin
  perform pg_temp.act(p_user);
  execute 'set local role authenticated';
  perform set_config('test.' || p_key, public.account_delete_self()::text, false);
  execute 'reset role';
end $$;
grant execute on all functions in schema pg_temp to authenticated, service_role;

-- Members: A has a card plan and nothing queued, B a card plan whose cancel at the end of the period is already waiting, C paid a
-- credit pack by card, D has two payment pages open and has paid nothing, E is a bystander, X is the staff member who asked for the
-- refund of C's payment; S and T are the platform admins who must be told.
do $$
declare
  n text;
  v uuid;
begin
  foreach n in array array['A', 'B', 'C', 'D', 'E', 'X', 'S', 'T'] loop
    v := gen_random_uuid();
    perform set_config('test.' || n, v::text, false);
    insert into auth.users (id, email) values (v, lower(n) || '-' || left(v::text, 8) || '@payments.invalid');
    insert into public.profiles (id, full_name, role, created_at)
    values (v, 'User ' || n, case when n in ('S', 'T') then 'admin' else 'user' end, now() - interval '3 days');
  end loop;
  update public.ai_plans set included_credits = 100, currency = 'USD' where code = 'passaporte';
  perform set_config('test.PASS', (select id::text from public.ai_plans where code = 'passaporte'), false);
  insert into public.ai_credit_packages (name, credits_amount, price_cents, currency, sort_order) values ('Panfilos 1', 20, 300, 'usd', 1);
  perform set_config('test.P1', (select id::text from public.ai_credit_packages where name = 'Panfilos 1'), false);
end $$;

-- ───────────────────────────── 1. What the deletion does ─────────────────────────────────────────

-- A: a card plan, paid and running, its checkout completed. Nothing is queued yet.
select set_config('test.CK_A', pg_temp.mk('A', 'ai_plan', pg_temp.id('PASS'), 1499, 'completed', 'sub_delA00001')::text, false);
insert into public.ai_subscriptions (user_id, plan_id, status, current_period_end, source, provider_subscription_id, provider_customer_id)
values (pg_temp.id('A'), pg_temp.id('PASS'), 'active', now() + interval '20 days', 'card', 'sub_delA00001', 'cus_delA00001');
-- B: the same, with the member's own "cancel at the end of the period" already waiting in the outbox.
select set_config('test.CK_B', pg_temp.mk('B', 'ai_plan', pg_temp.id('PASS'), 1499, 'completed', 'sub_delB00001')::text, false);
insert into public.ai_subscriptions (user_id, plan_id, status, current_period_end, source, provider_subscription_id)
values (pg_temp.id('B'), pg_temp.id('PASS'), 'active', now() + interval '20 days', 'card', 'sub_delB00001');
select public.payment_enqueue_provider_cancel('sub_delB00001', true, 'member_cancel');
-- C: a paid credit pack, its purchase and credits, and a refund staff X asked for that is still waiting for HandyPay.
select set_config('test.CK_C', pg_temp.mk('C', 'credit_pack', pg_temp.id('P1'), 300, 'completed', null, '{"credits":20}')::text, false);
insert into public.ai_credit_wallets (id, balance, lifetime_purchased) values (pg_temp.id('C'), 40, 20);
insert into public.ai_credit_purchases (user_id, package_id, credits_amount, amount_cents, currency, status, checkout_id, provider_session_id)
values (pg_temp.id('C'), pg_temp.id('P1'), 20, 300, 'usd', 'completed', pg_temp.id('CK_C'), pg_temp.sess(pg_temp.id('CK_C')));
insert into public.payment_refunds (checkout_id, amount_minor, credits_action, reason, requested_by)
values (pg_temp.id('CK_C'), 300, 'claw_back_unspent', 'requested_by_customer', pg_temp.id('X'));
-- D: two open payment pages (a pack and a plan), nothing paid.
select set_config('test.CK_D1', pg_temp.mk('D', 'credit_pack', pg_temp.id('P1'), 300, 'open', null, '{"credits":20}')::text, false);
select set_config('test.CK_D2', pg_temp.mk('D', 'ai_plan', pg_temp.id('PASS'), 1499, 'open')::text, false);
-- E: a bystander with a running card plan: the deletion of the others must not touch it.
select set_config('test.CK_E', pg_temp.mk('E', 'ai_plan', pg_temp.id('PASS'), 1499, 'completed', 'sub_delE00001')::text, false);
insert into public.ai_subscriptions (user_id, plan_id, status, current_period_end, source, provider_subscription_id)
values (pg_temp.id('E'), pg_temp.id('PASS'), 'active', now() + interval '20 days', 'card', 'sub_delE00001');

select pg_temp.check(pg_temp.tasks('sub_delA00001') = 0 and pg_temp.tasks('sub_delB00001') = 1, 'before: A has nothing queued, B has its own cancel waiting');

-- (i) The call answers and does not abort, for a member of every kind.
select pg_temp.delete_account('A', 'DEL_A');
select pg_temp.check(pg_temp.j('DEL_A') ->> 'ok' = 'true' and pg_temp.j('DEL_A') ->> 'already' is null, 'i: account_delete_self answers ok for the member with a card plan');
select pg_temp.delete_account('B', 'DEL_B');
select pg_temp.delete_account('C', 'DEL_C');
select pg_temp.delete_account('D', 'DEL_D');
select pg_temp.delete_account('X', 'DEL_X');
select pg_temp.check(pg_temp.j('DEL_B') ->> 'ok' = 'true' and pg_temp.j('DEL_C') ->> 'ok' = 'true' and pg_temp.j('DEL_D') ->> 'ok' = 'true'
  and pg_temp.j('DEL_X') ->> 'ok' = 'true', 'i: and for the others, the one who paid a pack, the one who paid nothing and the staff member');
select pg_temp.check((select count(*) = 5 from public.account_deletions where user_id in (pg_temp.id('A'), pg_temp.id('B'), pg_temp.id('C'), pg_temp.id('D'), pg_temp.id('X'))),
  'i: the five accounts are recorded as deleted');
select pg_temp.check((select full_name = 'Conta eliminada' and status = 'deactivated' from public.profiles where id = pg_temp.id('A')),
  'i: the profile stays, anonymised, for the ledgers that point at it');

-- (ii) The card subscription is gone and HandyPay is told, exactly once, to stop billing it (S9).
select pg_temp.check(not exists (select 1 from public.ai_subscriptions where user_id in (pg_temp.id('A'), pg_temp.id('B'))), 'ii: both card subscription rows are gone');
select pg_temp.check(pg_temp.tasks('sub_delA00001') = 1, 'ii: exactly one pending provider cancel for A''s subscription');
select pg_temp.check((select kind = 'cancel_subscription' and reason = 'row_deleted' and not at_period_end and livemode is true
  from public.payment_tasks where provider_subscription_id = 'sub_delA00001' and status = 'pending'),
  'ii: it is an immediate cancel, with the key mode read from the checkout, filed under the deletion');
select pg_temp.check(pg_temp.tasks('sub_delB00001') = 1, 'ii: still exactly one for B, whose own cancel was already waiting');
select pg_temp.check((select reason = 'member_cancel' and at_period_end from public.payment_tasks where provider_subscription_id = 'sub_delB00001' and status = 'pending'),
  'ii: the waiting one stands as it was (a cancel at the end of the paid period; no second row)');

-- (iii) The payment records stay, without the link to the person (ON DELETE SET NULL cleared by the function).
select pg_temp.check((select count(*) = 4 and bool_and(user_id is null) and bool_and(status in ('completed', 'open'))
  from public.payment_checkouts where id in (pg_temp.id('CK_A'), pg_temp.id('CK_B'), pg_temp.id('CK_C'), pg_temp.id('CK_D1'))),
  'iii: the checkouts of the deleted members still exist, with user_id NULL and their status');
select pg_temp.check((select status = 'completed' and provider_subscription_id = 'sub_delA00001' and amount_minor = 1499 from public.payment_checkouts where id = pg_temp.id('CK_A')),
  'iii: and what makes them evidence (status, amount, the subscription and session ids) is untouched');
select pg_temp.check((select count(*) = 1 and bool_and(requested_by is null) from public.payment_refunds where checkout_id = pg_temp.id('CK_C')),
  'iii: the refund row stays; the staff member who asked for it is no longer linked');
select pg_temp.check((select user_id is not distinct from pg_temp.id('E') from public.payment_checkouts where id = pg_temp.id('CK_E'))
  and exists (select 1 from public.ai_subscriptions where user_id = pg_temp.id('E')) and pg_temp.tasks('sub_delE00001') = 0,
  'iii: the bystander E keeps the link, the subscription and no cancel');
-- What a hard delete would have cascaded goes: the card purchase, the credits, their ledger.
select pg_temp.check(not exists (select 1 from public.ai_credit_purchases where user_id = pg_temp.id('C'))
  and not exists (select 1 from public.ai_credit_wallets where id = pg_temp.id('C'))
  and not exists (select 1 from public.ai_credit_transactions where user_id = pg_temp.id('C')), 'iii: the card purchase and the credits of the deleted member are gone with the account');
-- Asking again changes nothing.
select pg_temp.delete_account('A', 'DEL_A2');
select pg_temp.check(pg_temp.j('DEL_A2') ->> 'already' = 'true' and pg_temp.tasks('sub_delA00001') = 1, 'a second call answers at once and queues nothing more');

-- ───────────────────────────── 2. Money events that arrive after the deletion ────────────────────
-- None of them may credit anything, raise, or wait to be retried: each ends in a clear state, and the staff (S and T) are told
-- once where a person must act. A statement that raised would abort this whole file.

-- A page D left open is paid after the account is gone (the amount is exact, the key mode is right).
select set_config('test.AP_D1', pg_temp.apply(pg_temp.id('CK_D1'))::text, false);
select pg_temp.check(pg_temp.j('AP_D1') ->> 'ok' = 'false' and pg_temp.j('AP_D1') ->> 'review_reason' = 'user_gone',
  'iv: a credit pack paid after the deletion goes to review, reason user_gone');
select pg_temp.check((select status = 'review' and review_reason = 'user_gone' and checkout_url is null from public.payment_checkouts where id = pg_temp.id('CK_D1')),
  'iv: and the checkout says so, without a payment link');
select pg_temp.check(not exists (select 1 from public.ai_credit_purchases where checkout_id = pg_temp.id('CK_D1'))
  and not exists (select 1 from public.ai_credit_wallets where id = pg_temp.id('D'))
  and not exists (select 1 from public.ai_credit_transactions where user_id = pg_temp.id('D')),
  'iv: nothing is credited, and no wallet is made for a member who is gone');
select pg_temp.check(pg_temp.told('review', pg_temp.id('CK_D1')::text) = 2, 'iv: both admins are told, once each');
select pg_temp.check(pg_temp.apply(pg_temp.id('CK_D1')) ->> 'review_reason' = 'user_gone' and pg_temp.told('review', pg_temp.id('CK_D1')::text) = 2,
  'iv: the same payment seen again (webhook, then sweeper) gives the same answer and rings nobody twice');

-- A plan page D left open is paid: the subscription HandyPay now bills is cancelled, and no plan is given to a member who is gone.
select set_config('test.AP_D2', pg_temp.apply(pg_temp.id('CK_D2'), 'sub_delD00001')::text, false);
select pg_temp.check(pg_temp.j('AP_D2') ->> 'review_reason' = 'user_gone', 'iv: a plan paid after the deletion goes to review, reason user_gone');
select pg_temp.check(not exists (select 1 from public.ai_subscriptions where user_id = pg_temp.id('D'))
  and not exists (select 1 from public.payment_subscription_periods where provider_subscription_id = 'sub_delD00001'),
  'iv: no plan and no paid period is created');
select pg_temp.check(pg_temp.tasks('sub_delD00001') = 1
  and (select reason = 'review_user_gone' and not at_period_end from public.payment_tasks where provider_subscription_id = 'sub_delD00001'),
  'iv: and exactly one immediate cancel is queued, so HandyPay stops billing someone who left');
select pg_temp.check(pg_temp.told('review', pg_temp.id('CK_D2')::text) = 2, 'iv: the staff are told once');

-- A's renewal arrives from HandyPay although the subscription row went with the account (the cancel had not run yet).
select set_config('test.REN_A', public.payment_apply_subscription('sub_delA00001', 'active', now(), now() + interval '30 days', false, 1499, 'usd', 1, true)::text, false);
select pg_temp.check(pg_temp.j('REN_A') ->> 'ok' = 'false' and pg_temp.j('REN_A') ->> 'reason' = 'mismatch' and pg_temp.j('REN_A') ->> 'review_reason' = 'user_gone',
  'iv: a renewal for a deleted member''s subscription is a review with a reason, not an unknown subscription that is retried for a day and then fails');
select pg_temp.check(not exists (select 1 from public.ai_subscriptions where user_id = pg_temp.id('A'))
  and not exists (select 1 from public.payment_subscription_periods where provider_subscription_id = 'sub_delA00001')
  and not exists (select 1 from public.ai_credit_wallets where id = pg_temp.id('A')), 'iv: the renewal extends nothing and grants nothing');
select pg_temp.check(pg_temp.tasks('sub_delA00001') = 1, 'iv: the cancel is still exactly one');
select pg_temp.check((select status = 'completed' and review_reason = 'user_gone' from public.payment_checkouts where id = pg_temp.id('CK_A')),
  'iv: the paid checkout keeps its status and gains the reason');
select pg_temp.check(pg_temp.told('review', pg_temp.id('CK_A')::text) = 2, 'iv: the staff are told once');
select pg_temp.check(public.payment_apply_subscription('sub_delA00001', 'active', now(), now() + interval '30 days', false, 1499, 'usd', 1, true) ->> 'review_reason' = 'user_gone'
  and pg_temp.told('review', pg_temp.id('CK_A')::text) = 2, 'iv: the same renewal seen again rings nobody twice');
-- B's subscription: the same, and the cancel the member had already asked for is the one that stands.
select pg_temp.check(public.payment_apply_subscription('sub_delB00001', 'active', now(), now() + interval '30 days', false, 1499, 'usd', 1, true) ->> 'review_reason' = 'user_gone'
  and pg_temp.tasks('sub_delB00001') = 1, 'iv: B''s renewal is a review too, and still exactly one cancel');
-- The cancel runs at HandyPay, which tells us the subscription ended: that is simply done, not an event to retry and then report.
select pg_temp.check(public.payment_apply_subscription('sub_delB00001', 'canceled', now() - interval '10 days', now(), false, 1499, 'usd', 1, true)
  = jsonb_build_object('ok', true, 'result', 'ended', 'subscription_id', null),
  'iv: HandyPay saying the deleted member''s subscription ended is done');
-- An event that names a subscription we never had is still the old answer (it may overtake the session event that makes it ours).
select pg_temp.check(public.payment_apply_subscription('sub_neverheard1', 'active', now(), now() + interval '30 days', false, 1499, 'usd', 1, true) ->> 'reason' = 'unknown_subscription',
  'a subscription with no checkout of ours is still unknown');

-- A refund HandyPay reports for C's pack (the member is gone): flagged for staff, nothing reversed on its own.
select pg_temp.check(public.payment_flag_reversal(pg_temp.id('CK_C'), 'refund', 're_late0001') ->> 'result' = 'flagged', 'iv: a refund event for a deleted member''s payment is flagged');
select pg_temp.check((select status = 'completed' and review_reason = 'reversal_signal' and reversed_minor = 0 from public.payment_checkouts where id = pg_temp.id('CK_C')),
  'iv: the checkout keeps its status, carries the reason and nothing is reversed by an event');
select pg_temp.check(pg_temp.told('reversal', pg_temp.id('CK_C')::text || ':refund') = 2, 'iv: the staff are told once');
select pg_temp.check(public.payment_flag_reversal(pg_temp.id('CK_C'), 'refund', 're_late0001') ->> 'result' = 'noop' and pg_temp.told('reversal', pg_temp.id('CK_C')::text || ':refund') = 2,
  'iv: the same event again is a no-op');
-- A dispute on the same payment, and on A's plan payment: held without error, and the cancel is not doubled.
select pg_temp.check(public.payment_flag_reversal(pg_temp.id('CK_C'), 'dispute_opened', 'dp_late0001') ->> 'result' = 'held'
  and pg_temp.told('reversal', pg_temp.id('CK_C')::text || ':dispute_opened') = 2, 'iv: a dispute on a deleted member''s payment is held and the staff are told once');
select pg_temp.check(public.payment_flag_reversal(pg_temp.id('CK_A'), 'dispute_opened', 'dp_late0002') ->> 'result' = 'held'
  and pg_temp.tasks('sub_delA00001') = 1 and not exists (select 1 from public.ai_subscriptions where user_id = pg_temp.id('A')),
  'iv: a dispute on a deleted member''s plan is held; the cancel stays one and no subscription reappears');
-- The refund staff X had asked for settles after X and the buyer are gone: no credits left to take back, and no error.
select pg_temp.check(public.payment_finish_refund((select id from public.payment_refunds where checkout_id = pg_temp.id('CK_C')), 'succeeded', 're_late0002') ->> 'state' = 'succeeded',
  'iv: the refund settles');
select pg_temp.check((select status = 'refunded' and reversed_minor = 300 from public.payment_checkouts where id = pg_temp.id('CK_C'))
  and (select credits_taken_back = 0 and requested_by is null from public.payment_refunds where checkout_id = pg_temp.id('CK_C'))
  and not exists (select 1 from public.ai_credit_wallets where id = pg_temp.id('C')),
  'iv: the payment is refunded, nothing was taken back from a wallet that no longer exists');
select pg_temp.check(pg_temp.apply(pg_temp.id('CK_C')) ->> 'result' = 'already_handled' and not exists (select 1 from public.ai_credit_wallets where id = pg_temp.id('C')),
  'iv: and the same payment applied again credits nothing');

-- The bystander was never touched.
select pg_temp.check((select user_id = pg_temp.id('E') and status = 'completed' and review_reason is null from public.payment_checkouts where id = pg_temp.id('CK_E'))
  and exists (select 1 from public.ai_subscriptions where user_id = pg_temp.id('E') and status = 'active') and pg_temp.tasks('sub_delE00001') = 0
  and not exists (select 1 from public.notifications where type = 'payment_alert' and dedupe_key like '%' || pg_temp.id('CK_E')::text || '%'),
  'E is untouched: link, subscription, no cancel, no alert');

select 'ALL PAYMENTS ACCOUNT DELETION TESTS PASSED';
rollback;
