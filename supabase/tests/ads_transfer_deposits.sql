-- HIMMIH Ads — adding funds by bank transfer: the rules of 20261106150100_himmih_ads_transfer_deposits.sql
-- as executable checks, on the registry of 20261106150000_payment_references.sql.
--
--   psql "$ADS_TEST_DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/ads_transfer_deposits.sql
--
-- Runs inside BEGIN ... ROLLBACK on a DISPOSABLE database (run_ads_db_tests.sh), impersonating each
-- user the way PostgREST does (request.jwt.claims + role authenticated).
--
--   SWITCH    with billing.transfer_deposits off nobody can ask; the Billing page says so
--   REQUEST   an owner asks: an HA- reference from the registry, the account's currency, the card's bounds;
--             one waiting at a time, ten a day; other roles and other people cannot
--   CANCEL    only a waiting transfer, only by the account; allowed with the switch off
--   QUEUE     Ads staff read the queue and find a transfer by part of its reference or the account name
--   CONFIRM   only an Ads administrator; the balance rises once, through the ledger, audited as staff
--   REJECT    with a reason; the balance does not move
--   GRANTS    clients reach the functions, never the table or the registry; the rollback copy is closed

\set QUIET on
\pset tuples_only on
\pset format unaligned
begin;

create function pg_temp.act(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(current_setting('test.' || p_user, true), ''), true);
  perform set_config('request.jwt.claims',
    jsonb_build_object('sub', current_setting('test.' || p_user, true), 'role', 'authenticated', 'aal', 'aal1')::text, true);
end $$;
create function pg_temp.id(p_name text) returns uuid language sql as $$ select current_setting('test.' || p_name)::uuid $$;
create function pg_temp.expect_error(p_sql text, p_pattern text) returns void language plpgsql as $$
begin
  execute p_sql;
  raise exception 'EXPECTED_ERROR_MISSING /%/ for: %', p_pattern, p_sql;
exception when others then
  if sqlerrm like 'EXPECTED_ERROR_MISSING%' then raise; end if;
  if sqlerrm !~* p_pattern then
    raise exception 'WRONG ERROR for: %  got "%" wanted /%/', p_sql, sqlerrm, p_pattern;
  end if;
end $$;
create function pg_temp.check(p_ok boolean, p_label text) returns void language plpgsql as $$
begin
  if p_ok is not true then raise exception 'ASSERTION FAILED: %', p_label; end if;
end $$;
create function pg_temp.balance(p_account text) returns bigint language sql as $$
  select coalesce((select available_cents from public.ad_ledger_accounts where ad_account_id = pg_temp.id(p_account)), 0)
$$;
grant execute on all functions in schema pg_temp to authenticated;

-- A owns an account; N is its analyst; M its billing manager; B has an account of his own;
-- S reviews ads (staff); X administers Ads.
do $$
declare
  n text;
  v uuid;
begin
  foreach n in array array['A', 'N', 'M', 'B', 'S', 'X'] loop
    v := gen_random_uuid();
    perform set_config('test.' || n, v::text, false);
    insert into auth.users (id, email) values (v, lower(n) || '-' || left(v::text, 8) || '@ads-transfer-test.invalid');
    insert into public.profiles (id, full_name) values (v, 'Pessoa ' || n) on conflict (id) do nothing;
  end loop;
  insert into public.business_profiles (id, owner_id, name, status) values
    (gen_random_uuid(), pg_temp.id('A'), 'Página A', 'active'),
    (gen_random_uuid(), pg_temp.id('B'), 'Página B', 'active');
  perform set_config('test.PA', (select id::text from public.business_profiles where owner_id = pg_temp.id('A')), false);
  perform set_config('test.PB', (select id::text from public.business_profiles where owner_id = pg_temp.id('B')), false);
  insert into public.user_roles (user_id, ads_role) values (pg_temp.id('S'), 'reviewer'), (pg_temp.id('X'), 'admin')
  on conflict (user_id) do update set ads_role = excluded.ads_role;
  update public.ads_settings set value = 'true' where key = 'ads.enabled';
end $$;

select pg_temp.act('A'); set local role authenticated;
select set_config('test.AA', (public.ads_create_account('Viagens Atlântico', 'TRAVEL_AGENCY', pg_temp.id('PA')) ->> 'id'), false);
reset role;
select pg_temp.act('B'); set local role authenticated;
select set_config('test.AB', (public.ads_create_account('Escola Boa', 'SCHOOL', pg_temp.id('PB')) ->> 'id'), false);
reset role;
insert into public.ad_account_members (ad_account_id, user_id, role) values
  (pg_temp.id('AA'), pg_temp.id('N'), 'ANALYST'), (pg_temp.id('AA'), pg_temp.id('M'), 'BILLING_MANAGER');

-- ── SWITCH ───────────────────────────────────────────────────────────────
select pg_temp.check((select value = 'false'::jsonb and is_public from public.ads_settings where key = 'billing.transfer_deposits'),
  'the switch exists, public, and starts off');
select pg_temp.act('A'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.ads_request_transfer_deposit(%L, 5000)$q$, pg_temp.id('AA')), 'bank transfer deposits are not available');
select pg_temp.check((select (o->'transfer'->>'enabled')::boolean = false and o->'transfer'->'pending' = 'null'::jsonb
                             and o->'transfer'->'recent' = '[]'::jsonb and o ? 'ledger' and o ? 'entries' and o ? 'payments' and o ? 'limits'
                        from (select public.ads_billing_overview(pg_temp.id('AA')) as o) x),
  'the Billing page reads the transfer as off, and everything it read before');
reset role;
update public.ads_settings set value = 'true' where key = 'billing.transfer_deposits';

-- ── REQUEST ──────────────────────────────────────────────────────────────
select pg_temp.act('A'); set local role authenticated;
do $$
declare d jsonb := public.ads_request_transfer_deposit(pg_temp.id('AA'), 5000); begin
  perform pg_temp.check(d->>'reference' ~ '^HA-[0-9A-F]{8}$' and d->>'status' = 'PENDING' and (d->>'amount_cents')::bigint = 5000
                        and d->>'currency' = (select currency from public.ad_accounts where id = pg_temp.id('AA')),
    'an owner asks: an HA- reference, waiting, the amount asked, in the account''s currency');
  perform set_config('test.T1', d->>'id', false);
  perform set_config('test.T1_ref', d->>'reference', false);
end $$;
select pg_temp.expect_error(format($q$select public.ads_request_transfer_deposit(%L, 7000)$q$, pg_temp.id('AA')), 'already waiting');
select pg_temp.expect_error(format($q$select public.ads_request_transfer_deposit(%L, 100)$q$, pg_temp.id('AA')), 'deposits must be between');
select pg_temp.expect_error(format($q$select public.ads_request_transfer_deposit(%L, 100000000)$q$, pg_temp.id('AA')), 'deposits must be between');
select pg_temp.expect_error(format($q$select public.ads_request_transfer_deposit(%L, null)$q$, pg_temp.id('AA')), 'deposits must be between');
select pg_temp.check((select o->'transfer'->'pending'->>'reference' = current_setting('test.T1_ref')
                             and jsonb_array_length(o->'transfer'->'recent') = 1 and (o->'transfer'->>'enabled')::boolean
                        from (select public.ads_billing_overview(pg_temp.id('AA')) as o) x),
  'the Billing page shows the waiting transfer and its reference');
select pg_temp.expect_error('select count(*) from public.ad_transfer_deposits', 'permission denied');
select pg_temp.expect_error('select count(*) from public.payment_references', 'permission denied');
select pg_temp.expect_error($q$select public.payment_reference_new('HA', 'ad_transfer_deposits')$q$, 'permission denied');
select pg_temp.expect_error(format($q$select public.ads_admin_review_transfer_deposit(%L, true, null)$q$, pg_temp.id('T1')), 'staff permission required');
reset role;
select pg_temp.check((select source = 'ad_transfer_deposits' from public.payment_references where reference = current_setting('test.T1_ref')),
  'the reference was claimed in the platform-wide registry');
select pg_temp.check((select count(*) = 1 from public.ad_audit_logs where action = 'payment.transfer_requested'
                       and target_id = pg_temp.id('T1') and metadata->>'reference' = current_setting('test.T1_ref')
                       and actor_kind = 'advertiser'), 'the request is in the account''s audit log, with its reference');

select pg_temp.act('N'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.ads_request_transfer_deposit(%L, 5000)$q$, pg_temp.id('AA')), 'does not allow');
select pg_temp.expect_error(format($q$select public.ads_cancel_transfer_deposit(%L, %L)$q$, pg_temp.id('AA'), pg_temp.id('T1')), 'does not allow');
select pg_temp.expect_error(format($q$select public.ads_billing_overview(%L)$q$, pg_temp.id('AA')), 'does not allow');
reset role;
select pg_temp.act('B'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.ads_request_transfer_deposit(%L, 5000)$q$, pg_temp.id('AA')), 'not found');
select pg_temp.expect_error(format($q$select public.ads_cancel_transfer_deposit(%L, %L)$q$, pg_temp.id('AA'), pg_temp.id('T1')), 'not found');
-- B's own account cannot reach A's transfer either.
select pg_temp.expect_error(format($q$select public.ads_cancel_transfer_deposit(%L, %L)$q$, pg_temp.id('AB'), pg_temp.id('T1')), 'no longer waiting');
reset role;

-- ── CANCEL ───────────────────────────────────────────────────────────────
select pg_temp.act('M'); set local role authenticated;
select pg_temp.check((public.ads_cancel_transfer_deposit(pg_temp.id('AA'), pg_temp.id('T1'))->>'status') = 'CANCELLED',
  'the billing manager may withdraw the waiting transfer');
select pg_temp.expect_error(format($q$select public.ads_cancel_transfer_deposit(%L, %L)$q$, pg_temp.id('AA'), pg_temp.id('T1')), 'no longer waiting');
do $$
declare d jsonb := public.ads_request_transfer_deposit(pg_temp.id('AA'), 25000); begin
  perform pg_temp.check(d->>'reference' <> current_setting('test.T1_ref'), 'the next request draws a new reference');
  perform set_config('test.T2', d->>'id', false);
  perform set_config('test.T2_ref', d->>'reference', false);
end $$;
reset role;

-- ── QUEUE ────────────────────────────────────────────────────────────────
select pg_temp.act('A'); set local role authenticated;
select pg_temp.expect_error('select public.ads_admin_transfer_deposits()', 'staff permission required');
reset role;
select pg_temp.act('S'); set local role authenticated;
do $$
declare q jsonb := public.ads_admin_transfer_deposits(); item jsonb; begin
  perform pg_temp.check((q->>'enabled')::boolean and (q->>'pending_count')::int = 1 and jsonb_array_length(q->'items') = 1,
    'staff read the waiting transfers');
  item := q->'items'->0;
  perform pg_temp.check(item->>'reference' = current_setting('test.T2_ref') and (item->>'amount_cents')::bigint = 25000
                        and item->'account'->>'name' = 'Viagens Atlântico' and item->>'requested_by_name' = 'Pessoa M',
    'with the reference, the amount, the account and who asked');
  perform pg_temp.check(jsonb_array_length(public.ads_admin_transfer_deposits('PENDING', right(current_setting('test.T2_ref'), 4))->'items') = 1,
    'found by the end of its reference');
  perform pg_temp.check(jsonb_array_length(public.ads_admin_transfer_deposits('PENDING', lower(current_setting('test.T2_ref')))->'items') = 1,
    'found by its reference in any case');
  perform pg_temp.check(jsonb_array_length(public.ads_admin_transfer_deposits('PENDING', 'atlântico')->'items') = 1,
    'found by the account name');
  perform pg_temp.check(jsonb_array_length(public.ads_admin_transfer_deposits('PENDING', 'Escola')->'items') = 0,
    'and not by another account''s name');
  perform pg_temp.check(jsonb_array_length(public.ads_admin_transfer_deposits(null)->'items') = 2
                        and jsonb_array_length(public.ads_admin_transfer_deposits('CANCELLED')->'items') = 1,
    'every status, or one');
end $$;
select pg_temp.expect_error($q$select public.ads_admin_transfer_deposits('DONE')$q$, 'invalid operation');
-- A reviewer reads the queue but does not move money.
select pg_temp.expect_error(format($q$select public.ads_admin_review_transfer_deposit(%L, true, null)$q$, pg_temp.id('T2')), 'staff permission required');
reset role;

-- ── CONFIRM ──────────────────────────────────────────────────────────────
select set_config('test.before', pg_temp.balance('AA')::text, false);
select pg_temp.act('X'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.ads_admin_review_transfer_deposit(%L, null, null)$q$, pg_temp.id('T2')), 'invalid operation');
select pg_temp.expect_error(format($q$select public.ads_admin_review_transfer_deposit(%L, true, null)$q$, gen_random_uuid()), 'not found');
select pg_temp.check((public.ads_admin_review_transfer_deposit(pg_temp.id('T2'), true, 'Chegou a 6/11')->>'status') = 'CONFIRMED',
  'an Ads administrator confirms the transfer');
select pg_temp.expect_error(format($q$select public.ads_admin_review_transfer_deposit(%L, true, null)$q$, pg_temp.id('T2')), 'no longer waiting');
select pg_temp.expect_error(format($q$select public.ads_admin_review_transfer_deposit(%L, false, 'tarde demais')$q$, pg_temp.id('T2')), 'no longer waiting');
reset role;
select pg_temp.check(pg_temp.balance('AA') = current_setting('test.before')::bigint + 25000, 'the balance rose by the amount asked, once');
select pg_temp.check((select count(*) = 1 from public.ad_ledger_entries e
                       where e.ad_account_id = pg_temp.id('AA') and e.entry_type = 'DEPOSIT' and e.amount_cents = 25000
                         and e.idempotency_key = 'transfer:' || current_setting('test.T2') and e.event_id = current_setting('test.T2_ref')
                         and e.reason = current_setting('test.T2_ref') and e.actor_id = pg_temp.id('X')),
  'through one DEPOSIT entry keyed on the transfer, carrying its reference');
select pg_temp.check((select status = 'CONFIRMED' and reviewed_by = pg_temp.id('X') and review_note = 'Chegou a 6/11'
                             and ledger_transaction_id = (select transaction_id from public.ad_ledger_entries
                                                           where idempotency_key = 'transfer:' || current_setting('test.T2'))
                        from public.ad_transfer_deposits where id = pg_temp.id('T2')),
  'the transfer records who confirmed it and the ledger entry');
select pg_temp.check((select count(*) = 1 from public.ad_audit_logs where action = 'payment.transfer_confirmed'
                       and target_id = pg_temp.id('T2') and actor_kind = 'staff'), 'the confirmation is audited as staff');
select pg_temp.check(not exists (select 1 from public.ads_ledger_reconcile()), 'the ledger still reconciles');

-- ── REJECT ───────────────────────────────────────────────────────────────
select pg_temp.act('A'); set local role authenticated;
select set_config('test.T3', (public.ads_request_transfer_deposit(pg_temp.id('AA'), 9000)->>'id'), false);
reset role;
-- Every request above ran in this one transaction, at one now(): spread them out as separate requests are.
update public.ad_transfer_deposits set created_at = created_at - interval '2 hours' where id = pg_temp.id('T1');
update public.ad_transfer_deposits set created_at = created_at - interval '1 hour' where id = pg_temp.id('T2');
select pg_temp.act('A'); set local role authenticated;
select pg_temp.check((select o->'transfer'->'recent'->0->>'status' = 'PENDING' and o->'transfer'->'recent'->1->>'status' = 'CONFIRMED'
                             and o->'transfer'->'recent'->2->>'status' = 'CANCELLED'
                        from (select public.ads_billing_overview(pg_temp.id('AA')) as o) x),
  'the account sees its transfers, newest first, with their state');
reset role;
select set_config('test.before', pg_temp.balance('AA')::text, false);
select pg_temp.act('X'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.ads_admin_review_transfer_deposit(%L, false, null)$q$, pg_temp.id('T3')), 'a reason is required');
select pg_temp.expect_error(format($q$select public.ads_admin_review_transfer_deposit(%L, false, 'não')$q$, pg_temp.id('T3')), 'a reason is required');
select pg_temp.check((public.ads_admin_review_transfer_deposit(pg_temp.id('T3'), false, 'Não recebemos esta transferência')->>'status') = 'REJECTED',
  'an Ads administrator rejects with a reason');
reset role;
select pg_temp.check(pg_temp.balance('AA') = current_setting('test.before')::bigint, 'a rejected transfer moves no money');
select pg_temp.act('A'); set local role authenticated;
select pg_temp.check((select o->'transfer'->'recent'->0->>'review_note' = 'Não recebemos esta transferência'
                        from (select public.ads_billing_overview(pg_temp.id('AA')) as o) x), 'the account reads the reason');
reset role;

-- ── Ten requests a day, a closed account, the switch turned off again ───
select pg_temp.act('A'); set local role authenticated;
do $$
declare d jsonb; i integer; begin
  -- Three so far today; seven more, each withdrawn.
  for i in 1..7 loop
    d := public.ads_request_transfer_deposit(pg_temp.id('AA'), 2000);
    perform public.ads_cancel_transfer_deposit(pg_temp.id('AA'), (d->>'id')::uuid);
  end loop;
end $$;
select pg_temp.expect_error(format($q$select public.ads_request_transfer_deposit(%L, 2000)$q$, pg_temp.id('AA')), 'too many transfer requests today');
reset role;
select pg_temp.act('B'); set local role authenticated;
select set_config('test.T4', (public.ads_request_transfer_deposit(pg_temp.id('AB'), 3000)->>'id'), false);
reset role;
update public.ads_settings set value = 'false' where key = 'billing.transfer_deposits';
select pg_temp.act('B'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.ads_request_transfer_deposit(%L, 3000)$q$, pg_temp.id('AB')), 'not available');
select pg_temp.check((public.ads_cancel_transfer_deposit(pg_temp.id('AB'), pg_temp.id('T4'))->>'status') = 'CANCELLED',
  'with the switch off, a waiting transfer can still be withdrawn');
reset role;
update public.ads_settings set value = 'true' where key = 'billing.transfer_deposits';
update public.ad_accounts set verification_level = 'SUSPENDED' where id = pg_temp.id('AB');
select pg_temp.act('B'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.ads_request_transfer_deposit(%L, 3000)$q$, pg_temp.id('AB')), 'suspended');
reset role;

-- ── GRANTS ───────────────────────────────────────────────────────────────
select pg_temp.check(not has_function_privilege('anon', 'public.ads_request_transfer_deposit(uuid, bigint)', 'execute')
                     and not has_function_privilege('anon', 'public.ads_cancel_transfer_deposit(uuid, uuid)', 'execute')
                     and not has_function_privilege('anon', 'public.ads_admin_transfer_deposits(text, text)', 'execute')
                     and not has_function_privilege('anon', 'public.ads_admin_review_transfer_deposit(uuid, boolean, text)', 'execute'),
  'visitors reach none of the transfer functions');
select pg_temp.check(not has_function_privilege('authenticated', 'public.ads_transfer_deposit_json(public.ad_transfer_deposits)', 'execute'),
  'the row formatter is internal');
select pg_temp.check(not has_table_privilege('authenticated', 'public.ad_transfer_deposits', 'select')
                     and not has_table_privilege('anon', 'public.ad_transfer_deposits', 'select'), 'no client reads the table');
select pg_temp.check((select count(*) = 1 from public.ads_rollback_20261106150100 where signature = 'public.ads_billing_overview(uuid)')
                     and not has_table_privilege('authenticated', 'public.ads_rollback_20261106150100', 'select')
                     and not has_table_privilege('service_role', 'public.ads_rollback_20261106150100', 'select'),
  'the previous Billing read is kept for rollback, and closed');

do $$ begin raise notice 'ALL ADS TRANSFER DEPOSIT TESTS PASSED'; end $$;
rollback;
