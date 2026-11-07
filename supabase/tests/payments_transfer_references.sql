-- The bank-transfer references of HIMMIH TRIP (20261106160300_payment_references.sql + 20261106170000_transfer_references_named.sql
-- + 20261106170400_transfer_evidence.sql): every plan (HP), credit pack (HK) and "Pagar" (HT) request carries a reference with the
-- member's full name and the moment it was made (UTC, to the second) — with the place, when HIMMIH TRIP recorded it on the
-- member's device just before — claimed in the platform-wide registry; "Já paguei" may name one of the member's own open
-- references, never somebody else's. Then the evidence itself: who records it, who sees it, deletion and retention.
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

-- M: "Maria José Santos". L: a name longer than a reference holds. Z: no name at all. O: another member. E, F: members for
-- the evidence. S: an admin (staff of the HIMMIH TRIP queues). One plan, one pack, one bank account.
do $$
declare
  n text;
  v uuid;
begin
  foreach n in array array['M', 'L', 'Z', 'O', 'E', 'F', 'S', 'Q', 'R'] loop
    v := gen_random_uuid();
    perform set_config('test.' || n, v::text, false);
    insert into auth.users (id, email) values (v, lower(n) || '-' || left(v::text, 8) || '@references.invalid');
    insert into public.profiles (id, full_name, role) values (v, case n
      when 'M' then '  Maria José   Santos '
      when 'L' then 'João da Silva Conceição Pereira'
      when 'Z' then null
      when 'E' then 'Eva Lopes'
      when 'F' then 'Filipa Reis'
      when 'S' then 'Sara Staff'
      when 'Q' then 'Quim Apagado'
      when 'R' then 'Rita Saiu'
      else 'Ólafur Øster' end, case n when 'S' then 'admin' else 'user' end);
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
select pg_temp.check(public.transfer_reference_name('João da Silva Conceição Pereira') = 'JOAO-DA-SILVA-CONCEICAO-PEREIRA', 'the complete name, every word in order (20261106170400)');
select pg_temp.check(public.transfer_reference_name('Wolfeschlegelsteinhausenberger') = 'WOLFESCHLEGELSTEINHAUSENBERGER', 'a long word is kept whole');
select pg_temp.check(public.transfer_reference_name('Maria da Conceição de Jesus dos Santos Ferreira') = 'MARIA-DA-CONCEICAO-DE-JESUS-DOS-SANTOS-FERREIRA', 'eight words, all of them');
select pg_temp.check(char_length(public.transfer_reference_name(repeat('Abcdefghij ', 30))) <= 100
  and public.transfer_reference_name(repeat('Abcdefghij ', 30)) ~ '^(ABCDEFGHIJ-)*ABCDEFGHIJ$', 'only a name beyond 100 letters keeps its first whole words up to 100');
select pg_temp.check(public.transfer_reference_name('Ana-Lúcia O''Neill 3º') = 'ANA-LUCIA-O-NEILL', 'hyphens, apostrophes and digits separate words');
select pg_temp.check(public.transfer_reference_name('   ') is null and public.transfer_reference_name(null) is null
  and public.transfer_reference_name('123 !!') is null, 'no letter, no name');

-- ───────────────────────────── 2. Plans (HP): one reference per waiting request ──────────────────
select pg_temp.act('M'); set local role authenticated;
select public.ai_request_subscription(pg_temp.id('PASS'), 2);
reset role;
select pg_temp.check(pg_temp.hp('M') ~ '^HP-[0-9A-F]{6}-MARIA-JOSE-SANTOS-[0-9]{14}$', 'the waiting plan carries HP-, a code, the name and the moment');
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
select pg_temp.check(pg_temp.hp('M') ~ '^HP-[0-9A-F]{6}-MARIA-JOSE-SANTOS-[0-9]{14}$' and pg_temp.hp('M') <> current_setting('test.HP1'),
  'a new request after a cancelled one has a new reference');
select pg_temp.check((select reference = current_setting('test.HP1') from public.ai_subscription_requests
  where user_id = pg_temp.id('M') and status = 'cancelled'), 'the cancelled request keeps the reference it had');

select pg_temp.act('L'); set local role authenticated;
select public.ai_request_subscription(pg_temp.id('PASS'), 1);
reset role;
select pg_temp.check(pg_temp.hp('L') ~ '^HP-[0-9A-F]{6}-JOAO-DA-SILVA-CONCEICAO-PEREIRA-[0-9]{14}$', 'the complete name in the reference');
select pg_temp.check((select char_length(reference) <= 140 from public.payment_references where reference = pg_temp.hp('L')), 'within a bank''s 140 characters');
select pg_temp.act('Z'); set local role authenticated;
select public.ai_request_subscription(pg_temp.id('PASS'), 1);
reset role;
select pg_temp.check(pg_temp.hp('Z') ~ '^HP-[0-9A-F]{8}-[0-9]{14}$', 'without a name the code is longer');
-- The moment is the request's, in UTC, to the second (this whole file runs in one transaction: one now()).
select pg_temp.check(split_part(pg_temp.hp('Z'), '-', 3) = to_char(now() at time zone 'UTC', 'YYYYMMDDHH24MISS'), 'the moment, YYYYMMDDHHMMSS in UTC');

-- ───────────────────────────── 3. Credit packs (HK) ──────────────────────────────────────────────
select pg_temp.act('M'); set local role authenticated;
select public.ai_request_credit_purchase(pg_temp.id('PK'));
reset role;
select pg_temp.check(pg_temp.hk('M') ~ '^HK-[0-9A-F]{6}-MARIA-JOSE-SANTOS-[0-9]{14}$', 'the waiting pack carries HK-, the name and the moment');
select set_config('test.HK1', pg_temp.hk('M'), false);
select pg_temp.act('M'); set local role authenticated;
select public.ai_request_credit_purchase(pg_temp.id('PK'), 'outra vez');
reset role;
select pg_temp.check(pg_temp.hk('M') = current_setting('test.HK1'), 'asking for a pack again keeps the reference');
select pg_temp.act('O'); set local role authenticated;
select public.ai_request_credit_purchase(pg_temp.id('PK'));
reset role;
select pg_temp.check(pg_temp.hk('O') ~ '^HK-[0-9A-F]{6}-OLAFUR-OSTER-[0-9]{14}$', 'Nordic letters lose their marks too');

-- ───────────────────────────── 4. "Pagar" (HT) ───────────────────────────────────────────────────
-- Staff switch "Pagar" on while the member is not there: nothing is claimed yet (20261106170400). The member's screen claims
-- it when they open "Pagar", after HIMMIH TRIP recorded the evidence on their device (the Worker, as service_role).
insert into public.payment_assistance_sessions (user_id, active, activated_at) values (pg_temp.id('M'), true, now());
select pg_temp.check(pg_temp.ht('M') is null, 'switching "Pagar" on claims nothing: the member is not there');
set local role service_role;
select set_config('test.EVM', (public.transfer_evidence_record(pg_temp.id('M'), 'HT', 'private/transfer-evidence/' || pg_temp.id('M') || '/' || gen_random_uuid() || '.jpg',
  now(), 38.72226, -9.13934, 9.5, now(), 'PT', 'Mozilla/5.0') ->> 'id'), false);
reset role;
select pg_temp.act('M'); set local role authenticated;
select pg_temp.check((select count(*) = 0 from jsonb_array_elements(public.transfer_open_payment_references()) x where x ->> 'kind' = 'payment'),
  'reading the references alone claims nothing');
select pg_temp.check((select count(*) = 1 from jsonb_array_elements(public.transfer_open_payment_references(true)) x where x ->> 'kind' = 'payment'),
  'opening "Pagar" claims the payment''s reference and lists it');
reset role;
select pg_temp.check(pg_temp.ht('M') = 'HT-' || substr(pg_temp.ht('M'), 4, 6) || '-MARIA-JOSE-SANTOS-' || to_char(now() at time zone 'UTC', 'YYYYMMDDHH24MISS') || 'N387223W0091393',
  'the HT- reference carries the moment and the place (N 38.7223, W 9.1393), joined with no hyphen');
select set_config('test.HT1', pg_temp.ht('M'), false);
select pg_temp.act('M'); set local role authenticated;
select public.transfer_open_payment_references(true);
reset role;
select pg_temp.check(pg_temp.ht('M') = current_setting('test.HT1')
  and (select count(*) = 1 from public.payment_references where user_id = pg_temp.id('M') and source = 'payment_assistance_sessions'),
  'opening "Pagar" again keeps the reference and claims nothing more');
update public.payment_assistance_sessions set updated_at = now() where user_id = pg_temp.id('M');
select pg_temp.check(pg_temp.ht('M') = current_setting('test.HT1'), 'touching the session keeps it');
update public.payment_assistance_sessions set active = false, deactivated_at = now() where user_id = pg_temp.id('M');
select pg_temp.check(pg_temp.ht('M') = current_setting('test.HT1'), 'switching off keeps the last reference on the row');
update public.payment_assistance_sessions set active = true, activated_at = now() where user_id = pg_temp.id('M');
select pg_temp.check(pg_temp.ht('M') is null, 'switching on again asks for a new payment: its reference waits for the member');
select pg_temp.act('M'); set local role authenticated;
select public.transfer_open_payment_references(true);
reset role;
select pg_temp.check(pg_temp.ht('M') ~ '^HT-[0-9A-F]{6}-MARIA-JOSE-SANTOS-[0-9]{14}$' and pg_temp.ht('M') <> current_setting('test.HT1'),
  'a new reference, with the moment only: the evidence was used by the first one');
insert into public.payment_assistance_sessions (user_id, active) values (pg_temp.id('O'), false);
select pg_temp.act('O'); set local role authenticated;
select public.transfer_open_payment_references(true);
reset role;
select pg_temp.check(pg_temp.ht('O') is null, 'a session switched off has no reference, and opening "Pagar" claims none');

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
select pg_temp.expect_error($$ update public.payment_assistance_sessions set reference = 'HT-' || to_char(now(), 'YYYYMMDDHH24MISS') || 'N1-ABCDEF' $$, 'reference_format');
select pg_temp.check(not has_function_privilege('anon', 'public.transfer_open_payment_references(boolean)', 'execute'), 'opening "Pagar" is for members');

-- ───────────────────────────── 8. The evidence (20261106170400) ─────────────────────────────────
-- Only the Worker records it (service_role), for the member of the verified session: a member never can, and no row may
-- point at another member's object.
select pg_temp.act('E'); set local role authenticated;
select pg_temp.expect_error(format($$ select public.transfer_evidence_record(%L, 'HP', null, null, 1, 1, 1, now(), null, null) $$, pg_temp.id('E')), 'permission denied');
select pg_temp.expect_error('select * from public.transfer_evidence', 'permission denied');
select pg_temp.expect_error(format($$ select public.transfer_evidence_purge_due(10) $$), 'permission denied');
select pg_temp.expect_error(format($$ select public.transfer_evidence_forget_keys(array[%L]::uuid[]) $$, pg_temp.id('E')), 'permission denied');
reset role;
set local role service_role;
select pg_temp.expect_error(format($$ select public.transfer_evidence_record(%L, 'HP', null, null, 1, 1, 1, now(), null, null) $$, gen_random_uuid()), 'unknown member');
select pg_temp.expect_error(format($$ select public.transfer_evidence_record(%L, 'HX', null, null, 1, 1, 1, now(), null, null) $$, pg_temp.id('E')), 'unknown purpose');
select pg_temp.expect_error(format($$ select public.transfer_evidence_record(%L, 'HP', %L, now(), null, null, null, null, null, null) $$,
  pg_temp.id('E'), 'private/transfer-evidence/' || pg_temp.id('O') || '/' || gen_random_uuid() || '.jpg'), 'not the member''s own');
select pg_temp.expect_error(format($$ select public.transfer_evidence_record(%L, 'HP', %L, now(), null, null, null, null, null, null) $$,
  pg_temp.id('E'), 'private/avatars/' || pg_temp.id('E') || '/' || gen_random_uuid() || '.jpg'), 'not the member''s own');
select pg_temp.expect_error(format($$ select public.transfer_evidence_record(%L, 'HP', null, null, 91, 1, 1, now(), null, null) $$, pg_temp.id('E')), 'invalid location');
select pg_temp.expect_error(format($$ select public.transfer_evidence_record(%L, 'HP', null, null, 10, null, 1, now(), null, null) $$, pg_temp.id('E')), 'invalid location');
select pg_temp.expect_error(format($$ select public.transfer_evidence_record(%L, 'HP', null, null, 10, 181, 1, now(), null, null) $$, pg_temp.id('E')), 'invalid location');
select pg_temp.expect_error(format($$ select public.transfer_evidence_record(%L, 'HP', null, null, null, null, null, null, null, null) $$, pg_temp.id('E')), 'nothing to record');
select pg_temp.expect_error(format($$ select public.transfer_evidence_record(%L, 'HP', null, null, 1, 1, 1, now() + interval '1 hour', null, null) $$, pg_temp.id('E')), 'invalid time');
-- At most 20 an hour per member.
select count(public.transfer_evidence_record(pg_temp.id('F'), 'HK', null, null, 1, 1, 1, now(), null, null)) from generate_series(1, 20);
select pg_temp.expect_error(format($$ select public.transfer_evidence_record(%L, 'HK', null, null, 1, 1, 1, now(), null, null) $$, pg_temp.id('F')), 'too many records');
-- E: a pack recorded 16 minutes ago, then two plans (an older one, a fresh one with a selfie).
select set_config('test.EVOLD', (public.transfer_evidence_record(pg_temp.id('E'), 'HK', 'private/transfer-evidence/' || pg_temp.id('E') || '/' || gen_random_uuid() || '.webp',
  now(), 41.15794, -8.62911, 30, now(), 'pt', null) ->> 'id'), false);
select set_config('test.EVP1', (public.transfer_evidence_record(pg_temp.id('E'), 'HP', null, null, 1.5, 2.5, 3, now(), null, null) ->> 'id'), false);
select set_config('test.EVP2', (public.transfer_evidence_record(pg_temp.id('E'), 'HP', 'private/transfer-evidence/' || pg_temp.id('E') || '/' || gen_random_uuid() || '.jpg',
  now(), -23.55052, -46.63331, 15, now(), 'BR', repeat('u', 900)) ->> 'id'), false);
reset role;
update public.transfer_evidence set created_at = now() - interval '16 minutes' where id = pg_temp.id('EVOLD');
update public.transfer_evidence set created_at = now() - interval '1 minute' where id = pg_temp.id('EVP1');
select pg_temp.check((select char_length(user_agent) = 400 and network_country = 'BR' and latitude = -23.5505 and longitude = -46.6333
  from public.transfer_evidence where id = pg_temp.id('EVP2')), 'kept to 4 decimals; the user agent cut to 400');
select pg_temp.act('E'); set local role authenticated;
select public.ai_request_credit_purchase(pg_temp.id('PK'));
select public.ai_request_subscription(pg_temp.id('PASS'), 1);
reset role;
select pg_temp.check(pg_temp.hk('E') ~ '^HK-[0-9A-F]{6}-EVA-LOPES-[0-9]{14}$'
  and (select used_at is null from public.transfer_evidence where id = pg_temp.id('EVOLD')), 'evidence older than 15 minutes is not stamped');
select pg_temp.check(pg_temp.hp('E') = 'HP-' || substr(pg_temp.hp('E'), 4, 6) || '-EVA-LOPES-' || to_char(now() at time zone 'UTC', 'YYYYMMDDHH24MISS') || 'S235505W0466333',
  'the freshest evidence for the product is stamped: south and west (S 23.5505, W 46.6333)');
select pg_temp.check((select used_at is null from public.transfer_evidence where id = pg_temp.id('EVP1'))
  and (select reference = pg_temp.hp('E') and source = 'ai_subscription_requests' from public.transfer_evidence where id = pg_temp.id('EVP2')),
  'only that one is used, by that reference');
select pg_temp.expect_error(format($$ update public.transfer_evidence set used_at = now(), reference = %L, source = 'ai_subscription_requests' where id = %L $$,
  pg_temp.hp('E'), pg_temp.id('EVP1')), 'duplicate key');
select set_config('test.HPE', pg_temp.hp('E'), false);
select set_config('test.HTM', current_setting('test.HT1'), false);

-- Staff of the HIMMIH TRIP queues see it — when, where, how precise, whether there is a selfie — never the key; members never.
select pg_temp.act('M'); set local role authenticated;
select pg_temp.expect_error(format($$ select public.transfer_evidence_staff_list(array[%L]) $$, current_setting('test.HTM')), 'Não autorizado');
select pg_temp.expect_error(format($$ select public.transfer_evidence_photo_key(%L) $$, pg_temp.id('EVM')), 'Não autorizado');
select pg_temp.expect_error(format($$ select public.transfer_evidence_delete_photo(%L) $$, pg_temp.id('EVM')), 'Não autorizado');
reset role;
select pg_temp.act('S'); set local role authenticated;
select set_config('test.SL', public.transfer_evidence_staff_list(array[current_setting('test.HPE'), lower(current_setting('test.HTM')), pg_temp.hk('O'), 'HK-INVENTADA-000000'])::text, false);
select pg_temp.expect_error(format($$ select public.transfer_evidence_staff_list(array_fill('x'::text, array[201])) $$), 'up to 200');
reset role;
select pg_temp.check(jsonb_array_length(current_setting('test.SL')::jsonb) = 2, 'staff see the two references that have evidence');
select pg_temp.check((select (x ->> 'accuracy_m')::numeric = 9.5 and (x ->> 'has_photo')::boolean and x ->> 'purpose' = 'HT' and not (x ? 'photo_key')
  from jsonb_array_elements(current_setting('test.SL')::jsonb) x where x ->> 'reference' = current_setting('test.HTM')), '"Pagar": precision and the selfie''s presence, never its key');
-- The admin's user page: the member's evidence that stamped a reference, newest first; members never see anyone's.
select pg_temp.act('E'); set local role authenticated;
select pg_temp.expect_error(format($$ select public.transfer_evidence_for_member(%L) $$, pg_temp.id('E')), 'Não autorizado');
reset role;
select pg_temp.act('S'); set local role authenticated;
select pg_temp.check((select jsonb_array_length(x) = 1 and x -> 0 ->> 'reference' = current_setting('test.HPE')
  from (select public.transfer_evidence_for_member(pg_temp.id('E')) as x) q), 'the user page lists the member''s stamped evidence only');
reset role;
select pg_temp.act('S'); set local role authenticated;
select pg_temp.check(public.transfer_evidence_photo_key(pg_temp.id('EVP2')) ~ ('^private/transfer-evidence/' || pg_temp.id('E') || '/'), 'staff may open the selfie');
select pg_temp.expect_error(format($$ select public.transfer_evidence_photo_key(%L) $$, pg_temp.id('EVOLD')), 'Não autorizado');
select pg_temp.expect_error(format($$ select public.transfer_evidence_photo_key(%L) $$, pg_temp.id('EVP1')), 'Não autorizado');
select pg_temp.check(public.transfer_evidence_delete_photo(pg_temp.id('EVM')) like 'private/transfer-evidence/%', 'staff delete the "Pagar" selfie');
select pg_temp.expect_error(format($$ select public.transfer_evidence_delete_photo(%L) $$, pg_temp.id('EVM')), 'no selfie');
reset role;
select pg_temp.check((select photo_deleted_by = pg_temp.id('S') and photo_delete_reason = 'staff' and latitude = 38.7223
  from public.transfer_evidence where id = pg_temp.id('EVM')), 'the deletion records who; the location stays');
-- Staff-side audit only, one line per listing (not per reference), one per view and per deletion.
select pg_temp.check((select count(*) filter (where action = 'transfer_evidence.listed') = 2
    and count(*) filter (where action = 'transfer_evidence.photo_viewed') = 1
    and count(*) filter (where action = 'transfer_evidence.photo_deleted') = 1
    and bool_and(actor_id = pg_temp.id('S'))
  from public.financial_audit_logs where entity_type = 'transfer_evidence'), 'every listing (once), view and deletion is in the staff audit log');
select pg_temp.check((select (metadata ->> 'count')::int = 2 and jsonb_array_length(metadata -> 'evidence') = 2
  from public.financial_audit_logs where entity_type = 'transfer_evidence' and action = 'transfer_evidence.listed' order by id limit 1),
  'the listing names what it showed');

-- Retention: evidence no request used within 24 hours goes entirely; a selfie 90 days after its request was resolved,
-- and at most 180 days after it was taken.
set local role service_role;
select set_config('test.PURGE1', public.transfer_evidence_purge_due(100)::text, false);
reset role;
select pg_temp.check((select array_agg((x ->> 'id')::uuid) = array[pg_temp.id('EVM')] from jsonb_array_elements(current_setting('test.PURGE1')::jsonb) x),
  'today only the selfie staff deleted waits for R2 (the unused one is 16 minutes old, the others are open)');
update public.transfer_evidence set created_at = now() - interval '25 hours' where id = pg_temp.id('EVOLD');
update public.transfer_evidence set used_at = now() - interval '100 days' where id = pg_temp.id('EVP2');
-- One of F's location-only records, never used, a day old: there is nothing in R2, it goes at once.
select set_config('test.EVF', (select id::text from public.transfer_evidence where user_id = pg_temp.id('F') limit 1), false);
update public.transfer_evidence set created_at = now() - interval '25 hours' where id = pg_temp.id('EVF');
set local role service_role;
select pg_temp.check(public.transfer_evidence_forget_keys(array[pg_temp.id('EVM')]) = 1, 'the deleted object''s key is forgotten');
select set_config('test.PURGE2', public.transfer_evidence_purge_due(100)::text, false);
reset role;
select pg_temp.check((select array_agg((x ->> 'id')::uuid) = array[pg_temp.id('EVOLD')] from jsonb_array_elements(current_setting('test.PURGE2')::jsonb) x),
  'an unused selfie goes after 24 hours; the selfie of a waiting plan stays while it is younger than 180 days');
select pg_temp.check(not exists (select 1 from public.transfer_evidence where id = pg_temp.id('EVF')), 'an unused record without a selfie is deleted at once');
select pg_temp.check((select photo_delete_reason = 'retention' from public.transfer_evidence where id = pg_temp.id('EVOLD')), 'marked as retention');
set local role service_role;
select pg_temp.check(public.transfer_evidence_forget_keys(array[pg_temp.id('EVOLD')]) = 1, 'its key is forgotten');
reset role;
select pg_temp.check(not exists (select 1 from public.transfer_evidence where id = pg_temp.id('EVOLD')),
  'and evidence no request ever used is gone entirely, the row with the selfie');
select pg_temp.act('E'); set local role authenticated;
select public.ai_cancel_my_request();
reset role;
update public.ai_subscription_requests set handled_at = now() - interval '89 days' where reference = current_setting('test.HPE');
set local role service_role;
select pg_temp.check(jsonb_array_length(public.transfer_evidence_purge_due(100)) = 0, 'cancelled 89 days ago: the plan''s selfie stays');
reset role;
update public.ai_subscription_requests set handled_at = now() - interval '91 days' where reference = current_setting('test.HPE');
set local role service_role;
select pg_temp.check((select count(*) = 1 from jsonb_array_elements(public.transfer_evidence_purge_due(100)) x where (x ->> 'id')::uuid = pg_temp.id('EVP2')),
  'cancelled 91 days ago: the plan''s selfie goes');
select public.transfer_evidence_forget_keys(array[pg_temp.id('EVP2')]);
reset role;
-- A request that never resolves does not keep its selfie for ever: 180 days after it was taken, it goes.
insert into public.transfer_evidence (user_id, purpose, photo_key, photo_taken_at, created_at, used_at, reference, source)
values (pg_temp.id('O'), 'HK', 'private/transfer-evidence/' || pg_temp.id('O') || '/' || gen_random_uuid() || '.jpg',
        now() - interval '181 days', now() - interval '181 days', now() - interval '181 days', pg_temp.hk('O'), 'ai_credit_purchase_requests'),
       (pg_temp.id('M'), 'HK', 'private/transfer-evidence/' || pg_temp.id('M') || '/' || gen_random_uuid() || '.jpg',
        now() - interval '179 days', now() - interval '179 days', now() - interval '179 days', pg_temp.hk('M'), 'ai_credit_purchase_requests');
-- Old rows that are not due (taken 100 days ago, used 10 days ago, their request gone) must never fill the batch.
insert into public.transfer_evidence (user_id, purpose, photo_key, photo_taken_at, created_at, used_at, reference, source)
select pg_temp.id('Z'), 'HP', 'private/transfer-evidence/' || pg_temp.id('Z') || '/' || gen_random_uuid() || '.jpg',
       now() - interval '100 days', now() - interval '400 days', now() - interval '10 days', 'HP-OLD' || n || 'X-20260101000000', 'ai_subscription_requests'
  from generate_series(1, 5) n;
set local role service_role;
select set_config('test.PURGE3', public.transfer_evidence_purge_due(1)::text, false);
reset role;
select pg_temp.check((select x ->> 'id' = (select id::text from public.transfer_evidence where reference = pg_temp.hk('O'))
  from jsonb_array_elements(current_setting('test.PURGE3')::jsonb) x),
  'a batch of one takes the selfie that is due (180 days, its pack still waiting), past five older rows that are not');
set local role service_role;
select pg_temp.check(jsonb_array_length(public.transfer_evidence_purge_due(100)) = 1, 'the 179-day selfie and the rows not yet due stay (only the one handed out waits for R2)');
reset role;
-- "Pagar": a payment asked again later ended when the new one began; the open one stays.
update public.transfer_evidence set photo_key = 'private/transfer-evidence/' || pg_temp.id('M') || '/' || gen_random_uuid() || '.jpg',
       photo_deleted_at = null, photo_deleted_by = null, photo_delete_reason = null, used_at = now() - interval '100 days'
 where id = pg_temp.id('EVM');
update public.payment_assistance_sessions set activated_at = now() - interval '91 days' where user_id = pg_temp.id('M');
set local role service_role;
select pg_temp.check((select count(*) = 1 from jsonb_array_elements(public.transfer_evidence_purge_due(100)) x where (x ->> 'id')::uuid = pg_temp.id('EVM')),
  'a replaced "Pagar" payment ended when the next one began: 91 days on, its selfie goes');
reset role;
-- The member's evidence goes with their account (the profile, which both deletions remove).
delete from public.profiles where id = pg_temp.id('F');
select pg_temp.check(not exists (select 1 from public.transfer_evidence where user_id = pg_temp.id('F')), 'deleting the account deletes the member''s evidence');
-- The code is unique per prefix among the new-form references (a bank line cut at 18–35 characters still names one
-- request); the forms issued before are not constrained by it.
insert into public.payment_references (reference, source) values ('HK-ZZZZ01-ANA-20260101000000', 'ai_credit_purchase_requests');
select pg_temp.expect_error($$ insert into public.payment_references (reference, source) values ('HK-ZZZZ01-RUI-SILVA-20260102000000S088383E0132344', 'ai_credit_purchase_requests') $$, 'duplicate key');
insert into public.payment_references (reference, source) values ('HP-ZZZZ01-ANA-20260101000000', 'ai_subscription_requests');
insert into public.payment_references (reference, source) values ('HK-SANTOS-AAAAAA', 'ai_credit_purchase_requests'), ('HK-SANTOS-BBBBBB', 'ai_credit_purchase_requests');
select pg_temp.check((select count(*) = 4 from public.payment_references where reference like '%ZZZZ01%' or reference like 'HK-SANTOS-%'),
  'another prefix may use the code; the old PREFIX-NAME-CODE form is not constrained by it');
-- (The generator's own collision retry is the one 20261106170000 already had; with 6 hex digits a forced collision cannot be
-- staged deterministically — the index above is what makes a repeated draw a retry instead of a duplicate.)

-- The selfie of evidence that is deleted — the member's account goes, by the admin (delete from profiles, what
-- worker_manage_user does) or by the member (account_delete_self) — is queued for R2 and handed to the retention job first.
set local role service_role;
select set_config('test.EVQ', (public.transfer_evidence_record(pg_temp.id('Q'), 'HK', 'private/transfer-evidence/' || pg_temp.id('Q') || '/' || gen_random_uuid() || '.jpg',
  now(), 1, 1, 1, now(), null, null) ->> 'id'), false);
select set_config('test.EVR', (public.transfer_evidence_record(pg_temp.id('R'), 'HP', 'private/transfer-evidence/' || pg_temp.id('R') || '/' || gen_random_uuid() || '.webp',
  now(), null, null, null, null, null, null) ->> 'id'), false);
reset role;
select set_config('test.KQ', (select photo_key from public.transfer_evidence where id = pg_temp.id('EVQ')), false),
       set_config('test.KR', (select photo_key from public.transfer_evidence where id = pg_temp.id('EVR')), false);
select pg_temp.act('Q'); set local role authenticated;
select pg_temp.expect_error('select * from public.transfer_evidence_purge_queue', 'permission denied');
reset role;
delete from public.profiles where id = pg_temp.id('Q');
select pg_temp.check(not exists (select 1 from public.transfer_evidence where id = pg_temp.id('EVQ'))
  and (select count(*) = 1 from public.transfer_evidence_purge_queue where photo_key = current_setting('test.KQ')),
  'the admin''s deletion takes the rows and queues the selfie''s key');
select pg_temp.act('R'); set local role authenticated;
select public.account_delete_self();
reset role;
select pg_temp.check(not exists (select 1 from public.transfer_evidence where user_id = pg_temp.id('R'))
  and (select count(*) = 1 from public.transfer_evidence_purge_queue where photo_key = current_setting('test.KR')),
  'the member''s own deletion takes the rows and queues the selfie''s key');
set local role service_role;
select set_config('test.PURGE4', public.transfer_evidence_purge_due(1)::text, false);
reset role;
select pg_temp.check((select x ->> 'key' = current_setting('test.KQ') and (x ->> 'id')::uuid = (select id from public.transfer_evidence_purge_queue where photo_key = current_setting('test.KQ'))
  from jsonb_array_elements(current_setting('test.PURGE4')::jsonb) x), 'the queue goes first, oldest first, under the batch limit');
set local role service_role;
select pg_temp.check(public.transfer_evidence_forget_keys(array[(current_setting('test.PURGE4')::jsonb -> 0 ->> 'id')::uuid]) = 1, 'once the object is gone the queue row goes');
select pg_temp.check((select array_agg(x ->> 'key') = array[current_setting('test.KR')] from jsonb_array_elements(public.transfer_evidence_purge_due(1)) x), 'then the next queued key');
reset role;
select pg_temp.check((select count(*) = 1 from public.transfer_evidence_purge_queue), 'one queued key left, the one not yet handed back');
select pg_temp.check(not has_function_privilege('authenticated', 'public.transfer_evidence_staff_may(text)', 'execute')
  and not has_function_privilege('authenticated', 'public.transfer_evidence_staff_may_manage(text)', 'execute')
  and not has_function_privilege('authenticated', 'public.transfer_evidence_audit(text, uuid, jsonb)', 'execute')
  and not has_function_privilege('anon', 'public.transfer_evidence_photo_key(uuid)', 'execute')
  and not has_function_privilege('anon', 'public.transfer_evidence_delete_photo(uuid)', 'execute')
  and not has_table_privilege('service_role', 'public.transfer_evidence', 'select')
  and not has_table_privilege('service_role', 'public.transfer_evidence_purge_queue', 'select'), 'the helpers are internal; the tables are reached only through the functions');

select 'ALL TRANSFER REFERENCE TESTS PASSED';
rollback;
