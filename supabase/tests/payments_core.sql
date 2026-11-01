-- The card-payment database core (20261101090000_payments_core.sql): the gate and the catalog, the member's
-- side of a checkout, the Worker's side (attach, fail, resolve, throttle), the money functions (apply a session,
-- apply a subscription period), the reversal flag with its deterministic hold, and the refund settlement.
-- Runs in BEGIN ... ROLLBACK on a DISPOSABLE database (supabase/tests/run_relocation_db_tests.sh) after the
-- relocation shim, the real platform text-safety triggers and the migration. The Ads functions the payment
-- functions call are late-bound in the migration (the Ads migration owns them), so this suite stands in for
-- them with stubs of the EXACT signatures of the contract (DESIGN-FINAL 12.3) that record every call.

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
create function pg_temp.tasks(p_sub text) returns integer language sql as $$
  select count(*)::integer from public.payment_tasks where provider_subscription_id = p_sub and status = 'pending';
$$;
create function pg_temp.calls(p_fn text) returns integer language plpgsql as $$
begin
  return (select count(*)::integer from public.ads_stub_calls where fn = p_fn);
end $$;
-- The reason the gate gives (OPEN when it is open), for the signed-in test user.
create function pg_temp.gate(p_user text, p_purpose text, p_item uuid, p_account uuid default null) returns text language plpgsql as $$
declare v text;
begin
  perform pg_temp.act(p_user);
  select coalesce(g.reason, 'OPEN') into v from public.payment_card_gate(p_purpose, p_item, p_account) g;
  return v;
end $$;
-- Everything the gate looks at, open for credit packs P1 and P2 and the plans PASS and VISA.
create function pg_temp.open_card(p_mode text default 'on') returns void language plpgsql as $$
begin
  update public.payment_settings set card_mode = p_mode, card_purposes = array['credit_pack', 'ai_plan', 'ad_deposit'],
         card_currencies = array['usd'], min_account_age_hours = 24, replace_manual_max_days = 3, renewal_confirm_hours = 3;
  insert into public.payment_card_items (purpose, item_id, enabled)
  select 'credit_pack', pg_temp.id(k), true from unnest(array['P1', 'P2']) k
  on conflict (purpose, item_id) do update set enabled = true;
  insert into public.payment_card_items (purpose, item_id, enabled)
  select 'ai_plan', pg_temp.id(k), true from unnest(array['PASS', 'VISA']) k
  on conflict (purpose, item_id) do update set enabled = true;
  update public.payment_provider_state set status = 'ok', code = null, degraded_until = null, webhook_active = true, checked_at = now();
end $$;
-- A checkout row as the begin function would have left it, then attached: returns its id. The session id is derived
-- from the row id so a test can name it.
create function pg_temp.mk(p_user text, p_purpose text, p_ref uuid, p_amount bigint, p_snapshot jsonb default '{}'::jsonb,
                           p_live boolean default true, p_status text default 'open') returns uuid language plpgsql as $$
declare v uuid := gen_random_uuid();
begin
  insert into public.payment_checkouts (id, purpose, livemode, user_id, reference_id, amount_minor, currency, snapshot, status,
                                        provider_session_id, checkout_url, opened_at)
  values (v, p_purpose, p_live, case when p_user is null then null else pg_temp.id(p_user) end, p_ref, p_amount, 'usd', p_snapshot, p_status,
          case when p_status in ('open', 'expired', 'completed') then pg_temp.sess(v) end,
          case when p_status = 'open' then 'https://pay.example/c/' || v::text end, now());
  return v;
end $$;
create function pg_temp.sess(p_checkout uuid) returns text language sql immutable as $$ select 'cs_' || replace(p_checkout::text, '-', '') $$;
-- payment_apply_session with the facts of a paid, exact, live-mode session unless told otherwise.
create function pg_temp.apply(p_checkout uuid, p_pay text default 'paid', p_sess text default 'complete', p_amount bigint default -1,
                              p_currency text default 'usd', p_live boolean default true, p_sub text default null,
                              p_start timestamptz default null, p_end timestamptz default null) returns jsonb language plpgsql as $$
declare v_amount bigint := case when p_amount = -1 then (select amount_minor from public.payment_checkouts where id = p_checkout) else p_amount end;
begin
  return public.payment_apply_session(pg_temp.sess(p_checkout), p_pay, p_sess, v_amount, p_currency, p_live, p_sub, null, null, p_start, p_end);
end $$;
-- The DETAIL of the error a statement raises (the gate's reason rides there), or NULL when it raises none.
create function pg_temp.detail(p_sql text) returns text language plpgsql as $$
declare v text;
begin
  execute p_sql;
  return null;
exception when others then
  get stacked diagnostics v = pg_exception_detail;
  return v;
end $$;
create function pg_temp.co(p_checkout uuid) returns public.payment_checkouts language sql as $$
  select * from public.payment_checkouts where id = p_checkout
$$;
grant execute on all functions in schema pg_temp to authenticated, service_role;

-- The Ads functions the payment functions call, with the exact signatures of the contract. The tests steer
-- them with test.ads_* settings and read what was called from ads_stub_calls.
create table public.ads_stub_calls (n serial primary key, fn text not null, args jsonb not null default '{}'::jsonb);
create table public.ad_accounts (id uuid primary key default gen_random_uuid(), status text not null default 'active',
  verification_level text not null default 'VERIFIED', currency text not null default 'USD');
create function public.ads_can(p_account_id uuid, p_perm text) returns boolean language sql as $$
  select coalesce(current_setting('test.ads_can', true), 'on') = 'on' $$;
create function public.ads_setting_int(p_key text, p_default bigint) returns bigint language sql as $$ select p_default $$;
create function public.ads_flag(p_key text) returns boolean language sql as $$ select false $$;
create function public.ads_begin_deposit(p_account_id uuid, p_amount_cents bigint) returns jsonb language plpgsql as $$
declare v uuid := gen_random_uuid();
begin
  insert into public.ads_stub_calls (fn, args) values ('ads_begin_deposit', jsonb_build_object('payment_id', v, 'amount', p_amount_cents));
  return jsonb_build_object('payment_id', v, 'amount_cents', p_amount_cents, 'currency', 'USD', 'account_name', 'Stub');
end $$;
create function public.ads_attach_payment_session(p_payment_id uuid, p_session_id text) returns void language plpgsql as $$
begin
  insert into public.ads_stub_calls (fn, args) values ('ads_attach_payment_session', jsonb_build_object('payment_id', p_payment_id));
  if current_setting('test.ads_attach', true) = 'conflict' then
    raise exception 'ads: payment not found or already attached' using errcode = '22023';
  end if;
end $$;
create function public.ads_complete_deposit(p_payment_id uuid, p_session_id text, p_amount_cents bigint, p_currency text, p_payment_intent text)
returns jsonb language plpgsql as $$
begin
  insert into public.ads_stub_calls (fn, args) values ('ads_complete_deposit',
    jsonb_build_object('payment_id', p_payment_id, 'amount', p_amount_cents, 'currency', p_currency));
  return coalesce(nullif(current_setting('test.ads_complete', true), '')::jsonb, jsonb_build_object('ok', true, 'replayed', false));
end $$;
create function public.ads_expire_deposit(p_session_id text) returns void language sql as $$
  insert into public.ads_stub_calls (fn, args) values ('ads_expire_deposit', jsonb_build_object('session', p_session_id)) $$;
create function public.ads_fail_deposit(p_payment_id uuid) returns void language sql as $$
  insert into public.ads_stub_calls (fn, args) values ('ads_fail_deposit', jsonb_build_object('payment_id', p_payment_id)) $$;
create function public.ads_record_payment_reversal(p_payment_id uuid, p_total_reversed_cents bigint, p_kind text, p_provider_ref text)
returns jsonb language plpgsql as $$
begin
  insert into public.ads_stub_calls (fn, args) values ('ads_record_payment_reversal',
    jsonb_build_object('payment_id', p_payment_id, 'total', p_total_reversed_cents, 'kind', p_kind));
  return coalesce(nullif(current_setting('test.ads_reversal', true), '')::jsonb, jsonb_build_object('ok', true, 'replayed', false));
end $$;
create function public.ads_hold_account(p_payment_id uuid, p_kind text) returns jsonb language plpgsql as $$
begin
  insert into public.ads_stub_calls (fn, args) values ('ads_hold_account', jsonb_build_object('payment_id', p_payment_id, 'kind', p_kind));
  return jsonb_build_object('ok', true, 'previous_level', 'VERIFIED');
end $$;

-- Members: A, B, C (an account created just now), D (an unconfirmed e-mail), E to K; S and T are platform admins.
-- The plans are priced in USD (what the card engine allows in v1); the packs too; one pack is inactive.
do $$
declare
  n text;
  v uuid;
begin
  foreach n in array array['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'S', 'T'] loop
    v := gen_random_uuid();
    perform set_config('test.' || n, v::text, false);
    insert into auth.users (id, email) values (v, lower(n) || '-' || left(v::text, 8) || '@payments.invalid');
    insert into public.profiles (id, full_name, role, created_at)
    values (v, 'User ' || n, case when n in ('S', 'T') then 'admin' else 'user' end, case when n = 'C' then now() else now() - interval '3 days' end);
  end loop;
  update auth.users set email_confirmed_at = null where id = current_setting('test.D')::uuid;
  update public.ai_plans set included_credits = 100, currency = 'USD' where code = 'passaporte';
  update public.ai_plans set currency = 'USD' where code = 'visa';
  perform set_config('test.PASS', (select id::text from public.ai_plans where code = 'passaporte'), false);
  perform set_config('test.VISA', (select id::text from public.ai_plans where code = 'visa'), false);
  insert into public.ai_plans (code, name, price_amount, currency) values ('mystery', 'Mystery', 5, 'USD');
  perform set_config('test.MYST', (select id::text from public.ai_plans where code = 'mystery'), false);
  insert into public.ai_plans (code, name, price_amount, is_default) values ('gratuito', 'Gratuito', 0, true);
  perform set_config('test.FREE', (select id::text from public.ai_plans where code = 'gratuito'), false);
  insert into public.ai_credit_packages (name, credits_amount, price_cents, currency, sort_order) values ('Panfilos 1', 20, 300, 'usd', 1);
  insert into public.ai_credit_packages (name, credits_amount, price_cents, currency, sort_order) values ('Panfilos 2', 40, 600, 'usd', 2);
  insert into public.ai_credit_packages (name, credits_amount, price_cents, currency, is_active, sort_order) values ('Panfilos 3', 60, 900, 'usd', false, 3);
  insert into public.ai_credit_packages (name, credits_amount, price_cents, currency, sort_order) values ('Euro pack', 20, 300, 'eur', 4);
  perform set_config('test.P1', (select id::text from public.ai_credit_packages where name = 'Panfilos 1'), false);
  perform set_config('test.P2', (select id::text from public.ai_credit_packages where name = 'Panfilos 2'), false);
  perform set_config('test.P3', (select id::text from public.ai_credit_packages where name = 'Panfilos 3'), false);
  perform set_config('test.PEUR', (select id::text from public.ai_credit_packages where name = 'Euro pack'), false);
  insert into public.ad_accounts default values;
  perform set_config('test.ACCT', (select id::text from public.ad_accounts limit 1), false);
end $$;

-- ───────────────────────────── 1. Nothing opens by itself ──────────────────────────────────────
select pg_temp.check((select card_mode = 'off' and card_purposes = '{}' and card_currencies = array['usd'] and min_account_age_hours = 24
  and reuse_minutes = 30 and renewal_confirm_hours = 3 and replace_manual_max_days = 3 from public.payment_settings),
  'the switch panel is seeded closed: mode off, no purpose, usd only');
select pg_temp.check((select count(*) = 0 from public.payment_card_items where enabled), 'no item is enabled for card');
select pg_temp.check((select status = 'unknown' and webhook_active is null and checked_at is null from public.payment_provider_state),
  'the provider state starts unknown, never polled');
select pg_temp.check((select count(*) = 1 from public.payment_settings) and (select count(*) = 1 from public.payment_provider_state),
  'both singletons hold exactly one row');
select pg_temp.expect_error($$ insert into public.payment_settings (id) values (false) $$, 'check|violates');
-- The CHECK helper refuses a NULL element in a list (S14): bool_and over `c ~ ...` alone would ignore it.
select pg_temp.check(public.payment_is_currency_list(array['usd']) and not public.payment_is_currency_list(array['usd', null])
  and not public.payment_is_currency_list(array['USD']) and not public.payment_is_currency_list('{}'::text[]),
  'a currency list is lower-case three letters, never empty, never holds a NULL');
select pg_temp.expect_error($$ update public.payment_settings set card_currencies = array['usd', null]::text[] $$, 'check|violates');
select pg_temp.expect_error($$ update public.payment_settings set card_currencies = array['usd', 'eur'] $$, 'check|violates');
select pg_temp.expect_error($$ update public.payment_settings set card_purposes = array['credit_pack', null]::text[] $$, 'check|violates');
select pg_temp.expect_error($$ update public.payment_settings set card_purposes = array['donation'] $$, 'check|violates');
select pg_temp.expect_error($$ update public.payment_settings set card_mode = 'maybe' $$, 'check|violates');

-- ───────────────────────────── 2. The internal helpers ─────────────────────────────────────────
select pg_temp.check(public.payment_minor_units('usd') = 2 and public.payment_minor_units('XOF') = 0 and public.payment_minor_units('zzz') is null
  and public.payment_minor_units(null) is null, 'minor units come from the currency table, either case, NULL when unknown');
-- R4b guard: the member variant raises a token, the staff variant a Portuguese sentence, and only a PAID card row counts.
select public.payment_assert_no_card_subscription(pg_temp.id('A'), true);   -- no subscription: the guard passes
insert into public.ai_subscriptions (user_id, plan_id, status, current_period_end, source, provider_subscription_id)
values (pg_temp.id('A'), pg_temp.id('PASS'), 'active', now() + interval '10 days', 'card', 'sub_guard0001');
select pg_temp.expect_error(format($$ select public.payment_assert_no_card_subscription(%L, true) $$, pg_temp.id('A')), '^already_subscribed_by_card$');
select pg_temp.expect_error(format($$ select public.payment_assert_no_card_subscription(%L) $$, pg_temp.id('A')), 'subscrição por cartão ativa');
update public.ai_subscriptions set current_period_end = now() - interval '1 day' where provider_subscription_id = 'sub_guard0001';
select public.payment_assert_no_card_subscription(pg_temp.id('A'), true);   -- a lapsed card row is not paid time: the guard passes
update public.ai_subscriptions set current_period_end = now() + interval '10 days', source = 'manual', provider_subscription_id = null
 where user_id = pg_temp.id('A');
select public.payment_assert_no_card_subscription(pg_temp.id('A'), true);   -- a manual row never trips the card guard
delete from public.ai_subscriptions where user_id = pg_temp.id('A');
-- The outbox: one open row per subscription, a diagnostic word that is not one is dropped, NULL id is a no-op.
select public.payment_enqueue_provider_cancel('sub_outbox0001', false, 'replaced');
select public.payment_enqueue_provider_cancel('sub_outbox0001', true, 'again');
select public.payment_enqueue_provider_cancel('sub_outbox0002', false, 'Bad Reason!');
select public.payment_enqueue_provider_cancel(null, false, 'x');
select pg_temp.check(pg_temp.tasks('sub_outbox0001') = 1, 'asking twice is the same cancel request');
select pg_temp.check((select reason = 'replaced' and not at_period_end from public.payment_tasks where provider_subscription_id = 'sub_outbox0001'),
  'the first request wins');
select pg_temp.check((select reason is null from public.payment_tasks where provider_subscription_id = 'sub_outbox0002'),
  'a reason that is not a diagnostic word is not stored');
select pg_temp.check((select count(*) = 2 from public.payment_tasks), 'a NULL subscription id enqueues nothing');
update public.payment_tasks set status = 'done', done_at = now() where provider_subscription_id = 'sub_outbox0001';
select public.payment_enqueue_provider_cancel('sub_outbox0001', false, 'later');
select pg_temp.check(pg_temp.tasks('sub_outbox0001') = 1, 'once the first is done, a new request opens a new row');
-- Included credits: nothing for a plan without any, the plan's amount straight to the wallet and the ledger otherwise.
select pg_temp.check(public.payment_grant_included_credits(pg_temp.id('B'), (select p from public.ai_plans p where code = 'visa'), 'visa') = 0
  and not exists (select 1 from public.ai_credit_transactions where user_id = pg_temp.id('B')), 'a plan with no included credits grants nothing');
select pg_temp.check(public.payment_grant_included_credits(pg_temp.id('B'), (select p from public.ai_plans p where code = 'passaporte'), 'Créditos teste') = 100
  and pg_temp.wallet('B') = 120, 'the included credits land on the wallet (20 free + 100)');
select pg_temp.check((select type = 'purchase' and amount = 100 and balance_after = 120 and reason = 'Créditos teste'
  from public.ai_credit_transactions where user_id = pg_temp.id('B')), 'and on the ledger as a purchase row');
-- Notifications to the admins: one per admin and condition, and the same condition twice rings once.
select public.payment_notify_admins('review', 'ref-1', 'Título', 'Corpo');
select public.payment_notify_admins('review', 'ref-1', 'Título', 'Corpo');
select public.payment_notify_admins('review', 'ref-2', 'Título', 'Corpo');
select public.payment_notify_admins('Bad Kind', 'ref-1', null, null);
select pg_temp.check((select count(*) = 2 from public.notifications where user_id = pg_temp.id('S') and type = 'payment_alert' and dedupe_key like 'payment:review:%'),
  'admin S has one notification per condition (ref-1 once, ref-2 once)');
select pg_temp.check((select count(*) = 2 from public.notifications where user_id = pg_temp.id('T') and type = 'payment_alert' and dedupe_key like 'payment:review:%'),
  'and so does the second admin T: the dedupe key carries the admin id');
select pg_temp.check((select count(*) = 0 from public.notifications where user_id in (pg_temp.id('A'), pg_temp.id('B')) and type = 'payment_alert'),
  'members are never told');
select pg_temp.check((select count(*) = 1 from public.notifications where user_id = pg_temp.id('S') and dedupe_key like 'payment:unknown:%'),
  'a kind that is not a word is filed under unknown');
-- Deleting a card subscription (or the member, which cascades to it) tells HandyPay to stop billing it (S9).
insert into public.ai_subscriptions (user_id, plan_id, status, current_period_end, source, provider_subscription_id)
values (pg_temp.id('E'), pg_temp.id('PASS'), 'active', now() + interval '10 days', 'card', 'sub_delete0001');
delete from public.ai_subscriptions where provider_subscription_id = 'sub_delete0001';
select pg_temp.check(pg_temp.tasks('sub_delete0001') = 1 and (select reason = 'row_deleted' from public.payment_tasks where provider_subscription_id = 'sub_delete0001'),
  'deleting a card subscription enqueues the provider cancel');
insert into public.ai_subscriptions (user_id, plan_id, status, current_period_end, source)
values (pg_temp.id('E'), pg_temp.id('PASS'), 'active', now() + interval '10 days', 'manual');
delete from public.ai_subscriptions where user_id = pg_temp.id('E');
select pg_temp.check((select count(*) = 0 from public.payment_tasks where reason = 'row_deleted' and provider_subscription_id is distinct from 'sub_delete0001'),
  'deleting a manual subscription enqueues nothing');
insert into auth.users (id, email) values (gen_random_uuid(), 'gone@payments.invalid');
select set_config('test.GONE', (select id::text from auth.users where email = 'gone@payments.invalid'), false);
insert into public.profiles (id, full_name) values (pg_temp.id('GONE'), 'Gone');
insert into public.ai_subscriptions (user_id, plan_id, status, current_period_end, source, provider_subscription_id)
values (pg_temp.id('GONE'), pg_temp.id('PASS'), 'active', now() + interval '10 days', 'card', 'sub_cascade0001');
delete from public.profiles where id = pg_temp.id('GONE');
select pg_temp.check(pg_temp.tasks('sub_cascade0001') = 1, 'deleting the member cascades to the row and still enqueues the cancel');

-- ───────────────────────────── 3. The gate: every refusal, in its order ────────────────────────
select set_config('request.jwt.claim.sub', '', true);
select pg_temp.check((select g.reason = 'unauthorized' and not g.open from public.payment_card_gate('credit_pack', pg_temp.id('P1'), null) g),
  'nobody signed in: unauthorized');
select pg_temp.check(pg_temp.gate('A', 'credit_pack', pg_temp.id('P1')) = 'mode_off', 'mode off closes everything');
select pg_temp.open_card('admin');
select pg_temp.check(pg_temp.gate('A', 'credit_pack', pg_temp.id('P1')) = 'mode_admin_only', 'mode admin closes the public');
select pg_temp.check(pg_temp.gate('S', 'credit_pack', pg_temp.id('P1')) = 'OPEN', 'mode admin opens for a platform admin');
select pg_temp.open_card('on');
select pg_temp.check(pg_temp.gate('A', 'credit_pack', pg_temp.id('P1')) = 'OPEN', 'mode on opens a pack enabled for card');
select pg_temp.check((select g.open and g.amount_minor = 300 and g.currency = 'usd' and g.name_key = 'ai_credits' and (g.snapshot ->> 'credits')::int = 20
  from public.payment_card_gate('credit_pack', pg_temp.id('P1'), null) g), 'an open pack names its price, currency, key and the credits it buys');
update public.payment_settings set card_purposes = array['ai_plan'];
select pg_temp.check(pg_temp.gate('A', 'credit_pack', pg_temp.id('P1')) = 'purpose_off', 'a purpose that is not switched on is closed');
select pg_temp.check(pg_temp.gate('A', null, pg_temp.id('P1')) = 'purpose_off', 'a NULL purpose is never switched on');
update public.payment_settings set card_purposes = array['credit_pack', 'ai_plan', 'ad_deposit'];
-- The provider must be known healthy.
update public.payment_provider_state set status = 'unknown';
select pg_temp.check(pg_temp.gate('A', 'credit_pack', pg_temp.id('P1')) = 'provider_unhealthy', 'an unknown provider state closes the gate');
update public.payment_provider_state set status = 'degraded', degraded_until = now() + interval '5 minutes';
select pg_temp.check(pg_temp.gate('A', 'credit_pack', pg_temp.id('P1')) = 'provider_unhealthy', 'a degraded window that has not ended closes the gate');
update public.payment_provider_state set degraded_until = now() - interval '1 minute';
select pg_temp.check(pg_temp.gate('A', 'credit_pack', pg_temp.id('P1')) = 'OPEN', 'a degraded window that has ended reopens it');
update public.payment_provider_state set degraded_until = null;
select pg_temp.check(pg_temp.gate('A', 'credit_pack', pg_temp.id('P1')) = 'provider_unhealthy', 'a NULL degraded_until under degraded closes the gate');
update public.payment_provider_state set status = 'down', degraded_until = now() - interval '1 minute';
select pg_temp.check(pg_temp.gate('A', 'credit_pack', pg_temp.id('P1')) = 'provider_unhealthy', 'down is down, whatever the date');
select pg_temp.open_card('on');
update public.payment_provider_state set webhook_active = false;
select pg_temp.check(pg_temp.gate('A', 'credit_pack', pg_temp.id('P1')) = 'provider_unhealthy', 'an inactive webhook endpoint closes the gate');
update public.payment_provider_state set webhook_active = null;
select pg_temp.check(pg_temp.gate('A', 'credit_pack', pg_temp.id('P1')) = 'provider_unhealthy', 'a never-polled endpoint closes the gate');
select pg_temp.open_card('on');
update public.payment_provider_state set checked_at = now() - interval '2 hours';
select pg_temp.check(pg_temp.gate('A', 'credit_pack', pg_temp.id('P1')) = 'provider_unhealthy', 'a poll older than 75 minutes closes the gate');
update public.payment_provider_state set checked_at = null;
select pg_temp.check(pg_temp.gate('A', 'credit_pack', pg_temp.id('P1')) = 'provider_unhealthy', 'a NULL poll time closes the gate');
select pg_temp.open_card('on');
-- Five unusable authentic deliveries in a day and not one processed: HandyPay is talking and we cannot read it.
insert into public.payment_events (event_id, type, body_sha256, status, outcome)
select 'evt_unusable' || g, 'x', repeat('a', 64), 'ignored', '{"reason":"malformed"}'::jsonb from generate_series(1, 5) g;
select pg_temp.check(pg_temp.gate('A', 'credit_pack', pg_temp.id('P1')) = 'provider_unhealthy', 'five unusable deliveries and none processed close the gate');
insert into public.payment_events (event_id, type, body_sha256, status, processed_at) values ('evt_processed1', 'x', repeat('b', 64), 'done', now());
select pg_temp.check(pg_temp.gate('A', 'credit_pack', pg_temp.id('P1')) = 'OPEN', 'one processed delivery in the day reopens it');
delete from public.payment_events;
-- The account.
select pg_temp.check(pg_temp.gate('C', 'credit_pack', pg_temp.id('P1')) = 'account_too_new', 'an account younger than the minimum age is refused');
select pg_temp.check(pg_temp.gate('D', 'credit_pack', pg_temp.id('P1')) = 'account_unconfirmed', 'an unconfirmed e-mail is refused');
update public.profiles set created_at = now() where id = pg_temp.id('S');
select pg_temp.check(pg_temp.gate('S', 'credit_pack', pg_temp.id('P1')) = 'OPEN', 'a platform admin is exempt from the account age');
update public.profiles set created_at = now() - interval '3 days' where id = pg_temp.id('S');
-- The item.
select pg_temp.check(pg_temp.gate('A', 'credit_pack', pg_temp.id('P3')) = 'item_not_found', 'an inactive pack is not found');
select pg_temp.check(pg_temp.gate('A', 'credit_pack', gen_random_uuid()) = 'item_not_found', 'an unknown pack is not found');
select pg_temp.check(pg_temp.gate('A', 'credit_pack', null) = 'item_not_found', 'a NULL item is not found');
select pg_temp.check(pg_temp.gate('A', 'credit_pack', pg_temp.id('PEUR')) = 'item_not_enabled', 'a pack the owner has not enabled for card is closed');
insert into public.payment_card_items (purpose, item_id, enabled) values ('credit_pack', pg_temp.id('PEUR'), true);
select pg_temp.check(pg_temp.gate('A', 'credit_pack', pg_temp.id('PEUR')) = 'currency_not_allowed', 'a pack priced in a currency the owner allowed nowhere stays manual');
insert into public.ai_credit_packages (name, credits_amount, price_cents, currency, sort_order) values ('Franc pack', 20, 300, 'xof', 5);
insert into public.payment_card_items (purpose, item_id, enabled) select 'credit_pack', id, true from public.ai_credit_packages where name = 'Franc pack';
select pg_temp.check(pg_temp.gate('A', 'credit_pack', (select id from public.ai_credit_packages where name = 'Franc pack')) = 'currency_not_supported',
  'price_cents counts hundredths: a currency without two decimals cannot be charged from it');
update public.payment_card_items set enabled = false where item_id in (pg_temp.id('PEUR'), (select id from public.ai_credit_packages where name = 'Franc pack'));
-- Plans.
select pg_temp.check(pg_temp.gate('A', 'ai_plan', pg_temp.id('PASS')) = 'OPEN', 'an enabled plan opens');
select pg_temp.check((select g.amount_minor = 1499 and g.currency = 'usd' and g.name_key = 'ai_plus' and g.snapshot ->> 'tier' = 'plus'
  and g.snapshot ->> 'interval' = 'month' and (g.snapshot ->> 'interval_count')::int = 1 and (g.snapshot ->> 'included_credits')::int = 100
  from public.payment_card_gate('ai_plan', pg_temp.id('PASS'), null) g), 'a plan price becomes minor units: 14.99 is 1499, plus, monthly');
select pg_temp.check((select g.amount_minor = 7499 and g.name_key = 'ai_premium' and g.snapshot ->> 'interval' = 'month' and (g.snapshot ->> 'interval_count')::int = 3
  from public.payment_card_gate('ai_plan', pg_temp.id('VISA'), null) g), 'a quarterly plan is three months');
select pg_temp.check(pg_temp.gate('A', 'ai_plan', pg_temp.id('FREE')) = 'item_not_found', 'the free default plan is not for sale');
insert into public.payment_card_items (purpose, item_id, enabled) values ('ai_plan', pg_temp.id('MYST'), true);
select pg_temp.check(pg_temp.gate('A', 'ai_plan', pg_temp.id('MYST')) = 'plan_unmapped', 'a plan with no tier cannot name itself to the processor');
update public.ai_plans set price_amount = 14.9999 where code = 'passaporte';
select pg_temp.check(pg_temp.gate('A', 'ai_plan', pg_temp.id('PASS')) = 'price_not_representable', 'a price that is not a whole number of cents is refused');
update public.ai_plans set price_amount = 14.99 where code = 'passaporte';
insert into public.ai_subscriptions (user_id, plan_id, status, current_period_end, source, provider_subscription_id)
values (pg_temp.id('A'), pg_temp.id('PASS'), 'active', now() + interval '10 days', 'card', 'sub_gate00001');
select pg_temp.check(pg_temp.gate('A', 'ai_plan', pg_temp.id('PASS')) = 'already_subscribed', 'the same plan on a running card subscription is refused');
select pg_temp.check(pg_temp.gate('A', 'ai_plan', pg_temp.id('VISA')) = 'subscription_active', 'another plan over paid card time is refused (R4b)');
update public.ai_subscriptions set current_period_end = now() + interval '2 days' where user_id = pg_temp.id('A');
select pg_temp.check(pg_temp.gate('A', 'ai_plan', pg_temp.id('VISA')) = 'OPEN', 'paid time within the replacement window may be replaced');
update public.ai_subscriptions set current_period_end = now() - interval '1 day' where user_id = pg_temp.id('A');
select pg_temp.check(pg_temp.gate('A', 'ai_plan', pg_temp.id('PASS')) = 'OPEN', 'a lapsed row never flipped to expired is not paid time');
delete from public.ai_subscriptions where user_id = pg_temp.id('A');
-- Ads deposits: the advertiser, the account, and the currency of the account.
select pg_temp.check(pg_temp.gate('A', 'ad_deposit', null, pg_temp.id('ACCT')) = 'OPEN', 'an advertiser with billing rights on an active USD account may pay by card');
select pg_temp.check((select g.name_key = 'ads_balance' and g.currency = 'usd' and g.amount_minor is null
  from public.payment_card_gate('ad_deposit', null, pg_temp.id('ACCT')) g), 'the amount of a deposit is the one requested, not the gate''s');
select pg_temp.check(pg_temp.gate('A', 'ad_deposit', null, null) = 'forbidden', 'no account, no deposit');
select set_config('test.ads_can', 'off', true);
select pg_temp.check(pg_temp.gate('A', 'ad_deposit', null, pg_temp.id('ACCT')) = 'forbidden', 'without billing rights on the account: forbidden');
select set_config('test.ads_can', 'on', true);
update public.ad_accounts set verification_level = 'SUSPENDED';
select pg_temp.check(pg_temp.gate('A', 'ad_deposit', null, pg_temp.id('ACCT')) = 'forbidden', 'a suspended account cannot deposit');
update public.ad_accounts set verification_level = 'VERIFIED', currency = 'EUR';
select pg_temp.check(pg_temp.gate('A', 'ad_deposit', null, pg_temp.id('ACCT')) = 'currency_not_allowed', 'a EUR account stays manual-only while card is usd only');
update public.ad_accounts set currency = 'USD';

-- ───────────────────────────── 4. The catalog ──────────────────────────────────────────────────
select set_config('request.jwt.claim.sub', '', true);
select pg_temp.expect_error($$ select public.payment_card_catalog('credit_pack') $$, 'unauthorized');
select pg_temp.act('A');
select pg_temp.expect_error($$ select public.payment_card_catalog('donation') $$, '^invalid_argument$');
select pg_temp.expect_error($$ select public.payment_card_catalog(null) $$, '^invalid_argument$');
select set_config('test.CAT', public.payment_card_catalog('credit_pack')::text, false);
select pg_temp.check((pg_temp.j('CAT') ->> 'open')::boolean and not (pg_temp.j('CAT') ->> 'is_admin')::boolean
  and jsonb_array_length(pg_temp.j('CAT') -> 'items') = 4, 'a member sees the four active packs (the inactive one is hidden) and that card is open');
select pg_temp.check((select bool_and((i -> 'reason') = 'null'::jsonb) from jsonb_array_elements(pg_temp.j('CAT') -> 'items') i),
  'a member never sees a reason: it is stripped inside the function, not by the Worker');
select pg_temp.check((select (i ->> 'open')::boolean and (i ->> 'amount_minor')::bigint = 300 and i ->> 'currency' = 'usd'
  from jsonb_array_elements(pg_temp.j('CAT') -> 'items') i where (i ->> 'item_id')::uuid = pg_temp.id('P1')), 'an open item carries its price');
select pg_temp.check((select not (i ->> 'open')::boolean from jsonb_array_elements(pg_temp.j('CAT') -> 'items') i where (i ->> 'item_id')::uuid = pg_temp.id('PEUR')),
  'a pack not enabled for card is listed as closed');
select pg_temp.act('S');
select set_config('test.CAT', public.payment_card_catalog('credit_pack')::text, false);
select pg_temp.check((pg_temp.j('CAT') ->> 'is_admin')::boolean
  and (select i ->> 'reason' = 'item_not_enabled' from jsonb_array_elements(pg_temp.j('CAT') -> 'items') i where (i ->> 'item_id')::uuid = pg_temp.id('PEUR')),
  'an admin does see why an item is closed');
select pg_temp.act('A');
select set_config('test.CAT', public.payment_card_catalog('ai_plan')::text, false);
select pg_temp.check(jsonb_array_length(pg_temp.j('CAT') -> 'items') = 3 and (pg_temp.j('CAT') -> 'subscription' ->> 'card_active')::boolean = false,
  'the plan catalog lists the sellable plans and carries the card subscription state');
select set_config('test.CAT', public.payment_card_catalog('ad_deposit', pg_temp.id('ACCT'))::text, false);
select pg_temp.check(jsonb_array_length(pg_temp.j('CAT') -> 'items') = 1 and (pg_temp.j('CAT') -> 'ads' ->> 'min_cents')::int = 2000
  and (pg_temp.j('CAT') -> 'ads' ->> 'max_cents')::int = 1000000 and (pg_temp.j('CAT') -> 'ads' ->> 'manual_open')::boolean = false,
  'the Ads catalog is the one account and its deposit bounds');
-- Cost bound: a hundred packs still cost at most 25 gate evaluations.
insert into public.ai_credit_packages (name, credits_amount, price_cents, currency, sort_order)
select 'Bulk ' || g, 20, 300, 'usd', 100 + g from generate_series(1, 60) g;
select pg_temp.check(jsonb_array_length(public.payment_card_catalog('credit_pack') -> 'items') = 25, 'the catalog never lists more than 25 items');
delete from public.ai_credit_packages where name like 'Bulk %';

-- ───────────────────────────── 5. The member begins a card payment ─────────────────────────────
select pg_temp.open_card('on');
select set_config('request.jwt.claim.sub', '', true);
set local role authenticated;
select pg_temp.expect_error($$ select public.payment_begin_checkout('credit_pack', gen_random_uuid()) $$, 'unauthorized');
select pg_temp.act('A');
select pg_temp.expect_error($$ select public.payment_begin_checkout('donation') $$, '^invalid_argument$');
select pg_temp.expect_error($$ select public.payment_begin_checkout(null) $$, '^invalid_argument$');
select pg_temp.expect_error(format($$ select public.payment_begin_checkout('credit_pack', %L, null, null, null) $$, pg_temp.id('P1')), '^invalid_argument$');
select pg_temp.expect_error(format($$ select public.payment_begin_checkout('credit_pack', %L, null, null, false) $$, pg_temp.id('P1')), '^card_unavailable$');
select pg_temp.check(pg_temp.detail(format($$ select public.payment_begin_checkout('credit_pack', %L) $$, pg_temp.id('P3'))) = 'item_not_found',
  'a refused gate rides in the detail of card_unavailable');
select pg_temp.expect_error(format($$ select public.payment_begin_checkout('credit_pack', %L) $$, pg_temp.id('P3')), '^card_unavailable$');
reset role;
-- The first attempt: the price and the credits are read HERE and frozen in the row.
select pg_temp.act('A'); set local role authenticated;
select set_config('test.B1', public.payment_begin_checkout('credit_pack', pg_temp.id('P1'))::text, false);
reset role;
select pg_temp.check(not (pg_temp.j('B1') ->> 'reused')::boolean and (pg_temp.j('B1') ->> 'amount_minor')::bigint = 300 and pg_temp.j('B1') ->> 'currency' = 'usd'
  and (pg_temp.j('B1') ->> 'livemode')::boolean and pg_temp.j('B1') ->> 'name_key' = 'ai_credits' and (pg_temp.j('B1') -> 'snapshot' ->> 'credits')::int = 20
  and pg_temp.j('B1') -> 'checkout_url' = 'null'::jsonb, 'begin answers the frozen price, currency, key and credits, with no link yet');
select pg_temp.check((select status = 'creating' and user_id = pg_temp.id('A') and reference_id = pg_temp.id('P1') and purpose = 'credit_pack'
  and amount_minor = 300 and provider_session_id is null from public.payment_checkouts where id = (pg_temp.j('B1') ->> 'checkout_id')::uuid),
  'the row exists in `creating` BEFORE HandyPay is called');
-- The same click again, a few seconds later: the first attempt is still being made.
select pg_temp.act('A'); set local role authenticated;
select pg_temp.expect_error(format($$ select public.payment_begin_checkout('credit_pack', %L) $$, pg_temp.id('P1')), '^checkout_in_progress$');
reset role;
-- A `creating` row older than a minute never got a session: it is failed and a new attempt starts.
update public.payment_checkouts set created_at = now() - interval '2 minutes' where id = (pg_temp.j('B1') ->> 'checkout_id')::uuid;
select pg_temp.act('A'); set local role authenticated;
select set_config('test.B2', public.payment_begin_checkout('credit_pack', pg_temp.id('P1'))::text, false);
reset role;
select pg_temp.check(pg_temp.j('B2') ->> 'checkout_id' <> pg_temp.j('B1') ->> 'checkout_id'
  and (select status = 'failed' and failure_code = 'create_unconfirmed' from public.payment_checkouts where id = (pg_temp.j('B1') ->> 'checkout_id')::uuid),
  'a stale `creating` row is failed (create_unconfirmed) and a new one is made');
-- Attached, the attempt is payable: the next begin hands the SAME link back.
select public.payment_attach_session((pg_temp.j('B2') ->> 'checkout_id')::uuid, pg_temp.sess((pg_temp.j('B2') ->> 'checkout_id')::uuid), 'https://pay.example/c/abc');
select pg_temp.act('A'); set local role authenticated;
select set_config('test.B3', public.payment_begin_checkout('credit_pack', pg_temp.id('P1'))::text, false);
reset role;
select pg_temp.check((pg_temp.j('B3') ->> 'reused')::boolean and pg_temp.j('B3') ->> 'checkout_id' = pg_temp.j('B2') ->> 'checkout_id'
  and pg_temp.j('B3') ->> 'checkout_url' = 'https://pay.example/c/abc', 'a payable attempt is reused: one link, no second session');
-- The price moved since: the old link would charge the old price, so the Worker is asked to look (needs_verify), not told to reuse.
update public.ai_credit_packages set price_cents = 400 where id = pg_temp.id('P1');
select pg_temp.act('A'); set local role authenticated;
select set_config('test.B4', public.payment_begin_checkout('credit_pack', pg_temp.id('P1'))::text, false);
reset role;
select pg_temp.check((pg_temp.j('B4') ->> 'needs_verify')::boolean and pg_temp.j('B4') ->> 'checkout_id' = pg_temp.j('B2') ->> 'checkout_id'
  and pg_temp.j('B4') ->> 'provider_session_id' = pg_temp.sess((pg_temp.j('B2') ->> 'checkout_id')::uuid), 'a changed price asks the Worker to verify the open attempt');
update public.ai_credit_packages set price_cents = 300 where id = pg_temp.id('P1');
update public.payment_checkouts set created_at = now() - interval '2 hours', provider_open_at = now() - interval '2 hours' where id = (pg_temp.j('B2') ->> 'checkout_id')::uuid;
select pg_temp.act('A'); set local role authenticated;
select set_config('test.B5', public.payment_begin_checkout('credit_pack', pg_temp.id('P1'))::text, false);
reset role;
select pg_temp.check((pg_temp.j('B5') ->> 'needs_verify')::boolean, 'an attempt HandyPay has not confirmed open lately is never abandoned unseen');
update public.payment_checkouts set provider_open_at = now() where id = (pg_temp.j('B2') ->> 'checkout_id')::uuid;
-- A member holds at most three live attempts.
select pg_temp.act('A'); set local role authenticated;
select public.payment_begin_checkout('credit_pack', pg_temp.id('P2'));
select public.payment_begin_checkout('ai_plan', pg_temp.id('PASS'));
select pg_temp.expect_error(format($$ select public.payment_begin_checkout('ai_plan', %L) $$, pg_temp.id('VISA')), '^too_many_attempts$');
reset role;
select pg_temp.check((select count(*) = 3 from public.payment_checkouts where user_id = pg_temp.id('A') and status in ('creating', 'open')), 'three live attempts, never more');
-- More than ten attempts in an hour for one purpose.
insert into public.payment_checkouts (purpose, livemode, user_id, reference_id, amount_minor, currency, status, failure_code)
select 'credit_pack', true, pg_temp.id('B'), pg_temp.id('P1'), 300, 'usd', 'failed', 'provider_down' from generate_series(1, 11);
select pg_temp.act('B'); set local role authenticated;
select pg_temp.expect_error(format($$ select public.payment_begin_checkout('credit_pack', %L) $$, pg_temp.id('P1')), '^too_many_attempts$');
reset role;
-- A running card subscription on the same plan.
insert into public.ai_subscriptions (user_id, plan_id, status, current_period_end, source, provider_subscription_id)
values (pg_temp.id('F'), pg_temp.id('PASS'), 'active', now() + interval '10 days', 'card', 'sub_begin00001');
select pg_temp.act('F'); set local role authenticated;
select pg_temp.expect_error(format($$ select public.payment_begin_checkout('ai_plan', %L) $$, pg_temp.id('PASS')), '^already_subscribed$');
select set_config('test.CARDSUB', public.payment_my_card_subscription()::text, false);
reset role;
select pg_temp.check((pg_temp.j('CARDSUB') ->> 'card_active')::boolean and pg_temp.j('CARDSUB') ->> 'plan_id' = pg_temp.id('PASS')::text
  and not pg_temp.j('CARDSUB') ? 'provider_subscription_id', 'the member reads their card subscription, with no provider id in it');
select pg_temp.act('G'); set local role authenticated;
select pg_temp.check((public.payment_my_card_subscription() ->> 'card_active')::boolean = false, 'no card subscription: card_active false');
reset role;
-- Test mode is for platform admins (D23).
select pg_temp.act('S'); set local role authenticated;
select set_config('test.BT', public.payment_begin_checkout('credit_pack', pg_temp.id('P2'), null, null, false)::text, false);
reset role;
select pg_temp.check(not (pg_temp.j('BT') ->> 'livemode')::boolean, 'an admin may begin a test-mode checkout');
-- An Ads deposit: the amount is the one requested, the Ads payment is made first, the row points at it.
select pg_temp.act('E'); set local role authenticated;
select pg_temp.expect_error(format($$ select public.payment_begin_checkout('ad_deposit', null, %L, null) $$, pg_temp.id('ACCT')), '^invalid_argument$');
select pg_temp.expect_error(format($$ select public.payment_begin_checkout('ad_deposit', null, %L, 0) $$, pg_temp.id('ACCT')), '^invalid_argument$');
select set_config('test.BA', public.payment_begin_checkout('ad_deposit', null, pg_temp.id('ACCT'), 5000)::text, false);
reset role;
select pg_temp.check((pg_temp.j('BA') ->> 'amount_minor')::bigint = 5000 and pg_temp.j('BA') ->> 'currency' = 'usd' and pg_temp.j('BA') ->> 'name_key' = 'ads_balance'
  and pg_temp.calls('ads_begin_deposit') = 1, 'an Ads deposit asks the Ads side for its payment and keeps the requested amount');
select pg_temp.check((select ad_account_id = pg_temp.id('ACCT') and reference_id = (select (args ->> 'payment_id')::uuid from public.ads_stub_calls where fn = 'ads_begin_deposit')
  from public.payment_checkouts where id = (pg_temp.j('BA') ->> 'checkout_id')::uuid), 'the checkout row names the account and the Ads payment');
select public.payment_attach_session((pg_temp.j('BA') ->> 'checkout_id')::uuid, pg_temp.sess((pg_temp.j('BA') ->> 'checkout_id')::uuid), 'https://pay.example/c/ad1');
select pg_temp.act('E'); set local role authenticated;
select set_config('test.BA2', public.payment_begin_checkout('ad_deposit', null, pg_temp.id('ACCT'), 5000)::text, false);
select set_config('test.BA3', public.payment_begin_checkout('ad_deposit', null, pg_temp.id('ACCT'), 7000)::text, false);
reset role;
select pg_temp.check((pg_temp.j('BA2') ->> 'reused')::boolean and pg_temp.j('BA2') ->> 'checkout_id' = pg_temp.j('BA') ->> 'checkout_id'
  and not (pg_temp.j('BA3') ->> 'reused')::boolean and pg_temp.calls('ads_begin_deposit') = 2, 'the same deposit again reuses the link; another amount is another deposit');
-- The gate closing takes effect on a payable attempt too.
update public.payment_settings set card_mode = 'off';
select pg_temp.act('A'); set local role authenticated;
select pg_temp.expect_error(format($$ select public.payment_begin_checkout('credit_pack', %L) $$, pg_temp.id('P1')), '^card_unavailable$');
reset role;
select pg_temp.open_card('on');

-- ───────────────────────────── 6. The member reads back their own checkout ─────────────────────
select pg_temp.act('A'); set local role authenticated;
select set_config('test.MY', public.payment_my_checkout((pg_temp.j('B2') ->> 'checkout_id')::uuid)::text, false);
select pg_temp.expect_error(format($$ select public.payment_my_checkout(%L) $$, gen_random_uuid()), '^not_found$');
reset role;
select pg_temp.check(pg_temp.j('MY') ->> 'status' = 'open' and pg_temp.j('MY') ->> 'purpose' = 'credit_pack' and (pg_temp.j('MY') ->> 'amount_minor')::bigint = 300
  and pg_temp.j('MY') ->> 'currency' = 'usd' and not (pg_temp.j('MY') ->> 'superseded_request')::boolean
  and not pg_temp.j('MY') ? 'provider_session_id' and not pg_temp.j('MY') ? 'checkout_url' and not pg_temp.j('MY') ? 'user_id',
  'the member''s projection has no provider id, link or user');
select pg_temp.act('B'); set local role authenticated;
select pg_temp.expect_error(format($$ select public.payment_my_checkout(%L) $$, (pg_temp.j('B2') ->> 'checkout_id')::uuid), '^not_found$');
select set_config('request.jwt.claim.sub', '', true);
select pg_temp.expect_error(format($$ select public.payment_my_checkout(%L) $$, (pg_temp.j('B2') ->> 'checkout_id')::uuid), 'unauthorized');
reset role;

-- ───────────────────────────── 7. The Worker: attach, fail, resolve, throttle ──────────────────
set local role service_role;
select pg_temp.expect_error($$ select public.payment_attach_session(gen_random_uuid(), 'x', 'https://pay.example/c/1') $$, '^invalid_argument$');
select pg_temp.expect_error($$ select public.payment_attach_session(gen_random_uuid(), 'cs_okay12345', 'http://pay.example/c/1') $$, '^invalid_argument$');
select pg_temp.expect_error($$ select public.payment_attach_session(gen_random_uuid(), 'cs_okay12345', 'https://pay.example/a b') $$, '^invalid_argument$');
select pg_temp.expect_error($$ select public.payment_attach_session(gen_random_uuid(), null, 'https://pay.example/c/1') $$, '^invalid_argument$');
select pg_temp.check((public.payment_attach_session(gen_random_uuid(), 'cs_okay12345', 'https://pay.example/c/1') ->> 'reason') = 'not_creating', 'an unknown checkout is not `creating`');
reset role;
select set_config('test.W1', pg_temp.mk('G', 'credit_pack', pg_temp.id('P1'), 300, '{"credits":20}', true, 'creating')::text, false);
select set_config('test.W2', pg_temp.mk('H', 'credit_pack', pg_temp.id('P1'), 300, '{"credits":20}', true, 'creating')::text, false);
set local role service_role;
select pg_temp.check((public.payment_attach_session(pg_temp.id('W1'), 'cs_w1session01', 'https://pay.example/c/w1') ->> 'status') = 'open', 'creating becomes open');
select pg_temp.check((public.payment_attach_session(pg_temp.id('W1'), 'cs_w1session01', 'https://pay.example/c/w1') ->> 'ok')::boolean, 'the same session again is the same answer');
select pg_temp.check((public.payment_attach_session(pg_temp.id('W1'), 'cs_w1other0002', 'https://pay.example/c/w1b') ->> 'reason') = 'not_creating', 'another session on an open row is refused, never an overwrite');
select pg_temp.check((public.payment_attach_session(pg_temp.id('W2'), 'cs_w1session01', 'https://pay.example/c/w2') ->> 'reason') = 'session_conflict',
  'a session id another checkout already holds is a conflict');
reset role;
select pg_temp.check((select status = 'open' and provider_session_id = 'cs_w1session01' and checkout_url = 'https://pay.example/c/w1' and opened_at is not null and provider_open_at is not null
  from public.payment_checkouts where id = pg_temp.id('W1')) and (select status = 'creating' and provider_session_id is null from public.payment_checkouts where id = pg_temp.id('W2')),
  'the first holds the session and the link; the second is untouched');
-- An Ads deposit takes the session strictly.
select set_config('test.W3', pg_temp.mk('E', 'ad_deposit', gen_random_uuid(), 5000, '{}', true, 'creating')::text, false);
select set_config('test.ads_attach', 'conflict', true);
set local role service_role;
select pg_temp.check((public.payment_attach_session(pg_temp.id('W3'), 'cs_w3session01', 'https://pay.example/c/w3') ->> 'reason') = 'session_conflict',
  'the Ads side refusing the session (22023) is a session_conflict');
reset role;
select pg_temp.check((select status = 'creating' from public.payment_checkouts where id = pg_temp.id('W3')), 'and the row stays `creating`');
select set_config('test.ads_attach', '', true);
set local role service_role;
select pg_temp.check((public.payment_attach_session(pg_temp.id('W3'), 'cs_w3session01', 'https://pay.example/c/w3') ->> 'status') = 'open', 'accepted, the Ads deposit opens');
-- Failing.
select pg_temp.check((public.payment_fail_checkout(pg_temp.id('W1'), 'Provider Down!') ->> 'status') = 'failed', 'an open attempt can be failed');
select pg_temp.check((public.payment_fail_checkout(pg_temp.id('W1'), 'again') ->> 'status') = 'failed', 'failing twice is the same answer');
select pg_temp.check((public.payment_fail_checkout(pg_temp.id('W3'), 'provider_down') ->> 'status') = 'failed', 'an Ads attempt fails too');
select pg_temp.expect_error(format($$ select public.payment_fail_checkout(%L, 'x') $$, gen_random_uuid()), '^not_found$');
reset role;
select pg_temp.check((select failure_code = 'unknown' and checkout_url is null from public.payment_checkouts where id = pg_temp.id('W1')), 'a code that is not a word is stored as unknown, and the link is dropped');
select pg_temp.check(pg_temp.calls('ads_fail_deposit') = 1, 'the Ads payment is told');
insert into public.payment_checkouts (id, purpose, livemode, user_id, reference_id, amount_minor, currency, status, completed_at, provider_session_id)
values (gen_random_uuid(), 'credit_pack', true, pg_temp.id('H'), pg_temp.id('P2'), 600, 'usd', 'completed', now(), 'cs_done00000001');
set local role service_role;
select pg_temp.check((public.payment_fail_checkout((select id from public.payment_checkouts where provider_session_id = 'cs_done00000001'), 'late') ->> 'status') = 'completed',
  'a terminal row is left exactly as it is');
-- Resolving what an event or a return carries: exactly one id.
select pg_temp.expect_error($$ select public.payment_resolve_subject() $$, '^invalid_argument$');
select pg_temp.expect_error($$ select public.payment_resolve_subject('cs_done00000001', 'sub_x00000001') $$, '^invalid_argument$');
select pg_temp.check((public.payment_resolve_subject('cs_done00000001') ->> 'found')::boolean and (public.payment_resolve_subject('cs_done00000001') ->> 'status') = 'completed'
  and (public.payment_resolve_subject('cs_done00000001') ->> 'purpose') = 'credit_pack', 'resolve by session');
select pg_temp.check(not (public.payment_resolve_subject('cs_nobody000001') ->> 'found')::boolean, 'an id of nobody''s is simply not found');
select pg_temp.check((public.payment_resolve_subject(null, null, pg_temp.id('W2')) ->> 'checkout_id') = pg_temp.id('W2')::text, 'resolve by our order id');
reset role;
update public.payment_checkouts set provider_subscription_id = 'sub_resolve0001', provider_payment_intent = 'pi_resolve0001' where id = pg_temp.id('W2');
set local role service_role;
select pg_temp.check((public.payment_resolve_subject(null, 'sub_resolve0001') ->> 'checkout_id') = pg_temp.id('W2')::text, 'resolve by subscription');
select pg_temp.check((public.payment_resolve_subject(null, null, null, 'pi_resolve0001') ->> 'checkout_id') = pg_temp.id('W2')::text, 'resolve by payment intent');
reset role;
-- The throttle of HandyPay reads.
select set_config('test.T1', pg_temp.mk('I', 'credit_pack', pg_temp.id('P1'), 300, '{"credits":20}')::text, false);
set local role service_role;
select pg_temp.check((public.payment_touch_check(pg_temp.id('T1'), 30) ->> 'allowed')::boolean, 'the first read of an open row is allowed');
select pg_temp.check(not (public.payment_touch_check(pg_temp.id('T1'), 30) ->> 'allowed')::boolean, 'the second inside the interval is not');
select pg_temp.check((public.payment_touch_check(pg_temp.id('T1'), 30, true) ->> 'provider_session_id') = pg_temp.sess(pg_temp.id('T1')), 'a throttled call still names the session');
reset role;
select pg_temp.check((select returned_at is not null from public.payment_checkouts where id = pg_temp.id('T1')), 'and records that the member came back');
set local role service_role;
select pg_temp.check((public.payment_touch_check(pg_temp.id('T1'), 0) ->> 'allowed')::boolean, 'an interval of zero always allows');
select pg_temp.check(not (public.payment_touch_check(pg_temp.id('W1'), 0) ->> 'allowed')::boolean, 'a failed row can no longer change: never allowed');
select pg_temp.check(not (public.payment_touch_check(pg_temp.id('W2'), 0) ->> 'allowed')::boolean, 'a row with no session yet: never allowed');
select pg_temp.expect_error($$ select public.payment_touch_check(gen_random_uuid(), 30) $$, '^not_found$');
select pg_temp.expect_error(format($$ select public.payment_touch_check(%L, -1) $$, pg_temp.id('T1')), '^invalid_argument$');
select pg_temp.expect_error(format($$ select public.payment_touch_check(%L, null) $$, pg_temp.id('T1')), '^invalid_argument$');
reset role;
-- An expired row may still be paid late, so it is still read.
update public.payment_checkouts set status = 'expired', last_checked_at = null where id = pg_temp.id('T1');
set local role service_role;
select pg_temp.check((public.payment_touch_check(pg_temp.id('T1'), 30) ->> 'allowed')::boolean, 'an expired row is still read (a late payment completes it)');
reset role;

-- ───────────────────────────── 8. Applying a session: credit packs ─────────────────────────────
create function pg_temp.tier(p_user text) returns text language plpgsql as $$
declare v text;
begin
  perform pg_temp.act(p_user);
  set local role authenticated;
  v := public.immitrip_entitlements() ->> 'tier';
  reset role;
  return v;
end $$;
grant execute on function pg_temp.tier(text), pg_temp.detail(text) to authenticated, service_role;
select set_config('test.C1', pg_temp.mk('J', 'credit_pack', pg_temp.id('P1'), 300, '{"credits":20}')::text, false);
insert into public.ai_credit_purchase_requests (user_id, package_id, credits_amount, status) values (pg_temp.id('J'), pg_temp.id('P1'), 20, 'pending');
set local role authenticated;
select pg_temp.expect_error(format($$ select public.payment_apply_session(%L, 'paid', 'complete', 300, 'usd', true) $$, pg_temp.sess(pg_temp.id('C1'))), 'permission denied');
reset role;
set local role service_role;
select set_config('test.R', pg_temp.apply(pg_temp.id('C1'))::text, false);
reset role;
select pg_temp.check((pg_temp.j('R') ->> 'ok')::boolean and pg_temp.j('R') ->> 'result' = 'completed' and pg_temp.j('R') ->> 'purpose' = 'credit_pack', 'a paid, exact session completes');
select pg_temp.check(pg_temp.wallet('J') = 40, 'the credits reach the wallet (20 free + 20)');
select pg_temp.check((select status = 'completed' and credits_amount = 20 and amount_cents = 300 and currency = 'usd' and user_id = pg_temp.id('J') and package_id = pg_temp.id('P1')
  and checkout_id = pg_temp.id('C1') and provider_session_id = pg_temp.sess(pg_temp.id('C1')) from public.ai_credit_purchases where checkout_id = pg_temp.id('C1')),
  'a completed purchase row names the checkout, the session, the pack and the snapshot credits');
select pg_temp.check((select type = 'purchase' and amount = 20 and balance_after = 40 and reason = 'Compra por cartão: Panfilos 1'
  and related_purchase_id = (select id from public.ai_credit_purchases where checkout_id = pg_temp.id('C1'))
  from public.ai_credit_transactions where user_id = pg_temp.id('J')), 'and the ledger shows one purchase row');
select pg_temp.check((select status = 'superseded' and handled_note = 'card:' || pg_temp.id('C1')::text and handled_at is not null
  from public.ai_credit_purchase_requests where user_id = pg_temp.id('J')), 'R4a: the pending manual request for the same pack is superseded, naming the checkout');
select pg_temp.check((select status = 'completed' and completed_at is not null and checkout_url is null and review_reason is null and last_provider_payment_status = 'paid'
  and last_provider_status = 'complete' and check_attempts = 1 from public.payment_checkouts where id = pg_temp.id('C1')), 'the checkout is completed, its link dropped, the facts kept');
select pg_temp.check((select count(*) = 1 from public.financial_audit_logs where action = 'ai_credit_purchase_card' and metadata ->> 'checkout_id' = pg_temp.id('C1')::text), 'an audit row exists');
select pg_temp.check(pg_temp.apply(pg_temp.id('C1')) = '{"ok": true, "result": "already_completed"}'::jsonb, 'a replay answers already_completed');
select pg_temp.check(pg_temp.wallet('J') = 40 and (select count(*) = 1 from public.ai_credit_purchases where user_id = pg_temp.id('J')), 'and credits nothing more');
-- Refusals before anything is touched.
select pg_temp.check(public.payment_apply_session(null, 'paid', 'complete', 300, 'usd', true) ->> 'reason' = 'invalid_arguments', 'a NULL session id is refused');
select pg_temp.check(public.payment_apply_session('cs_nothing00001', null, 'complete', 300, 'usd', true) ->> 'reason' = 'invalid_arguments', 'a NULL payment status is refused');
select pg_temp.check(public.payment_apply_session('cs_nothing00001', 'paid', 'complete', 300, 'usd', null) ->> 'reason' = 'invalid_arguments', 'a NULL mode is refused');
select pg_temp.check(public.payment_apply_session('cs_nothing00001', 'paid', 'complete', 300, 'usd', true) ->> 'reason' = 'unknown_session', 'a session that is not ours is unknown');
-- Not paid is not paid: 'no_payment_required', 'unpaid' and every unknown word.
select set_config('test.C2', pg_temp.mk('J', 'credit_pack', pg_temp.id('P2'), 600, '{"credits":40}')::text, false);
select pg_temp.check(pg_temp.apply(pg_temp.id('C2'), 'no_payment_required', 'complete') = '{"ok": true, "result": "not_paid"}'::jsonb, 'no_payment_required is not paid');
select pg_temp.check(pg_temp.apply(pg_temp.id('C2'), 'unpaid', 'open') ->> 'result' = 'not_paid' and pg_temp.apply(pg_temp.id('C2'), 'Weird Word!', 'open') ->> 'result' = 'not_paid',
  'unpaid and an unknown word are not paid');
select pg_temp.check(pg_temp.wallet('J') = 40 and (select count(*) = 1 from public.ai_credit_purchases where user_id = pg_temp.id('J')), 'nothing was credited');
select pg_temp.check((select status = 'open' and last_provider_payment_status is null and last_provider_status = 'open' and provider_open_at is not null and last_checked_at is not null
  and check_attempts = 3 from public.payment_checkouts where id = pg_temp.id('C2')), 'the facts are recorded as sanitised words and the row stays open');
-- Expired, then paid late: the late payment still completes it.
select pg_temp.check(pg_temp.apply(pg_temp.id('C2'), 'unpaid', 'expired') = '{"ok": true, "result": "expired"}'::jsonb, 'an expired session answers expired');
select pg_temp.check((select status = 'expired' and checkout_url is null from public.payment_checkouts where id = pg_temp.id('C2')), 'and expires the row');
select pg_temp.check(pg_temp.apply(pg_temp.id('C2')) ->> 'result' = 'completed' and pg_temp.wallet('J') = 80, 'a late payment completes an expired row');
-- Amount, currency, mode: the row waits for a human and nothing is credited.
select set_config('test.C3', pg_temp.mk('K', 'credit_pack', pg_temp.id('P1'), 300, '{"credits":20}')::text, false);
select pg_temp.check(pg_temp.apply(pg_temp.id('C3'), p_amount => 299) = '{"ok": false, "reason": "mismatch", "review_reason": "amount_mismatch"}'::jsonb, 'a different amount goes to review');
select pg_temp.check((select status = 'review' and review_reason = 'amount_mismatch' and checkout_url is null from public.payment_checkouts where id = pg_temp.id('C3'))
  and pg_temp.wallet('K') = 0 and not exists (select 1 from public.ai_credit_purchases where user_id = pg_temp.id('K')), 'review: nothing credited');
select pg_temp.check(pg_temp.apply(pg_temp.id('C3')) = '{"ok": false, "reason": "mismatch", "review_reason": "amount_mismatch"}'::jsonb and pg_temp.wallet('K') = 0,
  'review is sticky: a later event whose facts happen to match credits nothing');
select pg_temp.check((select count(*) = 1 from public.notifications where user_id = pg_temp.id('S') and dedupe_key = 'payment:review:' || pg_temp.id('C3')::text || ':' || pg_temp.id('S')::text),
  'and the staff were told once');
select set_config('test.C4', pg_temp.mk('K', 'credit_pack', pg_temp.id('P1'), 300, '{"credits":20}')::text, false);
select pg_temp.check(pg_temp.apply(pg_temp.id('C4'), p_amount => null) ->> 'review_reason' = 'incomplete_facts' and pg_temp.wallet('K') = 0, 'a NULL amount_total is refused, never credited');
select set_config('test.C5', pg_temp.mk('K', 'credit_pack', pg_temp.id('P2'), 600, '{"credits":40}')::text, false);
select pg_temp.check(pg_temp.apply(pg_temp.id('C5'), p_currency => null) ->> 'review_reason' = 'incomplete_facts', 'a NULL currency is refused');
select set_config('test.C6', pg_temp.mk('I', 'credit_pack', pg_temp.id('P1'), 300, '{"credits":20}')::text, false);
select pg_temp.check(pg_temp.apply(pg_temp.id('C6'), p_currency => 'eur') ->> 'review_reason' = 'currency_mismatch', 'another currency goes to review');
select set_config('test.C7', pg_temp.mk('I', 'credit_pack', pg_temp.id('P2'), 600, '{"credits":40}')::text, false);
select pg_temp.check(pg_temp.apply(pg_temp.id('C7'), p_currency => 'USD') ->> 'result' = 'completed', 'the processor''s upper-case currency is the same currency');
select set_config('test.C8', pg_temp.mk('K', 'credit_pack', pg_temp.id('P1'), 300, '{"credits":20}')::text, false);
select pg_temp.check(pg_temp.apply(pg_temp.id('C8'), p_live => false) ->> 'review_reason' = 'livemode_mismatch' and pg_temp.wallet('K') = 0,
  'a payment read with the key of the other mode is never credited (livemode mismatch -> review)');
-- Terminal first: a completed row read with the other key stays completed; a refunded or closed one is already handled.
select pg_temp.check(pg_temp.apply(pg_temp.id('C1'), p_live => false) = '{"ok": true, "result": "already_completed"}'::jsonb,
  'a completed row read with the other key stays completed (terminal before mode)');
update public.payment_checkouts set status = 'refunded' where id = pg_temp.id('C2');
update public.payment_checkouts set status = 'closed' where id = pg_temp.id('C7');
select pg_temp.check(pg_temp.apply(pg_temp.id('C2'), p_live => false) = '{"ok": true, "result": "already_handled"}'::jsonb, 'a refunded row is already handled, whatever the mode');
select pg_temp.check(pg_temp.apply(pg_temp.id('C7')) = '{"ok": true, "result": "already_handled"}'::jsonb, 'and so is a closed one');
-- The pack or the member is gone.
select set_config('test.C9', pg_temp.mk(null, 'credit_pack', pg_temp.id('P1'), 300, '{"credits":20}')::text, false);
select pg_temp.check(pg_temp.apply(pg_temp.id('C9')) ->> 'review_reason' = 'user_gone', 'a deleted member''s payment goes to review');
select set_config('test.C10', pg_temp.mk('K', 'credit_pack', pg_temp.id('P1'), 300, '{}')::text, false);
select pg_temp.check(pg_temp.apply(pg_temp.id('C10')) ->> 'review_reason' = 'item_gone' and pg_temp.wallet('K') = 0, 'a snapshot with no credits is refused');
select set_config('test.C11', pg_temp.mk('K', 'credit_pack', pg_temp.id('P1'), 300, '{"credits":"20; drop"}')::text, false);
select pg_temp.check(pg_temp.apply(pg_temp.id('C11')) ->> 'review_reason' = 'item_gone', 'credits that are not a number are refused');
-- Facts that are not shaped like ids are not recorded, and do not make the function raise.
select set_config('test.C12', pg_temp.mk('K', 'credit_pack', pg_temp.id('P1'), 300, '{"credits":20}')::text, false);
select pg_temp.check(pg_temp.apply(pg_temp.id('C12'), p_pay => 'unpaid', p_sub => 'garbage') ->> 'result' = 'not_paid', 'an id that is not an id does not make the function raise');
select pg_temp.check((select provider_subscription_id is null from public.payment_checkouts where id = pg_temp.id('C12')), 'and is not recorded');
-- S7: staff already granted the same pack by hand after this checkout began.
select set_config('test.C13', pg_temp.mk('I', 'credit_pack', pg_temp.id('P1'), 300, '{"credits":20}')::text, false);
insert into public.ai_credit_purchase_requests (user_id, package_id, credits_amount, status, handled_at) values (pg_temp.id('I'), pg_temp.id('P1'), 20, 'approved', now());
select pg_temp.check(pg_temp.apply(pg_temp.id('C13')) ->> 'result' = 'completed', 'a duplicate of a manual grant still completes');
select pg_temp.check((select status = 'completed' and review_reason = 'duplicate_payment' from public.payment_checkouts where id = pg_temp.id('C13')), 'and is flagged duplicate_payment');
select pg_temp.check((select count(*) = 1 from public.notifications where user_id = pg_temp.id('S') and dedupe_key like 'payment:duplicate:%'), 'and the staff are told');

-- ───────────────────────────── 9. Applying a session: plans ────────────────────────────────────
-- HandyPay says paid but has not told us the subscription yet: not_ready, for a day, then review.
select set_config('test.PL2', pg_temp.mk('H', 'ai_plan', pg_temp.id('PASS'), 1499, '{"tier":"plus"}')::text, false);
select pg_temp.check(pg_temp.apply(pg_temp.id('PL2')) = '{"ok": false, "reason": "not_ready"}'::jsonb, 'a paid plan session with no subscription yet is not ready');
select pg_temp.check((select status = 'open' from public.payment_checkouts where id = pg_temp.id('PL2')), 'and the row stays open');
update public.payment_checkouts set created_at = now() - interval '25 hours' where id = pg_temp.id('PL2');
select pg_temp.check(pg_temp.apply(pg_temp.id('PL2')) ->> 'review_reason' = 'subscription_missing', 'after a day it goes to review (subscription_missing)');
-- The first payment.
select set_config('test.PL3', pg_temp.mk('H', 'ai_plan', pg_temp.id('PASS'), 1499, '{"tier":"plus"}')::text, false);
insert into public.ai_subscription_requests (user_id, plan_id, cycles, status) values (pg_temp.id('H'), pg_temp.id('PASS'), 1, 'pending');
insert into public.ai_usage_sessions (user_id, expires_at) values (pg_temp.id('H'), now() + interval '4 hours');
select pg_temp.check(pg_temp.tier('H') = 'free', 'before the payment the member is on the free tier');
select pg_temp.check(pg_temp.apply(pg_temp.id('PL3'), p_sub => 'sub_plan0000001') = '{"ok": true, "result": "completed", "purpose": "ai_plan"}'::jsonb, 'a paid plan session completes');
select pg_temp.check((select count(*) = 1 and bool_and(plan_id = pg_temp.id('PASS') and status = 'active' and source = 'card' and provider_subscription_id = 'sub_plan0000001'
  and current_period_end between now() + interval '27 days' and now() + interval '32 days' and provider_period_end = current_period_end
  and note = 'Pagamento com cartão ' || pg_temp.id('PL3')::text) from public.ai_subscriptions where user_id = pg_temp.id('H')),
  'one active card subscription row, a month long, naming the HandyPay subscription');
select pg_temp.check((select count(*) = 1 and bool_and(evidence = 'first_payment' and amount_minor = 1499 and currency = 'usd')
  from public.payment_subscription_periods where provider_subscription_id = 'sub_plan0000001'), 'the first paid period is recorded as evidence');
select pg_temp.check(pg_temp.wallet('H') = 120 and (select count(*) = 1 from public.ai_credit_transactions where user_id = pg_temp.id('H') and reason like 'Créditos incluídos no plano Passaporte (cartão)'),
  'the plan''s included credits are granted once');
select pg_temp.check((select expires_at <= now() from public.ai_usage_sessions where user_id = pg_temp.id('H')), 'the open AI session block ends so the new allowance applies at once');
select pg_temp.check((select status = 'superseded' and handled_note = 'card:' || pg_temp.id('PL3')::text and subscription_id is not null
  from public.ai_subscription_requests where user_id = pg_temp.id('H')), 'R4a: the pending request for the plan is superseded and points at the subscription');
select pg_temp.check((select status = 'completed' and provider_subscription_id = 'sub_plan0000001' and checkout_url is null from public.payment_checkouts where id = pg_temp.id('PL3')),
  'the checkout is completed and names its subscription');
select pg_temp.check(pg_temp.tier('H') = 'plus', 'R4c: the entitlement readers see the card row as the plus tier');
select pg_temp.check(pg_temp.apply(pg_temp.id('PL3'), p_sub => 'sub_plan0000001') ->> 'result' = 'already_completed' and pg_temp.wallet('H') = 120, 'a replay grants nothing');
-- The same HandyPay subscription arriving on another checkout is the same subscription: nothing created twice.
select set_config('test.PL3B', pg_temp.mk('H', 'ai_plan', pg_temp.id('PASS'), 1499)::text, false);
select pg_temp.check(pg_temp.apply(pg_temp.id('PL3B'), p_sub => 'sub_plan0000001') ->> 'result' = 'completed', 'a retry of an already-created subscription completes');
select pg_temp.check((select count(*) = 1 from public.ai_subscriptions where user_id = pg_temp.id('H')) and pg_temp.wallet('H') = 120, 'and creates and grants nothing more');
-- A manual row within the replacement window is replaced; nothing to tell HandyPay about it.
insert into public.ai_subscriptions (user_id, plan_id, status, current_period_end, source) values (pg_temp.id('I'), pg_temp.id('VISA'), 'active', now() + interval '2 days', 'manual');
select set_config('test.PL4', pg_temp.mk('I', 'ai_plan', pg_temp.id('PASS'), 1499)::text, false);
select pg_temp.check(pg_temp.apply(pg_temp.id('PL4'), p_sub => 'sub_plan0000002') ->> 'result' = 'completed', 'a plan paid over a manual row about to end completes');
select pg_temp.check((select count(*) filter (where status = 'active') = 1 and count(*) filter (where status = 'cancelled' and source = 'manual') = 1 and count(*) filter (where status = 'active' and source = 'card') = 1
  from public.ai_subscriptions where user_id = pg_temp.id('I')) and pg_temp.tasks('sub_plan0000002') = 0, 'the manual row is cancelled, the card row is the one active row');
-- A card row on another plan is replaced AND its HandyPay subscription is told to stop.
insert into public.ai_subscriptions (user_id, plan_id, status, current_period_end, source, provider_subscription_id) values (pg_temp.id('K'), pg_temp.id('VISA'), 'active', now() + interval '2 days', 'card', 'sub_old0000001');
select set_config('test.PL5', pg_temp.mk('K', 'ai_plan', pg_temp.id('PASS'), 1499)::text, false);
select pg_temp.check(pg_temp.apply(pg_temp.id('PL5'), p_sub => 'sub_plan0000003') ->> 'result' = 'completed', 'a plan paid over another card plan completes');
select pg_temp.check((select status = 'cancelled' from public.ai_subscriptions where provider_subscription_id = 'sub_old0000001') and pg_temp.tasks('sub_old0000001') = 1
  and (select reason = 'replaced' from public.payment_tasks where provider_subscription_id = 'sub_old0000001'), 'the old card subscription is cancelled here and its provider cancel is enqueued');
-- A lapsed active row of the same plan is not paid time: replaced.
insert into public.ai_subscriptions (user_id, plan_id, status, current_period_end, source, provider_subscription_id) values (pg_temp.id('E'), pg_temp.id('PASS'), 'active', now() - interval '1 day', 'card', 'sub_lapsed00001');
select set_config('test.PL8', pg_temp.mk('E', 'ai_plan', pg_temp.id('PASS'), 1499)::text, false);
select pg_temp.check(pg_temp.apply(pg_temp.id('PL8'), p_sub => 'sub_plan0000006') ->> 'result' = 'completed' and pg_temp.tasks('sub_lapsed00001') = 1, 'a lapsed same-plan row is replaced and its provider cancel enqueued');
-- D47: paid time is never replaced silently; the NEW subscription is cancelled at HandyPay in the same transaction.
insert into public.ai_subscriptions (user_id, plan_id, status, current_period_end, source) values (pg_temp.id('G'), pg_temp.id('VISA'), 'active', now() + interval '20 days', 'manual');
select set_config('test.PL6', pg_temp.mk('G', 'ai_plan', pg_temp.id('PASS'), 1499)::text, false);
select pg_temp.check(pg_temp.apply(pg_temp.id('PL6'), p_sub => 'sub_plan0000004') = '{"ok": false, "reason": "mismatch", "review_reason": "manual_overlap"}'::jsonb, 'weeks of paid manual time are not replaced: manual_overlap');
select pg_temp.check((select status = 'active' and source = 'manual' from public.ai_subscriptions where user_id = pg_temp.id('G')) and (select count(*) = 1 from public.ai_subscriptions where user_id = pg_temp.id('G'))
  and pg_temp.tasks('sub_plan0000004') = 1 and (select reason = 'review_manual_overlap' from public.payment_tasks where provider_subscription_id = 'sub_plan0000004'),
  'the manual row is untouched and the new HandyPay subscription is cancelled');
select set_config('test.PL7', pg_temp.mk('F', 'ai_plan', pg_temp.id('PASS'), 1499)::text, false);
select pg_temp.check(pg_temp.apply(pg_temp.id('PL7'), p_sub => 'sub_plan0000005') ->> 'review_reason' = 'duplicate_subscription' and pg_temp.tasks('sub_plan0000005') = 1
  and (select provider_subscription_id = 'sub_begin00001' from public.ai_subscriptions where user_id = pg_temp.id('F')), 'a second subscription on the same plan: duplicate_subscription, the new one cancelled');
-- Gone plan, gone member: review, and the subscription HandyPay made is cancelled.
select set_config('test.PL9', pg_temp.mk('J', 'ai_plan', gen_random_uuid(), 1499)::text, false);
select pg_temp.check(pg_temp.apply(pg_temp.id('PL9'), p_sub => 'sub_plan0000007') ->> 'review_reason' = 'plan_gone' and pg_temp.tasks('sub_plan0000007') = 1, 'a plan that no longer exists: review and cancel');
select set_config('test.PL10', pg_temp.mk(null, 'ai_plan', pg_temp.id('PASS'), 1499)::text, false);
select pg_temp.check(pg_temp.apply(pg_temp.id('PL10'), p_sub => 'sub_plan0000010') ->> 'review_reason' = 'user_gone' and pg_temp.tasks('sub_plan0000010') = 1, 'a member that no longer exists: review and cancel');
-- Facts are recorded BEFORE they are judged: a paid plan session in review still names its subscription and enqueues its cancel.
select set_config('test.PL11', pg_temp.mk('J', 'ai_plan', pg_temp.id('PASS'), 1499)::text, false);
select pg_temp.check(pg_temp.apply(pg_temp.id('PL11'), p_live => false, p_sub => 'sub_plan0000008') ->> 'review_reason' = 'livemode_mismatch', 'a plan session read with the other mode''s key goes to review');
select pg_temp.check((select provider_subscription_id = 'sub_plan0000008' from public.payment_checkouts where id = pg_temp.id('PL11')) and pg_temp.tasks('sub_plan0000008') = 1
  and not exists (select 1 from public.ai_subscriptions where user_id = pg_temp.id('J')), 'a paid plan session in review names its subscription and enqueues its cancel; nothing is delivered');
select set_config('test.PL13', pg_temp.mk('J', 'ai_plan', pg_temp.id('PASS'), 1499)::text, false);
select pg_temp.check(pg_temp.apply(pg_temp.id('PL13'), p_amount => 1498, p_sub => 'sub_plan0000011') ->> 'review_reason' = 'amount_mismatch' and pg_temp.tasks('sub_plan0000011') = 1,
  'a plan paid for a different amount: review and cancel');
-- Periods: the processor's period must be a real one, and is honoured when it is.
select set_config('test.PL12', pg_temp.mk('J', 'ai_plan', pg_temp.id('PASS'), 1499)::text, false);
select pg_temp.check(pg_temp.apply(pg_temp.id('PL12'), p_sub => 'sub_plan0000009', p_end => timestamptz '2019-01-01') ->> 'reason' = 'invalid_arguments', 'a period end before 2020 is refused (milliseconds for seconds)');
select pg_temp.check(pg_temp.apply(pg_temp.id('PL12'), p_sub => 'sub_plan0000009', p_end => now() + interval '5 years') ->> 'reason' = 'invalid_arguments', 'a period end more than three years away is refused');
select pg_temp.check(pg_temp.apply(pg_temp.id('PL12'), p_sub => 'sub_plan0000009', p_start => now() + interval '1 day', p_end => now()) ->> 'reason' = 'invalid_arguments', 'a period that ends before it starts is refused');
select set_config('test.PEND', (date_trunc('second', now() + interval '30 days'))::text, false);
select pg_temp.check(pg_temp.apply(pg_temp.id('PL12'), p_sub => 'sub_plan0000009', p_start => now() - interval '1 hour', p_end => current_setting('test.PEND')::timestamptz) ->> 'result' = 'completed',
  'a real period completes');
select pg_temp.check((select current_period_end = current_setting('test.PEND')::timestamptz and provider_period_end = current_period_end and current_period_start < now()
  from public.ai_subscriptions where provider_subscription_id = 'sub_plan0000009'), 'and is honoured as the processor gave it');

-- ───────────────────────────── 10. Applying a session: Ads deposits ────────────────────────────
select set_config('test.AD1', pg_temp.mk('E', 'ad_deposit', gen_random_uuid(), 5000)::text, false);
select pg_temp.check(pg_temp.apply(pg_temp.id('AD1')) = '{"ok": true, "result": "completed", "purpose": "ad_deposit"}'::jsonb, 'an Ads deposit completes through the Ads ledger');
select pg_temp.check((select args ->> 'amount' = '5000' and args ->> 'currency' = 'USD' and args ->> 'payment_id' = (select reference_id::text from public.payment_checkouts where id = pg_temp.id('AD1'))
  from public.ads_stub_calls where fn = 'ads_complete_deposit'), 'the Ads side gets the payment id, the amount and the upper-case currency');
select set_config('test.AD2', pg_temp.mk('E', 'ad_deposit', gen_random_uuid(), 5000)::text, false);
select set_config('test.ads_complete', '{"ok": false, "reason": "not_pending"}', true);
select pg_temp.check(pg_temp.apply(pg_temp.id('AD2')) ->> 'review_reason' = 'ads_not_pending', 'an Ads refusal sends the checkout to review');
select set_config('test.ads_complete', '', true);
select set_config('test.AD3', pg_temp.mk('E', 'ad_deposit', gen_random_uuid(), 5000)::text, false);
select pg_temp.check(pg_temp.apply(pg_temp.id('AD3'), p_amount => 4000) ->> 'review_reason' = 'amount_mismatch', 'a deposit of the wrong amount goes to review');
select pg_temp.check(pg_temp.calls('ads_hold_account') = 1 and (select args ->> 'kind' = 'payment_mismatch' from public.ads_stub_calls where fn = 'ads_hold_account'), 'and holds the account');
select set_config('test.AD4', pg_temp.mk('E', 'ad_deposit', gen_random_uuid(), 5000)::text, false);
select pg_temp.check(pg_temp.apply(pg_temp.id('AD4'), 'unpaid', 'expired') ->> 'result' = 'expired', 'an expired Ads session expires the checkout');
select pg_temp.check(pg_temp.calls('ads_expire_deposit') = 1, 'and tells the Ads payment');

-- @@NEXT@@

-- @@NEXT-PART@@
select 'ALL PAYMENTS CORE TESTS PASSED';
rollback;
