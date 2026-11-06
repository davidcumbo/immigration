-- HIMMIH Business plans and Panfilo.ai credits paid by card (20261106170300_business_card_payments.sql), on the REAL
-- card-payments core (20261106120000) and the REAL Business functions (every *_himmih_business_* migration): the
-- purposes and the organization column, the gate (open and closed by card_purposes, by role, by verification, by a
-- waiting transfer), the catalogue, the begin (the server's price, reuse, a changed plan), delivery exactly once,
-- review on a wrong amount, currency or mode, expiry and failure, full and partial refunds, the dispute hold, an unknown
-- purpose, the staff switch and list, the grants, and the retired Stripe-era functions and switch.
-- Runs in BEGIN ... ROLLBACK on a DISPOSABLE database (supabase/tests/run_business_db_tests.sh), after the migration
-- was applied twice. The HIMMIH and Ads purposes are pinned by payments_core.sql and its companions, which
-- run_relocation_db_tests.sh runs on the payment functions as this migration restates them.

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
create function pg_temp.j(p_key text) returns jsonb language sql as $$ select current_setting('test.' || p_key)::jsonb $$;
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
-- The reason the Business gate gives (OPEN when it is open), for the signed-in test user.
create function pg_temp.gate(p_user text, p_purpose text, p_org text, p_code text) returns text language plpgsql as $$
declare v text;
begin
  perform pg_temp.act(p_user);
  select coalesce(g.reason, 'OPEN') into v from public.payment_card_gate_business(p_purpose, pg_temp.id(p_org), p_code) g;
  return v;
end $$;
-- Card on, for the two Business purposes only, with a healthy provider and no minimum account age.
create function pg_temp.open_card(p_purposes text[] default array['business_plan', 'business_credits']) returns void language plpgsql as $$
begin
  update public.payment_settings set card_mode = 'on', card_purposes = p_purposes, card_currencies = array['usd'],
         min_account_age_hours = 0, reuse_minutes = 30;
  update public.payment_provider_state set status = 'ok', code = null, degraded_until = null, webhook_active = true, checked_at = now();
end $$;
-- The begin, as the signed-in member.
create function pg_temp.begin_as(p_user text, p_purpose text, p_org text, p_code text, p_live boolean default true) returns jsonb language plpgsql as $$
begin
  perform pg_temp.act(p_user);
  return public.payment_begin_business_checkout(p_purpose, pg_temp.id(p_org), p_code, p_live);
end $$;
create function pg_temp.sess(p_checkout uuid) returns text language sql immutable as $$ select 'cs_' || replace(p_checkout::text, '-', '') $$;
-- The Worker's attach: the row becomes open with its session.
create function pg_temp.attach(p_checkout uuid) returns void language plpgsql as $$
begin
  perform pg_temp.check((public.payment_attach_session(p_checkout, pg_temp.sess(p_checkout), 'https://pay.example/c/' || p_checkout::text) ->> 'ok')::boolean,
                        'attached ' || p_checkout::text);
end $$;
-- payment_apply_session with the facts of a paid, exact, live-mode session unless told otherwise.
create function pg_temp.apply(p_checkout uuid, p_pay text default 'paid', p_sess text default 'complete', p_amount bigint default -1,
                              p_currency text default 'usd', p_live boolean default true) returns jsonb language plpgsql as $$
declare v_amount bigint := case when p_amount = -1 then (select amount_minor from public.payment_checkouts where id = p_checkout) else p_amount end;
begin
  return public.payment_apply_session(pg_temp.sess(p_checkout), p_pay, p_sess, v_amount, p_currency, p_live, null, null, null, null, null);
end $$;
-- A checkout row as the begin function would have left it, then attached: for the review and edge cases.
create function pg_temp.mk(p_user text, p_purpose text, p_org uuid, p_amount bigint, p_snapshot jsonb) returns uuid language plpgsql as $$
declare v uuid := gen_random_uuid();
begin
  insert into public.payment_checkouts (id, purpose, livemode, user_id, reference_id, organization_id, amount_minor, currency, snapshot,
                                        status, provider_session_id, checkout_url, opened_at)
  values (v, p_purpose, true, pg_temp.id(p_user), p_org, p_org, p_amount, 'usd', p_snapshot, 'open', pg_temp.sess(v),
          'https://pay.example/c/' || v::text, now());
  return v;
end $$;
-- A refund reservation (what payment_admin_begin_refund makes after the security code), settled as the Worker does.
create function pg_temp.refund(p_checkout uuid, p_amount bigint, p_action text default 'claw_back_unspent') returns jsonb language plpgsql as $$
declare v uuid;
begin
  insert into public.payment_refunds (checkout_id, amount_minor, credits_action) values (p_checkout, p_amount, p_action) returning id into v;
  return public.payment_finish_refund(v, 'succeeded', 're_test' || replace(v::text, '-', ''));
end $$;
create function pg_temp.paid_until(p_org text) returns timestamptz language sql as $$
  select op.paid_until from public.organization_plans op where op.organization_id = pg_temp.id(p_org)
$$;
create function pg_temp.balance(p_org text) returns integer language sql as $$
  select coalesce((select w.balance from public.business_ai_wallets w where w.organization_id = pg_temp.id(p_org)), 0)
$$;
grant execute on all functions in schema pg_temp to authenticated, service_role;

-- A: owner of OA (verified).  B: its BILLING_MANAGER.  H: its HIRING_MANAGER.  U: owner of OU (never verified).
-- Y: owner of OY (verified, another tenant).  ADM: a platform admin (no member of any organization).
do $$
declare
  n text;
  v uuid;
begin
  foreach n in array array['A', 'B', 'H', 'U', 'Y', 'ADM'] loop
    v := gen_random_uuid();
    perform set_config('test.' || n, v::text, false);
    insert into auth.users (id, email) values (v, lower(n) || '-' || left(v::text, 8) || '@card-test.invalid');
    insert into public.profiles (id, full_name, username, role) values (v, 'User ' || n, 'card_' || lower(n) || left(v::text, 6),
                                                                       case when n = 'ADM' then 'admin' else 'user' end);
  end loop;
  update public.business_settings set value = 'true'
   where key in ('business.enabled', 'business.plans.enabled', 'business.panfilo.enabled');
end $$;

select pg_temp.act('A'); set local role authenticated;
select set_config('test.OA', (public.business_create_organization('A Travel', 'A Travel Lda', 'TRAVEL_AGENCY', 'PT', '123456789') ->> 'id'), false);
reset role;
select pg_temp.act('U'); set local role authenticated;
select set_config('test.OU', (public.business_create_organization('U Imigra', 'U Imigra Lda', 'IMMIGRATION_AGENCY', 'PT', '501964843') ->> 'id'), false);
reset role;
select pg_temp.act('Y'); set local role authenticated;
select set_config('test.OY', (public.business_create_organization('Y School', 'Y School Lda', 'SCHOOL', 'BR', '11222333000181') ->> 'id'), false);
reset role;
insert into public.organization_members (organization_id, user_id, role) values
  (pg_temp.id('OA'), pg_temp.id('B'), 'BILLING_MANAGER'), (pg_temp.id('OA'), pg_temp.id('H'), 'HIRING_MANAGER');
-- Verified while plans are on: OA and OY get their free month now (business_plan_on_verified).
update public.organizations set verification_status = 'VERIFIED' where id in (pg_temp.id('OA'), pg_temp.id('OY'));
select pg_temp.act('');

-- ── 1. The schema: purposes, the organization column, what was retired ──────────────────
select pg_temp.check((select pg_get_constraintdef(c.oid) from pg_constraint c where c.conname = 'payment_checkouts_purpose_check')
                     ~ 'business_plan.*business_credits', 'payment_checkouts knows the two Business purposes');
select pg_temp.expect_error($q$ update public.payment_settings set card_purposes = array['donation'] $q$, 'check|violates');
select pg_temp.expect_error($q$ update public.payment_settings set card_purposes = array['business_plan', null]::text[] $q$, 'check|violates');
update public.payment_settings set card_purposes = array['credit_pack', 'ai_plan', 'ad_deposit', 'business_plan', 'business_credits'];
update public.payment_settings set card_purposes = '{}';
select pg_temp.expect_error(format($q$ insert into public.payment_checkouts (purpose, livemode, user_id, reference_id, amount_minor, currency)
  values ('business_plan', true, %L, %L, 100, 'usd') $q$, pg_temp.id('A'), pg_temp.id('OA')), 'payment_checkouts_organization_check');
select pg_temp.expect_error(format($q$ insert into public.payment_checkouts (purpose, livemode, user_id, reference_id, organization_id, amount_minor, currency)
  values ('business_plan', true, %L, gen_random_uuid(), %L, 100, 'usd') $q$, pg_temp.id('A'), pg_temp.id('OA')), 'payment_checkouts_organization_check');
select pg_temp.expect_error(format($q$ insert into public.payment_checkouts (purpose, livemode, user_id, reference_id, organization_id, amount_minor, currency)
  values ('credit_pack', true, %L, %L, %L, 100, 'usd') $q$, pg_temp.id('A'), pg_temp.id('OA'), pg_temp.id('OA')), 'payment_checkouts_organization_check');
select pg_temp.expect_error($q$ insert into public.payment_checkouts (purpose, livemode, reference_id, amount_minor, currency)
  values ('donation', true, gen_random_uuid(), 100, 'usd') $q$, 'payment_checkouts_purpose_check');
select pg_temp.check(not exists (select 1 from public.business_settings where key = 'business.plans.cardPayments.enabled'),
                     'the Business card switch is retired: card_purposes is the one switch');
select pg_temp.check((select count(*) from public.ops_business_card_rollback_20261106170300) = 16
                     and exists (select 1 from public.ops_business_card_rollback_20261106170300 where signature = 'setting:business.plans.cardPayments.enabled'),
                     'the rollback table holds the five payment functions, the ten Stripe-era Business ones and the switch (applied twice, saved once)');
select pg_temp.check(not has_table_privilege('anon', 'public.ops_business_card_rollback_20261106170300', 'select')
                     and not has_table_privilege('authenticated', 'public.ops_business_card_rollback_20261106170300', 'select')
                     and not has_table_privilege('service_role', 'public.ops_business_card_rollback_20261106170300', 'select'),
                     'the rollback table is read by postgres only');
select pg_temp.check(to_regprocedure('public.business_plan_begin_checkout(uuid, text)') is null
                     and to_regprocedure('public.business_plan_complete_checkout(uuid, text, integer, text, text)') is null
                     and to_regprocedure('public.business_plan_record_reversal(text, integer, text, text)') is null
                     and to_regprocedure('public.business_credit_begin_checkout(uuid, text)') is null
                     and to_regprocedure('public.business_credit_complete_checkout(uuid, text, integer, text, text)') is null
                     and to_regprocedure('public.business_credit_record_reversal(text, integer, text, text)') is null
                     and to_regprocedure('public.business_credit_attach_checkout(uuid, text)') is null
                     and to_regprocedure('public.business_plan_expire_checkout(text)') is null,
                     'the Stripe-era Business card functions are gone');

-- Who may call what: the catalogue and the begin are the member's, everything else nobody's.
select pg_temp.check(has_function_privilege('authenticated', 'public.payment_card_catalog_business(text, uuid)', 'execute')
                     and has_function_privilege('authenticated', 'public.payment_begin_business_checkout(text, uuid, text, boolean)', 'execute')
                     and not has_function_privilege('anon', 'public.payment_card_catalog_business(text, uuid)', 'execute')
                     and not has_function_privilege('anon', 'public.payment_begin_business_checkout(text, uuid, text, boolean)', 'execute')
                     and not has_function_privilege('service_role', 'public.payment_begin_business_checkout(text, uuid, text, boolean)', 'execute'),
                     'members only for the catalogue and the begin');
select pg_temp.check(not has_function_privilege('authenticated', 'public.payment_card_gate_business(text, uuid, text)', 'execute')
                     and not has_function_privilege('service_role', 'public.payment_card_gate_business(text, uuid, text)', 'execute')
                     and not has_function_privilege('authenticated', 'public.business_plan_card_reversal(uuid, bigint, text)', 'execute')
                     and not has_function_privilege('service_role', 'public.business_plan_card_reversal(uuid, bigint, text)', 'execute')
                     and not has_function_privilege('authenticated', 'public.business_credit_card_reversal(uuid, bigint, text, boolean)', 'execute')
                     and not has_function_privilege('service_role', 'public.business_credit_card_reversal(uuid, bigint, text, boolean)', 'execute'),
                     'the gate and the reversal helpers are internal');
select pg_temp.check(has_function_privilege('service_role', 'public.payment_apply_session(text, text, text, bigint, text, boolean, text, text, text, timestamptz, timestamptz, boolean)', 'execute')
                     and not has_function_privilege('authenticated', 'public.payment_apply_session(text, text, text, bigint, text, boolean, text, text, text, timestamptz, timestamptz, boolean)', 'execute')
                     and has_function_privilege('service_role', 'public.payment_finish_refund(uuid, text, text)', 'execute')
                     and has_function_privilege('service_role', 'public.payment_flag_reversal(uuid, text, text)', 'execute')
                     and has_function_privilege('authenticated', 'public.payment_admin_set_card(text, text[], text, integer)', 'execute')
                     and has_function_privilege('authenticated', 'public.payment_admin_list(text, text, integer, timestamptz)', 'execute')
                     and not has_function_privilege('anon', 'public.payment_admin_list(text, text, integer, timestamptz)', 'execute'),
                     'the restated payment functions keep their grants');

-- ── 2. The gate: closed until card_purposes names the purpose ─────────────────────────
select pg_temp.open_card(array['credit_pack', 'ai_plan', 'ad_deposit']);
select pg_temp.check(pg_temp.gate('A', 'business_plan', 'OA', 'trip') = 'purpose_off', 'the HIMMIH and Ads purposes on do not open Business');
select pg_temp.check(pg_temp.gate('A', 'business_credits', 'OA', 'starter') = 'purpose_off', 'nor its credits');
select pg_temp.open_card(array['business_plan']);
select pg_temp.check(pg_temp.gate('A', 'business_plan', 'OA', 'trip') = 'OPEN', 'plans open once business_plan is on');
select pg_temp.check(pg_temp.gate('A', 'business_credits', 'OA', 'starter') = 'purpose_off', 'credits are their own purpose');
select pg_temp.open_card();
select pg_temp.act('A');
select pg_temp.check((select g.amount_minor = 14900 and g.currency = 'usd' and g.name_key = 'business_plan'
                             and g.snapshot = '{"code": "trip", "name": "Trip", "months": 6}'::jsonb
                        from public.payment_card_gate_business('business_plan', pg_temp.id('OA'), 'trip') g),
                     'the price, the currency and what is bought are the catalogue''s: Trip, $149, 6 months');
select pg_temp.check((select g.amount_minor = 500 and g.name_key = 'business_credits'
                             and g.snapshot = '{"code": "starter", "name": "Starter", "credits": 2500}'::jsonb
                        from public.payment_card_gate_business('business_credits', pg_temp.id('OA'), 'starter') g),
                     'Starter: 2,500 credits for $5');
select pg_temp.check(pg_temp.gate('B', 'business_plan', 'OA', 'visa') = 'OPEN', 'the billing manager pays');
select pg_temp.check(pg_temp.gate('H', 'business_plan', 'OA', 'visa') = 'forbidden', 'the hiring manager does not (billing.manage)');
select pg_temp.check(pg_temp.gate('Y', 'business_plan', 'OA', 'visa') = 'not_found', 'another tenant cannot even see the organization');
select pg_temp.check(pg_temp.gate('U', 'business_plan', 'OU', 'visa') = 'forbidden', 'an organization that is not verified cannot buy');
select pg_temp.check(pg_temp.gate('A', 'business_plan', 'OA', 'gold') = 'not_found', 'a plan that is not on sale');
select pg_temp.check(pg_temp.gate('A', 'ad_deposit', 'OA', 'visa') = 'purpose_off', 'the Business gate knows its two purposes only');
select pg_temp.check(pg_temp.gate('', 'business_plan', 'OA', 'visa') = 'unauthorized', 'signed out');
update public.payment_settings set card_mode = 'off';
select pg_temp.check(pg_temp.gate('A', 'business_plan', 'OA', 'visa') = 'mode_off', 'the master switch closes it');
update public.payment_settings set card_mode = 'admin';
select pg_temp.check(pg_temp.gate('A', 'business_plan', 'OA', 'visa') = 'mode_admin_only', 'admin-only mode: members wait');
select pg_temp.open_card();
update public.payment_provider_state set status = 'down', code = 'unreachable';
select pg_temp.check(pg_temp.gate('A', 'business_plan', 'OA', 'visa') = 'provider_unhealthy', 'an unhealthy provider closes it');
select pg_temp.open_card();
update public.payment_settings set min_account_age_hours = 24;
select pg_temp.check(pg_temp.gate('A', 'business_plan', 'OA', 'visa') = 'account_too_new', 'the account age applies to Business too');
select pg_temp.open_card();
update public.business_plans set is_active = false where code = 'passaport';
select pg_temp.check(pg_temp.gate('A', 'business_plan', 'OA', 'passaport') = 'not_found', 'a plan taken off sale');
update public.business_plans set is_active = true where code = 'passaport';
-- A bank-transfer request still waiting: the same organization must not pay twice.
select pg_temp.act('A'); set local role authenticated;
select set_config('test.REQ', public.business_plan_request_transfer(pg_temp.id('OA'), 'visa') ->> 'id', false);
reset role;
select pg_temp.check(pg_temp.gate('A', 'business_plan', 'OA', 'trip') = 'transfer_pending', 'a waiting plan transfer closes the plan card');
select pg_temp.check(pg_temp.gate('A', 'business_credits', 'OA', 'starter') = 'OPEN', 'but not the credits card');
select pg_temp.act('A'); set local role authenticated;
select public.business_plan_cancel_request(pg_temp.id('OA'), pg_temp.id('REQ'));
reset role;
select pg_temp.check(pg_temp.gate('A', 'business_plan', 'OA', 'trip') = 'OPEN', 'cancelled: open again');
-- The generic gate itself is unchanged: for a Business purpose it has no item, so it stops at the currency.
select pg_temp.act('A');
select pg_temp.check((select g.reason = 'currency_not_allowed' and not g.open from public.payment_card_gate('business_plan', null, null) g),
                     'payment_card_gate never opens a Business purpose on its own');

-- ── 3. The catalogue ──────────────────────────────────────────────────────────────────
select pg_temp.act('A'); set local role authenticated;
select set_config('test.CAT', public.payment_card_catalog_business('business_plan', pg_temp.id('OA'))::text, false);
reset role;
select pg_temp.check((pg_temp.j('CAT') ->> 'open')::boolean and (pg_temp.j('CAT') ->> 'is_admin')::boolean = false
                     and (select string_agg((i ->> 'code') || ':' || (i ->> 'amount_minor') || ':' || (i ->> 'currency'), ',' order by i ->> 'code')
                            from jsonb_array_elements(pg_temp.j('CAT') -> 'items') i) = 'passaport:2900:usd,trip:14900:usd,visa:24900:usd'
                     and (select bool_and(i -> 'reason' = 'null'::jsonb) from jsonb_array_elements(pg_temp.j('CAT') -> 'items') i),
                     'the owner sees the three plans open, at the catalogue''s prices, with no reasons');
select pg_temp.act('H'); set local role authenticated;
select set_config('test.CAT', public.payment_card_catalog_business('business_plan', pg_temp.id('OA'))::text, false);
reset role;
select pg_temp.check(not (pg_temp.j('CAT') ->> 'open')::boolean
                     and (select bool_and(not (i ->> 'open')::boolean and i -> 'amount_minor' = 'null'::jsonb and i -> 'reason' = 'null'::jsonb)
                            from jsonb_array_elements(pg_temp.j('CAT') -> 'items') i), 'the hiring manager: closed, and not told why');
select pg_temp.act('ADM'); set local role authenticated;
select set_config('test.CAT', public.payment_card_catalog_business('business_credits', pg_temp.id('OA'))::text, false);
reset role;
select pg_temp.check((pg_temp.j('CAT') ->> 'is_admin')::boolean
                     and (select bool_and(i ->> 'reason' = 'not_found') from jsonb_array_elements(pg_temp.j('CAT') -> 'items') i)
                     and jsonb_array_length(pg_temp.j('CAT') -> 'items') = 3, 'a platform admin sees why (not a member of OA)');
update public.payment_settings set card_mode = 'off';
select pg_temp.act('A'); set local role authenticated;
select set_config('test.CAT', public.payment_card_catalog_business('business_credits', pg_temp.id('OA'))::text, false);
select pg_temp.expect_error(format($q$ select public.payment_card_catalog_business('ad_deposit', %L) $q$, pg_temp.id('OA')), '^invalid_argument$');
select pg_temp.expect_error($q$ select public.payment_card_catalog_business('business_plan', null) $q$, '^invalid_argument$');
reset role;
select pg_temp.check(not (pg_temp.j('CAT') ->> 'open')::boolean
                     and (select bool_and(not (i ->> 'open')::boolean and i -> 'reason' = 'null'::jsonb) from jsonb_array_elements(pg_temp.j('CAT') -> 'items') i),
                     'card off: every pack closed, without a reason for a member');
select pg_temp.open_card();

-- ── 4. The begin: the server's price, one live attempt, reuse, another plan ───────────────
set local role authenticated;
select pg_temp.expect_error(format($q$ select public.payment_begin_checkout('business_plan', %L, null, null, true) $q$, pg_temp.id('OA')), '^invalid_argument$');
select pg_temp.expect_error(format($q$ select pg_temp.begin_as('A', 'ad_deposit', 'OA', 'visa') $q$), '^invalid_argument$');
select pg_temp.expect_error(format($q$ select pg_temp.begin_as('A', 'business_plan', 'OA', 'visa', false) $q$), '^card_unavailable$');
select pg_temp.expect_error(format($q$ select pg_temp.begin_as('H', 'business_plan', 'OA', 'visa') $q$), '^card_unavailable$');
select set_config('test.BV', pg_temp.begin_as('A', 'business_plan', 'OA', 'visa')::text, false);
select pg_temp.expect_error(format($q$ select pg_temp.begin_as('A', 'business_plan', 'OA', 'visa') $q$), '^checkout_in_progress$');
reset role;
select set_config('test.CV', pg_temp.j('BV') ->> 'checkout_id', false);
select pg_temp.check((pg_temp.j('BV') ->> 'amount_minor')::bigint = 24900 and pg_temp.j('BV') ->> 'currency' = 'usd'
                     and pg_temp.j('BV') ->> 'name_key' = 'business_plan' and pg_temp.j('BV') -> 'snapshot' ->> 'months' = '12'
                     and not (pg_temp.j('BV') ->> 'reused')::boolean, 'VISA: $249 for 12 months, decided by the database');
select pg_temp.check((select purpose = 'business_plan' and status = 'creating' and reference_id = pg_temp.id('OA') and organization_id = pg_temp.id('OA')
                             and user_id = pg_temp.id('A') and amount_minor = 24900 and currency = 'usd' and ad_account_id is null
                        from public.payment_checkouts where id = pg_temp.id('CV')), 'the row: the organization is the reference, the member the payer');
select pg_temp.attach(pg_temp.id('CV'));
set local role authenticated;
select set_config('test.BV2', pg_temp.begin_as('A', 'business_plan', 'OA', 'visa')::text, false);
reset role;
select pg_temp.check((pg_temp.j('BV2') ->> 'reused')::boolean and pg_temp.j('BV2') ->> 'checkout_id' = pg_temp.id('CV')::text
                     and pg_temp.j('BV2') ->> 'checkout_url' = 'https://pay.example/c/' || pg_temp.id('CV')::text, 'the same plan again: the same payable page');
set local role authenticated;
select set_config('test.BT', pg_temp.begin_as('A', 'business_plan', 'OA', 'trip')::text, false);
reset role;
select pg_temp.check(not (pg_temp.j('BT') ->> 'reused')::boolean and (pg_temp.j('BT') ->> 'amount_minor')::bigint = 14900
                     and (select status from public.payment_checkouts where id = pg_temp.id('CV')) = 'expired',
                     'another plan: the VISA attempt stops being the member''s, Trip gets its own');
select pg_temp.act('A'); set local role authenticated;
select pg_temp.check(public.payment_my_checkout(pg_temp.id('CV')) ->> 'purpose' = 'business_plan', 'the member reads their own Business checkout');
reset role;
select pg_temp.act('B'); set local role authenticated;
select pg_temp.expect_error(format($q$ select public.payment_my_checkout(%L) $q$, pg_temp.id('CV')), '^not_found$');
reset role;
-- The Trip attempt is failed by the Worker (HandyPay refused it): nothing to undo on the Business side.
select pg_temp.check(public.payment_fail_checkout((pg_temp.j('BT') ->> 'checkout_id')::uuid, 'provider_refused') ->> 'status' = 'failed', 'a failed creation');
select pg_temp.check(not exists (select 1 from public.business_plan_payments where checkout_id = (pg_temp.j('BT') ->> 'checkout_id')::uuid),
                     'and nothing was granted');

-- ── 5. Paid: the plan's time and the credits arrive exactly once ────────────────────────
select set_config('test.TRIAL_END', (select trial_ends_at::text from public.organization_plans where organization_id = pg_temp.id('OA')), false);
-- The VISA session was expired as an attempt but stays payable at HandyPay: a late payment completes ITS row.
select pg_temp.check(pg_temp.apply(pg_temp.id('CV')) = '{"ok": true, "result": "completed", "purpose": "business_plan"}'::jsonb, 'a paid VISA checkout completes');
select pg_temp.check((select count(*) = 1 and bool_and(source = 'card' and plan_code = 'visa' and duration_months = 12 and amount_cents = 24900
                                                       and status = 'paid' and period_start = current_setting('test.TRIAL_END')::timestamptz)
                        from public.business_plan_payments where checkout_id = pg_temp.id('CV')),
                     'one card payment of the plan, starting where the free month ends');
select pg_temp.check(pg_temp.paid_until('OA') = current_setting('test.TRIAL_END')::timestamptz + interval '12 months', 'twelve months after the free month');
select pg_temp.check(pg_temp.apply(pg_temp.id('CV')) = '{"ok": true, "result": "already_completed"}'::jsonb, 'the same session again (webhook, sweeper, return)');
select pg_temp.check((select count(*) from public.business_plan_payments where checkout_id = pg_temp.id('CV')) = 1
                     and pg_temp.paid_until('OA') = current_setting('test.TRIAL_END')::timestamptz + interval '12 months', 'still one payment, the same end');
-- A row moved out of `completed` by hand is never delivered twice either.
update public.payment_checkouts set status = 'open' where id = pg_temp.id('CV');
select pg_temp.check(pg_temp.apply(pg_temp.id('CV')) ->> 'result' = 'completed'
                     and (select count(*) from public.business_plan_payments where checkout_id = pg_temp.id('CV')) = 1
                     and pg_temp.paid_until('OA') = current_setting('test.TRIAL_END')::timestamptz + interval '12 months', 'reopened by hand: no second year');
select pg_temp.check(exists (select 1 from public.organization_audit_logs where organization_id = pg_temp.id('OA') and action = 'plan.paid'
                              and metadata ->> 'source' = 'card'), 'the organization''s audit log says it');
select pg_temp.check(exists (select 1 from public.financial_audit_logs where action = 'business_card_payment' and entity_id = pg_temp.id('CV')), 'and the finance log');

set local role authenticated;
select set_config('test.CS', pg_temp.begin_as('B', 'business_credits', 'OA', 'growth') ->> 'checkout_id', false);
reset role;
select pg_temp.attach(pg_temp.id('CS'));
select set_config('test.BAL0', pg_temp.balance('OA')::text, false);
select pg_temp.check(pg_temp.apply(pg_temp.id('CS')) ->> 'result' = 'completed', 'a paid Growth pack completes');
select pg_temp.check(pg_temp.balance('OA') = current_setting('test.BAL0')::integer + 10000, '10,000 credits in the organization''s wallet');
select pg_temp.check(pg_temp.apply(pg_temp.id('CS')) ->> 'result' = 'already_completed' and pg_temp.balance('OA') = current_setting('test.BAL0')::integer + 10000,
                     'a replay adds nothing');
select pg_temp.check((select count(*) = 1 and bool_and(source = 'card' and pack_code = 'growth' and credits = 10000 and amount_cents = 1800)
                        from public.business_credit_purchases where checkout_id = pg_temp.id('CS')), 'one purchase, recorded');

-- ── 6. Refusals: review, nothing delivered ──────────────────────────────────────────────
select set_config('test.R1', pg_temp.mk('A', 'business_plan', pg_temp.id('OA'), 2900, '{"code": "passaport", "name": "Passaport", "months": 1}')::text, false);
select set_config('test.PU', pg_temp.paid_until('OA')::text, false);
select pg_temp.check(pg_temp.apply(pg_temp.id('R1'), p_amount => 100) = '{"ok": false, "reason": "mismatch", "review_reason": "amount_mismatch"}'::jsonb,
                     'another amount than the one frozen: review');
select pg_temp.check((select status = 'review' from public.payment_checkouts where id = pg_temp.id('R1'))
                     and not exists (select 1 from public.business_plan_payments where checkout_id = pg_temp.id('R1'))
                     and pg_temp.paid_until('OA') = current_setting('test.PU')::timestamptz, 'no time added');
select pg_temp.check(exists (select 1 from public.notifications where type = 'payment_alert' and user_id = pg_temp.id('ADM')
                              and dedupe_key like 'payment:review:' || pg_temp.id('R1')::text || '%'), 'the platform admins are told');
select pg_temp.check(pg_temp.apply(pg_temp.id('R1')) ->> 'review_reason' = 'amount_mismatch', 'review is sticky');
select set_config('test.R2', pg_temp.mk('A', 'business_credits', pg_temp.id('OA'), 500, '{"code": "starter", "name": "Starter", "credits": 2500}')::text, false);
select pg_temp.check(pg_temp.apply(pg_temp.id('R2'), p_currency => 'eur') ->> 'review_reason' = 'currency_mismatch', 'another currency: review');
select set_config('test.R3', pg_temp.mk('A', 'business_credits', pg_temp.id('OA'), 500, '{"code": "starter", "name": "Starter", "credits": 2500}')::text, false);
select pg_temp.check(pg_temp.apply(pg_temp.id('R3'), p_live => false) ->> 'review_reason' = 'livemode_mismatch', 'another key mode: review');
select set_config('test.R4', pg_temp.mk('A', 'business_plan', pg_temp.id('OA'), 2900, '{"code": "passaport", "name": "Passaport"}')::text, false);
select pg_temp.check(pg_temp.apply(pg_temp.id('R4')) ->> 'review_reason' = 'item_gone', 'a snapshot without its months: review');
select set_config('test.R5', pg_temp.mk('A', 'business_plan', pg_temp.id('OA'), 2900, '{"code": "gold", "name": "Gold", "months": 1}')::text, false);
select pg_temp.check(pg_temp.apply(pg_temp.id('R5')) ->> 'review_reason' = 'plan_gone', 'a plan code the catalogue does not have: review');
select set_config('test.GONE', gen_random_uuid()::text, false);
select set_config('test.R6', pg_temp.mk('A', 'business_credits', pg_temp.id('GONE'), 500, '{"code": "starter", "name": "Starter", "credits": 2500}')::text, false);
select pg_temp.check(pg_temp.apply(pg_temp.id('R6')) ->> 'review_reason' = 'organization_gone', 'an organization that no longer exists: review');
select pg_temp.check(pg_temp.balance('OA') = current_setting('test.BAL0')::integer + 10000, 'none of the refusals added a credit');
-- Not paid yet, then expired: nothing to undo.
select set_config('test.E1', pg_temp.mk('A', 'business_plan', pg_temp.id('OY'), 2900, '{"code": "passaport", "name": "Passaport", "months": 1}')::text, false);
select pg_temp.check(pg_temp.apply(pg_temp.id('E1'), 'unpaid', 'open') = '{"ok": true, "result": "not_paid"}'::jsonb, 'open and unpaid');
select pg_temp.check(pg_temp.apply(pg_temp.id('E1'), 'unpaid', 'expired') = '{"ok": true, "result": "expired"}'::jsonb, 'expired at HandyPay');
-- (A subquery in the statement that changed the row would read it as the statement began: asked separately.)
select pg_temp.check((select status from public.payment_checkouts where id = pg_temp.id('E1')) = 'expired', 'the row is expired');
select pg_temp.check(not exists (select 1 from public.business_plan_payments where organization_id = pg_temp.id('OY')), 'OY bought nothing');
-- An attempt that never got a session: the sweeper fails it, and there is nothing on the Business side to fail.
insert into public.payment_checkouts (id, purpose, livemode, user_id, reference_id, organization_id, amount_minor, currency, created_at)
values (gen_random_uuid(), 'business_credits', true, pg_temp.id('Y'), pg_temp.id('OY'), pg_temp.id('OY'), 500, 'usd', now() - interval '3 minutes');
select public.payment_sweep_candidates(10);
select pg_temp.check((select status = 'failed' and failure_code = 'create_unconfirmed' from public.payment_checkouts
                       where organization_id = pg_temp.id('OY') and purpose = 'business_credits'), 'the sweeper fails a Business attempt like any other');

-- ── 7. Refunds: a full one takes the time or the credits back, a partial one is recorded ──
select set_config('test.PU', pg_temp.paid_until('OA')::text, false);
select pg_temp.check(pg_temp.refund(pg_temp.id('CV'), 10000) ->> 'checkout_status' = 'completed', 'a partial plan refund');
select pg_temp.check((select status from public.business_plan_payments where checkout_id = pg_temp.id('CV')) = 'paid'
                     and pg_temp.paid_until('OA') = current_setting('test.PU')::timestamptz
                     and exists (select 1 from public.organization_audit_logs where action = 'plan.partial_refund' and organization_id = pg_temp.id('OA')
                                  and (metadata ->> 'refunded_cents')::integer = 10000), 'recorded only: the time stays');
select pg_temp.check(pg_temp.refund(pg_temp.id('CV'), 14900) ->> 'checkout_status' = 'refunded', 'the rest: refunded in full (cumulative)');
select pg_temp.check((select status = 'reversed' and reversal_kind = 'refund' from public.business_plan_payments where checkout_id = pg_temp.id('CV'))
                     and pg_temp.paid_until('OA') is null, 'the year is taken back (it was the only paid time)');
select pg_temp.expect_error(format($q$ select pg_temp.refund(%L, 1) $q$, pg_temp.id('CV')), '^invalid_argument$');

select set_config('test.BAL1', pg_temp.balance('OA')::text, false);
select pg_temp.check(pg_temp.refund(pg_temp.id('CS'), 800) ->> 'checkout_status' = 'completed'
                     and pg_temp.balance('OA') = current_setting('test.BAL1')::integer
                     and (select status from public.business_credit_purchases where checkout_id = pg_temp.id('CS')) = 'paid', 'a partial credits refund takes nothing');
update public.business_ai_wallets set balance = 4000 where organization_id = pg_temp.id('OA');
select pg_temp.check(pg_temp.refund(pg_temp.id('CS'), 1000) ->> 'checkout_status' = 'refunded', 'the rest of the pack refunded');
select pg_temp.check(pg_temp.balance('OA') = 0 and (select status from public.business_credit_purchases where checkout_id = pg_temp.id('CS')) = 'reversed'
                     and (select credits_taken_back from public.payment_refunds where checkout_id = pg_temp.id('CS') and amount_minor = 1000) = 4000,
                     'what was still unspent (4,000 of 10,000) comes back, and the refund row says so');
-- A credits refund with "keep": the purchase is reversed, the credits stay.
set local role authenticated;
select set_config('test.CK', pg_temp.begin_as('A', 'business_credits', 'OA', 'starter') ->> 'checkout_id', false);
reset role;
select pg_temp.attach(pg_temp.id('CK'));
select pg_temp.apply(pg_temp.id('CK'));
select pg_temp.check(pg_temp.balance('OA') = 2500, 'Starter delivered');
select pg_temp.check(pg_temp.refund(pg_temp.id('CK'), 500, 'keep') ->> 'checkout_status' = 'refunded', 'refunded with "keep"');
select pg_temp.check(pg_temp.balance('OA') = 2500 and (select status from public.business_credit_purchases where checkout_id = pg_temp.id('CK')) = 'reversed',
                     'the purchase is reversed, the credits stay');
-- A checkout in review delivered nothing: refunding it takes nothing back.
select set_config('test.PU', coalesce(pg_temp.paid_until('OA')::text, ''), false);
select pg_temp.check(pg_temp.refund(pg_temp.id('R1'), 2900) ->> 'checkout_status' = 'refunded'
                     and coalesce(pg_temp.paid_until('OA')::text, '') = current_setting('test.PU')
                     and (select review_reason from public.payment_checkouts where id = pg_temp.id('R1')) = 'amount_mismatch', 'review row: refunded, nothing taken');

-- ── 8. A dispute takes the time or the credits back at once ─────────────────────────────
set local role authenticated;
select set_config('test.CD', pg_temp.begin_as('A', 'business_plan', 'OA', 'trip') ->> 'checkout_id', false);
reset role;
select pg_temp.attach(pg_temp.id('CD'));
select pg_temp.apply(pg_temp.id('CD'));
select pg_temp.check(pg_temp.paid_until('OA') is not null, 'Trip delivered');
select pg_temp.check(public.payment_flag_reversal(pg_temp.id('CD'), 'dispute_opened', 'dp_test_1') = '{"ok": true, "result": "held"}'::jsonb, 'a dispute is held');
select pg_temp.check((select status = 'reversed' and reversal_kind = 'dispute' from public.business_plan_payments where checkout_id = pg_temp.id('CD'))
                     and pg_temp.paid_until('OA') is null, 'the contested six months are taken out');
select pg_temp.check(public.payment_flag_reversal(pg_temp.id('CD'), 'dispute_opened', 'dp_test_1') = '{"ok": true, "result": "noop"}'::jsonb, 'once');
select pg_temp.check(public.payment_flag_reversal(pg_temp.id('CD'), 'dispute_closed', 'dp_test_1') = '{"ok": true, "result": "noop"}'::jsonb,
                     'its close changes nothing (staff restore a won dispute by hand)');
set local role authenticated;
select set_config('test.CD2', pg_temp.begin_as('B', 'business_credits', 'OA', 'scale') ->> 'checkout_id', false);
reset role;
select pg_temp.attach(pg_temp.id('CD2'));
select pg_temp.apply(pg_temp.id('CD2'));
select pg_temp.check(pg_temp.balance('OA') = 32500, 'Scale delivered (30,000 on top of 2,500)');
select pg_temp.check(public.payment_flag_reversal(pg_temp.id('CD2'), 'dispute_opened', 'dp_test_2') ->> 'result' = 'held'
                     and pg_temp.balance('OA') = 2500, 'the disputed 30,000 credits are taken back');
select pg_temp.check(public.payment_flag_reversal(pg_temp.id('R2'), 'dispute_opened', 'dp_test_3') ->> 'result' = 'held'
                     and pg_temp.balance('OA') = 2500, 'a disputed review row had delivered nothing: nothing to take');
select pg_temp.check(public.payment_flag_reversal(pg_temp.id('CK'), 'refund', 're_dashboard') ->> 'result' = 'flagged', 'a refund event only flags');

-- ── 9. Staff: the switch and the list ──────────────────────────────────────────────────
select pg_temp.act('ADM'); set local role authenticated;
select pg_temp.check(public.payment_admin_set_card('on', array['business_plan', 'business_credits', 'ad_deposit'], null) = '{"ok": false, "reason": "no_code"}'::jsonb,
                     'the switch accepts the Business purposes (and then asks for the security code)');
select pg_temp.expect_error($q$ select public.payment_admin_set_card('on', array['business_plan', 'donation'], null) $q$, '^invalid_argument$');
select set_config('test.LIST', public.payment_admin_list(null, null, 100, null)::text, false);
reset role;
select pg_temp.check((select i ->> 'summary' from jsonb_array_elements(pg_temp.j('LIST') -> 'items') i where i ->> 'id' = pg_temp.id('CV')::text)
                     = 'A Travel · VISA (12 months)', 'the list names the organization and the plan');
select pg_temp.check((select i ->> 'summary' from jsonb_array_elements(pg_temp.j('LIST') -> 'items') i where i ->> 'id' = pg_temp.id('CS')::text)
                     = 'A Travel · 10000 Panfilo.ai credits', 'and the credits');
select pg_temp.act('A'); set local role authenticated;
select pg_temp.expect_error($q$ select public.payment_admin_list(null, null, 10, null) $q$, 'unauthorized');
reset role;

-- ── 10. A purpose nobody knows raises, it never becomes an Ads deposit ───────────────────
alter table public.payment_checkouts drop constraint payment_checkouts_purpose_check;
select set_config('test.U1', pg_temp.mk('A', 'business_plan', pg_temp.id('OA'), 2900, '{"code": "passaport", "name": "Passaport", "months": 1}')::text, false);
alter table public.payment_checkouts drop constraint payment_checkouts_organization_check;
update public.payment_checkouts set purpose = 'donation' where id = pg_temp.id('U1');
select pg_temp.expect_error(format($q$ select pg_temp.apply(%L) $q$, pg_temp.id('U1')), 'unknown purpose donation');
select pg_temp.expect_error(format($q$ select pg_temp.apply(%L, p_amount => 1) $q$, pg_temp.id('U1')), 'unknown purpose donation');
update public.payment_checkouts set status = 'completed', completed_at = now() where id = pg_temp.id('U1');
select pg_temp.expect_error(format($q$ select public.payment_flag_reversal(%L, 'dispute_opened', 'dp_x') $q$, pg_temp.id('U1')), 'unknown purpose donation');
select pg_temp.expect_error(format($q$ select pg_temp.refund(%L, 100) $q$, pg_temp.id('U1')), 'unknown purpose donation');

do $$ begin raise notice 'ALL BUSINESS CARD PAYMENTS TESTS PASSED'; end $$;
rollback;
