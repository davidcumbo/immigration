-- The bank-transfer references of HIMMIH TRIP (20261106160300_payment_references.sql + 20261106170000_transfer_references_named.sql):
-- every plan (HP), credit pack (HK) and "Pagar" (HT) request carries a reference with the member's full name, claimed in the
-- platform-wide registry; "Já paguei" may name one of the member's own open references, never somebody else's.
-- Runs in BEGIN ... ROLLBACK on a DISPOSABLE database (supabase/tests/run_relocation_db_tests.sh), after the card suites:
-- the request functions are the ones production runs (HandyPay's), untouched — the reference comes from a trigger.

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
create function pg_temp.hp(p_user text) returns text language sql as $$
  select reference from public.ai_subscription_requests where user_id = pg_temp.id(p_user) and status = 'pending';
$$;
create function pg_temp.hk(p_user text) returns text language sql as $$
  select reference from public.ai_credit_purchase_requests where user_id = pg_temp.id(p_user) and status = 'pending';
$$;
create function pg_temp.ht(p_user text) returns text language sql as $$
  select reference from public.payment_assistance_sessions where user_id = pg_temp.id(p_user);
$$;
grant execute on all functions in schema pg_temp to authenticated, service_role;

-- M: "Maria José Santos". L: a name longer than a reference holds. Z: no name at all. O: another member. One plan, one pack,
-- one bank account.
do $$
declare
  n text;
  v uuid;
begin
  foreach n in array array['M', 'L', 'Z', 'O'] loop
    v := gen_random_uuid();
    perform set_config('test.' || n, v::text, false);
    insert into auth.users (id, email) values (v, lower(n) || '-' || left(v::text, 8) || '@references.invalid');
    insert into public.profiles (id, full_name) values (v, case n
      when 'M' then '  Maria José   Santos '
      when 'L' then 'João da Silva Conceição Pereira'
      when 'Z' then null
      else 'Ólafur Øster' end);
  end loop;
  perform set_config('test.PASS', (select id::text from public.ai_plans where code = 'passaporte'), false);
  perform set_config('test.VISA', (select id::text from public.ai_plans where code = 'visa'), false);
  insert into public.ai_credit_packages (name, credits_amount, price_cents, currency, sort_order) values ('Panfilos referência', 20, 300, 'eur', 1);
  perform set_config('test.PK', (select id::text from public.ai_credit_packages where name = 'Panfilos referência'), false);
  insert into public.bank_accounts (bank_name, account_number, account_holder, currency) values ('Banco', 'PT50 0000', 'HIMMIH, Inc.', 'EUR');
  perform set_config('test.BANK', (select id::text from public.bank_accounts limit 1), false);
end $$;

-- ───────────────────────────── 1. The name part ──────────────────────────────────────────────────
select pg_temp.check(public.transfer_reference_name('  Maria José   Santos ') = 'MARIA-JOSE-SANTOS', 'capitals, no accents, words joined by "-"');
select pg_temp.check(public.transfer_reference_name('João da Silva Conceição Pereira') = 'JOAO-DA-SILVA', 'whole words up to 20 letters');
select pg_temp.check(public.transfer_reference_name('Wolfeschlegelsteinhausenberger') = 'WOLFESCHLEGELSTEINHA', 'a first word longer than 20 letters is cut');
select pg_temp.check(public.transfer_reference_name('Ana-Lúcia O''Neill 3º') = 'ANA-LUCIA-O-NEILL', 'hyphens, apostrophes and digits separate words');
select pg_temp.check(public.transfer_reference_name('   ') is null and public.transfer_reference_name(null) is null
  and public.transfer_reference_name('123 !!') is null, 'no letter, no name');

-- ───────────────────────────── 2. Plans (HP): one reference per waiting request ──────────────────
select pg_temp.act('M'); set local role authenticated;
select public.ai_request_subscription(pg_temp.id('PASS'), 2);
reset role;
select pg_temp.check(pg_temp.hp('M') ~ '^HP-MARIA-JOSE-SANTOS-[0-9A-F]{6}$', 'the waiting plan carries HP-, the name and a code');
select pg_temp.check((select source = 'ai_subscription_requests' and user_id = pg_temp.id('M') and full_name = 'Maria José   Santos'
  from public.payment_references where reference = pg_temp.hp('M')), 'the registry holds who it was made for and the name as written');
select set_config('test.HP1', pg_temp.hp('M'), false);
select pg_temp.act('M'); set local role authenticated;
select public.ai_request_subscription(pg_temp.id('VISA'), 1);
reset role;
select pg_temp.check(pg_temp.hp('M') = current_setting('test.HP1')
  and (select plan_id = pg_temp.id('VISA') from public.ai_subscription_requests where user_id = pg_temp.id('M') and status = 'pending'),
  'changing the plan of the waiting request keeps its reference');
select pg_temp.check((select count(*) = 1 from public.payment_references where user_id = pg_temp.id('M') and source = 'ai_subscription_requests'),
  'and claims nothing it would throw away');
select pg_temp.act('M'); set local role authenticated;
select public.ai_cancel_my_request();
select public.ai_request_subscription(pg_temp.id('PASS'), 1);
reset role;
select pg_temp.check(pg_temp.hp('M') ~ '^HP-MARIA-JOSE-SANTOS-[0-9A-F]{6}$' and pg_temp.hp('M') <> current_setting('test.HP1'),
  'a new request after a cancelled one has a new reference');
select pg_temp.check((select reference = current_setting('test.HP1') from public.ai_subscription_requests
  where user_id = pg_temp.id('M') and status = 'cancelled'), 'the cancelled request keeps the reference it had');

select pg_temp.act('L'); set local role authenticated;
select public.ai_request_subscription(pg_temp.id('PASS'), 1);
reset role;
select pg_temp.check(pg_temp.hp('L') ~ '^HP-JOAO-DA-SILVA-[0-9A-F]{6}$', 'a long name fits: whole words only');
select pg_temp.act('Z'); set local role authenticated;
select public.ai_request_subscription(pg_temp.id('PASS'), 1);
reset role;
select pg_temp.check(pg_temp.hp('Z') ~ '^HP-[0-9A-F]{8}$', 'without a name the code is longer');

-- ───────────────────────────── 3. Credit packs (HK) ──────────────────────────────────────────────
select pg_temp.act('M'); set local role authenticated;
select public.ai_request_credit_purchase(pg_temp.id('PK'));
reset role;
select pg_temp.check(pg_temp.hk('M') ~ '^HK-MARIA-JOSE-SANTOS-[0-9A-F]{6}$', 'the waiting pack carries HK- and the name');
select set_config('test.HK1', pg_temp.hk('M'), false);
select pg_temp.act('M'); set local role authenticated;
select public.ai_request_credit_purchase(pg_temp.id('PK'), 'outra vez');
reset role;
select pg_temp.check(pg_temp.hk('M') = current_setting('test.HK1'), 'asking for a pack again keeps the reference');
select pg_temp.act('O'); set local role authenticated;
select public.ai_request_credit_purchase(pg_temp.id('PK'));
reset role;
select pg_temp.check(pg_temp.hk('O') ~ '^HK-OLAFUR-OSTER-[0-9A-F]{6}$', 'Nordic letters lose their marks too');

-- ───────────────────────────── 4. "Pagar" (HT) ───────────────────────────────────────────────────
insert into public.payment_assistance_sessions (user_id, active, activated_at) values (pg_temp.id('M'), true, now());
select pg_temp.check(pg_temp.ht('M') ~ '^HT-MARIA-JOSE-SANTOS-[0-9A-F]{6}$', 'switching "Pagar" on gives the payment an HT- reference');
select set_config('test.HT1', pg_temp.ht('M'), false);
update public.payment_assistance_sessions set updated_at = now() where user_id = pg_temp.id('M');
select pg_temp.check(pg_temp.ht('M') = current_setting('test.HT1'), 'touching the session keeps it');
update public.payment_assistance_sessions set active = false, deactivated_at = now() where user_id = pg_temp.id('M');
select pg_temp.check(pg_temp.ht('M') = current_setting('test.HT1'), 'switching off keeps the last reference on the row');
update public.payment_assistance_sessions set active = true, activated_at = now() where user_id = pg_temp.id('M');
select pg_temp.check(pg_temp.ht('M') ~ '^HT-MARIA-JOSE-SANTOS-[0-9A-F]{6}$' and pg_temp.ht('M') <> current_setting('test.HT1'),
  'switching on again asks for a new payment, with a new reference');
insert into public.payment_assistance_sessions (user_id, active) values (pg_temp.id('O'), false);
select pg_temp.check(pg_temp.ht('O') is null, 'a session created switched off has no reference');

-- ───────────────────────────── 5. What the member sees ───────────────────────────────────────────
select pg_temp.act('M'); set local role authenticated;
select set_config('test.MINE', public.fin_my_payment_references()::text, false);
reset role;
select pg_temp.check((select jsonb_array_length(current_setting('test.MINE')::jsonb) = 3), 'the member sees their plan, pack and "Pagar"');
select pg_temp.check((select x ->> 'kind' = 'plan' and x ->> 'reference' = pg_temp.hp('M') and (x ->> 'amount')::numeric = 14.99
  and x ->> 'currency' = 'EUR' and x ->> 'name' = 'Passaporte'
  from jsonb_array_elements(current_setting('test.MINE')::jsonb) with ordinality e(x, i) where i = 1), 'first the plan, with its amount');
select pg_temp.check((select x ->> 'kind' = 'credits' and x ->> 'reference' = pg_temp.hk('M') and (x ->> 'amount')::numeric = 3.00
  and x ->> 'currency' = 'EUR' and (x ->> 'credits')::int = 20
  from jsonb_array_elements(current_setting('test.MINE')::jsonb) with ordinality e(x, i) where i = 2), 'then the pack, in its currency');
select pg_temp.check((select x ->> 'kind' = 'payment' and x ->> 'reference' = pg_temp.ht('M')
  from jsonb_array_elements(current_setting('test.MINE')::jsonb) with ordinality e(x, i) where i = 3), 'then the payment "Pagar" asks for');
select pg_temp.act('O'); set local role authenticated;
select pg_temp.check((select bool_and(x ->> 'reference' = pg_temp.hk('O')) and count(*) = 1
  from jsonb_array_elements(public.fin_my_payment_references()) x), 'another member sees only their own, and not a switched-off "Pagar"');
reset role;
select pg_temp.act('N'); set local role authenticated;
select pg_temp.expect_error('select public.fin_my_payment_references()', 'Não autorizado');
reset role;

-- ───────────────────────────── 6. "Já paguei" names one of the member's own open references ──────
-- (Read as postgres first: under RLS the member sees only their own requests.)
select set_config('test.HKM', pg_temp.hk('M'), false), set_config('test.HKO', pg_temp.hk('O'), false);
select pg_temp.act('M'); set local role authenticated;
select set_config('test.CL1', public.fin_create_payment_claim(pg_temp.id('BANK'), 3, 'EUR', null, 'transferi', lower(current_setting('test.HKM')))::text, false);
select set_config('test.CL2', public.fin_create_payment_claim(pg_temp.id('BANK'), 14.99, 'EUR')::text, false);
select pg_temp.expect_error(format('select public.fin_create_payment_claim(%L, 3, %L, null, null, %L)', pg_temp.id('BANK'), 'EUR', current_setting('test.HKO')),
  'not one of your open payments');
select pg_temp.expect_error(format('select public.fin_create_payment_claim(%L, 3, %L, null, null, %L)', pg_temp.id('BANK'), 'EUR', current_setting('test.HT1')),
  'not one of your open payments');
select pg_temp.expect_error(format('select public.fin_create_payment_claim(%L, 3, %L, null, null, %L)', pg_temp.id('BANK'), 'EUR', 'HK-INVENTADA-000000'),
  'not one of your open payments');
reset role;
select pg_temp.check((current_setting('test.CL1')::jsonb ->> 'reference') = pg_temp.hk('M')
  and (select reference = pg_temp.hk('M') and amount_claimed = 3 and note = 'transferi' from public.payment_claims
        where id = (current_setting('test.CL1')::jsonb ->> 'claim_id')::uuid), 'the claim records the reference, in capitals');
select pg_temp.check((select reference is null from public.payment_claims where id = (current_setting('test.CL2')::jsonb ->> 'claim_id')::uuid),
  'a claim without a reference still works as before');
select pg_temp.act('O'); set local role authenticated;
select pg_temp.expect_error(format('select public.fin_create_payment_claim(%L, 3, %L, null, null, %L)', pg_temp.id('BANK'), 'EUR', current_setting('test.HKO')),
  'Payment assistance is not active');
reset role;

-- ───────────────────────────── 7. Nobody writes or reads a reference by hand ─────────────────────
select pg_temp.expect_error($$ update public.ai_credit_purchase_requests set reference = 'HK-X' $$, 'reference_format');
select pg_temp.expect_error(format($$ update public.ai_credit_purchase_requests set reference = %L where user_id = %L $$,
  pg_temp.hk('O'), pg_temp.id('M')), 'duplicate key');
select pg_temp.expect_error($$ insert into public.payment_claims (user_id, amount_claimed, currency, reference)
  values (current_setting('test.M')::uuid, 1, 'EUR', 'HB-MARIA-000000') $$, 'reference_format');
select pg_temp.expect_error($$ select public.transfer_reference_new('HK', 'ai_subscription_requests', current_setting('test.M')::uuid) $$, 'unknown prefix');
select pg_temp.act('M'); set local role authenticated;
select pg_temp.expect_error('select * from public.payment_references', 'permission denied');
select pg_temp.expect_error(format($$ select public.transfer_reference_new('HK', 'ai_credit_purchase_requests', %L) $$, pg_temp.id('M')), 'permission denied');
select pg_temp.expect_error($$ select public.transfer_reference_name('x') $$, 'permission denied');
select pg_temp.expect_error(format($$ select public.fin_payment_reference_open(%L, 'x') $$, pg_temp.id('M')), 'permission denied');
reset role;
select pg_temp.check(not has_function_privilege('anon', 'public.fin_my_payment_references()', 'execute')
  and not has_function_privilege('anon', 'public.fin_create_payment_claim(uuid, numeric, text, text, text, text)', 'execute')
  and to_regprocedure('public.fin_create_payment_claim(uuid, numeric, text, text, text)') is null
  and to_regprocedure('public.payment_reference_new(text, text)') is null, 'one claim signature, no anonymous access, no old generator');

select 'ALL TRANSFER REFERENCE TESTS PASSED';
rollback;
