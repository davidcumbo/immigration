-- The card-payment database core (20261106120000_payments_core.sql): the gate and the catalog, the member's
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
-- Cost bound: a hundred packs still cost at most 50 gate evaluations (the production catalogue has 25 packs; L5-10 gave it headroom).
insert into public.ai_credit_packages (name, credits_amount, price_cents, currency, sort_order)
select 'Bulk ' || g, 20, 300, 'usd', 100 + g from generate_series(1, 60) g;
select pg_temp.check(jsonb_array_length(public.payment_card_catalog('credit_pack') -> 'items') = 50, 'the catalog never lists more than 50 items');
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
select pg_temp.check(coalesce(pg_temp.detail(format($$ select public.payment_begin_checkout('credit_pack', %L) $$, pg_temp.id('P3'))), '') = '',
  'a member who calls the function straight is not told why the gate said no (the catalog hides the same words, L5-4)');
reset role;
select pg_temp.act('S'); set local role authenticated;
select pg_temp.check(pg_temp.detail(format($$ select public.payment_begin_checkout('credit_pack', %L) $$, pg_temp.id('P3'))) = 'item_not_found',
  'an admin gets the reason in the detail of card_unavailable (the Worker logs it)');
reset role;
select pg_temp.act('A'); set local role authenticated;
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
-- The price moved since: the old link would charge the old price, which is not the number the member was just shown (L1-10), so
-- the old attempt is closed as the member's and a NEW one is made at today's price (it was sent to the old page before).
update public.ai_credit_packages set price_cents = 400 where id = pg_temp.id('P1');
select pg_temp.act('A'); set local role authenticated;
select set_config('test.B4', public.payment_begin_checkout('credit_pack', pg_temp.id('P1'))::text, false);
reset role;
select pg_temp.check(not (pg_temp.j('B4') ->> 'reused')::boolean and pg_temp.j('B4') ->> 'needs_verify' is null and pg_temp.j('B4') ->> 'checkout_id' <> pg_temp.j('B2') ->> 'checkout_id'
  and (pg_temp.j('B4') ->> 'amount_minor')::int = 400, 'a changed price makes a new attempt at the new price');
select pg_temp.check((select status = 'expired' and checkout_url is null from public.payment_checkouts where id = (pg_temp.j('B2') ->> 'checkout_id')::uuid), 'and the old link stops being the member''s open attempt');
update public.ai_credit_packages set price_cents = 300 where id = pg_temp.id('P1');
-- An attempt HandyPay has not confirmed open lately is never abandoned unseen: attach the new one, let it age, and begin again.
select public.payment_attach_session((pg_temp.j('B4') ->> 'checkout_id')::uuid, pg_temp.sess((pg_temp.j('B4') ->> 'checkout_id')::uuid), 'https://pay.example/c/def');
update public.payment_checkouts set amount_minor = 300, created_at = now() - interval '2 hours', provider_open_at = now() - interval '2 hours' where id = (pg_temp.j('B4') ->> 'checkout_id')::uuid;
select pg_temp.act('A'); set local role authenticated;
select set_config('test.B5', public.payment_begin_checkout('credit_pack', pg_temp.id('P1'))::text, false);
reset role;
select pg_temp.check((pg_temp.j('B5') ->> 'needs_verify')::boolean, 'an attempt HandyPay has not confirmed open lately is never abandoned unseen');
update public.payment_checkouts set provider_open_at = now() where id = (pg_temp.j('B4') ->> 'checkout_id')::uuid;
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
select set_config('test.MY', public.payment_my_checkout((pg_temp.j('B4') ->> 'checkout_id')::uuid)::text, false);
select pg_temp.expect_error(format($$ select public.payment_my_checkout(%L) $$, gen_random_uuid()), '^not_found$');
reset role;
select pg_temp.check(pg_temp.j('MY') ->> 'status' = 'open' and pg_temp.j('MY') ->> 'purpose' = 'credit_pack' and (pg_temp.j('MY') ->> 'amount_minor')::bigint = 300
  and pg_temp.j('MY') ->> 'currency' = 'usd' and not (pg_temp.j('MY') ->> 'superseded_request')::boolean
  and not pg_temp.j('MY') ? 'provider_session_id' and not pg_temp.j('MY') ? 'checkout_url' and not pg_temp.j('MY') ? 'user_id',
  'the member''s projection has no provider id, link or user');
select pg_temp.act('B'); set local role authenticated;
select pg_temp.expect_error(format($$ select public.payment_my_checkout(%L) $$, (pg_temp.j('B4') ->> 'checkout_id')::uuid), '^not_found$');
select set_config('request.jwt.claim.sub', '', true);
select pg_temp.expect_error(format($$ select public.payment_my_checkout(%L) $$, (pg_temp.j('B4') ->> 'checkout_id')::uuid), 'unauthorized');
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
update public.payment_checkouts set first_paid_at = now() - interval '25 hours' where id = pg_temp.id('PL2');
select pg_temp.check(pg_temp.apply(pg_temp.id('PL2')) ->> 'review_reason' = 'subscription_missing', 'a day after it was first seen paid it goes to review (subscription_missing; L1-6 moved the clock from the creation to the first paid)');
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

-- ───────────────────────────── 11. Applying a subscription period: renewals on evidence ────────
create function pg_temp.sub(p_status text, p_start timestamptz, p_end timestamptz, p_cancel boolean default null, p_amount bigint default 1499,
                            p_currency text default 'usd', p_qty integer default 1, p_live boolean default true, p_id text default 'sub_plan0000001')
returns jsonb language plpgsql as $$
begin
  return public.payment_apply_subscription(p_id, p_status, p_start, p_end, p_cancel, p_amount, p_currency, p_qty, p_live);
end $$;
create function pg_temp.pend() returns timestamptz language plpgsql as $$
begin
  return (select current_period_end from public.ai_subscriptions where provider_subscription_id = 'sub_plan0000001');
end $$;
create function pg_temp.pstatus() returns text language plpgsql as $$
begin
  return (select status from public.ai_subscriptions where provider_subscription_id = 'sub_plan0000001');
end $$;
grant execute on all functions in schema pg_temp to authenticated, service_role;

select pg_temp.check(pg_temp.sub('active', null, now() + interval '30 days', p_id => 'sub_nobody00001') = '{"ok": false, "reason": "unknown_subscription"}'::jsonb, 'a subscription that is not ours is unknown (the Worker defers the event)');
select pg_temp.check(pg_temp.sub(null, null, now() + interval '30 days') ->> 'reason' = 'invalid_arguments', 'a NULL status is refused');
select pg_temp.check(pg_temp.sub('active', null, null) ->> 'reason' = 'invalid_arguments', 'a NULL period end is refused');
select pg_temp.check(pg_temp.sub('active', null, now() + interval '30 days', p_live => null) ->> 'reason' = 'invalid_arguments', 'a NULL mode is refused');
select pg_temp.check(pg_temp.sub('active', null, timestamptz '2019-06-01') ->> 'reason' = 'invalid_arguments', 'a period end before 2020 is refused');
select pg_temp.check(pg_temp.sub('active', null, now() + interval '4 years') ->> 'reason' = 'invalid_arguments', 'a period end more than three years ahead is refused');
select pg_temp.check(pg_temp.sub('active', now() + interval '2 days', now() + interval '1 day') ->> 'reason' = 'invalid_arguments', 'a period that ends before it starts is refused');
select pg_temp.check(pg_temp.sub('active', null, now() + interval '30 days', p_id => 'not-an-id') ->> 'reason' = 'invalid_arguments', 'a subscription id that is not an id is refused');
set local role authenticated;
select pg_temp.expect_error($$ select public.payment_apply_subscription('sub_plan0000001', 'active', null, now() + interval '30 days', null, 1499, 'usd', 1, true) $$, 'permission denied');
reset role;

-- H's card subscription, one hour from its end: the moment a renewal arrives.
update public.ai_subscriptions set current_period_start = now() - interval '29 days', current_period_end = now() + interval '1 hour'
 where provider_subscription_id = 'sub_plan0000001';
select set_config('test.E0', pg_temp.pend()::text, false);
-- No evidence yet: the new period started one hour ago and no invoice.paid arrived. Nothing is extended.
select pg_temp.check(pg_temp.sub('active', now() - interval '1 hour', now() + interval '30 days') ->> 'result' = 'awaiting_evidence', 'a new period with no evidence yet awaits it');
select pg_temp.check(pg_temp.pend() = current_setting('test.E0')::timestamptz, 'and nothing is extended');
-- Statuses that are not exactly active/trialing never extend, even with a period that has stood for hours.
select pg_temp.check(pg_temp.sub('past_due', now() - interval '4 hours', now() + interval '30 days') ->> 'result' = 'updated', 'past_due is a status update, not a renewal');
select pg_temp.check(pg_temp.sub('paused', now() - interval '4 hours', now() + interval '30 days') ->> 'result' = 'updated', 'paused is not a renewal');
select pg_temp.check(pg_temp.sub('incomplete', now() - interval '4 hours', now() + interval '30 days') ->> 'result' = 'updated', 'incomplete is not a renewal');
select pg_temp.check(pg_temp.sub('some_new_word', now() - interval '4 hours', now() + interval '30 days') ->> 'result' = 'updated', 'an unknown status is not a renewal');
select pg_temp.check(pg_temp.pend() = current_setting('test.E0')::timestamptz and pg_temp.pstatus() = 'active' and pg_temp.wallet('H') = 120, 'no extension without evidence, whatever the status says');
select pg_temp.check((select provider_period_end between now() + interval '29 days' and now() + interval '31 days' and provider_checked_at is not null
  from public.ai_subscriptions where provider_subscription_id = 'sub_plan0000001'), 'the processor''s own value is kept in provider_period_end for diagnosis');
-- A recurring amount, currency or quantity the checkout never agreed to blocks the extension and goes to staff.
select pg_temp.check(pg_temp.sub('active', now() - interval '4 hours', now() + interval '30 days', p_amount => 2999) = '{"ok": false, "reason": "mismatch", "review_reason": "amount_changed"}'::jsonb, 'a changed amount blocks the renewal');
select pg_temp.check(pg_temp.sub('active', now() - interval '4 hours', now() + interval '30 days', p_currency => 'eur') ->> 'review_reason' = 'amount_changed', 'a changed currency blocks it');
select pg_temp.check(pg_temp.sub('active', now() - interval '4 hours', now() + interval '30 days', p_qty => 2) ->> 'review_reason' = 'amount_changed', 'a changed quantity blocks it');
select pg_temp.check(pg_temp.sub('active', now() - interval '4 hours', now() + interval '30 days', p_amount => null) ->> 'review_reason' = 'amount_changed', 'a NULL amount counts as different, never as equal');
select pg_temp.check(pg_temp.sub('active', now() - interval '4 hours', now() + interval '30 days', p_currency => null) ->> 'review_reason' = 'amount_changed', 'a NULL currency counts as different');
select pg_temp.check(pg_temp.pend() = current_setting('test.E0')::timestamptz, 'none of them extended anything');
select pg_temp.check((select status = 'completed' and review_reason = 'amount_changed' from public.payment_checkouts where id = pg_temp.id('PL3')),
  'the completed checkout keeps its status and gains the reason for staff');
select pg_temp.check((select count(*) = 1 from public.notifications where user_id = pg_temp.id('S') and dedupe_key = 'payment:review:' || pg_temp.id('PL3')::text || ':' || pg_temp.id('S')::text), 'and staff are told once');
-- A key of the other mode saw this subscription: nothing it says is applied, not even an end.
select pg_temp.check(pg_temp.sub('active', now() - interval '4 hours', now() + interval '30 days', p_live => false) ->> 'review_reason' = 'livemode_mismatch', 'a subscription read in the other mode is not applied');
select pg_temp.check(pg_temp.sub('canceled', null, now() + interval '30 days', p_live => false) ->> 'review_reason' = 'livemode_mismatch' and pg_temp.pstatus() = 'active', 'nor is its cancellation');
-- The cancel-at-period-end flag follows the processor; an absent flag keeps what we have.
select pg_temp.check(pg_temp.sub('active', null, pg_temp.pend(), true) ->> 'result' = 'updated', 'a status-only update answers updated');
select pg_temp.check((select cancel_at_period_end from public.ai_subscriptions where provider_subscription_id = 'sub_plan0000001'), 'the cancel flag is recorded');
select pg_temp.check(pg_temp.sub('active', null, pg_temp.pend(), null) ->> 'result' = 'updated', 'an update with no flag answers updated');
select pg_temp.check((select cancel_at_period_end from public.ai_subscriptions where provider_subscription_id = 'sub_plan0000001'), 'and keeps the flag when the processor says nothing');
select pg_temp.check(pg_temp.sub('active', null, pg_temp.pend(), false) ->> 'result' = 'updated', 'an update with false answers updated');
select pg_temp.check(not (select cancel_at_period_end from public.ai_subscriptions where provider_subscription_id = 'sub_plan0000001'), 'and clears the flag');
-- Evidence (a): the period has stood for renewal_confirm_hours and a fresh GET still says active.
select pg_temp.check(pg_temp.sub('active', now() - interval '4 hours', now() + interval '30 days') ->> 'result' = 'renewed', 'a period that has stood three hours renews');
select set_config('test.E1', (date_trunc('second', now()) + interval '30 days')::text, false);
select pg_temp.check(pg_temp.pend() > now() + interval '29 days' and pg_temp.wallet('H') = 220, 'the end moved and the included credits were granted (120 + 100)');
select pg_temp.check((select count(*) = 1 from public.payment_subscription_periods where provider_subscription_id = 'sub_plan0000001' and evidence = 'delay_confirmed' and amount_minor = 1499 and currency = 'usd'), 'the period is recorded with its evidence');
select pg_temp.check(pg_temp.sub('active', now() - interval '4 hours', now() + interval '30 days') ->> 'result' = 'updated' and pg_temp.wallet('H') = 220, 'the same period again changes nothing and grants nothing');
-- Even if the end were rolled back, one paid period grants its credits once (the periods key).
update public.ai_subscriptions set current_period_end = now() + interval '1 hour' where provider_subscription_id = 'sub_plan0000001';
select pg_temp.check(pg_temp.sub('active', (select period_start from public.payment_subscription_periods where evidence = 'delay_confirmed'), (select period_end from public.payment_subscription_periods where evidence = 'delay_confirmed')) ->> 'result' = 'updated'
  and pg_temp.wallet('H') = 220, 'second grant in one period: refused by the periods key');
-- Evidence (b): an invoice.paid delivery near the old end. An old one, and an unusable one, are not evidence.
insert into public.payment_events (event_id, type, body_sha256, status, subject, received_at)
values ('evt_invoice_old1', 'invoice.paid', repeat('c', 64), 'done', '{"subscription_id":"sub_plan0000001"}', now() - interval '10 days'),
       ('evt_invoice_ign1', 'invoice.paid', repeat('d', 64), 'ignored', '{"subscription_id":"sub_plan0000001"}', now()),
       ('evt_invoice_oth1', 'invoice.paid', repeat('e', 64), 'done', '{"subscription_id":"sub_other000001"}', now());
select pg_temp.check(pg_temp.sub('active', now() - interval '1 hour', now() + interval '60 days') ->> 'result' = 'awaiting_evidence',
  'an old invoice.paid, an ignored one, and one for another subscription are not evidence');
insert into public.payment_events (event_id, type, body_sha256, status, subject, received_at)
values ('evt_invoice_new1', 'invoice.paid', repeat('f', 64), 'received', '{"subscription_id":"sub_plan0000001"}', now());
select pg_temp.check(pg_temp.sub('active', now() - interval '1 hour', now() + interval '60 days') ->> 'result' = 'renewed', 'a claimed invoice.paid near the old end is evidence on its own');
select pg_temp.check(pg_temp.wallet('H') = 320 and (select evidence = 'invoice_paid' from public.payment_subscription_periods where provider_subscription_id = 'sub_plan0000001' order by recorded_at desc, period_end desc limit 1),
  'the credits come once more and the evidence is named invoice_paid');
delete from public.payment_events;
-- The ended statuses: honoured, and a row we closed is never reopened.
select pg_temp.check(pg_temp.sub('canceled', null, now() + interval '30 days') = jsonb_build_object('ok', true, 'result', 'ended', 'subscription_id', (select id from public.ai_subscriptions where provider_subscription_id = 'sub_plan0000001')),
  'canceled ends the subscription');
select pg_temp.check(pg_temp.pstatus() = 'cancelled' and (select cancelled_at is not null and not cancel_at_period_end from public.ai_subscriptions where provider_subscription_id = 'sub_plan0000001'), 'the row is cancelled and stamped');
select pg_temp.check(pg_temp.sub('active', now() - interval '4 hours', now() + interval '90 days') ->> 'result' = 'cancel_enqueued' and pg_temp.pstatus() = 'cancelled', 'a row we closed is not reopened by a processor that still says active');
select pg_temp.check(pg_temp.tasks('sub_plan0000001') = 1 and (select reason = 'closed_here' from public.payment_tasks where provider_subscription_id = 'sub_plan0000001' and status = 'pending'), 'it is told to stop billing instead');
select pg_temp.check(pg_temp.sub('unpaid', null, now() + interval '30 days') ->> 'result' = 'ended' and pg_temp.sub('incomplete_expired', null, now() + interval '30 days') ->> 'result' = 'ended', 'unpaid and incomplete_expired end it too (a closed row stays closed)');
-- An expired row reopens on a paid renewal, unless the member has meanwhile taken another plan.
update public.ai_subscriptions set status = 'expired', cancelled_at = null, current_period_end = now() - interval '1 day' where provider_subscription_id = 'sub_plan0000001';
select pg_temp.check(pg_temp.sub('active', now() - interval '6 hours', now() + interval '30 days') ->> 'result' = 'reopened', 'a paid renewal reopens an expired row');
select pg_temp.check(pg_temp.pstatus() = 'active', 'and the row is active again');
update public.ai_subscriptions set status = 'expired', current_period_end = now() - interval '1 day' where provider_subscription_id = 'sub_plan0000001';
insert into public.ai_subscriptions (user_id, plan_id, status, current_period_end, source) values (pg_temp.id('H'), pg_temp.id('VISA'), 'active', now() + interval '20 days', 'manual');
update public.payment_tasks set status = 'done', done_at = now() where provider_subscription_id = 'sub_plan0000001';
select pg_temp.check(pg_temp.sub('active', now() - interval '7 hours', now() + interval '60 days') = '{"ok": false, "reason": "mismatch", "review_reason": "superseded_while_billing"}'::jsonb,
  'billing for a plan the member replaced: review, not a second active row');
select pg_temp.check(pg_temp.pstatus() = 'expired' and pg_temp.tasks('sub_plan0000001') = 1 and (select reason = 'review_superseded_while_billing' from public.payment_tasks where provider_subscription_id = 'sub_plan0000001' and status = 'pending')
  and (select count(*) = 1 from public.ai_subscriptions where user_id = pg_temp.id('H') and status = 'active'), 'the expired row stays expired, one active row remains, the billing is cancelled');

-- ───────────────────────────── 12. A reversal signal from an event ─────────────────────────────
set local role authenticated;
select pg_temp.expect_error(format($$ select public.payment_flag_reversal(%L, 'refund', null) $$, pg_temp.id('C1')), 'permission denied');
reset role;
select pg_temp.expect_error(format($$ select public.payment_flag_reversal(%L, 'chargeback', null) $$, pg_temp.id('C1')), '^invalid_argument$');
select pg_temp.expect_error(format($$ select public.payment_flag_reversal(%L, null, null) $$, pg_temp.id('C1')), '^invalid_argument$');
select pg_temp.check(public.payment_flag_reversal(gen_random_uuid(), 'refund', null) = '{"ok": false, "reason": "unknown_checkout"}'::jsonb, 'a checkout that is not ours is unknown');
select pg_temp.check(public.payment_flag_reversal(pg_temp.id('C1'), 'refund', 'bad ref!') = '{"ok": true, "result": "flagged"}'::jsonb, 'a refund signal flags the checkout');
select pg_temp.check((select review_reason = 'reversal_signal' and status = 'completed' from public.payment_checkouts where id = pg_temp.id('C1')), 'for staff to read, without changing its status');
select pg_temp.check((select metadata ->> 'provider_ref' is null and metadata ->> 'kind' = 'refund' from public.financial_audit_logs where action = 'payment_reversal_flagged' and entity_id = pg_temp.id('C1')),
  'an audit row records it, and a reference that is not an id is dropped');
select pg_temp.check(public.payment_flag_reversal(pg_temp.id('C1'), 'refund', null) = '{"ok": true, "result": "noop"}'::jsonb, 'the same signal twice is a no-op');
select pg_temp.check((select count(*) = 1 from public.notifications where user_id = pg_temp.id('S') and dedupe_key = 'payment:reversal:' || pg_temp.id('C1')::text || ':refund:' || pg_temp.id('S')::text), 'and rings the staff once');
select pg_temp.check(public.payment_flag_reversal(pg_temp.id('C1'), 'dispute_opened', 'dp_test000001') = '{"ok": true, "result": "held"}'::jsonb, 'a dispute being opened upgrades the flag and applies the hold');
select pg_temp.check((select review_reason = 'dispute_opened' from public.payment_checkouts where id = pg_temp.id('C1')), 'the reason is now dispute_opened');
select pg_temp.check(public.payment_flag_reversal(pg_temp.id('C1'), 'dispute_opened', null) ->> 'result' = 'noop'
  and public.payment_flag_reversal(pg_temp.id('C1'), 'refund', null) ->> 'result' = 'noop' and public.payment_flag_reversal(pg_temp.id('C1'), 'dispute_closed', null) ->> 'result' = 'noop',
  'a dispute is never downgraded by a later signal, and its hold is applied once');
-- A card plan under dispute is cancelled here and at HandyPay (deterministic hold, D43).
select pg_temp.check(public.payment_flag_reversal(pg_temp.id('PL5'), 'dispute_opened', 'dp_test000002') ->> 'result' = 'held', 'a plan dispute is held');
select pg_temp.check((select status = 'cancelled' from public.ai_subscriptions where provider_subscription_id = 'sub_plan0000003') and pg_temp.tasks('sub_plan0000003') = 1
  and (select reason = 'dispute' from public.payment_tasks where provider_subscription_id = 'sub_plan0000003'), 'the card row is cancelled and the provider cancel enqueued');
-- An Ads deposit under dispute holds the account through the Ads side.
select pg_temp.check(public.payment_flag_reversal(pg_temp.id('AD1'), 'dispute_opened', null) ->> 'result' = 'held', 'an Ads dispute is held');
select pg_temp.check((select count(*) = 1 from public.ads_stub_calls where fn = 'ads_hold_account' and args ->> 'kind' = 'dispute'), 'by asking the Ads side to hold the account');
-- A row already in review keeps the token apply_session returns; a dispute still applies its hold.
select pg_temp.check(public.payment_flag_reversal(pg_temp.id('C3'), 'refund', null) ->> 'result' = 'noop' and (select review_reason = 'amount_mismatch' from public.payment_checkouts where id = pg_temp.id('C3')),
  'a review row keeps its stored reason');
select pg_temp.check(public.payment_flag_reversal(pg_temp.id('C3'), 'dispute_opened', null) ->> 'result' = 'held', 'but a dispute on it is held');

-- ───────────────────────────── 13. Settling a refund ───────────────────────────────────────────
create function pg_temp.reserve(p_checkout uuid, p_amount bigint, p_action text default 'claw_back_unspent') returns uuid language plpgsql as $$
declare v uuid := gen_random_uuid();
begin
  insert into public.payment_refunds (id, checkout_id, amount_minor, credits_action) values (v, p_checkout, p_amount, p_action);
  return v;
end $$;
grant execute on function pg_temp.reserve(uuid, bigint, text) to authenticated, service_role;
select pg_temp.expect_error($$ select public.payment_finish_refund(gen_random_uuid(), 'maybe') $$, '^invalid_argument$');
select pg_temp.check(public.payment_finish_refund(gen_random_uuid(), 'succeeded') = '{"ok": false, "reason": "unknown_refund"}'::jsonb, 'a refund that does not exist is unknown');
set local role authenticated;
select pg_temp.expect_error($$ select public.payment_finish_refund(gen_random_uuid(), 'succeeded') $$, 'permission denied');
reset role;
-- Credit pack: a partial refund takes back the matching share of the credits still unspent.
select set_config('test.RF1', pg_temp.mk('J', 'credit_pack', pg_temp.id('P2'), 600, '{"credits":40}')::text, false);
select set_config('test.WJ', pg_temp.wallet('J')::text, false);
select pg_temp.check(pg_temp.apply(pg_temp.id('RF1')) ->> 'result' = 'completed', 'a pack to refund');
select pg_temp.check(pg_temp.wallet('J') = current_setting('test.WJ')::int + 40, 'its 40 credits reached the wallet');
select set_config('test.WJ', pg_temp.wallet('J')::text, false);
select set_config('test.RR1', pg_temp.reserve(pg_temp.id('RF1'), 300)::text, false);
select pg_temp.check(public.payment_finish_refund(pg_temp.id('RR1'), 'succeeded', 're_test0000001') = '{"ok": true, "state": "succeeded", "reversed_minor": 300, "checkout_status": "completed"}'::jsonb,
  'a partial refund succeeds and the checkout stays completed');
select pg_temp.check(pg_temp.wallet('J') = current_setting('test.WJ')::int - 20 and (select type = 'admin_adjustment' and amount = -20 and balance_after = current_setting('test.WJ')::int - 20 and related_purchase_id is not null
  from public.ai_credit_transactions where user_id = pg_temp.id('J') and type = 'admin_adjustment'), 'half the credits (20 of 40) come back as a negative adjustment row');
select pg_temp.check((select reversed_cents = 300 and status = 'completed' from public.ai_credit_purchases where checkout_id = pg_temp.id('RF1'))
  and (select reversed_minor = 300 from public.payment_checkouts where id = pg_temp.id('RF1')) and (select status = 'succeeded' and provider_ref = 're_test0000001' and finished_at is not null from public.payment_refunds where id = pg_temp.id('RR1')),
  'the purchase, the checkout and the refund row follow');
select pg_temp.check(public.payment_finish_refund(pg_temp.id('RR1'), 'succeeded') = '{"ok": false, "reason": "not_pending"}'::jsonb, 'settling twice is refused');
select set_config('test.RR2', pg_temp.reserve(pg_temp.id('RF1'), 300, 'keep')::text, false);
select pg_temp.check(public.payment_finish_refund(pg_temp.id('RR2'), 'succeeded') ->> 'checkout_status' = 'refunded', 'refunding the rest closes the checkout as refunded');
select pg_temp.check(pg_temp.wallet('J') = current_setting('test.WJ')::int - 20 and (select status = 'refunded' and reversed_cents = 600 from public.ai_credit_purchases where checkout_id = pg_temp.id('RF1')), '`keep` takes back nothing; the purchase is refunded');
-- The wallet never goes below zero: only the unspent part comes back, the shortfall is audited.
select set_config('test.RF2', pg_temp.mk('G', 'credit_pack', pg_temp.id('P1'), 300, '{"credits":20}')::text, false);
select pg_temp.check(pg_temp.apply(pg_temp.id('RF2')) ->> 'result' = 'completed', 'a pack for G');
update public.ai_credit_wallets set balance = 5 where id = pg_temp.id('G');
select set_config('test.RR3', pg_temp.reserve(pg_temp.id('RF2'), 300)::text, false);
select pg_temp.check(public.payment_finish_refund(pg_temp.id('RR3'), 'succeeded') ->> 'checkout_status' = 'refunded' and pg_temp.wallet('G') = 0, 'only the 5 unspent credits come back');
select pg_temp.check((select (metadata ->> 'credits_target')::int = 20 and (metadata ->> 'credits_taken_back')::int = 5 and (metadata ->> 'credits_shortfall')::int = 15
  from public.financial_audit_logs where action = 'payment_refund_succeeded' and entity_id = pg_temp.id('RF2')), 'and the shortfall of 15 is in the audit log');
-- A row in review never credited anything: there is nothing to take back.
select pg_temp.check((select status = 'review' from public.payment_checkouts where id = pg_temp.id('C3')), 'C3 is in review (nothing was ever credited)');
select set_config('test.WK', pg_temp.wallet('K')::text, false);
select set_config('test.RR4', pg_temp.reserve(pg_temp.id('C3'), 300)::text, false);
select pg_temp.check(public.payment_finish_refund(pg_temp.id('RR4'), 'succeeded') ->> 'checkout_status' = 'refunded', 'a review row refunded in full becomes refunded');
select pg_temp.check(pg_temp.wallet('K') = current_setting('test.WK')::int, 'and no credits are touched');
-- Rejected releases the reservation; unknown keeps it and blocks another.
select set_config('test.RF3', pg_temp.mk('G', 'credit_pack', pg_temp.id('P2'), 600, '{"credits":40}')::text, false);
select pg_temp.apply(pg_temp.id('RF3'));
select set_config('test.RR5', pg_temp.reserve(pg_temp.id('RF3'), 600)::text, false);
select pg_temp.expect_error(format($$ select pg_temp.reserve(%L, 100) $$, pg_temp.id('RF3')), 'duplicate key|unique');
select pg_temp.check(public.payment_finish_refund(pg_temp.id('RR5'), 'rejected') = '{"ok": true, "state": "rejected", "reversed_minor": 0, "checkout_status": "completed"}'::jsonb, 'a rejected refund changes nothing');
select set_config('test.RR6', pg_temp.reserve(pg_temp.id('RF3'), 600)::text, false);
select pg_temp.check(public.payment_finish_refund(pg_temp.id('RR6'), 'unknown') ->> 'state' = 'unknown', 'a rejected reservation is released: a new one can be made, and settles unknown');
select pg_temp.expect_error(format($$ select pg_temp.reserve(%L, 100) $$, pg_temp.id('RF3')), 'duplicate key|unique');
select pg_temp.check((select reversed_minor = 0 and status = 'completed' from public.payment_checkouts where id = pg_temp.id('RF3')) and pg_temp.wallet('G') = 40, 'an unknown refund reverses nothing yet, and blocks another one');
select pg_temp.check((select count(*) = 1 from public.notifications where user_id = pg_temp.id('S') and dedupe_key = 'payment:refund_unknown:' || pg_temp.id('RR6')::text || ':' || pg_temp.id('S')::text), 'and rings the staff');
select pg_temp.check(public.payment_finish_refund(pg_temp.id('RR6'), 'succeeded') ->> 'reason' = 'not_pending', 'an unknown refund is settled only by the reconciliation, not by a second outcome');
-- A reservation can never reverse more than was paid.
select set_config('test.RF4', pg_temp.mk('K', 'credit_pack', pg_temp.id('P2'), 600, '{"credits":40}')::text, false);
select pg_temp.apply(pg_temp.id('RF4'));
select set_config('test.RR7', pg_temp.reserve(pg_temp.id('RF4'), 700)::text, false);
select pg_temp.expect_error(format($$ select public.payment_finish_refund(%L, 'succeeded') $$, pg_temp.id('RR7')), '^invalid_argument$');
-- Plans: a partial refund only records; a full one cancels the card row and the provider subscription.
select pg_temp.check((select status = 'active' from public.ai_subscriptions where provider_subscription_id = 'sub_plan0000006'), 'E''s card row is active before the refund');
select set_config('test.RR8', pg_temp.reserve(pg_temp.id('PL8'), 500)::text, false);
select pg_temp.check(public.payment_finish_refund(pg_temp.id('RR8'), 'succeeded') ->> 'checkout_status' = 'completed', 'a partial plan refund leaves the checkout completed');
select pg_temp.check((select status = 'active' from public.ai_subscriptions where provider_subscription_id = 'sub_plan0000006') and pg_temp.tasks('sub_plan0000006') = 0, 'and the subscription running');
select set_config('test.RR9', pg_temp.reserve(pg_temp.id('PL8'), 999)::text, false);
select pg_temp.check(public.payment_finish_refund(pg_temp.id('RR9'), 'succeeded') ->> 'checkout_status' = 'refunded', 'refunding the rest of a plan refunds the checkout');
select pg_temp.check((select status = 'cancelled' from public.ai_subscriptions where provider_subscription_id = 'sub_plan0000006') and pg_temp.tasks('sub_plan0000006') = 1
  and (select reason = 'refund' from public.payment_tasks where provider_subscription_id = 'sub_plan0000006'), 'a full plan refund cancels the card row here and at HandyPay');
-- Ads deposits: the cumulative total goes to the Ads ledger; a failing Ads side never undoes a refund HandyPay already made.
select set_config('test.RR10', pg_temp.reserve(pg_temp.id('AD1'), 2000)::text, false);
select pg_temp.check(public.payment_finish_refund(pg_temp.id('RR10'), 'succeeded') ->> 'state' = 'succeeded', 'an Ads refund settles');
select pg_temp.check((select (args ->> 'total')::bigint = 2000 and args ->> 'kind' = 'refund' and args ->> 'payment_id' = (select reference_id::text from public.payment_checkouts where id = pg_temp.id('AD1'))
  from public.ads_stub_calls where fn = 'ads_record_payment_reversal'), 'the Ads ledger gets the payment id and the cumulative total');
select set_config('test.AD5', pg_temp.mk('E', 'ad_deposit', gen_random_uuid(), 5000)::text, false);
select pg_temp.apply(pg_temp.id('AD5'));
select set_config('test.ads_reversal', '{"ok": false, "reason": "unknown_payment"}', true);
select set_config('test.RR11', pg_temp.reserve(pg_temp.id('AD5'), 5000)::text, false);
select pg_temp.check(public.payment_finish_refund(pg_temp.id('RR11'), 'succeeded') ->> 'checkout_status' = 'refunded', 'the refund stands even when the Ads side refuses');
select pg_temp.check((select review_reason = 'ads_reversal_failed' from public.payment_checkouts where id = pg_temp.id('AD5')), 'and the checkout is flagged for staff');
select set_config('test.ads_reversal', '', true);

-- ───────────────────────────── 14. Grants of what this part wrote ──────────────────────────────
-- (payments_acl.sql enumerates the whole catalog; this is the part's own guard against a forgotten REVOKE.)
select pg_temp.check((select bool_and(has_function_privilege('authenticated', p.oid, 'execute') and not has_function_privilege('anon', p.oid, 'execute')
  and not has_function_privilege('service_role', p.oid, 'execute'))
  from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('payment_card_catalog', 'payment_begin_checkout', 'payment_my_checkout', 'payment_my_card_subscription')),
  'group M: authenticated only');
select pg_temp.check((select count(*) = 8 and bool_and(has_function_privilege('service_role', p.oid, 'execute') and not has_function_privilege('authenticated', p.oid, 'execute')
  and not has_function_privilege('anon', p.oid, 'execute'))
  from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('payment_attach_session', 'payment_fail_checkout', 'payment_resolve_subject', 'payment_touch_check',
    'payment_apply_session', 'payment_apply_subscription', 'payment_flag_reversal', 'payment_finish_refund')), 'group S: the service role only');
select pg_temp.check((select count(*) = 8 and bool_and(not has_function_privilege('authenticated', p.oid, 'execute') and not has_function_privilege('anon', p.oid, 'execute')
  and not has_function_privilege('service_role', p.oid, 'execute'))
  from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('payment_minor_units', 'payment_card_gate', 'payment_assert_no_card_subscription',
    'payment_enqueue_provider_cancel', 'payment_grant_included_credits', 'payment_notify_admins', 'payment_is_currency_list', 'payment_enqueue_cancel_on_subscription_delete')),
  'group I: nobody');
select pg_temp.check((select bool_and(p.prosecdef and p.proconfig @> array['search_path=pg_catalog, public'])
  from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'payment\_%' and p.proname <> 'payment_is_currency_list'),
  'every payment function is a security definer with the fixed search path');
select pg_temp.check((select bool_and(c.relrowsecurity and not has_table_privilege('anon', c.oid, 'select, insert, update, delete') and not has_table_privilege('authenticated', c.oid, 'select, insert, update, delete')
  and has_table_privilege('service_role', c.oid, 'select, insert, update') and not has_table_privilege('service_role', c.oid, 'delete'))
  from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relname in ('payment_settings', 'payment_card_items', 'payment_checkouts', 'payment_events',
    'payment_provider_state', 'payment_tasks', 'payment_refunds', 'payment_subscription_periods')), 'the eight tables: RLS on, no client grant, service role select/insert/update only');
select pg_temp.check((select count(*) = 0 from pg_policy where polrelid in (select oid from pg_class where relname like 'payment\_%' and relkind = 'r')), 'and no policy at all');

-- ───────────────────────────── 15. The platform text guardrails see the new tables ─────────────
-- The event trigger attaches the text-safety trigger to a new table; its per-column limit must never be
-- tighter than the longest value our own CHECKs allow, or a legitimate row would be refused at the trigger.
select pg_temp.check((select count(*) = 8 from pg_trigger t join pg_class c on c.oid = t.tgrelid
  where c.relnamespace = 'public'::regnamespace and t.tgname = 'enforce_platform_text_safety_trigger'
    and c.relname in ('payment_settings', 'payment_card_items', 'payment_checkouts', 'payment_events', 'payment_provider_state', 'payment_tasks', 'payment_refunds', 'payment_subscription_periods')),
  'every new table inherited the platform text-safety trigger');
select pg_temp.check(public.platform_text_limit_for_column('checkout_url') >= 2048 and public.platform_text_limit_for_column('review_note') >= 500
  and public.platform_text_limit_for_column('resolve_note') >= 500 and public.platform_text_limit_for_column('type') >= 80
  and public.platform_text_limit_for_column('provider_session_id') >= 200 and public.platform_text_limit_for_column('event_id') >= 200
  and public.platform_text_limit_for_column('failure_code') >= 64 and public.platform_text_limit_for_column('review_reason') >= 64,
  'no column limit of the trigger is tighter than the CHECK that bounds the same column');

-- ═══════════════════════════════════════ PART 2 ═══════════════════════════════════════════════════
-- The rest of the service functions (event queue, sweeper, outbox, provider health, reconciliation, retention), the
-- staff functions, and the shape of what this half of the migration wrote.
-- Fresh members for this part (U1..U12) and a worker W with the AI-credits permission: the part-1 members hold
-- subscriptions and requests of their own, and one active subscription per member is a unique index.
do $$
declare
  n text;
  v uuid;
begin
  foreach n in array array['U1', 'U2', 'U3', 'U4', 'U5', 'U6', 'U7', 'U8', 'U9', 'U10', 'U11', 'U12', 'W'] loop
    v := gen_random_uuid();
    perform set_config('test.' || n, v::text, false);
    insert into auth.users (id, email) values (v, lower(n) || '-' || left(v::text, 8) || '@payments.invalid');
    insert into public.profiles (id, full_name, role, created_at) values (v, 'Member ' || n, 'user', now() - interval '3 days');
  end loop;
  insert into public.workers (id, permissions) values (current_setting('test.W')::uuid, '["ai_credits"]'::jsonb);
  -- The Ads account gets a name, as in production (ad_accounts.name), for the staff list's summary.
  alter table public.ad_accounts add column if not exists name text not null default 'Conta de anúncios';
end $$;
grant execute on all functions in schema pg_temp to authenticated, service_role;
create function pg_temp.fingerprint(p_paths integer) returns jsonb language sql as $$
  select jsonb_agg('data.object.' || lpad(g::text, 4, '0') || '.field_name:string' order by g) from generate_series(1, p_paths) g
$$;
create function pg_temp.claim(p_id text, p_type text default 'payment.completed', p_status text default 'received', p_subject jsonb default '{}'::jsonb,
                              p_shape jsonb default null, p_hash text default null) returns jsonb language plpgsql as $$
begin
  return public.payment_event_claim(p_id, p_type, true, extract(epoch from now())::bigint, coalesce(p_hash, repeat('a', 64)), p_shape, p_subject, p_status, null);
end $$;
create function pg_temp.ev(p_id text) returns public.payment_events language sql as $$ select * from public.payment_events where event_id = p_id $$;
grant execute on all functions in schema pg_temp to authenticated, service_role;
delete from public.payment_events;

-- ───────────────────────────── 16. The webhook claim ───────────────────────────────────────────
set local role service_role;
select set_config('test.CL', public.payment_event_claim('evt_claim0001', 'payment.completed', true, extract(epoch from now())::bigint, repeat('a', 64),
  '["data.object.id:string"]'::jsonb, '{"session_id":"cs_claim0001","bogus_key":"x","order_id":"not an id!","charge_id":42}'::jsonb)::text, false);
reset role;
select pg_temp.check(pg_temp.j('CL') = '{"claimed": true, "status": "received"}'::jsonb, 'a new delivery is claimed with the status it came with');
select pg_temp.check((select livemode and type = 'payment.completed' and status = 'received' and attempts = 0 and processed_at is null
  and abs(extract(epoch from provider_created_at - now())) < 30 and shape::text = '["data.object.id:string"]' from public.payment_events where event_id = 'evt_claim0001'),
  'the row keeps the mode, the type and the envelope clock; the fingerprint is stored');
select pg_temp.check((select subject = '{"session_id": "cs_claim0001"}'::jsonb from public.payment_events where event_id = 'evt_claim0001'),
  'only ids of the known kinds, shaped like ids, are kept from the subject');
select pg_temp.check(pg_temp.claim('evt_claim0001') = '{"claimed": false, "status": "received", "body_changed": false}'::jsonb, 'the same id and body again is a replay: not claimed, unchanged');
select pg_temp.check(pg_temp.claim('evt_claim0001', p_hash => repeat('b', 64)) = '{"claimed": false, "status": "received", "body_changed": true}'::jsonb, 'the same id with another body says the body changed');
select pg_temp.expect_error($$ select pg_temp.claim('x') $$, '^invalid_argument$');
select pg_temp.expect_error($$ select pg_temp.claim('evt bad id!') $$, '^invalid_argument$');
select pg_temp.expect_error($$ select pg_temp.claim(null) $$, '^invalid_argument$');
select pg_temp.expect_error($$ select pg_temp.claim('evt_claim0002', p_hash => 'NOT-A-HASH') $$, '^invalid_argument$');
select pg_temp.expect_error($$ select pg_temp.claim('evt_claim0002', p_hash => repeat('A', 64)) $$, '^invalid_argument$');
select pg_temp.expect_error($$ select pg_temp.claim('evt_claim0002', p_status => 'done') $$, '^invalid_argument$');
select pg_temp.expect_error($$ select pg_temp.claim('evt_claim0002', p_subject => '[]'::jsonb) $$, '^invalid_argument$');
select pg_temp.expect_error($$ select pg_temp.claim('evt_claim0002', p_subject => null) $$, '^invalid_argument$');
select pg_temp.check((select count(*) = 1 from public.payment_events), 'no refused claim left a row behind');
-- A NULL mode is stored as NULL (S15), a type that is not a word is filed as unknown, a clock outside 2020..2100 is dropped.
select pg_temp.check(public.payment_event_claim('evt_claim0003', 'bad type!', null, 1893456000000, repeat('c', 64), null, '{}'::jsonb) ->> 'claimed' = 'true', 'a delivery with an odd type and a millisecond clock is still claimed');
select pg_temp.check((select livemode is null and type = 'unknown' and provider_created_at is null and shape is null from public.payment_events where event_id = 'evt_claim0003'),
  'NULL mode stays NULL, the type becomes unknown, the bogus clock is dropped');
select pg_temp.check(public.payment_event_claim('evt_claim0004', 'x', true, null, repeat('c', 64), null, '{}'::jsonb) ->> 'claimed' = 'true', 'a NULL envelope clock is allowed');
select pg_temp.check((select provider_created_at is null from public.payment_events where event_id = 'evt_claim0004'), 'and stays NULL');
-- An unusable authentic delivery is claimed already ignored, under the synthetic id of its body hash.
select pg_temp.check(public.payment_event_claim('hash_' || repeat('d', 40), 'unknown', null, null, repeat('d', 64), null, '{}'::jsonb, 'ignored', '{"reason":"bad_id"}'::jsonb)
  = '{"claimed": true, "status": "ignored"}'::jsonb, 'an ignored claim keeps its status');
select pg_temp.check((select status = 'ignored' and outcome = '{"reason": "bad_id"}'::jsonb and processed_at is not null from public.payment_events where event_id = 'hash_' || repeat('d', 40)),
  'and its reason, and counts as processed');
-- The fingerprint: 7,900 characters with the real text guardrail trigger loaded (jsonb is outside it, and a text column
-- would have been refused at 2,000). One that is too big for the column never costs the delivery (S2).
select pg_temp.check((select count(*) = 1 from pg_trigger t join pg_class c on c.oid = t.tgrelid where c.relname = 'payment_events' and t.tgname = 'enforce_platform_text_safety_trigger'),
  'the real text guardrail trigger is on payment_events in this suite');
select pg_temp.check(length(pg_temp.fingerprint(208)::text) between 7800 and 8000, 'the fingerprint under test is about 7,900 characters');
select pg_temp.check(pg_temp.claim('evt_shape0001', 'shape.big', p_shape => pg_temp.fingerprint(208)) ->> 'claimed' = 'true', 'the 7,900-character claim is accepted');
select pg_temp.check((select jsonb_array_length(shape::text::jsonb) = 208 and length(shape::text) between 7800 and 8000 from public.payment_events where event_id = 'evt_shape0001'),
  'a 7,900-character fingerprint is stored whole');
select pg_temp.check(pg_temp.claim('evt_shape0002', 'shape.huge', p_shape => pg_temp.fingerprint(600)) ->> 'claimed' = 'true', 'an oversized fingerprint does not make the claim fail');
select pg_temp.check((select shape is null and status = 'received' from public.payment_events where event_id = 'evt_shape0002'),
  'an oversized fingerprint never costs the delivery: it is claimed without it');
select pg_temp.check(pg_temp.claim('evt_shape0003', 'shape.object', p_shape => '{"not":"an array"}'::jsonb) ->> 'claimed' = 'true', 'a fingerprint that is not an array does not make the claim fail');
select pg_temp.check((select shape is null from public.payment_events where event_id = 'evt_shape0003'), 'it is dropped, the delivery kept');
-- Only the first 20 deliveries of a type keep a fingerprint.
select pg_temp.claim('evt_first' || lpad(g::text, 3, '0'), 'first.twenty', p_shape => '["id:string"]'::jsonb) from generate_series(1, 23) g;
select pg_temp.check((select count(*) = 23 and count(shape) = 20 from public.payment_events where type = 'first.twenty'), 'of 23 deliveries of one type, 20 hold a fingerprint');
select pg_temp.check((select bool_and(shape is not null) from public.payment_events where event_id in ('evt_first001', 'evt_first020')) and (select shape is null from public.payment_events where event_id = 'evt_first021'),
  'the first twenty are the ones that keep it');
set local role authenticated;
select pg_temp.expect_error($$ select pg_temp.claim('evt_claim0009') $$, 'permission denied');
reset role;

-- ───────────────────────────── 17. The lease, the outcome and the queue of events ──────────────
delete from public.payment_events;
select pg_temp.claim('evt_take0001');
select pg_temp.check(public.payment_event_take('evt_take0001', 60), 'a received event is taken');
select pg_temp.check((select status = 'processing' and attempts = 1 and lease_until between now() + interval '55 seconds' and now() + interval '65 seconds'
  from public.payment_events where event_id = 'evt_take0001'), 'taking it leases it for the time asked and counts the attempt');
select pg_temp.check(not public.payment_event_take('evt_take0001', 60), 'an event someone holds is not taken twice');
select pg_temp.check(not public.payment_event_take('evt_nobody001', 60), 'an unknown event is not taken');
update public.payment_events set lease_until = now() - interval '1 second' where event_id = 'evt_take0001';
select pg_temp.check(public.payment_event_take('evt_take0001', 5), 'an event whose lease ran out is taken again');
select pg_temp.check((select attempts = 2 and lease_until between now() + interval '29 seconds' and now() + interval '31 seconds'
  from public.payment_events where event_id = 'evt_take0001'), 'and a lease under 30 seconds is raised to 30');
update public.payment_events set lease_until = now() - interval '1 second' where event_id = 'evt_take0001';
select pg_temp.check(public.payment_event_take('evt_take0001', 100000), 'taken with a huge lease');
select pg_temp.check((select lease_until between now() + interval '299 seconds' and now() + interval '301 seconds'
  from public.payment_events where event_id = 'evt_take0001'), 'a lease over 300 seconds is cut to 300');
update public.payment_events set lease_until = now() - interval '1 second' where event_id = 'evt_take0001';
select pg_temp.check(public.payment_event_take('evt_take0001', null), 'taken with a NULL lease');
select pg_temp.check((select lease_until between now() + interval '29 seconds' and now() + interval '31 seconds'
  from public.payment_events where event_id = 'evt_take0001'), 'a NULL lease is 30 seconds');
update public.payment_events set lease_until = null where event_id = 'evt_take0001';
select pg_temp.check(public.payment_event_take('evt_take0001', 30), 'a processing event with no lease at all is not stuck: it can be taken');
select pg_temp.expect_error($$ select public.payment_event_finish('evt_take0001', 'maybe') $$, '^invalid_argument$');
select pg_temp.expect_error($$ select public.payment_event_finish('evt_take0001', null) $$, '^invalid_argument$');
select pg_temp.expect_error($$ select public.payment_event_finish('evt_nobody001', 'done') $$, '^not_found$');
-- Deferred: back after the backoff (60 s x 2^(attempts-1), 12 h at most), or after the time the caller asks for.
select pg_temp.check(public.payment_event_finish('evt_take0001', 'deferred') = '{"ok": true, "status": "deferred"}'::jsonb, 'finish deferred');
select pg_temp.check((select status = 'deferred' and lease_until is null and processed_at is null
  and next_attempt_at between now() + interval '950 seconds' and now() + interval '970 seconds' from public.payment_events where event_id = 'evt_take0001'),
  'after the 5th attempt the default backoff is 60 x 2^4 = 960 s');
select pg_temp.check(not public.payment_event_take('evt_take0001', 30), 'a deferred event is not taken before its time');
select pg_temp.check(jsonb_array_length(public.payment_event_due(10)) = 0, 'and is not due');
update public.payment_events set next_attempt_at = now() - interval '1 second', attempts = 1 where event_id = 'evt_take0001';
select pg_temp.check(jsonb_array_length(public.payment_event_due(10)) = 1, 'once its time has come it is due');
select pg_temp.check(public.payment_event_take('evt_take0001', 30), 'and can be taken');
select pg_temp.check(public.payment_event_finish('evt_take0001', 'deferred', null, 120) ->> 'status' = 'deferred', 'deferred with a retry time');
select pg_temp.check((select next_attempt_at between now() + interval '115 seconds' and now() + interval '125 seconds' from public.payment_events where event_id = 'evt_take0001'),
  'a retry time the caller names is used');
update public.payment_events set next_attempt_at = now() - interval '1 second' where event_id = 'evt_take0001';
select pg_temp.check(public.payment_event_take('evt_take0001', 30), 'taken again');
select pg_temp.check(public.payment_event_finish('evt_take0001', 'done', '{"result":"completed"}'::jsonb) = '{"ok": true, "status": "done"}'::jsonb, 'finish done');
select pg_temp.check((select status = 'done' and processed_at is not null and lease_until is null and outcome = '{"result": "completed"}'::jsonb
        from public.payment_events where event_id = 'evt_take0001'), 'done is final: processed, outcome kept');
select pg_temp.check(public.payment_event_finish('evt_take0001', 'failed') = '{"ok": true, "status": "done"}'::jsonb, 'a finished event is never rewritten by a late finish');
select pg_temp.check((select count(*) = 0 from public.notifications where dedupe_key like 'payment:event_failed:evt_take0001:%'), 'and a late failure rings nobody');
select pg_temp.check(not public.payment_event_take('evt_take0001', 30), 'a finished event is not taken');
-- 12 attempts and still deferred: it fails for good and rings the staff, once.
select pg_temp.claim('evt_take0002');
update public.payment_events set status = 'processing', attempts = 12, lease_until = now() + interval '1 minute' where event_id = 'evt_take0002';
select pg_temp.check(public.payment_event_finish('evt_take0002', 'deferred', '{"reason":"not_ready"}'::jsonb) = '{"ok": true, "status": "failed"}'::jsonb, 'the twelfth deferral is a failure');
select pg_temp.check((select status = 'failed' and outcome ->> 'reason' = 'attempts_exhausted' from public.payment_events where event_id = 'evt_take0002'), 'with the reason');
select pg_temp.check((select count(*) = 1 from public.notifications where user_id = pg_temp.id('S') and dedupe_key = 'payment:event_failed:evt_take0002:' || pg_temp.id('S')::text), 'and the admins are told');
select pg_temp.claim('evt_take0003');
select pg_temp.check(public.payment_event_take('evt_take0003', 30), 'taken');
select pg_temp.check(public.payment_event_finish('evt_take0003', 'failed', '[1,2]'::jsonb) ->> 'status' = 'failed', 'a failure the Worker reports is final');
select pg_temp.check((select outcome is null from public.payment_events where event_id = 'evt_take0003'), 'an outcome that is not an object is not stored');
select pg_temp.claim('evt_take0004');
select pg_temp.check(public.payment_event_take('evt_take0004', 30), 'taken');
select pg_temp.check(public.payment_event_finish('evt_take0004', 'unmatched', jsonb_build_object('pad', repeat('x', 3000))) ->> 'status' = 'unmatched', 'finish unmatched with a big outcome');
select pg_temp.check((select outcome is null and processed_at is not null from public.payment_events where event_id = 'evt_take0004'), 'an outcome over 2,048 bytes is dropped, not an error');
-- The queue: oldest first, at most 50, only what is due.
delete from public.payment_events;
select pg_temp.claim('evt_due' || lpad(g::text, 3, '0')) from generate_series(1, 60) g;
update public.payment_events set next_attempt_at = now() - make_interval(mins => (substr(event_id, 8)::integer)), received_at = now() - make_interval(mins => (substr(event_id, 8)::integer))
 where event_id like 'evt_due%';
select pg_temp.check(jsonb_array_length(public.payment_event_due(500)) = 50 and jsonb_array_length(public.payment_event_due(7)) = 7 and jsonb_array_length(public.payment_event_due(0)) = 1
  and jsonb_array_length(public.payment_event_due(null)) = 50, 'the queue is capped at 50, a limit under 1 is 1, NULL is the cap');
select pg_temp.check(public.payment_event_due(3) -> 0 ->> 'event_id' = 'evt_due060' and public.payment_event_due(3) -> 2 ->> 'event_id' = 'evt_due058', 'oldest first');
select pg_temp.check((public.payment_event_due(1) -> 0) ?& array['event_id', 'type', 'subject', 'attempts', 'livemode', 'provider_created_at'], 'each entry carries the six keys of the contract');
delete from public.payment_events;
select pg_temp.claim('evt_dueA');
select pg_temp.claim('evt_dueB');
select pg_temp.claim('evt_dueC');
select pg_temp.claim('evt_dueD');
select pg_temp.claim('evt_dueE', p_status => 'ignored');
update public.payment_events set status = 'processing', lease_until = now() + interval '1 minute' where event_id = 'evt_dueB';
update public.payment_events set status = 'processing', lease_until = now() - interval '1 minute' where event_id = 'evt_dueC';
update public.payment_events set status = 'deferred', next_attempt_at = now() + interval '1 hour' where event_id = 'evt_dueD';
select pg_temp.check((select array_agg(x ->> 'event_id' order by x ->> 'event_id') from jsonb_array_elements(public.payment_event_due(50)) x) = array['evt_dueA', 'evt_dueC'],
  'due: received, and processing with a lease that ran out; not a live lease, not a future deferral, not an ignored one');
delete from public.payment_events;

-- ───────────────────────────── 18. The sweeper's candidates ────────────────────────────────────
-- Everything still live from the earlier sections is closed first, so the lists below hold only what this section made.
update public.payment_checkouts set status = 'failed', checkout_url = null where status in ('creating', 'open');
select set_config('test.SW1', pg_temp.mk('U1', 'credit_pack', pg_temp.id('P1'), 300, '{"credits":20}', true, 'creating')::text, false);
select set_config('test.SW2', pg_temp.mk('U2', 'credit_pack', pg_temp.id('P1'), 300, '{"credits":20}', true, 'creating')::text, false);
select set_config('test.SW3', pg_temp.mk('U3', 'ad_deposit', gen_random_uuid(), 2000, '{}', true, 'creating')::text, false);
update public.payment_checkouts set created_at = now() - interval '3 minutes' where id in (pg_temp.id('SW1'), pg_temp.id('SW3'));
select set_config('test.BASE', pg_temp.calls('ads_fail_deposit')::text, false);
select pg_temp.check(public.payment_sweep_candidates(10) = '[]'::jsonb, 'with nothing open there are no candidates');
select pg_temp.check((select status = 'failed' and failure_code = 'create_unconfirmed' and checkout_url is null from public.payment_checkouts where id = pg_temp.id('SW1'))
  and (select status = 'creating' from public.payment_checkouts where id = pg_temp.id('SW2')), 'an attempt that never got a session in two minutes is over; a fresh one is left alone');
select pg_temp.check(pg_temp.calls('ads_fail_deposit') = current_setting('test.BASE')::int + 1, 'and an Ads deposit attempt tells the Ads side it failed');
-- A session HandyPay says is paid that our function kept refusing: review and ring the staff (the subscription it may carry is left to them).
select set_config('test.SW4', pg_temp.mk('U4', 'ai_plan', pg_temp.id('PASS'), 1499, '{}', true, 'open')::text, false);
update public.payment_checkouts set provider_subscription_id = 'sub_apperr00001' where id = pg_temp.id('SW4');
select set_config('test.SW5', pg_temp.mk('U5', 'credit_pack', pg_temp.id('P1'), 300, '{"credits":20}', true, 'open')::text, false);
update public.payment_checkouts set status = 'completed', completed_at = now() where id = pg_temp.id('SW5');
select set_config('test.SW6', pg_temp.mk('U6', 'credit_pack', pg_temp.id('P2'), 600, '{"credits":40}', true, 'open')::text, false);
select pg_temp.claim('evt_apperr0001');
select pg_temp.claim('evt_apperr0002');
select pg_temp.claim('evt_apperr0003');
select pg_temp.claim('evt_apperr0004');
update public.payment_events set status = 'failed', outcome = jsonb_build_object('reason', 'apply_error', 'checkout_id', pg_temp.id('SW4')) where event_id = 'evt_apperr0001';
update public.payment_events set status = 'failed', outcome = jsonb_build_object('reason', 'apply_error', 'checkout_id', pg_temp.id('SW5')) where event_id = 'evt_apperr0002';
update public.payment_events set status = 'failed', outcome = '{"reason":"apply_error","checkout_id":"zzz-not-a-uuid"}'::jsonb where event_id = 'evt_apperr0003';
update public.payment_events set status = 'failed', outcome = jsonb_build_object('reason', 'something_else', 'checkout_id', pg_temp.id('SW6')) where event_id = 'evt_apperr0004';
select public.payment_sweep_candidates(10);
select pg_temp.check((select status = 'review' and review_reason = 'apply_error' and checkout_url is null from public.payment_checkouts where id = pg_temp.id('SW4')), 'a checkout named by an apply_error event goes to review');
select pg_temp.check(pg_temp.tasks('sub_apperr00001') = 0,
  'and the subscription it carries is NOT cancelled at HandyPay: the cause is unknown and a cancel cannot be undone, so the staff decide (L1-9)');
select pg_temp.check((select count(*) = 1 from public.notifications where user_id = pg_temp.id('S') and dedupe_key = 'payment:review:' || pg_temp.id('SW4')::text || ':' || pg_temp.id('S')::text), 'and the staff are told');
select pg_temp.check((select status = 'completed' and review_reason is null from public.payment_checkouts where id = pg_temp.id('SW5')), 'a completed checkout is never moved');
select pg_temp.check((select status = 'open' from public.payment_checkouts where id = pg_temp.id('SW6')), 'an event with another reason moves nothing, and a malformed checkout id is ignored');
select public.payment_sweep_candidates(10);
select pg_temp.check(pg_temp.tasks('sub_apperr00001') = 0 and (select count(*) = 1 from public.financial_audit_logs where action = 'payment_review' and entity_id = pg_temp.id('SW4')), 'running it again changes nothing');
-- Candidates: evidence first, then oldest; rows without evidence back off 3 / 10 / 30 / 120 / 360 minutes.
update public.payment_checkouts set status = 'failed', checkout_url = null where status in ('creating', 'open');
select set_config('test.CA1', pg_temp.mk('U1', 'credit_pack', pg_temp.id('P1'), 300, '{"credits":20}', true, 'open')::text, false);   -- evidence: the member came back
select set_config('test.CA2', pg_temp.mk('U2', 'credit_pack', pg_temp.id('P1'), 300, '{"credits":20}', true, 'open')::text, false);   -- old, no evidence
select set_config('test.CA3', pg_temp.mk('U3', 'credit_pack', pg_temp.id('P1'), 300, '{"credits":20}', true, 'open')::text, false);   -- fresh, no evidence
select set_config('test.CA4', pg_temp.mk('U4', 'credit_pack', pg_temp.id('P1'), 300, '{"credits":20}', true, 'open')::text, false);   -- two polls, 20 min ago
select set_config('test.CA5', pg_temp.mk('U5', 'credit_pack', pg_temp.id('P1'), 300, '{"credits":20}', true, 'open')::text, false);   -- two polls, 31 min ago
select set_config('test.CA6', pg_temp.mk('U6', 'credit_pack', pg_temp.id('P1'), 300, '{"credits":20}', true, 'open')::text, false);   -- an event named it, polled 2 min ago
select set_config('test.CA7', pg_temp.mk('U7', 'ad_deposit', gen_random_uuid(), 2000, '{}', true, 'open')::text, false);
update public.payment_checkouts set created_at = now() - interval '10 minutes', returned_at = now() - interval '9 minutes' where id = pg_temp.id('CA1');
update public.payment_checkouts set created_at = now() - interval '4 hours' where id = pg_temp.id('CA2');
update public.payment_checkouts set created_at = now() - interval '1 minute' where id = pg_temp.id('CA3');
update public.payment_checkouts set created_at = now() - interval '5 hours', check_attempts = 2, last_checked_at = now() - interval '20 minutes' where id = pg_temp.id('CA4');
update public.payment_checkouts set created_at = now() - interval '5 hours', check_attempts = 2, last_checked_at = now() - interval '31 minutes' where id = pg_temp.id('CA5');
update public.payment_checkouts set created_at = now() - interval '30 minutes', last_checked_at = now() - interval '2 minutes' where id = pg_temp.id('CA6');
update public.payment_checkouts set created_at = now() - interval '2 hours' where id = pg_temp.id('CA7');
select pg_temp.claim('evt_sess0001', 'payment.completed', p_subject => jsonb_build_object('session_id', pg_temp.sess(pg_temp.id('CA6'))));
select set_config('test.SWEEP', public.payment_sweep_candidates(50)::text, false);
select pg_temp.check((select array_agg((x ->> 'checkout_id')::uuid order by ord) from jsonb_array_elements(pg_temp.j('SWEEP')) with ordinality as t(x, ord))
  = array[pg_temp.id('CA1'), pg_temp.id('CA2'), pg_temp.id('CA7'), pg_temp.id('CA5')],
  'evidence first; then the one looked at longest ago (L1-1: the queue head rotates); a fresh one, one polled 20 minutes ago after two polls, and one polled 2 minutes ago wait');
select pg_temp.check((pg_temp.j('SWEEP') -> 0) ?& array['checkout_id', 'provider_session_id', 'purpose', 'livemode', 'evidence']
  and (pg_temp.j('SWEEP') -> 0 ->> 'evidence')::boolean and not (pg_temp.j('SWEEP') -> 1 ->> 'evidence')::boolean and pg_temp.j('SWEEP') -> 2 ->> 'purpose' = 'ad_deposit'
  and pg_temp.j('SWEEP') -> 0 ->> 'provider_session_id' = pg_temp.sess(pg_temp.id('CA1')), 'each entry says which checkout, session, purpose, mode and whether there is evidence');
update public.payment_checkouts set last_checked_at = now() - interval '4 minutes' where id = pg_temp.id('CA6');
select pg_temp.check((select (x ->> 'evidence')::boolean from jsonb_array_elements(public.payment_sweep_candidates(50)) x where (x ->> 'checkout_id')::uuid = pg_temp.id('CA6')),
  'a row an event named is evidence, and is due again after 3 minutes');
select pg_temp.check(jsonb_array_length(public.payment_sweep_candidates(1)) = 1 and public.payment_sweep_candidates(1) -> 0 ->> 'checkout_id' = pg_temp.id('CA1')::text, 'the limit cuts the list after the ordering (evidence, then the one never looked at / looked at longest ago)');
update public.payment_checkouts set status = 'completed', completed_at = now() where id = pg_temp.id('CA1');
update public.payment_checkouts set status = 'expired', checkout_url = null where id = pg_temp.id('CA2');
select pg_temp.check((select not bool_or((x ->> 'checkout_id')::uuid in (pg_temp.id('CA1'), pg_temp.id('CA2'))) from jsonb_array_elements(public.payment_sweep_candidates(50)) x),
  'only open checkouts are candidates');
set local role service_role;
select pg_temp.check(jsonb_typeof(public.payment_sweep_candidates(5)) = 'array', 'the service role can call it');
reset role;
set local role authenticated;
select pg_temp.expect_error($$ select public.payment_sweep_candidates(5) $$, 'permission denied');
reset role;
update public.payment_checkouts set status = 'failed', checkout_url = null where status in ('creating', 'open');
delete from public.payment_events;

-- ───────────────────────────── 19. Card subscriptions awaiting a decision ──────────────────────
create function pg_temp.csub(p_user text, p_status text, p_end timestamptz, p_pend timestamptz, p_checked timestamptz, p_sub text,
                             p_live boolean default true, p_source text default 'card', p_with_checkout boolean default true) returns void language plpgsql as $$
begin
  insert into public.ai_subscriptions (user_id, plan_id, status, current_period_end, source, provider_subscription_id, provider_period_end, provider_checked_at)
  values (pg_temp.id(p_user), pg_temp.id('PASS'), p_status, p_end, p_source, case when p_source = 'card' then p_sub end, p_pend, p_checked);
  if p_with_checkout then
    insert into public.payment_checkouts (purpose, livemode, user_id, reference_id, amount_minor, currency, status, completed_at, provider_session_id, provider_subscription_id)
    values ('ai_plan', p_live, pg_temp.id(p_user), pg_temp.id('PASS'), 1499, 'usd', 'completed', now(), 'cs_' || replace(gen_random_uuid()::text, '-', ''), p_sub);
  end if;
end $$;
grant execute on all functions in schema pg_temp to authenticated, service_role;
delete from public.ai_subscriptions where user_id in (select pg_temp.id(u) from unnest(array['U1', 'U2', 'U3', 'U6', 'U7', 'U8', 'U9', 'U10', 'U11', 'U12']) u);
select pg_temp.csub('U6', 'active', now() + interval '10 days', now() + interval '40 days', null, 'sub_cand0006');                   -- HandyPay says later: listed
select pg_temp.csub('U7', 'active', now() + interval '10 days', now() + interval '10 days', null, 'sub_cand0007');                  -- nothing pending, not due: not listed
select pg_temp.csub('U8', 'active', now() + interval '12 hours', now() + interval '12 hours', null, 'sub_cand0008', false);         -- renewal due, test mode: listed
select pg_temp.csub('U9', 'active', now() + interval '12 hours', now() + interval '12 hours', now() - interval '5 minutes', 'sub_cand0009'); -- looked at lately: not listed
select pg_temp.csub('U10', 'expired', now() - interval '5 days', now() - interval '5 days', now() - interval '7 hours', 'sub_cand0010'); -- lapsed, not looked at for 7 h: listed
select pg_temp.csub('U11', 'expired', now() - interval '5 days', now() - interval '5 days', now() - interval '1 hour', 'sub_cand0011'); -- lapsed, looked at lately: not listed
select pg_temp.csub('U12', 'expired', now() - interval '40 days', now() - interval '40 days', null, 'sub_cand0012');                 -- lapsed over 30 days ago: not listed
select pg_temp.csub('U1', 'active', now() + interval '12 hours', now() + interval '12 hours', null, 'sub_cand0001', true, 'manual');  -- a manual row
select pg_temp.csub('U2', 'active', now() + interval '12 hours', now() + interval '12 hours', null, 'sub_cand0002', true, 'card', false); -- no checkout: mode unknown
select pg_temp.csub('U3', 'cancelled', now() + interval '12 hours', now() + interval '12 hours', null, 'sub_cand0003');             -- cancelled
select pg_temp.check((select array_agg(x ->> 'provider_subscription_id' order by ord) from jsonb_array_elements(public.payment_subscription_candidates(50)) with ordinality as t(x, ord))
  = array['sub_cand0010', 'sub_cand0008', 'sub_cand0006'], 'candidates: HandyPay says later, renewal due within a day, lapsed within 30 days and not looked at lately; oldest period end first');
select pg_temp.check((select (x ->> 'livemode')::boolean is false from jsonb_array_elements(public.payment_subscription_candidates(50)) x where x ->> 'provider_subscription_id' = 'sub_cand0008')
  and (select (x ->> 'livemode')::boolean from jsonb_array_elements(public.payment_subscription_candidates(50)) x where x ->> 'provider_subscription_id' = 'sub_cand0006'),
  'each entry carries the mode of its checkout');
select pg_temp.check(jsonb_array_length(public.payment_subscription_candidates(1)) = 1 and jsonb_array_length(public.payment_subscription_candidates(null)) = 3, 'the limit applies, NULL is the default');
-- The cancel route's lookup.
select pg_temp.check(public.payment_provider_subscription_for_user(pg_temp.id('U6')) = '{"found": true, "provider_subscription_id": "sub_cand0006", "livemode": true}'::jsonb, 'the active card subscription of a member, with its mode');
select pg_temp.check(public.payment_provider_subscription_for_user(pg_temp.id('U8')) ->> 'livemode' = 'false', 'a test-mode one says so');
select pg_temp.check(public.payment_provider_subscription_for_user(pg_temp.id('U1')) = '{"found": false}'::jsonb, 'a manual subscription is not a card one');
select pg_temp.check(public.payment_provider_subscription_for_user(pg_temp.id('U2')) = '{"found": false}'::jsonb, 'a card subscription whose checkout is unknown has no known mode: not found');
select pg_temp.check(public.payment_provider_subscription_for_user(pg_temp.id('U3')) = '{"found": false}'::jsonb, 'a cancelled one is not found');
select pg_temp.check(public.payment_provider_subscription_for_user(pg_temp.id('U10')) = '{"found": false}'::jsonb, 'nor an expired one');
select pg_temp.check(public.payment_provider_subscription_for_user(gen_random_uuid()) = '{"found": false}'::jsonb and public.payment_provider_subscription_for_user(null) = '{"found": false}'::jsonb, 'nobody, and NULL, are not found');

-- ───────────────────────────── 20. The outbox ──────────────────────────────────────────────────
delete from public.payment_tasks;
select public.payment_enqueue_provider_cancel('sub_task00001', false, 'replaced');
select public.payment_enqueue_provider_cancel('sub_task00002', true, 'staff_cancel');
select public.payment_enqueue_provider_cancel('sub_task00003', false, 'dispute');
update public.payment_tasks set next_attempt_at = now() - interval '3 minutes' where provider_subscription_id = 'sub_task00001';
update public.payment_tasks set next_attempt_at = now() - interval '2 minutes' where provider_subscription_id = 'sub_task00002';
update public.payment_tasks set next_attempt_at = now() + interval '1 hour' where provider_subscription_id = 'sub_task00003';
select pg_temp.check((select array_agg(x ->> 'provider_subscription_id' order by ord) from jsonb_array_elements(public.payment_task_due(10)) with ordinality as t(x, ord)) = array['sub_task00001', 'sub_task00002'],
  'due tasks, oldest first; one scheduled for later is not due');
select pg_temp.check((public.payment_task_due(1) -> 0) ?& array['task_id', 'kind', 'provider_subscription_id', 'at_period_end'] and public.payment_task_due(1) -> 0 ->> 'kind' = 'cancel_subscription'
  and jsonb_array_length(public.payment_task_due(1)) = 1, 'each entry carries the four keys of the contract; the limit applies');
select set_config('test.TK1', (select id::text from public.payment_tasks where provider_subscription_id = 'sub_task00001'), false);
select set_config('test.TK2', (select id::text from public.payment_tasks where provider_subscription_id = 'sub_task00002'), false);
select pg_temp.expect_error($$ select public.payment_task_finish(gen_random_uuid(), true) $$, '^not_found$');
select pg_temp.expect_error(format($$ select public.payment_task_finish(%L, null) $$, pg_temp.id('TK1')), '^invalid_argument$');
select pg_temp.check(public.payment_task_finish(pg_temp.id('TK1'), true) = '{"ok": true, "status": "done"}'::jsonb, 'HandyPay was told: done');
select pg_temp.check((select status = 'done' and done_at is not null from public.payment_tasks where id = pg_temp.id('TK1')), 'and the task is closed');
select pg_temp.check(public.payment_task_finish(pg_temp.id('TK1'), false, 'timeout') = '{"ok": true, "status": "done"}'::jsonb, 'a finished task is not reopened by a late report');
select pg_temp.check(jsonb_array_length(public.payment_task_due(10)) = 1, 'a done task is no longer due');
select pg_temp.check(public.payment_task_finish(pg_temp.id('TK2'), false, 'timeout') = '{"ok": true, "status": "pending"}'::jsonb, 'a failure keeps the task pending');
select pg_temp.check((select attempts = 1 and last_code = 'timeout' and next_attempt_at between now() + interval '295 seconds' and now() + interval '305 seconds'
        from public.payment_tasks where id = pg_temp.id('TK2')), 'and it is retried in 5 minutes');
select pg_temp.check(public.payment_task_finish(pg_temp.id('TK2'), false, 'Bad Code!') ->> 'status' = 'pending', 'a second failure');
select pg_temp.check((select attempts = 2 and last_code = 'timeout' and next_attempt_at between now() + interval '595 seconds' and now() + interval '605 seconds' from public.payment_tasks where id = pg_temp.id('TK2')),
  'is retried in 10; a code that is not a word is not stored, the earlier one stays');
select pg_temp.check(jsonb_array_length(public.payment_task_due(10)) = 0, 'while it waits it is not due');
do $$
declare i integer;
begin
  for i in 1..5 loop perform public.payment_task_finish(current_setting('test.TK2')::uuid, false, 'unavailable'); end loop;
end $$;
select pg_temp.check((select status = 'pending' and attempts = 7 and next_attempt_at between now() + interval '19100 seconds' and now() + interval '19300 seconds' from public.payment_tasks where id = pg_temp.id('TK2')),
  'after seven failures it still waits: 5 x 2^6 = 320 minutes');
select pg_temp.check((select count(*) = 0 from public.notifications where dedupe_key like 'payment:task_failed:%'), 'and nobody has been told yet');
select pg_temp.check(public.payment_task_finish(pg_temp.id('TK2'), false, 'unavailable') = '{"ok": true, "status": "failed"}'::jsonb, 'the eighth failure is final');
select pg_temp.check((select count(*) = 1 from public.notifications where user_id = pg_temp.id('S') and dedupe_key = 'payment:task_failed:' || pg_temp.id('TK2')::text || ':' || pg_temp.id('S')::text),
  'and rings the staff: HandyPay may still be billing a member we cancelled');
select pg_temp.check(public.payment_task_finish(pg_temp.id('TK2'), true) = '{"ok": true, "status": "failed"}'::jsonb, 'a failed task stays failed');
select public.payment_enqueue_provider_cancel('sub_task00002', false, 'again');
select pg_temp.check(pg_temp.tasks('sub_task00002') = 1, 'a failed task frees the subscription: a new request opens a new task');

-- ───────────────────────────── 21. The provider's health and the failure counter ───────────────
create function pg_temp.reset_provider() returns void language plpgsql as $$
begin
  update public.payment_provider_state set status = 'ok', code = null, degraded_until = null, failures_in_window = 0, failures_window_start = null,
         webhook_active = true, webhook_consecutive_failures = 0, livemode = true, previous_secret_since = null, checked_at = now();
end $$;
create function pg_temp.pstate() returns public.payment_provider_state language sql as $$ select * from public.payment_provider_state $$;
create function pg_temp.alerts(p_kind text) returns integer language sql as $$
  select count(*)::integer from public.notifications where user_id = pg_temp.id('S') and dedupe_key like 'payment:' || p_kind || ':%'
$$;
grant execute on all functions in schema pg_temp to authenticated, service_role;
select pg_temp.open_card('on');
select pg_temp.expect_error($$ select public.payment_record_provider_health('maybe') $$, '^invalid_argument$');
select pg_temp.expect_error($$ select public.payment_record_provider_health(null) $$, '^invalid_argument$');
update public.payment_provider_state set status = 'unknown', webhook_active = null, checked_at = null, previous_secret_since = null;
set local role service_role;
select pg_temp.check(public.payment_record_provider_health('ok', null, true, 0, true, false) = '{"ok": true}'::jsonb, 'the poll writes ok');
reset role;
select pg_temp.check((select status = 'ok' and webhook_active and webhook_consecutive_failures = 0 and livemode and previous_secret_since is null
  and checked_at > now() - interval '1 minute' from public.payment_provider_state), 'with the endpoint facts and the poll time');
select pg_temp.check(pg_temp.gate('A', 'credit_pack', pg_temp.id('P1')) = 'OPEN', 'and the gate opens on a fresh ok poll');
select public.payment_record_provider_health('ok', null, true, 0, true, true);
select set_config('test.SINCE', (select previous_secret_since::text from public.payment_provider_state), false);
select pg_temp.check(current_setting('test.SINCE') <> '', 'a previous secret seen: the first time is recorded');
select public.payment_record_provider_health('ok', null, true, 0, true, true);
select pg_temp.check((select previous_secret_since::text = current_setting('test.SINCE') from public.payment_provider_state), 'and kept, not moved, by the next poll');
select public.payment_record_provider_health('ok', null, true, 0, true, null);
select pg_temp.check((select previous_secret_since is not null from public.payment_provider_state), 'an unknown answer leaves it as it was');
select public.payment_record_provider_health('ok', null, true, -3, true, false);
select pg_temp.check((select previous_secret_since is null and webhook_consecutive_failures is null from public.payment_provider_state), 'it is cleared when the secret is gone; a negative failure count is stored as unknown');
update public.payment_provider_state set previous_secret_since = now() - interval '8 days';
select public.payment_record_provider_health('ok', null, true, 0, true, true);
select pg_temp.check((select count(*) = 1 from public.notifications where user_id = pg_temp.id('S') and dedupe_key like 'payment:previous_secret:%'), 'a previous secret older than 7 days rings the staff');
-- Down: rings once per hour and cause; the endpoint becoming inactive rings once.
delete from public.notifications where type = 'payment_alert';
select pg_temp.reset_provider();
select public.payment_record_provider_health('down', 'webhook_inactive', false, 5, true, null);
select pg_temp.check((select status = 'down' and code = 'webhook_inactive' and not webhook_active and webhook_consecutive_failures = 5 and degraded_until is null from public.payment_provider_state), 'a down poll closes it');
select pg_temp.check(pg_temp.gate('A', 'credit_pack', pg_temp.id('P1')) = 'provider_unhealthy', 'the gate is closed');
select pg_temp.check(pg_temp.alerts('provider_down') = 1 and pg_temp.alerts('endpoint_inactive') = 1, 'the staff are told, once each');
select public.payment_record_provider_health('down', 'webhook_inactive', false, 6, true, null);
select pg_temp.check(pg_temp.alerts('provider_down') = 1 and pg_temp.alerts('endpoint_inactive') = 1, 'the same trouble polled again rings nobody');
select public.payment_record_provider_health('ok', null, true, 0, true, null);
select pg_temp.check((select status = 'ok' and code is null from public.payment_provider_state), 'a good authenticated poll clears down');
select public.payment_record_provider_health('down', 'webhook_inactive', false, 5, true, null);
select pg_temp.check(pg_temp.alerts('provider_down') = 1, 'down again in the same hour for the same cause: still one alert');
-- A degraded window is never shortened by the poll; one with no end is bounded; one that has ended heals.
select pg_temp.reset_provider();
update public.payment_provider_state set status = 'degraded', code = 'rate_limited', degraded_until = now() + interval '10 minutes';
select set_config('test.UNTIL', (select degraded_until::text from public.payment_provider_state), false);
select public.payment_record_provider_health('ok', null, true, 0, true, null);
select pg_temp.check((select status = 'degraded' and degraded_until::text = current_setting('test.UNTIL') and code = 'rate_limited' and checked_at > now() - interval '1 minute' from public.payment_provider_state),
  'an ok poll leaves a running degraded window exactly as it was (D46), and still stamps the poll');
select pg_temp.check(pg_temp.gate('A', 'credit_pack', pg_temp.id('P1')) = 'provider_unhealthy', 'so the gate stays closed');
update public.payment_provider_state set degraded_until = null;
select public.payment_record_provider_health('ok', null, true, 0, true, null);
select pg_temp.check((select status = 'degraded' and degraded_until between now() + interval '14 minutes' and now() + interval '16 minutes' from public.payment_provider_state),
  'a degraded state with no end (NULL) is bounded to 15 minutes by the poll, not left stuck');
update public.payment_provider_state set degraded_until = now() - interval '1 minute';
select public.payment_record_provider_health('ok', null, true, 0, true, null);
select pg_temp.check((select status = 'ok' and degraded_until is null from public.payment_provider_state), 'a window that has ended heals');
select pg_temp.reset_provider();
select public.payment_record_provider_health('degraded', 'slow', true, 0, true, null);
select pg_temp.check((select status = 'degraded' and degraded_until between now() + interval '4 minutes' and now() + interval '6 minutes' from public.payment_provider_state), 'a degraded poll with no window running opens one of 5 minutes');
update public.payment_provider_state set degraded_until = now() + interval '10 minutes';
select public.payment_record_provider_health('degraded', 'slow', true, 0, true, null);
select pg_temp.check((select degraded_until > now() + interval '9 minutes' from public.payment_provider_state), 'and never shortens one that is running');

-- The failure counter: three in five minutes degrade for 60 s, a 429 for Retry-After clamped to 60..900 s, a refused key is down.
select pg_temp.reset_provider();
select pg_temp.check(public.payment_record_provider_failure('timeout') = '{"ok": true, "status": "ok", "degraded_until": null}'::jsonb, 'one failure does not close card');
select public.payment_record_provider_failure('unavailable');
select pg_temp.check((select status = 'ok' and failures_in_window = 2 from public.payment_provider_state), 'two are counted, still ok');
select pg_temp.check(public.payment_record_provider_failure('timeout') ->> 'status' = 'degraded', 'the third in the window degrades the provider');
select pg_temp.check((select status = 'degraded' and code = 'timeout' and degraded_until between now() + interval '55 seconds' and now() + interval '65 seconds' and failures_in_window = 3 from public.payment_provider_state),
  'for 60 seconds');
select pg_temp.check(pg_temp.gate('A', 'credit_pack', pg_temp.id('P1')) = 'provider_unhealthy', 'and the gate is closed');
select pg_temp.check(public.payment_record_provider_failure('rate_limited', 600) ->> 'status' = 'degraded', 'a 429 degrades the provider');
select pg_temp.check((select degraded_until between now() + interval '595 seconds' and now() + interval '605 seconds' from public.payment_provider_state), 'for Retry-After');
select public.payment_record_provider_failure('rate_limited', 61);
select pg_temp.check((select degraded_until between now() + interval '595 seconds' and now() + interval '605 seconds' from public.payment_provider_state), 'a shorter Retry-After never shortens a window that is running');
select pg_temp.reset_provider();
select public.payment_record_provider_failure('rate_limited', 5);
select pg_temp.check((select degraded_until between now() + interval '55 seconds' and now() + interval '65 seconds' from public.payment_provider_state), 'a Retry-After under 60 is raised to 60');
select pg_temp.reset_provider();
select public.payment_record_provider_failure('rate_limited', 99999);
select pg_temp.check((select degraded_until between now() + interval '895 seconds' and now() + interval '905 seconds' from public.payment_provider_state), 'and over 900 is cut to 900');
select pg_temp.reset_provider();
update public.payment_provider_state set failures_in_window = 2, failures_window_start = now() - interval '6 minutes';
select pg_temp.check(public.payment_record_provider_failure('timeout') ->> 'status' = 'ok', 'a failure after an old window does not degrade');
select pg_temp.check((select failures_in_window = 1 from public.payment_provider_state), 'a window older than 5 minutes starts again');
select pg_temp.reset_provider();
update public.payment_provider_state set status = 'degraded', degraded_until = null, failures_in_window = 2, failures_window_start = now();
select pg_temp.check(public.payment_record_provider_failure('Bad Code!') ->> 'status' = 'degraded', 'the third failure on a degraded state with no end');
select pg_temp.check((select degraded_until between now() + interval '55 seconds' and now() + interval '65 seconds' and code = 'unknown' from public.payment_provider_state),
  'gives it one, and a code that is not a word is filed as unknown');
select pg_temp.check(public.payment_record_provider_failure(null) ->> 'status' = 'degraded', 'a NULL code is not an error');
select pg_temp.reset_provider();
update public.payment_provider_state set status = 'unknown';
select public.payment_record_provider_failure('timeout', 120);
select pg_temp.check((select status = 'unknown' and degraded_until is null from public.payment_provider_state), 'a provider nobody has vouched for is not promoted to degraded');
select pg_temp.reset_provider();
delete from public.notifications where type = 'payment_alert';
select pg_temp.check(public.payment_record_provider_failure('key_refused') = '{"ok": true, "status": "down", "degraded_until": null}'::jsonb, 'a refused key sets it down');
select pg_temp.check(pg_temp.alerts('provider_down') = 1, 'and rings the staff');
select public.payment_record_provider_failure('rate_limited', 300);
select pg_temp.check((select status = 'down' and degraded_until is null from public.payment_provider_state), 'down stays down under a 429: only an authenticated poll clears it');
select pg_temp.reset_provider();
set local role service_role;
select pg_temp.check(public.payment_record_provider_failure('timeout') ->> 'ok' = 'true', 'the service role can call it');
reset role;
set local role authenticated;
select pg_temp.expect_error($$ select public.payment_record_provider_failure('timeout') $$, 'permission denied');
select pg_temp.expect_error($$ select public.payment_record_provider_health('ok') $$, 'permission denied');
reset role;
select pg_temp.open_card('on');

-- ───────────────────────────── 22. Reconciling HandyPay's subscriptions with ours ──────────────
delete from public.payment_tasks;
delete from public.notifications where type = 'payment_alert';
create function pg_temp.fixture_checkout(p_user text, p_sub text, p_status text) returns uuid language plpgsql as $$
declare v uuid := pg_temp.mk(p_user, 'ai_plan', pg_temp.id('PASS'), 1499, '{}', true, 'open');
begin
  update public.payment_checkouts
     set status = p_status, provider_subscription_id = p_sub, checkout_url = null,
         completed_at = case when p_status = 'completed' then now() end,
         review_reason = case when p_status = 'review' then 'amount_mismatch' end
   where id = v;
  return v;
end $$;
grant execute on all functions in schema pg_temp to authenticated, service_role;
update public.payment_checkouts set status = 'failed', checkout_url = null where status in ('creating', 'open');
select pg_temp.fixture_checkout('U1', 'sub_recon00001', 'review');          -- a) review, no owner: cancelled at HandyPay
select pg_temp.fixture_checkout('U2', 'sub_recon00003', 'review');          -- the same, but HandyPay already ended it: untouched
select pg_temp.fixture_checkout('U3', 'sub_recon00004', 'completed');       -- completed with no active owner: left to the event path
select set_config('test.RCF', pg_temp.fixture_checkout('U4', null, 'failed')::text, false);   -- matched by order id, not by subscription
select pg_temp.check(public.payment_reconcile_subscriptions(jsonb_build_array(
    jsonb_build_object('provider_subscription_id', 'sub_recon00001', 'status', 'active', 'order_id', gen_random_uuid()),
    jsonb_build_object('provider_subscription_id', 'sub_recon00002', 'status', 'active', 'order_id', gen_random_uuid()),
    jsonb_build_object('provider_subscription_id', 'sub_cand0006', 'status', 'active', 'order_id', gen_random_uuid()),
    jsonb_build_object('provider_subscription_id', 'sub_recon00003', 'status', 'canceled'),
    jsonb_build_object('provider_subscription_id', 'sub_recon00004', 'status', 'active'),
    jsonb_build_object('provider_subscription_id', 'sub_recon00005', 'status', 'active', 'order_id', pg_temp.id('RCF')),
    jsonb_build_object('provider_subscription_id', 'not-a-subscription', 'status', 'active'),
    jsonb_build_object('status', 'active'),
    to_jsonb(42), 'null'::jsonb)) = '{"enqueued": 2, "alerts": 1, "owned": 1}'::jsonb, 'a) cancel those whose checkout is dead and no row owns, b) alert on strangers, c) count the owned');
select pg_temp.check(pg_temp.tasks('sub_recon00001') = 1 and (select reason = 'reconcile' from public.payment_tasks where provider_subscription_id = 'sub_recon00001')
  and pg_temp.tasks('sub_recon00005') = 1, 'a review checkout and one matched by order id each have their cancel queued');
select pg_temp.check(pg_temp.tasks('sub_recon00002') = 0 and pg_temp.tasks('sub_recon00003') = 0 and pg_temp.tasks('sub_recon00004') = 0 and pg_temp.tasks('sub_cand0006') = 0,
  'a stranger is never cancelled; an ended one, a completed one and an owned one are left alone');
select pg_temp.check(pg_temp.alerts('foreign_subscription') = 1, 'the stranger rings the staff');
select pg_temp.check(public.payment_reconcile_subscriptions(jsonb_build_array(jsonb_build_object('provider_subscription_id', 'sub_recon00001', 'status', 'active'))) ->> 'enqueued' = '1', 'running it again asks again');
select pg_temp.check((select count(*) = 2 from public.payment_tasks where status = 'pending'), 'but queues no second task for the same subscription');
select pg_temp.check(public.payment_reconcile_subscriptions('[]'::jsonb) = '{"enqueued": 0, "alerts": 0, "owned": 0}'::jsonb, 'an empty list does nothing');
select pg_temp.expect_error($$ select public.payment_reconcile_subscriptions('{"a":1}'::jsonb) $$, '^invalid_argument$');
select pg_temp.expect_error($$ select public.payment_reconcile_subscriptions(null) $$, '^invalid_argument$');
select pg_temp.expect_error($$ select public.payment_reconcile_subscriptions((select jsonb_agg(jsonb_build_object('provider_subscription_id', 'sub_bulk' || lpad(g::text, 5, '0'))) from generate_series(1, 1001) g)) $$, '^invalid_argument$');
set local role authenticated;
select pg_temp.expect_error($$ select public.payment_reconcile_subscriptions('[]'::jsonb) $$, 'permission denied');
reset role;

-- ───────────────────────────── 23. Retention of the event store ────────────────────────────────
delete from public.payment_events;
select pg_temp.claim('evt_old_done01');
select pg_temp.claim('evt_old_ign001', p_status => 'ignored');
select pg_temp.claim('evt_old_unm001');
select pg_temp.claim('evt_old_fail01');
select pg_temp.claim('evt_old_recv01');
select pg_temp.claim('evt_old_defr01');
select pg_temp.claim('evt_mid_done01');
select pg_temp.claim('evt_new_done01');
update public.payment_events set status = 'done' where event_id in ('evt_old_done01', 'evt_mid_done01', 'evt_new_done01');
update public.payment_events set status = 'unmatched' where event_id = 'evt_old_unm001';
update public.payment_events set status = 'failed' where event_id = 'evt_old_fail01';
update public.payment_events set status = 'deferred' where event_id = 'evt_old_defr01';
update public.payment_events set received_at = now() - interval '200 days' where event_id like 'evt_old_%';
update public.payment_events set received_at = now() - interval '100 days' where event_id = 'evt_mid_done01';
set local role service_role;
select set_config('test.PURGED', public.payment_purge_events()::text, false);
reset role;
select pg_temp.check(current_setting('test.PURGED') = '3', 'the default keeps 180 days: finished, ignored and unmatched deliveries older than that go');
select pg_temp.check((select array_agg(event_id order by event_id) from public.payment_events) = array['evt_mid_done01', 'evt_new_done01', 'evt_old_defr01', 'evt_old_fail01', 'evt_old_recv01'],
  'a failed, a received and a deferred one are never purged, however old; neither is anything newer');
select pg_temp.check(public.payment_purge_events(interval '30 days') = 1, 'a shorter interval purges the 100-day-old one');
select pg_temp.check((select count(*) = 4 from public.payment_events), 'and nothing else');
select pg_temp.expect_error($$ select public.payment_purge_events(interval '14 days') $$, '^invalid_argument$');
select pg_temp.expect_error($$ select public.payment_purge_events(null) $$, '^invalid_argument$');
select pg_temp.check(public.payment_purge_events(interval '15 days') = 0, 'the shortest interval allowed is the webhook freshness window plus a day');
set local role authenticated;
select pg_temp.expect_error($$ select public.payment_purge_events() $$, 'permission denied');
reset role;
delete from public.payment_events;

-- ───────────────────────────── 24. Staff: who may call what, and the panel ─────────────────────
-- pg_temp.call runs one statement that returns jsonb as a signed-in user under the authenticated role; the role is back to
-- the test owner afterwards (and a raise rolls the SET LOCAL back with the sub-transaction that expect_error opens).
create function pg_temp.call(p_user text, p_sql text) returns jsonb language plpgsql as $$
declare v jsonb;
begin
  perform pg_temp.act(p_user);
  set local role authenticated;
  execute p_sql into v;
  reset role;
  return v;
end $$;
create function pg_temp.denied(p_user text, p_sql text) returns void language plpgsql as $$
begin
  perform pg_temp.expect_error(format($q$ select pg_temp.call(%L, %L) $q$, p_user, p_sql), '^unauthorized$');
end $$;
grant execute on all functions in schema pg_temp to authenticated, service_role;
select pg_temp.open_card('on');
select pg_temp.denied('A', 'select public.payment_admin_state()');
select pg_temp.denied('A', $$ select public.payment_admin_set_card('off') $$);
select pg_temp.denied('A', format($$ select public.payment_admin_set_card_items('credit_pack', array[%L]::uuid[], false) $$, pg_temp.id('P1')));
select pg_temp.denied('A', format($$ select public.payment_admin_begin_refund(%L, null, 'keep', null, 'x') $$, gen_random_uuid()));
select pg_temp.denied('A', format($$ select public.payment_admin_resolve_refund(%L, 'rejected', null, 'a note', 'x') $$, gen_random_uuid()));
select pg_temp.denied('A', format($$ select public.payment_admin_resolve(%L, 'a note') $$, gen_random_uuid()));
select pg_temp.denied('A', 'select public.payment_admin_list()');
select pg_temp.denied('A', 'select public.payment_admin_list_events()');
select pg_temp.denied('A', format($$ select public.payment_admin_get(%L) $$, gen_random_uuid()));
-- A worker with the AI-credits permission reads the lists but changes and sees nothing else.
select pg_temp.check(jsonb_typeof(pg_temp.call('W', 'select public.payment_admin_list()') -> 'items') = 'array', 'the AI-credits staff read the payments list');
select pg_temp.check(jsonb_typeof(pg_temp.call('W', 'select public.payment_admin_list_events()') -> 'items') = 'array', 'and the events list');
select pg_temp.denied('W', 'select public.payment_admin_state()');
select pg_temp.denied('W', $$ select public.payment_admin_set_card('off') $$);
select pg_temp.denied('W', format($$ select public.payment_admin_resolve(%L, 'a note') $$, gen_random_uuid()));
select pg_temp.denied('W', format($$ select public.payment_admin_begin_refund(%L, null, 'keep', null, 'x') $$, gen_random_uuid()));
set local role anon;
select pg_temp.expect_error($$ select public.payment_admin_state() $$, 'permission denied');
select pg_temp.expect_error($$ select public.payment_admin_list() $$, 'permission denied');
reset role;
-- The panel: switches, provider, counters, ages, one row per pack and plan, the first fingerprint of each type.
delete from public.payment_events;
select pg_temp.claim('evt_state0001', 'payment.completed', p_shape => pg_temp.fingerprint(208));
select pg_temp.claim('evt_state0002', 'payment.completed', p_shape => '["id:string"]'::jsonb);
select pg_temp.claim('evt_state0003', 'invoice.paid', p_shape => '["other:string"]'::jsonb);
select pg_temp.claim('evt_state0004', 'payment.failed');
select pg_temp.claim('evt_state0005', 'payment.failed');
select pg_temp.claim('evt_state0006', 'payment.failed', p_status => 'ignored');
update public.payment_events set status = 'failed' where event_id = 'evt_state0004';
update public.payment_events set status = 'unmatched' where event_id = 'evt_state0005';
update public.payment_events set outcome = '{"reason":"malformed"}'::jsonb where event_id = 'evt_state0006';
update public.payment_events set received_at = now() - interval '1 hour' where event_id = 'evt_state0001';
select set_config('test.OLDOPEN', pg_temp.mk('U1', 'credit_pack', pg_temp.id('P2'), 600, '{"credits":40}')::text, false);
update public.payment_checkouts set returned_at = now() - interval '90 minutes' where id = pg_temp.id('OLDOPEN');
select set_config('test.OLDREV', pg_temp.mk('U2', 'credit_pack', pg_temp.id('P2'), 600, '{"credits":40}', true, 'review')::text, false);
update public.payment_checkouts set status = 'review', review_reason = 'amount_mismatch', last_checked_at = now() - interval '1500 minutes' where id = pg_temp.id('OLDREV');
select set_config('test.STATE', pg_temp.call('S', 'select public.payment_admin_state()')::text, false);
select pg_temp.check((pg_temp.j('STATE') ->> 'settings') is not null and pg_temp.j('STATE') -> 'settings' ->> 'card_mode' = 'on'
  and pg_temp.j('STATE') -> 'settings' -> 'card_purposes' = '["credit_pack", "ai_plan", "ad_deposit"]'::jsonb and pg_temp.j('STATE') -> 'settings' -> 'card_currencies' = '["usd"]'::jsonb
  and (pg_temp.j('STATE') -> 'settings' ->> 'min_account_age_hours')::int = 24 and (pg_temp.j('STATE') -> 'settings' ->> 'updated_at') is not null, 'the panel carries the switches');
select pg_temp.check(pg_temp.j('STATE') -> 'provider' ->> 'status' = 'ok' and (pg_temp.j('STATE') -> 'provider' ->> 'webhook_active')::boolean
  and (pg_temp.j('STATE') -> 'provider') ?& array['code', 'webhook_consecutive_failures', 'checked_at', 'degraded_until', 'previous_secret_since'], 'the provider state, with the keys of the contract');
select pg_temp.check((pg_temp.j('STATE') -> 'counts' ->> 'failed_events')::int = 1 and (pg_temp.j('STATE') -> 'counts' ->> 'unmatched_events')::int = 1
  and (pg_temp.j('STATE') -> 'counts' ->> 'unusable_deliveries_24h')::int = 1
  and (pg_temp.j('STATE') -> 'counts' ->> 'open')::int = (select count(*) from public.payment_checkouts where status in ('creating', 'open'))
  and (pg_temp.j('STATE') -> 'counts' ->> 'review')::int = (select count(*) from public.payment_checkouts where status = 'review')
  and (pg_temp.j('STATE') -> 'counts' ->> 'pending_tasks')::int = (select count(*) from public.payment_tasks where status = 'pending')
  and (pg_temp.j('STATE') -> 'counts' ->> 'failed_tasks')::int = (select count(*) from public.payment_tasks where status = 'failed')
  and (pg_temp.j('STATE') -> 'counts' ->> 'unknown_refunds')::int = (select count(*) from public.payment_refunds where status = 'unknown'), 'the counters match the tables');
select pg_temp.check((pg_temp.j('STATE') -> 'ages' ->> 'oldest_paid_unconfirmed_minutes')::int between 89 and 91
  and (pg_temp.j('STATE') -> 'ages' ->> 'oldest_review_minutes')::int >= 1499, 'the ages: a member came back 90 minutes ago, a review waiting 25 hours');
select pg_temp.check((select (i ->> 'amount_minor')::int = 300 and i ->> 'currency' = 'usd' and (i ->> 'enabled')::boolean and (i ->> 'eligible')::boolean and i -> 'reason' = 'null'::jsonb
  from jsonb_array_elements(pg_temp.j('STATE') -> 'items') i where i ->> 'purpose' = 'credit_pack' and (i ->> 'item_id')::uuid = pg_temp.id('P1')), 'an enabled pack: price, enabled, eligible, no reason');
select pg_temp.check((select (i ->> 'amount_minor')::int = 1499 and (i ->> 'enabled')::boolean and (i ->> 'eligible')::boolean
  from jsonb_array_elements(pg_temp.j('STATE') -> 'items') i where i ->> 'purpose' = 'ai_plan' and (i ->> 'item_id')::uuid = pg_temp.id('PASS')), 'an enabled plan');
select pg_temp.check((select i -> 'amount_minor' = '300'::jsonb and i ->> 'currency' = 'eur' and not (i ->> 'eligible')::boolean and i ->> 'reason' = 'item_not_enabled'
  from jsonb_array_elements(pg_temp.j('STATE') -> 'items') i where (i ->> 'item_id')::uuid = pg_temp.id('PEUR')), 'a pack not enabled is listed with its price and why it is closed');
select pg_temp.check((select i -> 'amount_minor' = 'null'::jsonb from jsonb_array_elements(pg_temp.j('STATE') -> 'items') i
   where i ->> 'name' = 'Franc pack'), 'a price that is not in two decimals has no amount');
select pg_temp.check((select i ->> 'reason' = 'plan_unmapped' from jsonb_array_elements(pg_temp.j('STATE') -> 'items') i where (i ->> 'item_id')::uuid = pg_temp.id('MYST'))
  and not exists (select 1 from jsonb_array_elements(pg_temp.j('STATE') -> 'items') i where (i ->> 'item_id')::uuid in (pg_temp.id('FREE'), pg_temp.id('P3'))), 'the gate''s verdict is shown; the free plan and an inactive pack are not listed');
select pg_temp.check(jsonb_array_length(pg_temp.j('STATE') -> 'shapes') = 2 and (select jsonb_array_length(s -> 'shape') = 208 from jsonb_array_elements(pg_temp.j('STATE') -> 'shapes') s where s ->> 'type' = 'payment.completed')
  and (select s -> 'shape' = '["other:string"]'::jsonb from jsonb_array_elements(pg_temp.j('STATE') -> 'shapes') s where s ->> 'type' = 'invoice.paid'),
  'the first fingerprint captured for each type (the 7,900-character one, not the later one)');
select pg_temp.check(not (pg_temp.j('STATE')::text ~ '@payments\.invalid'), 'the panel never carries an e-mail address');
update public.payment_checkouts set status = 'failed', checkout_url = null where id = pg_temp.id('OLDOPEN');
update public.payment_checkouts set status = 'failed', review_reason = null where id = pg_temp.id('OLDREV');
delete from public.payment_events;

-- ───────────────────────────── 25. The master switch and its security code ─────────────────────
delete from public.platform_security_attempts;
delete from public.platform_security_codes;
create function pg_temp.attempts(p_ok boolean) returns integer language sql as $$
  select count(*)::integer from public.platform_security_attempts where key = 'card_payments' and succeeded = p_ok
$$;
create function pg_temp.setting(p_col text) returns text language plpgsql as $$
declare v text;
begin
  execute format('select %I::text from public.payment_settings', p_col) into v;
  return v;
end $$;
grant execute on all functions in schema pg_temp to authenticated, service_role;
select pg_temp.expect_error($$ select pg_temp.call('S', $q$ select public.payment_admin_set_card('maybe') $q$) $$, '^invalid_argument$');
select pg_temp.expect_error($$ select pg_temp.call('S', $q$ select public.payment_admin_set_card(null) $q$) $$, '^invalid_argument$');
select pg_temp.expect_error($$ select pg_temp.call('S', $q$ select public.payment_admin_set_card('on', array['donation']) $q$) $$, '^invalid_argument$');
select pg_temp.expect_error($$ select pg_temp.call('S', $q$ select public.payment_admin_set_card('on', array['credit_pack', null]::text[]) $q$) $$, '^invalid_argument$');
select pg_temp.expect_error($$ select pg_temp.call('S', $q$ select public.payment_admin_set_card('off', null, null, 999) $q$) $$, '^invalid_argument$');
select pg_temp.expect_error($$ select pg_temp.call('S', $q$ select public.payment_admin_set_card('off', null, null, -1) $q$) $$, '^invalid_argument$');
select pg_temp.check(pg_temp.call('S', $$ select public.payment_admin_set_card('off') $$) ->> 'ok' = 'true' and pg_temp.setting('card_mode') = 'off', 'closing card needs no code, not even one that exists');
select pg_temp.check(pg_temp.setting('card_purposes') = '{credit_pack,ai_plan,ad_deposit}', 'and leaves the purposes as they were');
select pg_temp.check(pg_temp.call('S', $$ select public.payment_admin_set_card('on') $$) = '{"ok": false, "reason": "no_code"}'::jsonb and pg_temp.setting('card_mode') = 'off', 'opening card with no security code configured is refused: no_code');
select pg_temp.check(pg_temp.attempts(false) = 0, 'and a missing code is not a failed attempt');
insert into public.platform_security_codes (key, code_hash) values ('card_payments', extensions.crypt('4321-card', extensions.gen_salt('bf')));
select pg_temp.check(pg_temp.call('S', $$ select public.payment_admin_set_card('on') $$) = '{"ok": false, "reason": "invalid_code"}'::jsonb, 'no code typed: invalid_code');
select pg_temp.check(pg_temp.call('S', $$ select public.payment_admin_set_card('on', null, 'wrong') $$) = '{"ok": false, "reason": "invalid_code"}'::jsonb, 'a wrong code: invalid_code');
select pg_temp.check(pg_temp.attempts(false) = 2 and pg_temp.setting('card_mode') = 'off', 'the failed attempts PERSIST (the refusal returns, it does not raise) and nothing changed');
select pg_temp.call('S', $$ select public.payment_admin_set_card('on', null, 'wrong') $$);
select pg_temp.call('S', $$ select public.payment_admin_set_card('on', null, 'wrong') $$);
select pg_temp.call('S', $$ select public.payment_admin_set_card('on', null, 'wrong') $$);
select pg_temp.check(pg_temp.call('S', $$ select public.payment_admin_set_card('on', null, '4321-card') $$) = '{"ok": false, "reason": "locked"}'::jsonb, 'five failures in 15 minutes lock the key: even the right code is refused');
select pg_temp.check(pg_temp.call('S', $$ select public.payment_admin_begin_refund(gen_random_uuid(), null, 'keep', null, '4321-card') $$) = '{"ok": false, "reason": "locked"}'::jsonb, 'for every function that takes it');
select pg_temp.check(pg_temp.call('S', $$ select public.payment_admin_set_card('off') $$) ->> 'ok' = 'true', 'but closing card is still allowed while locked');
update public.platform_security_attempts set created_at = now() - interval '20 minutes';
select pg_temp.check(pg_temp.call('S', $$ select public.payment_admin_set_card('admin', array['ai_plan', 'credit_pack', 'credit_pack'], '4321-card') $$) ->> 'ok' = 'true', 'after 15 minutes the key is open again, and the right code works');
select pg_temp.check(pg_temp.setting('card_mode') = 'admin' and pg_temp.setting('card_purposes') = '{ai_plan,credit_pack}' and pg_temp.setting('updated_by') = pg_temp.id('S')::text,
  'mode, the distinct sorted purposes and who changed it are stored');
select pg_temp.check(pg_temp.attempts(true) = 1, 'the right code is recorded as a successful attempt');
select pg_temp.check((pg_temp.call('S', $$ select public.payment_admin_set_card('on', null, '4321-card') $$) -> 'settings' ->> 'card_mode') = 'on' and pg_temp.setting('card_purposes') = '{ai_plan,credit_pack}',
  'NULL purposes keep the earlier ones; the answer carries the new settings');
select pg_temp.check(pg_temp.call('S', $$ select public.payment_admin_set_card('on', '{}', '4321-card') $$) ->> 'ok' = 'true' and pg_temp.setting('card_purposes') = '{}', 'an empty list closes every purpose');
select pg_temp.check((select count(*) >= 3 from public.financial_audit_logs where action = 'payment_card_mode_changed' and actor_id = pg_temp.id('S')), 'each change is in the financial audit log');
-- Ads deposits may be switched on only once the Ads functions the payment functions call exist.
select pg_temp.check(pg_temp.call('S', $$ select public.payment_admin_set_card('on', array['ad_deposit'], '4321-card') $$) ->> 'ok' = 'true', 'with the Ads functions in place, ad_deposit may be switched on');
drop function public.ads_fail_deposit(uuid);
select pg_temp.expect_error($$ select pg_temp.call('S', $q$ select public.payment_admin_set_card('on', array['ad_deposit'], '4321-card') $q$) $$, '^invalid_argument$');
select pg_temp.check(pg_temp.detail($$ select pg_temp.call('S', $q$ select public.payment_admin_set_card('on', array['ad_deposit'], '4321-card') $q$) $$) = 'ads_not_ready', 'without them it is refused, saying why');
create function public.ads_fail_deposit(p_payment_id uuid) returns void language sql as $$
  insert into public.ads_stub_calls (fn, args) values ('ads_fail_deposit', jsonb_build_object('payment_id', p_payment_id)) $$;
-- The minimum account age is a risk control: it takes the code too.
select pg_temp.check(pg_temp.call('S', $$ select public.payment_admin_set_card('off', null, null, 12) $$) = '{"ok": false, "reason": "invalid_code"}'::jsonb and pg_temp.setting('min_account_age_hours') = '24', 'changing the age without the code is refused');
select pg_temp.check(pg_temp.call('S', $$ select public.payment_admin_set_card('off', null, '4321-card', 48) $$) ->> 'ok' = 'true' and pg_temp.setting('min_account_age_hours') = '48' and pg_temp.setting('card_currencies') = '{usd}',
  'with the code it changes; the allowed currencies are not a switch');
select pg_temp.open_card('on');

-- ───────────────────────────── 26. Which packs and plans may be paid by card ───────────────────
create function pg_temp.enabled(p_purpose text, p_item uuid) returns boolean language sql as $$
  select coalesce((select enabled from public.payment_card_items where purpose = p_purpose and item_id = p_item), false)
$$;
grant execute on all functions in schema pg_temp to authenticated, service_role;
select pg_temp.expect_error(format($$ select pg_temp.call('S', $q$ select public.payment_admin_set_card_items('ad_deposit', array[%L]::uuid[], false) $q$) $$, pg_temp.id('P1')), '^invalid_argument$');
select pg_temp.expect_error($$ select pg_temp.call('S', $q$ select public.payment_admin_set_card_items('credit_pack', array[]::uuid[], false) $q$) $$, '^invalid_argument$');
select pg_temp.expect_error($$ select pg_temp.call('S', $q$ select public.payment_admin_set_card_items('credit_pack', null, false) $q$) $$, '^invalid_argument$');
select pg_temp.expect_error($$ select pg_temp.call('S', $q$ select public.payment_admin_set_card_items('credit_pack', array[gen_random_uuid()], false) $q$) $$, '^invalid_argument$');
select pg_temp.expect_error(format($$ select pg_temp.call('S', $q$ select public.payment_admin_set_card_items('credit_pack', array[%L, null]::uuid[], false) $q$) $$, pg_temp.id('P1')), '^invalid_argument$');
select pg_temp.expect_error(format($$ select pg_temp.call('S', $q$ select public.payment_admin_set_card_items('ai_plan', array[%L]::uuid[], true, '4321-card') $q$) $$, pg_temp.id('FREE')), '^invalid_argument$');
select pg_temp.expect_error(format($$ select pg_temp.call('S', $q$ select public.payment_admin_set_card_items('credit_pack', array[%L]::uuid[], null) $q$) $$, pg_temp.id('P1')), '^invalid_argument$');
select pg_temp.check(pg_temp.call('S', format($$ select public.payment_admin_set_card_items('credit_pack', array[%L, %L, %L]::uuid[], false) $$, pg_temp.id('P1'), pg_temp.id('P2'), pg_temp.id('P1')))
  = '{"ok": true, "count": 2}'::jsonb and not pg_temp.enabled('credit_pack', pg_temp.id('P1')) and not pg_temp.enabled('credit_pack', pg_temp.id('P2')),
  'disabling needs no code and takes each id once');
select pg_temp.check(pg_temp.gate('A', 'credit_pack', pg_temp.id('P1')) = 'item_not_enabled', 'and closes the gate for that pack');
select pg_temp.check(pg_temp.call('S', format($$ select public.payment_admin_set_card_items('credit_pack', array[%L]::uuid[], true) $$, pg_temp.id('P1'))) = '{"ok": false, "reason": "invalid_code"}'::jsonb
  and not pg_temp.enabled('credit_pack', pg_temp.id('P1')), 'enabling without the code is refused');
select pg_temp.check(pg_temp.call('S', format($$ select public.payment_admin_set_card_items('credit_pack', array[%L]::uuid[], true, '4321-card') $$, pg_temp.id('P1'))) = '{"ok": true, "count": 1}'::jsonb
  and pg_temp.enabled('credit_pack', pg_temp.id('P1')), 'with the code it enables');
select pg_temp.check((select updated_by = pg_temp.id('S') from public.payment_card_items where purpose = 'credit_pack' and item_id = pg_temp.id('P1')), 'who did it is stored');
select pg_temp.check(pg_temp.call('S', format($$ select public.payment_admin_set_card_items('ai_plan', array[%L]::uuid[], true, '4321-card') $$, pg_temp.id('VISA')))  ->> 'ok' = 'true' and pg_temp.enabled('ai_plan', pg_temp.id('VISA')), 'plans too');
select pg_temp.check((select count(*) >= 3 from public.financial_audit_logs where action = 'payment_card_items_changed' and actor_id = pg_temp.id('S')), 'each change is audited');
select pg_temp.open_card('on');

-- ───────────────────────────── 27. The lists staff read ────────────────────────────────────────
-- L1/L2: a card payment that superseded a manual request (L1's member also has a verified bank claim); L3: a plan being
-- paid; L4: an Ads deposit; L5: a payment in review; L6: a payment with a refund nobody could confirm.
insert into public.ai_credit_purchase_requests (user_id, package_id, credits_amount, status) values (pg_temp.id('U1'), pg_temp.id('P1'), 20, 'pending');
insert into public.ai_credit_purchase_requests (user_id, package_id, credits_amount, status) values (pg_temp.id('U2'), pg_temp.id('P1'), 20, 'pending');
select set_config('test.REQ1', (select id::text from public.ai_credit_purchase_requests where user_id = pg_temp.id('U1') and status = 'pending'), false);
insert into public.payment_claims (user_id, amount_claimed, currency, status) values (pg_temp.id('U1'), 3, 'USD', 'verified');
select set_config('test.L1', pg_temp.mk('U1', 'credit_pack', pg_temp.id('P1'), 300, '{"credits":20}')::text, false);
select set_config('test.L2', pg_temp.mk('U2', 'credit_pack', pg_temp.id('P1'), 300, '{"credits":20}')::text, false);
select pg_temp.apply(pg_temp.id('L1'));
select pg_temp.apply(pg_temp.id('L2'));
select set_config('test.L3', pg_temp.mk('U3', 'ai_plan', pg_temp.id('PASS'), 1499)::text, false);
select set_config('test.L4', pg_temp.mk('U7', 'ad_deposit', gen_random_uuid(), 2000)::text, false);
update public.payment_checkouts set ad_account_id = pg_temp.id('ACCT') where id = pg_temp.id('L4');
select pg_temp.apply(pg_temp.id('L4'));
select set_config('test.L5', pg_temp.mk('U4', 'credit_pack', pg_temp.id('P2'), 600, '{"credits":40}', true, 'review')::text, false);
update public.payment_checkouts set review_reason = 'amount_mismatch' where id = pg_temp.id('L5');
select set_config('test.L6', pg_temp.mk('U5', 'credit_pack', pg_temp.id('P2'), 600, '{"credits":40}')::text, false);
select pg_temp.apply(pg_temp.id('L6'));
select set_config('test.RL6', pg_temp.reserve(pg_temp.id('L6'), 300)::text, false);
select public.payment_finish_refund(pg_temp.id('RL6'), 'unknown');
-- The tests of paging need distinct creation times; inside one transaction every default is the same instant.
update public.payment_checkouts c set created_at = now() - make_interval(secs => x.n)
  from (select id, row_number() over (order by id) as n from public.payment_checkouts) x where c.id = x.id;
select set_config('test.LIST', pg_temp.call('S', 'select public.payment_admin_list(null, null, 100, null)')::text, false);
select pg_temp.check((select count(*) = least(100, (select count(*) from public.payment_checkouts)) from jsonb_array_elements(pg_temp.j('LIST') -> 'items')), 'the list returns the payments');
select pg_temp.check((select bool_and((a ->> 'created_at')::timestamptz >= (b ->> 'created_at')::timestamptz)
  from (select x as a, lead(x) over (order by ord) as b from jsonb_array_elements(pg_temp.j('LIST') -> 'items') with ordinality t(x, ord)) s where b is not null), 'newest first');
select pg_temp.check((select i ->> 'display_name' = 'Member U1' and i ->> 'summary' = '20 credits' and (i ->> 'amount_minor')::int = 300 and i ->> 'currency' = 'usd' and i ->> 'status' = 'completed'
  and i ->> 'purpose' = 'credit_pack' and (i ->> 'user_id')::uuid = pg_temp.id('U1') and (i ->> 'livemode')::boolean and i -> 'refund_state' = 'null'::jsonb
  and (i ->> 'superseded_request_id')::uuid = pg_temp.id('REQ1') and (i ->> 'has_verified_claim')::boolean is true
  from jsonb_array_elements(pg_temp.j('LIST') -> 'items') i where (i ->> 'id')::uuid = pg_temp.id('L1')),
  'a card payment that superseded a manual request names it, and says a verified bank claim of the member exists');
select pg_temp.check((select (i ->> 'has_verified_claim')::boolean is false and i ->> 'superseded_request_id' is not null
  from jsonb_array_elements(pg_temp.j('LIST') -> 'items') i where (i ->> 'id')::uuid = pg_temp.id('L2')), 'without a claim it says there is none');
select pg_temp.check((select i ->> 'summary' = 'Passaporte (monthly)' and i -> 'superseded_request_id' = 'null'::jsonb and i -> 'has_verified_claim' = 'null'::jsonb and i ->> 'status' = 'open'
  from jsonb_array_elements(pg_temp.j('LIST') -> 'items') i where (i ->> 'id')::uuid = pg_temp.id('L3')), 'a plan row: the plan and its interval; no claim question for a payment that superseded nothing');
select pg_temp.check((select i ->> 'summary' = 'Conta de anúncios' from jsonb_array_elements(pg_temp.j('LIST') -> 'items') i where (i ->> 'id')::uuid = pg_temp.id('L4')), 'an Ads row: the account name');
select pg_temp.check((select i ->> 'review_reason' = 'amount_mismatch' and i ->> 'status' = 'review' from jsonb_array_elements(pg_temp.j('LIST') -> 'items') i where (i ->> 'id')::uuid = pg_temp.id('L5')), 'a review row names its reason');
select pg_temp.check((select i ->> 'refund_state' = 'unknown' and i ->> 'refund_id' is not null and (i ->> 'reversed_minor')::int = 0 from jsonb_array_elements(pg_temp.j('LIST') -> 'items') i where (i ->> 'id')::uuid = pg_temp.id('L6')), 'a refund that is waiting is shown');
select pg_temp.check((pg_temp.j('LIST') -> 'items' -> 0) ?& array['id', 'purpose', 'user_id', 'display_name', 'summary', 'amount_minor', 'currency', 'livemode', 'status', 'review_reason', 'failure_code',
  'last_provider_status', 'last_provider_payment_status', 'reversed_minor', 'refund_state', 'refund_id', 'superseded_request_id', 'has_verified_claim', 'created_at', 'completed_at'], 'each row carries the 20 keys of the contract');
select pg_temp.check(not (pg_temp.j('LIST')::text ~ '@payments\.invalid|"cs_|https://|provider_session_id|checkout_url'), 'a row never carries an e-mail address, a provider id or a payment link');
select set_config('test.F', pg_temp.call('S', $$ select public.payment_admin_list('completed', 'superseded', 100, null) $$)::text, false);
select pg_temp.check((select bool_and(i ->> 'status' = 'completed' and i ->> 'superseded_request_id' is not null) and count(*) >= 2
  and bool_or((i ->> 'id')::uuid = pg_temp.id('L1')) and bool_or((i ->> 'id')::uuid = pg_temp.id('L2')) and not bool_or((i ->> 'id')::uuid in (pg_temp.id('L3'), pg_temp.id('L4'), pg_temp.id('L5')))
  from jsonb_array_elements(pg_temp.j('F') -> 'items') i), 'flag superseded: exactly the payments that superseded a manual request');
select set_config('test.F', pg_temp.call('S', $$ select public.payment_admin_list(null, 'review', 100, null) $$)::text, false);
select pg_temp.check((select bool_and(i ->> 'status' = 'review' or i ->> 'review_reason' is not null) and bool_or((i ->> 'id')::uuid = pg_temp.id('L5')) and not bool_or((i ->> 'id')::uuid = pg_temp.id('L1'))
  from jsonb_array_elements(pg_temp.j('F') -> 'items') i), 'flag review: in review, or carrying a reason');
select set_config('test.F', pg_temp.call('S', $$ select public.payment_admin_list(null, 'unknown_refund', 100, null) $$)::text, false);
select pg_temp.check((select bool_and(i ->> 'refund_state' = 'unknown') and bool_or((i ->> 'id')::uuid = pg_temp.id('L6')) from jsonb_array_elements(pg_temp.j('F') -> 'items') i), 'flag unknown_refund: the refunds nobody could confirm');
select set_config('test.F', pg_temp.call('S', $$ select public.payment_admin_list('open', null, 100, null) $$)::text, false);
select pg_temp.check((select bool_and(i ->> 'status' = 'open') and bool_or((i ->> 'id')::uuid = pg_temp.id('L3')) from jsonb_array_elements(pg_temp.j('F') -> 'items') i), 'a status filter');
select pg_temp.expect_error($$ select pg_temp.call('S', $q$ select public.payment_admin_list('paid') $q$) $$, '^invalid_argument$');
select pg_temp.expect_error($$ select pg_temp.call('S', $q$ select public.payment_admin_list(null, 'everything') $q$) $$, '^invalid_argument$');
-- Paging: pages of 7 reach every payment exactly once, then next_before is null.
do $$
declare
  v_page jsonb;
  v_before text := null;
  v_ids text[] := '{}';
  v_pages integer := 0;
begin
  loop
    v_page := pg_temp.call('S', format('select public.payment_admin_list(null, null, 7, %L)', v_before));
    v_ids := v_ids || array(select x ->> 'id' from jsonb_array_elements(v_page -> 'items') x);
    v_pages := v_pages + 1;
    exit when v_page ->> 'next_before' is null or v_pages > 100;
    v_before := v_page ->> 'next_before';
  end loop;
  if cardinality(v_ids) <> (select count(*) from public.payment_checkouts) or (select count(distinct x) from unnest(v_ids) x) <> cardinality(v_ids) then
    raise exception 'ASSERTION FAILED: paging visits every payment once (% ids over % pages)', cardinality(v_ids), v_pages;
  end if;
end $$;
select pg_temp.check(jsonb_array_length(pg_temp.call('S', 'select public.payment_admin_list(null, null, 3, null)') -> 'items') = 3
  and jsonb_array_length(pg_temp.call('S', 'select public.payment_admin_list(null, null, 0, null)') -> 'items') = 1
  and jsonb_array_length(pg_temp.call('S', 'select public.payment_admin_list(null, null, 5000, null)') -> 'items') = least(100, (select count(*) from public.payment_checkouts)),
  'the page size is 1 to 100');
-- Events.
delete from public.payment_events;
select pg_temp.claim('evt_ev_failed1');
select pg_temp.claim('evt_ev_unmat01');
select pg_temp.claim('evt_ev_malf001', p_status => 'ignored');
select pg_temp.claim('evt_ev_stale01', p_status => 'ignored');
select pg_temp.claim('evt_ev_done001', p_subject => '{"session_id":"cs_evdone0001","subscription_id":"sub_evdone0001","junk":"x"}'::jsonb);
select pg_temp.claim('evt_ev_recv001');
update public.payment_events set status = 'failed', outcome = '{"reason":"attempts_exhausted"}'::jsonb, received_at = now() - interval '3 minutes' where event_id = 'evt_ev_failed1';
update public.payment_events set status = 'unmatched', outcome = '{"reason":"Bad Reason!"}'::jsonb, received_at = now() - interval '2 minutes' where event_id = 'evt_ev_unmat01';
update public.payment_events set outcome = '{"reason":"malformed"}'::jsonb, received_at = now() - interval '1 minutes' where event_id = 'evt_ev_malf001';
update public.payment_events set outcome = '{"reason":"stale"}'::jsonb where event_id = 'evt_ev_stale01';
update public.payment_events set status = 'done' where event_id = 'evt_ev_done001';
select set_config('test.EV', pg_temp.call('S', 'select public.payment_admin_list_events()')::text, false);
select pg_temp.check((select array_agg(x ->> 'event_id' order by ord) from jsonb_array_elements(pg_temp.j('EV') -> 'items') with ordinality t(x, ord)) = array['evt_ev_malf001', 'evt_ev_unmat01', 'evt_ev_failed1'],
  'with no filter: what failed, matched nothing, or was authentic but unusable; newest first');
select pg_temp.check((pg_temp.j('EV') -> 'items' -> 0) ?& array['event_id', 'type', 'status', 'received_at', 'attempts', 'outcome_reason', 'subject']
  and (select x ->> 'outcome_reason' = 'malformed' from jsonb_array_elements(pg_temp.j('EV') -> 'items') x where x ->> 'event_id' = 'evt_ev_malf001')
  and (select x -> 'outcome_reason' = 'null'::jsonb from jsonb_array_elements(pg_temp.j('EV') -> 'items') x where x ->> 'event_id' = 'evt_ev_unmat01'), 'each entry has the seven keys; a reason that is not a word is not shown');
select pg_temp.check((select array_agg(x ->> 'event_id') from jsonb_array_elements(pg_temp.call('S', $$ select public.payment_admin_list_events('done') $$) -> 'items') x) = array['evt_ev_done001']
  and (select x -> 'subject' = '{"session_id": "cs_evdone0001", "subscription_id": "sub_evdone0001"}'::jsonb from jsonb_array_elements(pg_temp.call('S', $$ select public.payment_admin_list_events('done') $$) -> 'items') x),
  'a status filter, and a subject that is ids only');
select pg_temp.check(jsonb_array_length(pg_temp.call('S', $$ select public.payment_admin_list_events('ignored') $$) -> 'items') = 2 and jsonb_array_length(pg_temp.call('S', $$ select public.payment_admin_list_events(null, 1) $$) -> 'items') = 1,
  'ignored deliveries can be listed on request; the limit applies');
select pg_temp.expect_error($$ select pg_temp.call('S', $q$ select public.payment_admin_list_events('maybe') $q$) $$, '^invalid_argument$');
delete from public.payment_events;
-- One full row.
select set_config('test.GET', pg_temp.call('S', format($$ select public.payment_admin_get(%L) $$, pg_temp.id('L1')))::text, false);
select pg_temp.check(pg_temp.j('GET') ?& array['id', 'purpose', 'status', 'livemode', 'amount_minor', 'currency', 'provider_session_id', 'provider_subscription_id', 'reversed_minor', 'review_reason']
  and pg_temp.j('GET') ->> 'provider_session_id' = pg_temp.sess(pg_temp.id('L1')) and pg_temp.j('GET') ->> 'status' = 'completed' and (pg_temp.j('GET') ->> 'amount_minor')::int = 300, 'staff get the full row, session id included');
select pg_temp.check(pg_temp.call('W', format($$ select public.payment_admin_get(%L) $$, pg_temp.id('L5'))) ->> 'review_reason' = 'amount_mismatch', 'the AI-credits staff too');
select pg_temp.expect_error($$ select pg_temp.call('S', $q$ select public.payment_admin_get(gen_random_uuid()) $q$) $$, '^not_found$');
-- L3-3: the read that comes before an ACTION (the re-check) is for admins only; a staff member who may merely look is refused.
select pg_temp.check(pg_temp.call('S', format($$ select public.payment_admin_get(%L, true) $$, pg_temp.id('L5'))) ->> 'review_reason' = 'amount_mismatch', 'L3-3: an admin can read it for an action');
select pg_temp.expect_error(format($$ select pg_temp.call('W', %L) $$, format('select public.payment_admin_get(%L, true)', pg_temp.id('L5'))), '^unauthorized$');

-- ───────────────────────────── 28. Reserving a refund ──────────────────────────────────────────
delete from public.platform_security_attempts;
delete from public.notifications where type = 'payment_alert';
create function pg_temp.refunds(p_checkout uuid, p_status text default null) returns integer language sql as $$
  select count(*)::integer from public.payment_refunds where checkout_id = p_checkout and (p_status is null or status = p_status)
$$;
grant execute on all functions in schema pg_temp to authenticated, service_role;
select set_config('test.RF', pg_temp.mk('U8', 'credit_pack', pg_temp.id('P2'), 600, '{"credits":40}')::text, false);
select pg_temp.apply(pg_temp.id('RF'));
update public.ai_credit_wallets set balance = 100 where id = pg_temp.id('U8');
select pg_temp.expect_error(format($$ select pg_temp.call('S', $q$ select public.payment_admin_begin_refund(%L, null, 'burn', null, '4321-card') $q$) $$, pg_temp.id('RF')), '^invalid_argument$');
select pg_temp.expect_error(format($$ select pg_temp.call('S', $q$ select public.payment_admin_begin_refund(%L, null, 'keep', 'because', '4321-card') $q$) $$, pg_temp.id('RF')), '^invalid_argument$');
select pg_temp.expect_error(format($$ select pg_temp.call('S', $q$ select public.payment_admin_begin_refund(%L, null, null, null, '4321-card') $q$) $$, pg_temp.id('RF')), '^invalid_argument$');
select pg_temp.check(pg_temp.call('S', format($$ select public.payment_admin_begin_refund(%L, null, 'keep', null, 'wrong') $$, pg_temp.id('RF'))) = '{"ok": false, "reason": "invalid_code"}'::jsonb
  and pg_temp.refunds(pg_temp.id('RF')) = 0, 'a wrong code reserves nothing');
select pg_temp.check(pg_temp.call('S', format($$ select public.payment_admin_begin_refund(%L, null, 'keep', null) $$, pg_temp.id('RF'))) ->> 'reason' = 'invalid_code', 'no code at all is invalid_code too');
select pg_temp.check(pg_temp.call('S', $$ select public.payment_admin_begin_refund(gen_random_uuid(), null, 'keep', null, '4321-card') $$) = '{"ok": false, "reason": "not_found"}'::jsonb, 'a checkout that does not exist');
select set_config('test.RFO', pg_temp.mk('U9', 'credit_pack', pg_temp.id('P2'), 600, '{"credits":40}')::text, false);
select set_config('test.RFR', pg_temp.mk('U10', 'credit_pack', pg_temp.id('P2'), 600, '{"credits":40}', true, 'review')::text, false);
select pg_temp.check(pg_temp.call('S', format($$ select public.payment_admin_begin_refund(%L, null, 'keep', null, '4321-card') $$, pg_temp.id('RFO'))) = '{"ok": false, "reason": "not_refundable"}'::jsonb, 'an open checkout was not paid: not refundable');
select pg_temp.check(pg_temp.call('S', format($$ select public.payment_admin_begin_refund(%L, null, 'keep', null, '4321-card') $$, pg_temp.id('RFR'))) ->> 'reason' = 'not_refundable', 'a review row with no session at HandyPay has nothing to refund');
select pg_temp.check(pg_temp.call('S', format($$ select public.payment_admin_begin_refund(%L, 0, 'keep', null, '4321-card') $$, pg_temp.id('RF'))) ->> 'reason' = 'invalid_amount'
  and pg_temp.call('S', format($$ select public.payment_admin_begin_refund(%L, -5, 'keep', null, '4321-card') $$, pg_temp.id('RF'))) ->> 'reason' = 'invalid_amount'
  and pg_temp.call('S', format($$ select public.payment_admin_begin_refund(%L, 601, 'keep', null, '4321-card') $$, pg_temp.id('RF'))) ->> 'reason' = 'invalid_amount', 'zero, negative and more than paid are invalid amounts');
select pg_temp.check(pg_temp.refunds(pg_temp.id('RF')) = 0, 'none of them reserved anything');
select set_config('test.BR', pg_temp.call('S', format($$ select public.payment_admin_begin_refund(%L, 100, 'keep', 'duplicate', '4321-card') $$, pg_temp.id('RF')))::text, false);
select pg_temp.check((pg_temp.j('BR') ->> 'ok')::boolean and (pg_temp.j('BR') ->> 'refund_minor')::int = 100 and pg_temp.j('BR') ->> 'provider_session_id' = pg_temp.sess(pg_temp.id('RF'))
  and (pg_temp.j('BR') ->> 'livemode')::boolean and pg_temp.j('BR') ->> 'purpose' = 'credit_pack' and (pg_temp.j('BR') ->> 'refund_id') is not null, 'a partial refund is reserved, with what the Worker needs to ask HandyPay');
select set_config('test.RFID', pg_temp.j('BR') ->> 'refund_id', false);
select pg_temp.check((select status = 'pending' and amount_minor = 100 and credits_action = 'keep' and reason = 'duplicate' and requested_by = pg_temp.id('S') and finished_at is null
  from public.payment_refunds where id = pg_temp.id('RFID')), 'the reservation holds the amount, the choice, the reason and who asked');
select pg_temp.check(pg_temp.call('S', format($$ select public.payment_admin_begin_refund(%L, 50, 'keep', null, '4321-card') $$, pg_temp.id('RF'))) = '{"ok": false, "reason": "refund_in_progress"}'::jsonb, 'a second reservation while one is open is refused');
select pg_temp.check((select count(*) = 1 from public.notifications where user_id = pg_temp.id('S') and dedupe_key = 'payment:refund:' || pg_temp.id('RFID')::text || ':' || pg_temp.id('S')::text)
  and (select count(*) = 1 from public.financial_audit_logs where action = 'payment_refund_requested' and entity_id = pg_temp.id('RF')), 'the admins are told and the audit log has it');
select pg_temp.check(public.payment_finish_refund(pg_temp.id('RFID'), 'succeeded') ->> 'reversed_minor' = '100', 'HandyPay refunded 100');
select pg_temp.check(pg_temp.call('S', format($$ select public.payment_admin_begin_refund(%L, 501, 'keep', null, '4321-card') $$, pg_temp.id('RF'))) ->> 'reason' = 'invalid_amount', 'what is left is 500, not 600');
select set_config('test.BR2', pg_temp.call('S', format($$ select public.payment_admin_begin_refund(%L, null, 'claw_back_unspent', 'requested_by_customer', '4321-card') $$, pg_temp.id('RF')))::text, false);
select pg_temp.check((pg_temp.j('BR2') ->> 'refund_minor')::int = 500, 'no amount means the whole remainder');
select set_config('test.RFID2', pg_temp.j('BR2') ->> 'refund_id', false);

-- ───────────────────────────── 29. Reconciling a refund nobody could confirm ───────────────────
select pg_temp.check(pg_temp.call('S', format($$ select public.payment_admin_resolve_refund(%L, 'succeeded', null, 'seen in the dashboard', '4321-card') $$, pg_temp.id('RFID2'))) = '{"ok": false, "reason": "not_unknown"}'::jsonb,
  'a refund still waiting for the Worker is not reconciled by hand');
select pg_temp.check(public.payment_finish_refund(pg_temp.id('RFID2'), 'unknown') ->> 'state' = 'unknown', 'it comes back unknown');
select pg_temp.check(pg_temp.call('S', format($$ select public.payment_admin_begin_refund(%L, 10, 'keep', null, '4321-card') $$, pg_temp.id('RF'))) ->> 'reason' = 'refund_in_progress', 'and blocks another');
select pg_temp.expect_error(format($$ select pg_temp.call('S', $q$ select public.payment_admin_resolve_refund(%L, 'maybe', null, 'seen in the dashboard', '4321-card') $q$) $$, pg_temp.id('RFID2')), '^invalid_argument$');
select pg_temp.expect_error(format($$ select pg_temp.call('S', $q$ select public.payment_admin_resolve_refund(%L, 'succeeded', null, 'abc', '4321-card') $q$) $$, pg_temp.id('RFID2')), '^invalid_argument$');
select pg_temp.expect_error(format($$ select pg_temp.call('S', $q$ select public.payment_admin_resolve_refund(%L, 'succeeded', null, null, '4321-card') $q$) $$, pg_temp.id('RFID2')), '^invalid_argument$');
select pg_temp.check(pg_temp.call('S', format($$ select public.payment_admin_resolve_refund(%L, 'succeeded', null, 'seen in the dashboard', 'wrong') $$, pg_temp.id('RFID2'))) ->> 'reason' = 'invalid_code', 'the code comes first');
select pg_temp.check(pg_temp.call('S', $$ select public.payment_admin_resolve_refund(gen_random_uuid(), 'succeeded', null, 'seen in the dashboard', '4321-card') $$) = '{"ok": false, "reason": "unknown_refund"}'::jsonb, 'a refund that does not exist');
select pg_temp.check(pg_temp.call('S', format($$ select public.payment_admin_resolve_refund(%L, 'succeeded', 0, 'seen in the dashboard', '4321-card') $$, pg_temp.id('RFID2'))) ->> 'reason' = 'invalid_amount'
  and pg_temp.call('S', format($$ select public.payment_admin_resolve_refund(%L, 'succeeded', 501, 'seen in the dashboard', '4321-card') $$, pg_temp.id('RFID2'))) ->> 'reason' = 'invalid_amount'
  and (select status = 'unknown' from public.payment_refunds where id = pg_temp.id('RFID2')), 'an amount of zero or more than is left is refused and the refund stays unknown');
select set_config('test.W8', pg_temp.wallet('U8')::text, false);
select set_config('test.REC', pg_temp.call('S', format($$ select public.payment_admin_resolve_refund(%L, 'succeeded', 300, 'seen in the dashboard', '4321-card') $$, pg_temp.id('RFID2')))::text, false);
select pg_temp.check((pg_temp.j('REC') ->> 'ok')::boolean and pg_temp.j('REC') ->> 'state' = 'succeeded' and (pg_temp.j('REC') ->> 'reversed_minor')::int = 400, 'reconciled with the amount the dashboard shows: 100 + 300 reversed');
select pg_temp.check((select status = 'succeeded' and amount_minor = 300 and resolved_by = pg_temp.id('S') and resolve_note = 'seen in the dashboard' and finished_at is not null from public.payment_refunds where id = pg_temp.id('RFID2')),
  'the refund row now holds the real amount, who reconciled it and why');
select pg_temp.check((select reversed_minor = 400 and status = 'completed' from public.payment_checkouts where id = pg_temp.id('RF')), 'the checkout follows');
select pg_temp.check(pg_temp.wallet('U8') = current_setting('test.W8')::int - 20, 'and the credits come back in proportion to the amount (300 of 600 on 40 credits = 20)');
select pg_temp.check((select reversed_cents = 400 from public.ai_credit_purchases where checkout_id = pg_temp.id('RF')), 'as does the purchase record');
select pg_temp.check((select count(*) = 1 from public.financial_audit_logs where action = 'payment_refund_resolved' and entity_id = pg_temp.id('RF')), 'the reconciliation is audited');
select pg_temp.check(pg_temp.call('S', format($$ select public.payment_admin_resolve_refund(%L, 'succeeded', null, 'seen in the dashboard', '4321-card') $$, pg_temp.id('RFID2'))) ->> 'reason' = 'not_unknown', 'it cannot be reconciled twice');
-- Rejected releases the reservation.
select set_config('test.BR3', pg_temp.call('S', format($$ select public.payment_admin_begin_refund(%L, 150, 'keep', null, '4321-card') $$, pg_temp.id('RF')))::text, false);
select pg_temp.check((pg_temp.j('BR3') ->> 'refund_minor')::int = 150, 'what is left is 200: 150 can be reserved');
select public.payment_finish_refund((pg_temp.j('BR3') ->> 'refund_id')::uuid, 'unknown');
select pg_temp.check(pg_temp.call('S', format($$ select public.payment_admin_resolve_refund(%L, 'rejected', 999, 'not in the dashboard', '4321-card') $$, (pg_temp.j('BR3') ->> 'refund_id')))
  = '{"ok": true, "state": "rejected", "reversed_minor": 400}'::jsonb, 'rejected: nothing was refunded; any amount typed is ignored');
select pg_temp.check((select status = 'rejected' and resolved_by = pg_temp.id('S') and finished_at is not null from public.payment_refunds where id = (pg_temp.j('BR3') ->> 'refund_id')::uuid)
  and (select reversed_minor = 400 from public.payment_checkouts where id = pg_temp.id('RF')), 'the reservation is released and the checkout unchanged');
-- Reconciling the rest closes the checkout as refunded.
select set_config('test.BR4', pg_temp.call('S', format($$ select public.payment_admin_begin_refund(%L, null, 'claw_back_unspent', null, '4321-card') $$, pg_temp.id('RF')))::text, false);
select public.payment_finish_refund((pg_temp.j('BR4') ->> 'refund_id')::uuid, 'unknown');
select pg_temp.check(pg_temp.call('S', format($$ select public.payment_admin_resolve_refund(%L, 'succeeded', null, 'seen in the dashboard', '4321-card') $$, (pg_temp.j('BR4') ->> 'refund_id'))) ->> 'reversed_minor' = '600',
  'no amount typed: the reserved one (the remaining 200) is used');
select pg_temp.check((select status = 'refunded' from public.payment_checkouts where id = pg_temp.id('RF')) and (select status = 'refunded' from public.ai_credit_purchases where checkout_id = pg_temp.id('RF')), 'the checkout and the purchase are refunded');
select pg_temp.check(pg_temp.call('S', format($$ select public.payment_admin_begin_refund(%L, null, 'keep', null, '4321-card') $$, pg_temp.id('RF'))) ->> 'reason' = 'not_refundable', 'a refunded checkout cannot be refunded again');
-- Nothing left to refund on a row that is still completed.
select set_config('test.RFN', pg_temp.mk('U11', 'credit_pack', pg_temp.id('P2'), 600, '{"credits":40}')::text, false);
select pg_temp.apply(pg_temp.id('RFN'));
update public.payment_checkouts set reversed_minor = amount_minor where id = pg_temp.id('RFN');
select pg_temp.check(pg_temp.call('S', format($$ select public.payment_admin_begin_refund(%L, null, 'keep', null, '4321-card') $$, pg_temp.id('RFN'))) = '{"ok": false, "reason": "nothing_refundable"}'::jsonb, 'a checkout whose whole amount is already reversed has nothing left');
-- A review row that HandyPay did take the money for can be refunded.
select set_config('test.RFV', pg_temp.mk('U12', 'credit_pack', pg_temp.id('P2'), 600, '{"credits":40}')::text, false);
update public.payment_checkouts set status = 'review', review_reason = 'amount_mismatch', checkout_url = null where id = pg_temp.id('RFV');
select pg_temp.check(pg_temp.call('S', format($$ select public.payment_admin_begin_refund(%L, null, 'claw_back_unspent', 'fraudulent', '4321-card') $$, pg_temp.id('RFV'))) ->> 'refund_minor' = '600', 'a review row that was paid at HandyPay can be refunded in full');

-- ───────────────────────────── 30. Handling a payment without a refund ─────────────────────────
select pg_temp.expect_error(format($$ select pg_temp.call('S', $q$ select public.payment_admin_resolve(%L, 'abc') $q$) $$, pg_temp.id('L5')), '^invalid_argument$');
select pg_temp.expect_error(format($$ select pg_temp.call('S', $q$ select public.payment_admin_resolve(%L, null) $q$) $$, pg_temp.id('L5')), '^invalid_argument$');
select pg_temp.expect_error(format($$ select pg_temp.call('S', $q$ select public.payment_admin_resolve(%L, %L) $q$) $$, pg_temp.id('L5'), repeat('x', 501)), '^invalid_argument$');
select pg_temp.check(pg_temp.call('S', $$ select public.payment_admin_resolve(gen_random_uuid(), 'delivered by hand') $$) = '{"ok": false, "reason": "not_found"}'::jsonb, 'a payment that does not exist');
select pg_temp.check(pg_temp.call('S', format($$ select public.payment_admin_resolve(%L, 'delivered by hand') $$, pg_temp.id('L1'))) = '{"ok": false, "reason": "not_flagged"}'::jsonb, 'a payment nobody flagged has nothing to clear');
select pg_temp.check(pg_temp.call('S', format($$ select public.payment_admin_resolve(%L, '  delivered by hand  ') $$, pg_temp.id('L5'))) = '{"ok": true}'::jsonb, 'a review row is handled');
select pg_temp.check((select status = 'closed' and review_reason is null and reviewed_by = pg_temp.id('S') and reviewed_at is not null and review_note = 'delivered by hand' from public.payment_checkouts where id = pg_temp.id('L5')),
  'it becomes closed, with who, when and why (trimmed)');
select pg_temp.check((select count(*) = 1 from public.financial_audit_logs where action = 'payment_review_resolved' and entity_id = pg_temp.id('L5')), 'and is in the audit log');
update public.payment_checkouts set provider_session_id = pg_temp.sess(pg_temp.id('L5')) where id = pg_temp.id('L5');
select pg_temp.check(pg_temp.apply(pg_temp.id('L5')) = '{"ok": true, "result": "already_handled"}'::jsonb, 'a closed payment is terminal for the apply functions');
update public.payment_checkouts set review_reason = 'duplicate_payment' where id = pg_temp.id('L2');
select pg_temp.check(pg_temp.call('S', format($$ select public.payment_admin_resolve(%L, 'refunded the duplicate in the dashboard') $$, pg_temp.id('L2'))) = '{"ok": true}'::jsonb, 'a flagged completed payment is handled');
select pg_temp.check((select status = 'completed' and review_reason is null and review_note = 'refunded the duplicate in the dashboard' from public.payment_checkouts where id = pg_temp.id('L2')),
  'a completed payment carrying a flag keeps its status and loses the flag');
select pg_temp.check(pg_temp.call('S', format($$ select public.payment_admin_resolve(%L, 'refunded the duplicate in the dashboard') $$, pg_temp.id('L2'))) ->> 'reason' = 'not_flagged', 'the second time there is nothing to clear');

-- ───────────────────────────── 31. Grants of the second half ───────────────────────────────────
-- (payments_acl.sql enumerates the whole catalog; this is the part's own guard against a forgotten REVOKE.)
select pg_temp.check((select count(*) = 13 and bool_and(has_function_privilege('service_role', p.oid, 'execute') and not has_function_privilege('authenticated', p.oid, 'execute')
  and not has_function_privilege('anon', p.oid, 'execute'))
  from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('payment_event_claim', 'payment_event_take', 'payment_event_finish', 'payment_event_due',
    'payment_sweep_candidates', 'payment_subscription_candidates', 'payment_task_due', 'payment_task_finish', 'payment_record_provider_health', 'payment_record_provider_failure',
    'payment_provider_subscription_for_user', 'payment_reconcile_subscriptions', 'payment_purge_events')), 'group S, second half: the service role only');
select pg_temp.check((select count(*) = 9 and bool_and(has_function_privilege('authenticated', p.oid, 'execute') and not has_function_privilege('anon', p.oid, 'execute')
  and not has_function_privilege('service_role', p.oid, 'execute'))
  from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('payment_admin_state', 'payment_admin_set_card', 'payment_admin_set_card_items', 'payment_admin_list',
    'payment_admin_list_events', 'payment_admin_begin_refund', 'payment_admin_resolve_refund', 'payment_admin_resolve', 'payment_admin_get')), 'group A: authenticated only (each checks the staff role inside)');
select pg_temp.check((select not has_function_privilege('authenticated', p.oid, 'execute') and not has_function_privilege('anon', p.oid, 'execute') and not has_function_privilege('service_role', p.oid, 'execute')
  from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'platform_check_security_code'), 'the security-code check is internal: nobody may execute it');
-- 20261106170300 (HIMMIH Business plans and credits by card) adds the Business catalogue and begin (member) and gate (internal).
select pg_temp.check((select count(*) = 45 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'payment\_%'), 'the contract has 45 payment functions: 6 member, 21 service, 9 staff, 9 internal');
select pg_temp.check((select bool_and(p.prosecdef and p.proconfig @> array['search_path=pg_catalog, public'])
  from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'payment\_%' and p.proname <> 'payment_is_currency_list'),
  'all of them are security definers with the fixed search path');
select pg_temp.check((select p.prosecdef and p.proconfig = array['search_path=pg_catalog, public'] from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'platform_check_security_code'),
  'and so is the code check, with the same fixed search path and nothing wider (it names extensions.crypt in full, L3-5)');
select pg_temp.check((select count(*) = 3 and bool_and(has_function_privilege('authenticated', p.oid, 'execute') and not has_function_privilege('anon', p.oid, 'execute'))
  from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('ai_request_subscription', 'ai_admin_activate_subscription', 'ai_admin_cancel_subscription')),
  'the three restated manual functions keep their ACL: members and staff may call them, anon may not');

-- ───────────────────────────── 32. The text-limit audit of the new columns ─────────────────────
-- The event trigger gives every text column of a new table a limit by NAME (platform_text_limit_for_column). A CHECK that
-- allows more than that limit would let a row in through the constraint and refuse it at the trigger, and one that allows
-- less is fine. This reads every CHECK of the new text columns (and of the columns added to the AI tables) and compares the
-- longest value it states with the trigger's limit. It must find columns, and it must catch an offender.
create function pg_temp.text_limit_audit(p_tables text[]) returns jsonb language plpgsql as $$
declare
  r record;
  v_limit integer;
  v_bound integer;
  v_checked integer := 0;
  v_bad jsonb := '[]'::jsonb;
begin
  for r in
    select c.oid as relid, c.relname, a.attname, a.attnum
      from pg_class c
      join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
      join pg_type t on t.oid = a.atttypid
     where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and t.typname in ('text', 'varchar', 'bpchar')
       and (c.relname = any (p_tables)
            or (c.relname = 'ai_subscriptions' and a.attname in ('provider_subscription_id', 'provider_customer_id'))
            or (c.relname = 'ai_credit_purchases' and a.attname in ('provider_session_id', 'provider_payment_intent')))
  loop
    v_checked := v_checked + 1;
    v_limit := public.platform_text_limit_for_column(r.attname);
    select max(b) into v_bound from (
      select (m)[1]::integer as b from pg_constraint con,
        lateral regexp_matches(pg_get_constraintdef(con.oid), '\{\d*,(\d+)\}', 'g') as m
       where con.conrelid = r.relid and con.contype = 'c' and r.attnum = any (con.conkey)
      union all
      select (m)[1]::integer from pg_constraint con,
        lateral regexp_matches(pg_get_constraintdef(con.oid), 'char_length\([^)]*\) <= (\d+)', 'g') as m
       where con.conrelid = r.relid and con.contype = 'c' and r.attnum = any (con.conkey)
    ) x;
    if v_bound is not null and v_bound > v_limit then
      v_bad := v_bad || jsonb_build_array(jsonb_build_object('table', r.relname, 'column', r.attname, 'check_allows', v_bound, 'trigger_limit', v_limit));
    end if;
  end loop;
  return jsonb_build_object('checked', v_checked, 'offenders', v_bad);
end $$;
select set_config('test.AUDIT', pg_temp.text_limit_audit((select array_agg(c.relname::text) from pg_class c
  where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relname like 'payment\_%'
    and c.relname in ('payment_settings', 'payment_card_items', 'payment_checkouts', 'payment_events', 'payment_provider_state', 'payment_tasks', 'payment_refunds', 'payment_subscription_periods')))::text, false);
select pg_temp.check((pg_temp.j('AUDIT') ->> 'checked')::int >= 28, 'the audit reads the text columns of the eight tables and the four added to the AI tables (it is not vacuous)');
select pg_temp.check(pg_temp.j('AUDIT') -> 'offenders' = '[]'::jsonb, 'no CHECK of a new text column allows more than the platform trigger accepts for that column name');
create table public.payment_audit_probe (id uuid primary key default gen_random_uuid(), code text check (char_length(code) <= 5000), reference text check (reference ~ '^[a-z]{1,9000}$'));
select pg_temp.check(pg_temp.text_limit_audit(array['payment_audit_probe']) -> 'offenders' @> '[{"column": "code", "trigger_limit": 100}]'::jsonb
  and pg_temp.text_limit_audit(array['payment_audit_probe']) -> 'offenders' @> '[{"column": "reference"}]'::jsonb, 'and it does catch a CHECK looser than the trigger (a probe table with one)');
drop table public.payment_audit_probe;

-- ---------------------------------------------------------------------------------------------------------
-- Review fixes (FIX1). L2-2: PostgREST turns a SQLSTATE PTxyz into the HTTP status xyz, so a refusal is PT400 and
-- a missing or foreign object is PT404; PT001 / PT002 would have been the statuses 1 and 2.
-- ---------------------------------------------------------------------------------------------------------
create function pg_temp.sqlstate_of(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return null;
exception when others then
  return sqlstate;
end $$;
grant execute on all functions in schema pg_temp to authenticated, service_role;
select pg_temp.open_card('on');
select pg_temp.act('A');
select pg_temp.check(pg_temp.sqlstate_of(format($$ select public.payment_begin_checkout('credit_pack', %L) $$, pg_temp.id('P3'))) = 'PT400',
  'L2-2: a refusal (card_unavailable) carries the SQLSTATE PT400 (HTTP 400 through PostgREST)');
select pg_temp.check(pg_temp.sqlstate_of($$ select public.payment_begin_checkout('donation') $$) = 'PT400', 'L2-2: an invalid argument is PT400');
select pg_temp.check(pg_temp.sqlstate_of(format($$ select pg_temp.call('A', %L) $$, format('select public.payment_my_checkout(%L)', gen_random_uuid()))) = 'PT404',
  'L2-2: a checkout that is absent or not the caller''s is PT404 (HTTP 404 through PostgREST)');
select pg_temp.check(not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'payment\_%' and p.prosrc ~ 'PT00[0-9]'),
  'L2-2: no payment function raises a code PostgREST cannot map to an HTTP status');

-- L4-4: the outbox remembers the mode of the subscription it must cancel, so the Worker never takes HandyPay's 404 of
-- another account for "already cancelled".
select set_config('test.L44LIVE', pg_temp.mk('U10', 'ai_plan', pg_temp.id('PASS'), 1499, '{}'::jsonb, true, 'expired')::text, false);
select set_config('test.L44TEST', pg_temp.mk('U11', 'ai_plan', pg_temp.id('PASS'), 1499, '{}'::jsonb, false, 'expired')::text, false);
update public.payment_checkouts set provider_subscription_id = 'sub_L44live000001' where id = pg_temp.id('L44LIVE');
update public.payment_checkouts set provider_subscription_id = 'sub_L44test000001' where id = pg_temp.id('L44TEST');
select public.payment_enqueue_provider_cancel('sub_L44live000001', false, 'review_x');
select public.payment_enqueue_provider_cancel('sub_L44test000001', false, 'review_x');
select public.payment_enqueue_provider_cancel('sub_L44unknown0001', false, 'review_x');
select pg_temp.check((select livemode from public.payment_tasks where provider_subscription_id = 'sub_L44live000001') is true, 'L4-4: a task for a live subscription carries livemode = true');
select pg_temp.check((select livemode from public.payment_tasks where provider_subscription_id = 'sub_L44test000001') is false, 'L4-4: a task for a test subscription carries livemode = false');
select pg_temp.check((select livemode from public.payment_tasks where provider_subscription_id = 'sub_L44unknown0001') is null, 'L4-4: a task for a subscription we hold no checkout of carries NULL (unknown), never a guess');
create function pg_temp.due_mode(p_sub text) returns jsonb language sql as $$
  select t -> 'livemode' from jsonb_array_elements(public.payment_task_due(50)) t where t ->> 'provider_subscription_id' = p_sub $$;
select pg_temp.check(pg_temp.due_mode('sub_L44live000001') = 'true'::jsonb and pg_temp.due_mode('sub_L44test000001') = 'false'::jsonb
  and pg_temp.due_mode('sub_L44unknown0001') = 'null'::jsonb, 'L4-4: payment_task_due hands the mode (true, false, null) to the Worker');

-- ───────────────────────────── FIX1: money and queue findings ───────────────────────────────────
do $$
declare
  n text;
  v uuid;
begin
  foreach n in array array['X1', 'X2', 'X3', 'X4', 'X5', 'X6', 'X7'] loop
    v := gen_random_uuid();
    perform set_config('test.' || n, v::text, false);
    insert into auth.users (id, email) values (v, lower(n) || '-' || left(v::text, 8) || '@payments.invalid');
    insert into public.profiles (id, full_name, role, created_at) values (v, 'User ' || n, 'user', now() - interval '3 days');
  end loop;
end $$;
update public.payment_checkouts set status = 'failed', checkout_url = null where status in ('creating', 'open');

-- L1-1: six older rows with evidence must not keep a newer paid row away from the sweeper for ever (quota 4 a tick).
do $$
declare
  i integer;
  v_id uuid;
begin
  for i in 1..6 loop
    v_id := pg_temp.mk('X1', 'credit_pack', gen_random_uuid(), 300, '{"credits":20}', true, 'open');
    update public.payment_checkouts set created_at = now() - interval '2 hours', returned_at = now() - interval '1 hour' where id = v_id;
  end loop;
  perform set_config('test.L11V', pg_temp.mk('X2', 'credit_pack', pg_temp.id('P1'), 300, '{"credits":20}', true, 'open')::text, false);
  update public.payment_checkouts set created_at = now() - interval '30 minutes', returned_at = now() - interval '20 minutes' where id = pg_temp.id('L11V');
end $$;
create function pg_temp.ticks(p_ticks integer, p_quota integer) returns uuid[] language plpgsql as $$
declare
  v_seen uuid[] := '{}';
  x jsonb;
  i integer;
begin
  for i in 1..p_ticks loop
    for x in select * from jsonb_array_elements(public.payment_sweep_candidates(p_quota)) loop
      v_seen := v_seen || (x ->> 'checkout_id')::uuid;
      -- what a poll that finds the session still open does (payment_apply_session, not_paid)
      update public.payment_checkouts set last_checked_at = now() where id = (x ->> 'checkout_id')::uuid;
    end loop;
    -- five minutes pass
    update public.payment_checkouts set last_checked_at = last_checked_at - interval '5 minutes' where last_checked_at is not null;
  end loop;
  return v_seen;
end $$;
grant execute on function pg_temp.ticks(integer, integer) to authenticated, service_role;
select set_config('test.L11SEEN', array_to_string(pg_temp.ticks(3, 4), ','), false);
select pg_temp.check(current_setting('test.L11SEEN') like '%' || pg_temp.id('L11V')::text || '%', 'L1-1: the newer paid row is reached within three ticks, whatever older rows with evidence stand before it');
select pg_temp.check((select count(distinct s) from unnest(string_to_array(current_setting('test.L11SEEN'), ',')) s) = 7, 'L1-1: and all seven rows are reached in three ticks of four');
update public.payment_checkouts set status = 'failed', checkout_url = null where status in ('creating', 'open');

-- L4-9: an open session nobody came back to in seven days stops being polled (it stays confirmable and payable).
select set_config('test.A9OLD', pg_temp.mk('X3', 'credit_pack', pg_temp.id('P1'), 300, '{"credits":20}', true, 'open')::text, false);
select set_config('test.A9RET', pg_temp.mk('X3', 'credit_pack', gen_random_uuid(), 300, '{"credits":20}', true, 'open')::text, false);
select set_config('test.A9EVT', pg_temp.mk('X3', 'credit_pack', gen_random_uuid(), 300, '{"credits":20}', true, 'open')::text, false);
select set_config('test.A9NEW', pg_temp.mk('X3', 'credit_pack', gen_random_uuid(), 300, '{"credits":20}', true, 'open')::text, false);
select set_config('test.A9ADS', pg_temp.mk('X4', 'ad_deposit', gen_random_uuid(), 2000, '{}', true, 'open')::text, false);
update public.payment_checkouts set created_at = now() - interval '8 days' where id in (pg_temp.id('A9OLD'), pg_temp.id('A9RET'), pg_temp.id('A9EVT'), pg_temp.id('A9ADS'));
update public.payment_checkouts set created_at = now() - interval '6 days' where id = pg_temp.id('A9NEW');
update public.payment_checkouts set returned_at = now() - interval '7 days' where id = pg_temp.id('A9RET');
select pg_temp.claim('evt_a9sess0001', 'payment.completed', p_subject => jsonb_build_object('session_id', pg_temp.sess(pg_temp.id('A9EVT'))));
select set_config('test.A9BASE', pg_temp.calls('ads_expire_deposit')::text, false);
select public.payment_sweep_candidates(50);
select pg_temp.check((select status = 'expired' and checkout_url is null from public.payment_checkouts where id = pg_temp.id('A9OLD')), 'L4-9: an 8-day-old open session with no evidence is no longer polled');
select pg_temp.check((select bool_and(status = 'open') from public.payment_checkouts where id in (pg_temp.id('A9RET'), pg_temp.id('A9EVT'), pg_temp.id('A9NEW'))), 'L4-9: one the member came back to, one an event named, and a 6-day-old one stay open');
select pg_temp.check((select status = 'expired' from public.payment_checkouts where id = pg_temp.id('A9ADS')) and pg_temp.calls('ads_expire_deposit') = current_setting('test.A9BASE')::int + 1,
  'L4-9: an old Ads deposit attempt is expired on the Ads side too');
select pg_temp.check(public.payment_touch_check(pg_temp.id('A9OLD'), 0, true) ->> 'allowed' = 'true', 'L4-9: and the expired row can still be confirmed by the member');
select pg_temp.check(pg_temp.apply(pg_temp.id('A9OLD')) ->> 'result' = 'completed', 'L4-9: and a late payment still completes it');
update public.payment_checkouts set status = 'failed', checkout_url = null where status in ('creating', 'open');

-- L1-3: a refund reservation that lost its answer becomes `unknown` (reconcilable), it is not stuck as `pending` for ever.
select set_config('test.R3A', pg_temp.mk('X5', 'credit_pack', pg_temp.id('P1'), 300, '{"credits":20}')::text, false);
select set_config('test.R3B', pg_temp.mk('X6', 'credit_pack', pg_temp.id('P1'), 300, '{"credits":20}')::text, false);
select pg_temp.apply(pg_temp.id('R3A'));
select pg_temp.apply(pg_temp.id('R3B'));
select set_config('test.R3RA', pg_temp.reserve(pg_temp.id('R3A'), 300)::text, false);
select set_config('test.R3RB', pg_temp.reserve(pg_temp.id('R3B'), 300)::text, false);
update public.payment_refunds set requested_at = now() - interval '6 minutes' where id = pg_temp.id('R3RA');
update public.payment_refunds set requested_at = now() - interval '2 minutes' where id = pg_temp.id('R3RB');
select public.payment_sweep_candidates(10);
select pg_temp.check((select status = 'unknown' and finished_at is not null from public.payment_refunds where id = pg_temp.id('R3RA')), 'L1-3: a reservation pending for six minutes becomes unknown');
select pg_temp.check((select status = 'pending' from public.payment_refunds where id = pg_temp.id('R3RB')), 'L1-3: one of two minutes is still in flight and is left alone');
select pg_temp.check((select count(*) = 1 from public.notifications where user_id = pg_temp.id('S') and dedupe_key = 'payment:refund_unknown:' || pg_temp.id('R3RA')::text || ':' || pg_temp.id('S')::text), 'L1-3: and the staff are told');
select pg_temp.check(pg_temp.call('S', format($$ select public.payment_admin_resolve_refund(%L, 'rejected', null, 'not in the dashboard', '4321-card') $$, pg_temp.id('R3RA'))) ->> 'state' = 'rejected', 'L1-3: staff can now reconcile it');
select pg_temp.check(public.payment_finish_refund(pg_temp.id('R3RB'), 'succeeded') ->> 'checkout_status' = 'refunded', 'L1-3: the in-flight one still settles normally');

-- L1-4: a paid session that does not carry our order is never delivered, and never forgotten.
select set_config('test.F4A', pg_temp.mk('X7', 'ai_plan', pg_temp.id('PASS'), 1499, '{}', true, 'open')::text, false);
select pg_temp.check(public.payment_apply_session(pg_temp.sess(pg_temp.id('F4A')), 'paid', 'complete', 1499, 'usd', true, 'sub_F4foreign0001', null, null, null, null, false)
  = '{"ok": false, "reason": "mismatch", "review_reason": "foreign_session"}'::jsonb, 'L1-4: a paid session with foreign metadata is refused with a reason');
select pg_temp.check((select status = 'review' and review_reason = 'foreign_session' and provider_subscription_id = 'sub_F4foreign0001' from public.payment_checkouts where id = pg_temp.id('F4A')), 'L1-4: the row goes to review (staff can refund or resolve it) and names the subscription');
select pg_temp.check(pg_temp.tasks('sub_F4foreign0001') = 1, 'L1-4: and a subscription HandyPay would go on billing is cancelled, like every other refusal');
select pg_temp.check((select count(*) = 1 from public.notifications where user_id = pg_temp.id('S') and dedupe_key = 'payment:review:' || pg_temp.id('F4A')::text || ':' || pg_temp.id('S')::text), 'L1-4: the staff are told');
select pg_temp.check(not exists (select 1 from public.ai_subscriptions where user_id = pg_temp.id('X7')), 'L1-4: nothing was delivered');
select set_config('test.F4B', pg_temp.mk('X7', 'credit_pack', pg_temp.id('P1'), 300, '{"credits":20}', true, 'open')::text, false);
select pg_temp.check(public.payment_apply_session(pg_temp.sess(pg_temp.id('F4B')), 'unpaid', 'open', null, null, true, null, null, null, null, null, false) ->> 'result' = 'not_paid', 'L1-4: a session that is not paid yet is simply not paid, whatever its metadata');
select pg_temp.check(public.payment_apply_session(pg_temp.sess(pg_temp.id('F4B')), 'paid', 'complete', 300, 'usd', true, null, null, null, null, null, false) ->> 'review_reason' = 'foreign_session'
  and pg_temp.wallet('X7') = 0, 'L1-4: and a pack with foreign metadata credits nothing');
select pg_temp.check(public.payment_apply_session('cs_nobody0001', 'paid', 'complete', 1, 'usd', true, null, null, null, null, null, null) ->> 'reason' = 'invalid_arguments', 'L1-4: the flag itself must be given (NULL closes)');

-- L1-5: refunding a deposit that was never credited takes nothing off the advertiser's balance.
select set_config('test.F5', pg_temp.mk('X6', 'ad_deposit', gen_random_uuid(), 2000, '{}', true, 'open')::text, false);
update public.payment_checkouts set status = 'review', review_reason = 'ads_not_pending' where id = pg_temp.id('F5');
select set_config('test.F5R', pg_temp.reserve(pg_temp.id('F5'), 2000)::text, false);
select set_config('test.F5BASE', pg_temp.calls('ads_record_payment_reversal')::text, false);
select pg_temp.check(public.payment_finish_refund(pg_temp.id('F5R'), 'succeeded') ->> 'checkout_status' = 'refunded', 'L1-5: the card is refunded in full');
select pg_temp.check(pg_temp.calls('ads_record_payment_reversal') = current_setting('test.F5BASE')::int, 'L1-5: and the Ads ledger is NOT asked to take anything back from a deposit it never credited');

-- L1-6: the grace for a plan's late subscription id counts from the first "paid", not from the creation.
select set_config('test.F6', pg_temp.mk('X5', 'ai_plan', pg_temp.id('PASS'), 1499, '{}', true, 'open')::text, false);
update public.payment_checkouts set created_at = now() - interval '30 hours' where id = pg_temp.id('F6');
select pg_temp.check(pg_temp.apply(pg_temp.id('F6')) = '{"ok": false, "reason": "not_ready"}'::jsonb, 'L1-6: a session created 30 hours ago and paid just now still waits for its subscription id');
update public.payment_checkouts set first_paid_at = now() - interval '25 hours' where id = pg_temp.id('F6');
select pg_temp.check(pg_temp.apply(pg_temp.id('F6')) ->> 'review_reason' = 'subscription_missing', 'L1-6: and goes to review only a day after it was first seen paid');

-- L1-8: many small refunds take back the same credits as one large one.
select set_config('test.F8', pg_temp.mk('X2', 'credit_pack', pg_temp.id('P1'), 300, '{"credits":20}')::text, false);
select pg_temp.apply(pg_temp.id('F8'));
select set_config('test.F8W', pg_temp.wallet('X2')::text, false);
do $$
declare
  i integer;
  v_refund uuid;
begin
  for i in 1..21 loop
    v_refund := pg_temp.reserve(pg_temp.id('F8'), case when i <= 20 then 14 else 20 end);
    perform public.payment_finish_refund(v_refund, 'succeeded');
  end loop;
end $$;
select pg_temp.check((select reversed_minor = 300 and status = 'refunded' from public.payment_checkouts where id = pg_temp.id('F8')), 'L1-8: twenty slices of 14 cents and one of 20 return the whole price');
select pg_temp.check(pg_temp.wallet('X2') = current_setting('test.F8W')::int - 20, 'L1-8: and take back all 20 credits (a floor per slice took back none)');
select pg_temp.check((select sum(credits_taken_back) = 20 from public.payment_refunds where checkout_id = pg_temp.id('F8')), 'L1-8: each refund records what it took back');

-- L5-3: every new foreign key to profiles has an index.
select pg_temp.check((select count(*) = 0 from pg_constraint con
    join pg_class t on t.oid = con.conrelid and t.relname in ('payment_settings', 'payment_card_items', 'payment_checkouts', 'payment_refunds')
   where con.contype = 'f' and con.confrelid = 'public.profiles'::regclass
     and not exists (select 1 from pg_index i where i.indrelid = con.conrelid and i.indkey[0] = con.conkey[1])),
  'L5-3: the foreign keys of the payment tables to profiles are all indexed');

-- ───────────────────────────── FIX1: operations and database findings ───────────────────────────
-- L4-3 (database half): our own budget saying no hands the attempt back; provider trouble backs off for hours, not minutes.
select pg_temp.claim('evt_l43budget01');
do $$
declare
  i integer;
begin
  for i in 1..30 loop
    update public.payment_events set next_attempt_at = now() - interval '1 second' where event_id = 'evt_l43budget01';
    perform public.payment_event_take('evt_l43budget01', 30);
    perform public.payment_event_finish('evt_l43budget01', 'deferred', '{"reason":"budget_exhausted"}'::jsonb, 120);
  end loop;
end $$;
select pg_temp.check((select status = 'deferred' and attempts = 0 from public.payment_events where event_id = 'evt_l43budget01'), 'L4-3: thirty denials by our own budget leave the event deferred with no attempt spent');
select pg_temp.claim('evt_l43provider1');
select set_config('test.L43TOTAL', '0', false);
do $$
declare
  i integer;
  v_total numeric := 0;
  v_status text;
begin
  for i in 1..12 loop
    update public.payment_events set next_attempt_at = now() - interval '1 second' where event_id = 'evt_l43provider1';
    perform public.payment_event_take('evt_l43provider1', 30);
    v_status := public.payment_event_finish('evt_l43provider1', 'deferred', '{"reason":"unavailable"}'::jsonb) ->> 'status';
    exit when v_status = 'failed';
    v_total := v_total + extract(epoch from (select next_attempt_at - now() from public.payment_events where event_id = 'evt_l43provider1'));
  end loop;
  perform set_config('test.L43TOTAL', v_total::text, false);
  perform set_config('test.L43STATUS', v_status, false);
end $$;
select pg_temp.check(current_setting('test.L43STATUS') = 'failed' and current_setting('test.L43TOTAL')::numeric > 24 * 3600,
  'L4-3: with the database backoff, eleven deferrals span more than a day before the twelfth fails (a fixed 120 s spent them all in 24 minutes)');

-- L4-8: a dispute or a refund that matches nothing rings the staff; other unmatched events do not.
select pg_temp.claim('evt_l48disp0001', 'charge.dispute.created');
select pg_temp.claim('evt_l48sess0001', 'checkout.session.completed');
select public.payment_event_take('evt_l48disp0001', 30);
select public.payment_event_take('evt_l48sess0001', 30);
select public.payment_event_finish('evt_l48disp0001', 'unmatched', '{"reason":"unknown_subject"}'::jsonb);
select public.payment_event_finish('evt_l48sess0001', 'unmatched', '{"reason":"unknown_subject"}'::jsonb);
select pg_temp.check((select count(*) = 1 from public.notifications where user_id = pg_temp.id('S') and dedupe_key = 'payment:dispute_unmatched:evt_l48disp0001:' || pg_temp.id('S')::text), 'L4-8: an unmatched dispute rings the staff');
select pg_temp.check((select count(*) = 0 from public.notifications where dedupe_key like 'payment:dispute_unmatched:evt_l48sess0001:%'), 'L4-8: an unmatched session event does not');

-- L4-6 / L2-4: the gate for an admin in the admin-only mode passes a failing (not inactive) endpoint; the public never does.
select pg_temp.open_card('on');
update public.payment_provider_state set status = 'down', code = 'webhook_failing', webhook_active = true, checked_at = now();
select pg_temp.check(pg_temp.gate('S', 'credit_pack', pg_temp.id('P1')) = 'provider_unhealthy' and pg_temp.gate('A', 'credit_pack', pg_temp.id('P1')) = 'provider_unhealthy', 'L4-6: in the public mode a failing endpoint closes card for everyone');
select pg_temp.open_card('admin');
update public.payment_provider_state set status = 'down', code = 'webhook_failing', webhook_active = true, checked_at = now();
select pg_temp.check(pg_temp.gate('S', 'credit_pack', pg_temp.id('P1')) = 'OPEN', 'L4-6: in the admin-only mode an admin can still pay, so one real payment can reset the counter');
select pg_temp.check(pg_temp.gate('A', 'credit_pack', pg_temp.id('P1')) = 'mode_admin_only', 'L4-6: and a member is still outside');
update public.payment_provider_state set status = 'down', code = 'webhook_inactive', webhook_active = false, checked_at = now();
select pg_temp.check(pg_temp.gate('S', 'credit_pack', pg_temp.id('P1')) = 'provider_unhealthy', 'L4-6: an inactive endpoint stays closed for the admin too');
select pg_temp.check(pg_temp.gate('S', 'credit_pack', pg_temp.id('P1')) is not null, 'L4-6: (the gate always answers)');

-- L2-4: while the switch is closed for the caller the catalog answers without evaluating the gate, with the gate's own words.
select pg_temp.open_card('off');
select set_config('test.CATOFF', pg_temp.call('S', $$ select public.payment_card_catalog('credit_pack') $$)::text, false);
select pg_temp.check((pg_temp.j('CATOFF') ->> 'open')::boolean = false and (select bool_and(x ->> 'reason' = 'mode_off' and (x ->> 'open')::boolean = false and x -> 'amount_minor' = 'null'::jsonb) from jsonb_array_elements(pg_temp.j('CATOFF') -> 'items') x),
  'L2-4: closed, the admin catalog says mode_off for every pack and quotes nothing');
select set_config('test.CATOFF', pg_temp.call('A', $$ select public.payment_card_catalog('credit_pack') $$)::text, false);
select pg_temp.check((select bool_and(x -> 'reason' = 'null'::jsonb) and count(*) > 0 from jsonb_array_elements(pg_temp.j('CATOFF') -> 'items') x), 'L2-4: a member never sees a reason');
select pg_temp.open_card('admin');
select set_config('test.CATOFF', pg_temp.call('A', $$ select public.payment_card_catalog('credit_pack') $$)::text, false);
select pg_temp.check(pg_temp.j('CATOFF') ->> 'open' = 'false' and (select bool_and(x ->> 'open' = 'false') from jsonb_array_elements(pg_temp.j('CATOFF') -> 'items') x), 'L2-4: in the admin-only mode a member sees every item closed');
select pg_temp.open_card('on');
update public.payment_provider_state set status = 'ok', code = null, webhook_active = true, checked_at = now();
select set_config('test.CATOPEN', pg_temp.call('A', $$ select public.payment_card_catalog('credit_pack') $$)::text, false);
select pg_temp.check(pg_temp.j('CATOPEN') ->> 'open' = 'true', 'L2-4: and open, the gate is evaluated as before');

-- L4-1: a health poll that stopped writing is told to the staff while card is open, and the panel can say so.
update public.payment_provider_state set checked_at = now() - interval '2 hours';
select public.payment_sweep_candidates(5);
select pg_temp.check((select count(*) = 1 from public.notifications where user_id = pg_temp.id('S') and dedupe_key like 'payment:health_stale:%:' || pg_temp.id('S')::text), 'L4-1: a poll that has not written for two hours rings the staff');
select pg_temp.check(pg_temp.call('S', 'select public.payment_admin_state()') -> 'provider' ->> 'health_stale' = 'true', 'L4-1: and the staff state says the poll is stale');
update public.payment_provider_state set checked_at = now();
select pg_temp.check(pg_temp.call('S', 'select public.payment_admin_state()') -> 'provider' ->> 'health_stale' = 'false', 'L4-1: a fresh poll is not stale');
delete from public.notifications where dedupe_key like 'payment:health_stale:%';
update public.payment_provider_state set checked_at = now() - interval '2 hours';
update public.payment_settings set card_mode = 'off';
select public.payment_sweep_candidates(5);
select pg_temp.check((select count(*) = 0 from public.notifications where dedupe_key like 'payment:health_stale:%'), 'L4-1: with card off a stale poll rings nobody');
select pg_temp.open_card('on');
update public.payment_provider_state set status = 'ok', code = null, webhook_active = true, checked_at = now();

-- L4-11: an endpoint that does not listen to every event is told to the staff, without closing card.
select public.payment_record_provider_health('ok', null, true, 0, true, null, array['charge.refunded', 'charge.dispute.created', 'bad event!!', 'charge.refunded']);
select pg_temp.check((select missing_events = array['charge.dispute.created', 'charge.refunded'] and status = 'ok' from public.payment_provider_state), 'L4-11: the missing event types are kept (shaped words only, no duplicates) and the provider stays ok');
select pg_temp.check((select count(*) = 1 from public.notifications where user_id = pg_temp.id('S') and dedupe_key like 'payment:endpoint_events_missing:%:' || pg_temp.id('S')::text), 'L4-11: the staff are told');
select pg_temp.check(pg_temp.call('S', 'select public.payment_admin_state()') -> 'provider' -> 'missing_events' = '["charge.dispute.created", "charge.refunded"]'::jsonb, 'L4-11: and the panel state lists them');
select pg_temp.check(pg_temp.gate('A', 'credit_pack', pg_temp.id('P1')) = 'OPEN', 'L4-11: card stays open');
select public.payment_record_provider_health('ok', null, true, 0, true, null, array[]::text[]);
select pg_temp.check((select missing_events is null from public.payment_provider_state), 'L4-11: when the endpoint is complete again the list is cleared');
select public.payment_record_provider_health('ok', null, true, 0, true, null, array[null]::text[]);
select pg_temp.check((select missing_events is null from public.payment_provider_state), 'L4-11: a NULL element is ignored, not stored');

-- L4-5: a subscription we closed that HandyPay still has alive is cancelled by the daily reconciliation.
select pg_temp.csub('X7', 'cancelled', now() + interval '5 days', now() + interval '5 days', null, 'sub_f45cancel001');
select set_config('test.REC45', public.payment_reconcile_subscriptions('[{"provider_subscription_id":"sub_f45cancel001","status":"active"}]'::jsonb)::text, false);
select pg_temp.check(pg_temp.j('REC45') ->> 'enqueued' = '1', 'L4-5: one cancel is enqueued (' || current_setting('test.REC45') || ')');
select pg_temp.check(pg_temp.tasks('sub_f45cancel001') = 1 and (select reason = 'reconcile_cancelled' from public.payment_tasks where provider_subscription_id = 'sub_f45cancel001'), 'L4-5: a cancelled card row with a live HandyPay subscription gets its cancel queued');
delete from public.payment_tasks where provider_subscription_id = 'sub_f45cancel001';
select pg_temp.check(public.payment_reconcile_subscriptions('[{"provider_subscription_id":"sub_f45cancel001","status":"canceled"}]'::jsonb) ->> 'enqueued' = '0', 'L4-5: and one HandyPay already ended is left alone');

-- L5-2 / L1-7: the period HandyPay reports for the SAME paid period (our end was computed) is adopted, never paid twice.
select set_config('test.PASSIC', (select included_credits::text from public.ai_plans where id = pg_temp.id('PASS')), false);
update public.ai_plans set included_credits = 100 where id = pg_temp.id('PASS');
select set_config('test.F52', pg_temp.mk('X4', 'ai_plan', pg_temp.id('PASS'), 1499, '{}', true, 'open')::text, false);
select pg_temp.check(pg_temp.apply(pg_temp.id('F52'), p_sub => 'sub_f52cont00001') ->> 'result' = 'completed', 'L5-2: a plan is activated with no provider period (its end is computed here)');
select set_config('test.F52W', pg_temp.wallet('X4')::text, false);
select pg_temp.check(public.payment_apply_subscription('sub_f52cont00001', 'active', now() - interval '4 hours', now() + interval '1 month 2 days', false, 1499, 'usd', 1, true) ->> 'result' = 'updated',
  'L5-2: a later reading of the same period is an update, not a renewal');
select pg_temp.check(pg_temp.wallet('X4') = current_setting('test.F52W')::int, 'L5-2: the included credits are not granted a second time');
select pg_temp.check((select count(*) = 1 from public.payment_subscription_periods where provider_subscription_id = 'sub_f52cont00001'), 'L5-2: one period row');
select pg_temp.check((select current_period_end > now() + interval '1 month 1 day' from public.ai_subscriptions where provider_subscription_id = 'sub_f52cont00001'), 'L5-2: and the real end of the period is adopted');
select pg_temp.check((select period_end > now() + interval '1 month 1 day' from public.payment_subscription_periods where provider_subscription_id = 'sub_f52cont00001'), 'L5-2: in the period row as well');
select pg_temp.check(public.payment_apply_subscription('sub_f52cont00001', 'active', (select current_period_end from public.ai_subscriptions where provider_subscription_id = 'sub_f52cont00001'),
    now() + interval '2 months 3 days', false, 1499, 'usd', 1, true) ->> 'result' in ('renewed', 'awaiting_evidence'), 'L5-2: a genuine next period (it starts where ours ends) still goes the renewal way');
update public.ai_plans set included_credits = current_setting('test.PASSIC')::int where id = pg_temp.id('PASS');

-- L5-5: staff activating a manual plan over a card row whose period has run out tell HandyPay to stop billing it.
select pg_temp.csub('X5', 'active', now() - interval '1 hour', now() - interval '1 hour', null, 'sub_f55lapsed001');
select pg_temp.check(pg_temp.call('S', format($$ select public.ai_admin_activate_subscription(%L, %L, 1) $$, pg_temp.id('X5'), pg_temp.id('PASS'))) ->> 'success' = 'true', 'L5-5: the manual activation over a lapsed card row works');
select pg_temp.check(pg_temp.tasks('sub_f55lapsed001') = 1 and (select reason = 'replaced_manual' from public.payment_tasks where provider_subscription_id = 'sub_f55lapsed001'), 'L5-5: and the card subscription is cancelled at HandyPay');

-- L5-9: a standing review is audited and rung once, and the subscription is not polled again until staff clear it.
select pg_temp.csub('X6', 'active', now() + interval '20 days', now() + interval '20 days', null, 'sub_f59amt000001');
select pg_temp.sub('active', null, now() + interval '50 days', null, 1599, 'usd', 1, true, 'sub_f59amt000001');
select pg_temp.sub('active', null, now() + interval '50 days', null, 1599, 'usd', 1, true, 'sub_f59amt000001');
select pg_temp.check(pg_temp.sub('active', null, now() + interval '50 days', null, 1599, 'usd', 1, true, 'sub_f59amt000001') ->> 'review_reason' = 'amount_changed', 'L5-9: the review stands');
select pg_temp.check((select count(*) = 1 from public.financial_audit_logs where action = 'payment_review' and entity_id = (select id from public.payment_checkouts where provider_subscription_id = 'sub_f59amt000001')), 'L5-9: but it is audited once');
select pg_temp.check(not exists (select 1 from jsonb_array_elements(public.payment_subscription_candidates(50)) x where x ->> 'provider_subscription_id' = 'sub_f59amt000001'), 'L5-9: and it is not a candidate for another HandyPay read');

-- L1-10: a price that changed while a session was open: the member is not sent to the old page.
select pg_temp.open_card('on');
update public.payment_provider_state set status = 'ok', code = null, webhook_active = true, checked_at = now();
select set_config('test.F10OLD', pg_temp.mk('X1', 'credit_pack', pg_temp.id('P2'), 600, '{"credits":40}', true, 'open')::text, false);
update public.ai_credit_packages set price_cents = 500 where id = pg_temp.id('P2');
select pg_temp.act('X1'); set local role authenticated;
select set_config('test.F10NEW', public.payment_begin_checkout('credit_pack', pg_temp.id('P2'))::text, false);
reset role;
select pg_temp.check(pg_temp.j('F10NEW') ->> 'reused' = 'false' and pg_temp.j('F10NEW') ->> 'needs_verify' is null and (pg_temp.j('F10NEW') ->> 'amount_minor')::int = 500
  and (pg_temp.j('F10NEW') ->> 'checkout_id')::uuid <> pg_temp.id('F10OLD'), 'L1-10: after a price change the member gets a NEW attempt at today''s price, not the old session');
select pg_temp.check((select status = 'expired' and checkout_url is null from public.payment_checkouts where id = pg_temp.id('F10OLD')), 'L1-10: the old session stops being the member''s open attempt');
select pg_temp.check(pg_temp.apply(pg_temp.id('F10OLD'), p_amount => 600) ->> 'result' = 'completed', 'L1-10: and a late payment of the old one still completes its own row at the price it froze');
update public.ai_credit_packages set price_cents = 600 where id = pg_temp.id('P2');
update public.payment_checkouts set status = 'failed', checkout_url = null where status in ('creating', 'open');
-- the same price is still reused or verified as before
select set_config('test.F10SAME', pg_temp.mk('X1', 'credit_pack', pg_temp.id('P2'), 600, '{"credits":40}', true, 'open')::text, false);
update public.payment_checkouts set created_at = now() - interval '3 hours', provider_open_at = null where id = pg_temp.id('F10SAME');
select pg_temp.act('X1'); set local role authenticated;
select pg_temp.check(public.payment_begin_checkout('credit_pack', pg_temp.id('P2')) ->> 'needs_verify' = 'true', 'L1-10: an old session at an unchanged price is still verified at HandyPay first');
reset role;
update public.payment_checkouts set status = 'failed', checkout_url = null where status in ('creating', 'open');

-- L5-10: a catalogue that outgrows the lists is said so, never silently cut.
select pg_temp.check((pg_temp.call('S', 'select public.payment_admin_state()') -> 'counts' ->> 'items_truncated') = 'false', 'L5-10: with the catalogue inside the limit nothing is truncated');
insert into public.ai_credit_packages (name, credits_amount, price_cents, currency, sort_order)
select 'Bulk2 ' || g, 20, 300, 'usd', 500 + g from generate_series(1, 60) g;
select pg_temp.check((pg_temp.call('S', 'select public.payment_admin_state()') -> 'counts' ->> 'items_truncated') = 'true', 'L5-10: with more than 50 active packs the panel is told it is cutting');
delete from public.ai_credit_packages where name like 'Bulk2 %';
select pg_temp.open_card('on');

select 'ALL PAYMENTS CORE TESTS PASSED';
rollback;
