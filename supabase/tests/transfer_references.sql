-- Bank-transfer references on HIMMIH — the rules of 20261106150000_payment_references.sql and
-- 20261106150300_transfer_references_platform.sql as executable checks. Runs in BEGIN ... ROLLBACK on a
-- DISPOSABLE database (supabase/tests/run_platform_db_tests.sh), after transfer_references_legacy_rows.sql
-- and the migrations.
--
--   REGISTRY  one generator, the prefix bound to its table, nothing a client can read or call
--   LEGACY    what was waiting got a reference when the migration ran; what was decided did not
--   PLAN      a plan request carries an HP- reference, kept when the member chooses again
--   CREDITS   a pack request carries an HK- reference, kept likewise
--   PAGAR     switching "Pagar" on draws an HT- reference; off, or on again, keeps it; off then on draws anew
--   MINE      fin_my_payment_references lists the member's open references with what and how much — theirs only
--   CLAIM     a claim records one of the member's open references, and nothing else; the old call still works
--   GRANTS    the functions and tables are reached only as intended; the rollback copy is kept and closed

\set QUIET on
\pset tuples_only on
\pset format unaligned
begin;

create function pg_temp.act(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(current_setting('test.' || p_user, true), ''), true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', current_setting('test.' || p_user, true), 'role', 'authenticated', 'aal', 'aal1')::text, true);
end $$;
create function pg_temp.act_none() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
end $$;
create function pg_temp.id(p_name text) returns uuid language sql as $$ select current_setting('test.' || p_name)::uuid $$;
create function pg_temp.check(p_ok boolean, p_label text) returns void language plpgsql as $$
begin
  if p_ok is not true then raise exception 'ASSERTION FAILED: %', p_label; end if;
end $$;
create function pg_temp.expect_state(p_sql text, p_state text) returns void language plpgsql as $$
declare v text; begin
  begin execute p_sql; v := null; exception when others then v := sqlstate; end;
  if v is null then raise exception 'EXPECTED STATE % for: %', p_state, p_sql; end if;
  if v <> p_state then raise exception 'WRONG STATE % wanted % for: %', v, p_state, p_sql; end if;
end $$;
grant execute on all functions in schema pg_temp to anon, authenticated, service_role;

-- M and O are members; F manages finance (may switch "Pagar"); A is a platform admin.
do $$
declare
  n text;
  v uuid;
begin
  foreach n in array array['M', 'O', 'F', 'A'] loop
    v := gen_random_uuid();
    perform set_config('test.' || n, v::text, false);
    insert into auth.users (id) values (v);
    insert into public.profiles (id, full_name, role) values (v, 'Pessoa ' || n, case when n = 'A' then 'admin' else 'user' end);
  end loop;
  insert into public.user_roles (user_id, role, financial_role) values (pg_temp.id('F'), 'user', 'finance_admin');
  insert into public.ai_plans (code, name, price_amount, currency, billing_interval, is_default) values
    ('refs_free', 'Gratuito', 0, 'EUR', 'monthly', true),
    ('refs_pro', 'Pro', 10, 'EUR', 'monthly', false),
    ('refs_max', 'Max', 25, 'EUR', 'monthly', false);
  insert into public.ai_credit_packages (name, credits_amount, price_cents, currency) values
    ('500 créditos', 500, 500, 'usd'), ('2000 créditos', 2000, 1800, 'usd');
  insert into public.bank_accounts (bank_name, account_number, account_holder, currency) values
    ('Banco Teste', 'PT50000000000000000000000', 'HIMMIH', 'EUR');
  perform set_config('test.pro', (select id::text from public.ai_plans where code = 'refs_pro'), false);
  perform set_config('test.max', (select id::text from public.ai_plans where code = 'refs_max'), false);
  perform set_config('test.free', (select id::text from public.ai_plans where code = 'refs_free'), false);
  perform set_config('test.p500', (select id::text from public.ai_credit_packages where name = '500 créditos'), false);
  perform set_config('test.p2000', (select id::text from public.ai_credit_packages where name = '2000 créditos'), false);
  perform set_config('test.bank', (select id::text from public.bank_accounts where bank_name = 'Banco Teste'), false);
end $$;

-- ── REGISTRY ─────────────────────────────────────────────────────────────
select pg_temp.check(public.payment_reference_new('HP', 'ai_subscription_requests') ~ '^HP-[0-9A-F]{8}$', 'a reference is the prefix and 8 characters');
select pg_temp.expect_state($$select public.payment_reference_new('HA', 'ai_subscription_requests')$$, '22023');
select pg_temp.expect_state($$select public.payment_reference_new('HX', 'ai_subscription_requests')$$, '22023');
select pg_temp.expect_state($$select public.payment_reference_new(null, null)$$, '22023');
select pg_temp.check((select count(distinct public.payment_reference_new('HT', 'payment_assistance_sessions')) = 200 from generate_series(1, 200)),
  'two hundred references in a row are two hundred different ones');
select pg_temp.check((select count(*) from public.payment_references) = (select count(distinct reference) from public.payment_references),
  'the registry holds each reference once');
select pg_temp.check(not has_table_privilege('authenticated', 'public.payment_references', 'select')
                     and not has_table_privilege('anon', 'public.payment_references', 'select')
                     and not has_table_privilege('authenticated', 'public.payment_references', 'insert'),
  'no client reads or writes the registry');
select pg_temp.check(not has_function_privilege('authenticated', 'public.payment_reference_new(text, text)', 'execute')
                     and not has_function_privilege('anon', 'public.payment_reference_new(text, text)', 'execute'),
  'no client draws a reference');

-- ── LEGACY ───────────────────────────────────────────────────────────────
select pg_temp.check((select reference ~ '^HP-[0-9A-F]{8}$' from public.ai_subscription_requests where id = '0e1f0000-0000-4000-8000-0000000000d1'),
  'the plan request that was waiting got an HP- reference');
select pg_temp.check((select reference ~ '^HK-[0-9A-F]{8}$' from public.ai_credit_purchase_requests where id = '0e1f0000-0000-4000-8000-0000000000e1'),
  'the pack request that was waiting got an HK- reference');
select pg_temp.check((select reference ~ '^HT-[0-9A-F]{8}$' from public.payment_assistance_sessions where user_id = '0e1f0000-0000-4000-8000-0000000000a1'),
  'the "Pagar" that was on got an HT- reference');
select pg_temp.check((select reference is null from public.ai_subscription_requests where id = '0e1f0000-0000-4000-8000-0000000000d2')
                     and (select reference is null from public.ai_credit_purchase_requests where id = '0e1f0000-0000-4000-8000-0000000000e2')
                     and (select reference is null from public.payment_assistance_sessions where user_id = '0e1f0000-0000-4000-8000-0000000000a2'),
  'what was already decided, and a "Pagar" that was off, got none');
select pg_temp.check((select source from public.payment_references r join public.ai_subscription_requests q on q.reference = r.reference
                       where q.id = '0e1f0000-0000-4000-8000-0000000000d1') = 'ai_subscription_requests',
  'the backfilled references are in the registry, under their table');

-- ── PLAN ─────────────────────────────────────────────────────────────────
select pg_temp.act('M');
do $$
declare r jsonb; again jsonb; begin
  r := public.ai_request_subscription(pg_temp.id('pro'), 1, null);
  perform pg_temp.check(r->>'reference' ~ '^HP-[0-9A-F]{8}$', 'a plan request answers with its HP- reference');
  perform pg_temp.check((r->>'success')::boolean and r->>'plan_code' = 'refs_pro' and (r->>'price_amount')::numeric = 10
                        and r->>'currency' = 'EUR' and r->>'billing_interval' = 'monthly' and (r->>'cycles')::int = 1,
    'and with everything it answered before');
  again := public.ai_request_subscription(pg_temp.id('max'), 3, 'por favor');
  perform pg_temp.check(again->>'request_id' = r->>'request_id' and again->>'reference' = r->>'reference',
    'choosing again changes the waiting request and keeps its reference');
  perform pg_temp.check((select plan_id = pg_temp.id('max') and cycles = 3 and note = 'por favor' and status = 'pending'
                           from public.ai_subscription_requests where id = (r->>'request_id')::uuid), 'with the new plan, length and note');
  perform set_config('test.m_plan_ref', r->>'reference', false);
  perform set_config('test.m_plan_id', r->>'request_id', false);
end $$;
select pg_temp.expect_state($$select public.ai_request_subscription(pg_temp.id('free'), 1, null)$$, '22023');
select pg_temp.expect_state($$select public.ai_request_subscription(pg_temp.id('pro'), 25, null)$$, '22023');
select pg_temp.expect_state($$select public.ai_request_subscription(gen_random_uuid(), 1, null)$$, 'P0002');
select pg_temp.act('O');
do $$
declare r jsonb; begin
  r := public.ai_request_subscription(pg_temp.id('pro'), 1, null);
  perform pg_temp.check(r->>'reference' <> current_setting('test.m_plan_ref'), 'another member gets another reference');
  perform set_config('test.o_plan_ref', r->>'reference', false);
end $$;
select pg_temp.act_none();
select pg_temp.expect_state($$select public.ai_request_subscription(pg_temp.id('pro'), 1, null)$$, '42501');

-- ── CREDITS ──────────────────────────────────────────────────────────────
select pg_temp.act('M');
do $$
declare r jsonb; again jsonb; begin
  r := public.ai_request_credit_purchase(pg_temp.id('p500'), null);
  perform pg_temp.check(r->>'reference' ~ '^HK-[0-9A-F]{8}$', 'a pack request answers with its HK- reference');
  perform pg_temp.check((r->>'success')::boolean and r->>'package_name' = '500 créditos' and (r->>'credits_amount')::int = 500
                        and (r->>'price_cents')::int = 500 and r->>'currency' = 'usd', 'and with everything it answered before');
  again := public.ai_request_credit_purchase(pg_temp.id('p2000'), null);
  perform pg_temp.check(again->>'request_id' = r->>'request_id' and again->>'reference' = r->>'reference',
    'choosing another pack keeps the reference');
  perform pg_temp.check((select credits_amount = 2000 and package_id = pg_temp.id('p2000')
                           from public.ai_credit_purchase_requests where id = (r->>'request_id')::uuid), 'with the new pack');
  perform set_config('test.m_pack_ref', r->>'reference', false);
end $$;
select pg_temp.expect_state($$select public.ai_request_credit_purchase(gen_random_uuid(), null)$$, 'P0002');

-- A withdrawn request keeps its reference; the next one draws a new one.
select public.ai_cancel_my_credit_request();
do $$
declare r jsonb; begin
  r := public.ai_request_credit_purchase(pg_temp.id('p500'), null);
  perform pg_temp.check(r->>'reference' <> current_setting('test.m_pack_ref'), 'a new request after a withdrawal draws a new reference');
  perform pg_temp.check((select reference = current_setting('test.m_pack_ref') and status = 'cancelled' from public.ai_credit_purchase_requests
                          where user_id = pg_temp.id('M') and status = 'cancelled'), 'the withdrawn one keeps its own');
  perform set_config('test.m_old_pack_ref', current_setting('test.m_pack_ref'), false);
  perform set_config('test.m_pack_ref', r->>'reference', false);
end $$;

-- ── PAGAR ────────────────────────────────────────────────────────────────
select pg_temp.expect_state($$select public.fin_set_payment_assistance(pg_temp.id('M'), true)$$, '42501');
select pg_temp.act('F');
do $$
declare r jsonb; again jsonb; off jsonb; anew jsonb; begin
  r := public.fin_set_payment_assistance(pg_temp.id('M'), true);
  perform pg_temp.check((r->>'ok')::boolean and (r->>'active')::boolean and r->>'reference' ~ '^HT-[0-9A-F]{8}$',
    'switching "Pagar" on draws an HT- reference');
  again := public.fin_set_payment_assistance(pg_temp.id('M'), true);
  perform pg_temp.check(again->>'reference' = r->>'reference', 'switching it on again while on keeps the reference');
  off := public.fin_set_payment_assistance(pg_temp.id('M'), false);
  perform pg_temp.check(not (off->>'active')::boolean and off->>'reference' = r->>'reference', 'switching it off keeps the reference');
  perform pg_temp.check((select not active and deactivated_by = pg_temp.id('F') from public.payment_assistance_sessions
                          where user_id = pg_temp.id('M')), 'and records who switched it off');
  anew := public.fin_set_payment_assistance(pg_temp.id('M'), true);
  perform pg_temp.check(anew->>'reference' <> r->>'reference', 'off then on is a new payment: a new reference');
  perform set_config('test.m_pay_ref', anew->>'reference', false);
  perform set_config('test.m_old_pay_ref', r->>'reference', false);
  -- A member whose "Pagar" was never touched: switching it off first writes the row, without a reference.
  off := public.fin_set_payment_assistance(pg_temp.id('O'), false);
  perform pg_temp.check(off->>'reference' is null and (select not active from public.payment_assistance_sessions where user_id = pg_temp.id('O')),
    'switched off before ever on: no reference');
end $$;
select pg_temp.check((select count(*) >= 3 from public.financial_audit_logs where action like 'payment_assistance_%'
                       and entity_id = pg_temp.id('M') and metadata ? 'reference'), 'every switch is audited with its reference');
select pg_temp.expect_state($$select public.fin_set_payment_assistance(gen_random_uuid(), true)$$, 'P0002');
select pg_temp.expect_state($$select public.fin_set_payment_assistance(pg_temp.id('M'), null)$$, '22023');
select pg_temp.act('A');
select pg_temp.check((public.fin_set_payment_assistance(pg_temp.id('O'), true)->>'reference') ~ '^HT-', 'a platform admin may switch it on too');

-- ── MINE ─────────────────────────────────────────────────────────────────
select pg_temp.act('M');
do $$
declare refs jsonb := public.fin_my_payment_references(); begin
  perform pg_temp.check(jsonb_array_length(refs) = 3, 'M has three open references: plan, pack and "Pagar"');
  perform pg_temp.check(refs->0->>'kind' = 'plan' and refs->0->>'reference' = current_setting('test.m_plan_ref')
                        and refs->0->>'name' = 'Max' and (refs->0->>'cycles')::int = 3 and (refs->0->>'amount')::numeric = 75
                        and refs->0->>'currency' = 'EUR' and refs->0->>'billing_interval' = 'monthly',
    'first the plan: its reference, name, length and the amount for all its cycles');
  perform pg_temp.check(refs->1->>'kind' = 'credits' and refs->1->>'reference' = current_setting('test.m_pack_ref')
                        and (refs->1->>'credits')::int = 500 and (refs->1->>'amount')::numeric = 5 and refs->1->>'currency' = 'USD',
    'then the pack: its reference, credits and amount, in an upper-case currency');
  perform pg_temp.check(refs->2->>'kind' = 'payment' and refs->2->>'reference' = current_setting('test.m_pay_ref'),
    'then the payment HIMMIH asked for in the conversation');
  perform pg_temp.check(not refs::text like '%' || current_setting('test.o_plan_ref') || '%', 'never someone else''s');
end $$;
select pg_temp.act('O');
select pg_temp.check((select count(*) = 2 from jsonb_array_elements(public.fin_my_payment_references()) e
                       where e->>'kind' in ('plan', 'payment')), 'O sees their plan and their own "Pagar"');
select pg_temp.act_none();
select pg_temp.expect_state($$select public.fin_my_payment_references()$$, '42501');

-- ── CLAIM ────────────────────────────────────────────────────────────────
select pg_temp.act('M');
do $$
declare r jsonb; begin
  r := public.fin_create_payment_claim(pg_temp.id('bank'), 75, 'EUR', null, 'transferência de hoje', lower(current_setting('test.m_plan_ref')));
  perform pg_temp.check((r->>'ok')::boolean and r->>'reference' = current_setting('test.m_plan_ref'),
    'a claim records the reference the member paid with (any case, stored in capitals)');
  perform pg_temp.check((select reference = current_setting('test.m_plan_ref') and amount_claimed = 75 and note = 'transferência de hoje'
                           from public.payment_claims where id = (r->>'claim_id')::uuid), 'on the claim row');
  perform pg_temp.check((select metadata->>'reference' = current_setting('test.m_plan_ref') from public.financial_audit_logs
                          where action = 'payment_claimed' and entity_id = (r->>'claim_id')::uuid), 'and in the finance audit');
  r := public.fin_create_payment_claim(pg_temp.id('bank'), 5, 'EUR', null, null, current_setting('test.m_pay_ref'));
  perform pg_temp.check(r->>'reference' = current_setting('test.m_pay_ref'), 'the "Pagar" reference is one of theirs too');
  -- The call of a page still open before the release: five named arguments, no reference.
  r := public.fin_create_payment_claim(p_bank_account_id => pg_temp.id('bank'), p_amount => 10, p_currency => 'EUR',
                                       p_category_code => null, p_note => 'sem referência');
  perform pg_temp.check((r->>'ok')::boolean and r->>'reference' is null, 'the old five-argument call still records a claim, without a reference');
end $$;
select pg_temp.expect_state(format($$select public.fin_create_payment_claim(pg_temp.id('bank'), 10, 'EUR', null, null, %L)$$, current_setting('test.o_plan_ref')), '22023');
select pg_temp.expect_state(format($$select public.fin_create_payment_claim(pg_temp.id('bank'), 10, 'EUR', null, null, %L)$$, current_setting('test.m_old_pack_ref')), '22023');
select pg_temp.expect_state(format($$select public.fin_create_payment_claim(pg_temp.id('bank'), 10, 'EUR', null, null, %L)$$, current_setting('test.m_old_pay_ref')), '22023');
select pg_temp.expect_state($$select public.fin_create_payment_claim(pg_temp.id('bank'), 10, 'EUR', null, null, 'HP-ZZZZZZZZ')$$, '22023');
select pg_temp.expect_state($$select public.fin_create_payment_claim(pg_temp.id('bank'), 0, 'EUR', null, null, null)$$, '22023');
select pg_temp.act('F');
select public.fin_set_payment_assistance(pg_temp.id('M'), false);
select pg_temp.act('M');
select pg_temp.expect_state(format($$select public.fin_create_payment_claim(pg_temp.id('bank'), 10, 'EUR', null, null, %L)$$, current_setting('test.m_plan_ref')), '42501');
select pg_temp.check(not (public.fin_my_payment_references()::text like '%"kind": "payment"%'), 'with "Pagar" off, its reference is no longer offered');
select pg_temp.check((select count(*) = 0 from public.payment_claims where user_id = pg_temp.id('O')), 'O never claimed anything');

-- ── GRANTS ───────────────────────────────────────────────────────────────
select pg_temp.act_none();
select pg_temp.check(to_regprocedure('public.fin_create_payment_claim(uuid, numeric, text, text, text)') is null
                     and (select count(*) = 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                           where n.nspname = 'public' and p.proname = 'fin_create_payment_claim'),
  'one fin_create_payment_claim: the five-argument one is gone, so no call is ambiguous');
select pg_temp.check(has_function_privilege('authenticated', 'public.fin_create_payment_claim(uuid, numeric, text, text, text, text)', 'execute')
                     and not has_function_privilege('anon', 'public.fin_create_payment_claim(uuid, numeric, text, text, text, text)', 'execute'),
  'members claim, visitors do not');
select pg_temp.check(has_function_privilege('authenticated', 'public.fin_my_payment_references()', 'execute')
                     and not has_function_privilege('anon', 'public.fin_my_payment_references()', 'execute'),
  'members read their references, visitors do not');
select pg_temp.check(not has_function_privilege('authenticated', 'public.fin_payment_reference_open(uuid, text)', 'execute')
                     and not has_function_privilege('anon', 'public.fin_payment_reference_open(uuid, text)', 'execute'),
  'nobody asks whether someone else''s reference is open');
select pg_temp.check(not has_function_privilege('anon', 'public.ai_request_subscription(uuid, integer, text)', 'execute')
                     and not has_function_privilege('anon', 'public.ai_request_credit_purchase(uuid, text)', 'execute')
                     and not has_function_privilege('anon', 'public.fin_set_payment_assistance(uuid, boolean)', 'execute'),
  'visitors reach none of the request functions');
select pg_temp.check((select count(*) = 4 from public.fin_rollback_20261106150300)
                     and not has_table_privilege('authenticated', 'public.fin_rollback_20261106150300', 'select')
                     and not has_table_privilege('service_role', 'public.fin_rollback_20261106150300', 'select'),
  'the four previous definitions are kept for rollback, and closed');
select pg_temp.check((select definition #>> '{}' like '%p_note text DEFAULT NULL::text)%' from public.fin_rollback_20261106150300
                       where signature = 'public.fin_create_payment_claim(uuid, numeric, text, text, text)'),
  'the rollback copy of the claim is the five-argument one');

do $$ begin raise notice 'ALL TRANSFER REFERENCE TESTS PASSED'; end $$;
rollback;
