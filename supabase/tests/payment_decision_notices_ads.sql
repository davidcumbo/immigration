-- The advertiser is told when staff confirm or reject a HIMMIH Ads bank-transfer deposit —
-- 20261107100000_payment_decision_notices.sql on public.ad_manual_deposits. Ads has no inbox of its
-- own (its bell is derived from the account's state), so the notice goes to the requester's HIMMIH TRIP
-- notifications, linked to /ads-sso. Runs in BEGIN ... ROLLBACK on a DISPOSABLE database
-- (supabase/tests/run_ads_db_tests.sh), after the migration was applied twice and the authorization
-- suite ran with it in place.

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
create function pg_temp.notice(p_type text) returns public.notifications language sql as $$
  select n from public.notifications n where n.user_id = pg_temp.id('A') and n.type = p_type order by n.created_at desc limit 1;
$$;
grant execute on all functions in schema pg_temp to authenticated;

select pg_temp.check(exists (select 1 from pg_trigger t where t.tgname = 'payment_decision_notice' and not t.tgisinternal
                              and t.tgrelid = 'public.ad_manual_deposits'::regclass
                              and t.tgattr::text = (select attnum::text from pg_attribute where attrelid = t.tgrelid and attname = 'status')),
  'the trigger is on ad_manual_deposits, on the status column only');
select pg_temp.check(not has_function_privilege(r, 'public.notify_payment_decision_ad_deposit()', 'execute'), 'trigger function closed to ' || r)
  from unnest(array['anon', 'authenticated']) r;

-- A: a professional with a page and an ad account. X: an Ads admin.
do $$
declare
  n text;
  v uuid;
begin
  foreach n in array array['A', 'X'] loop
    v := gen_random_uuid();
    perform set_config('test.' || n, v::text, false);
    insert into auth.users (id, email) values (v, lower(n) || '-' || left(v::text, 8) || '@ads-notices.invalid');
    insert into public.profiles (id, full_name) values (v, 'User ' || n) on conflict (id) do nothing;
  end loop;
  insert into public.business_profiles (id, owner_id, name, status) values (gen_random_uuid(), pg_temp.id('A'), 'Page A', 'active');
  perform set_config('test.PA', (select id::text from public.business_profiles where owner_id = pg_temp.id('A')), false);
  insert into public.user_roles (user_id, ads_role) values (pg_temp.id('X'), 'admin')
  on conflict (user_id) do update set ads_role = excluded.ads_role;
  update public.ads_settings set value = 'true' where key in ('ads.enabled', 'billing.manual_deposits_enabled');
end $$;

select pg_temp.act('A'); set local role authenticated;
select set_config('test.AA', (public.ads_create_account('A Consulting', 'OTHER_BUSINESS', pg_temp.id('PA')) ->> 'id'), false);
select set_config('test.D1', (public.ads_request_manual_deposit(pg_temp.id('AA'), 5000) ->> 'id'), false);
select set_config('test.D2', (public.ads_request_manual_deposit(pg_temp.id('AA'), 6000) ->> 'id'), false);
select set_config('test.D3', (public.ads_request_manual_deposit(pg_temp.id('AA'), 7000) ->> 'id'), false);
-- The advertiser withdraws one: not a staff decision.
select public.ads_cancel_manual_deposit(pg_temp.id('D2'));
reset role;
select pg_temp.check((select count(*) from public.notifications) = 0, 'asking and cancelling: no notice');

-- Confirmed: 5000 asked, 4800 arrived — the notice says what was credited.
select pg_temp.act('X'); set local role authenticated;
select public.ads_admin_confirm_manual_deposit(pg_temp.id('D1'), 'notice-confirm-key-0001', 4800, 'EUR', 'IBAN ...4821');
-- A replay changes nothing and writes nothing.
select public.ads_admin_confirm_manual_deposit(pg_temp.id('D1'), 'notice-confirm-key-0002', 4800, 'EUR', 'again');
reset role;
select pg_temp.check((select count(*) from public.notifications where user_id = pg_temp.id('A') and type = 'payment_ad_deposit_approved') = 1, 'confirm: one notice to the requester');
select pg_temp.check((pg_temp.notice('payment_ad_deposit_approved')).title = 'Depósito confirmado no HIMMIH Ads'
  and (pg_temp.notice('payment_ad_deposit_approved')).content = 'Recebemos 48.00 EUR pela transferência '
      || (select reference from public.ad_manual_deposits where id = pg_temp.id('D1')) || '. O valor já está no saldo da sua conta HIMMIH Ads.'
  and (pg_temp.notice('payment_ad_deposit_approved')).link_path = '/ads-sso'
  and (pg_temp.notice('payment_ad_deposit_approved')).dedupe_key = 'payment_decision:ad_manual_deposits:' || pg_temp.id('D1')::text || ':CONFIRMED',
  'confirm text: ' || (pg_temp.notice('payment_ad_deposit_approved')).content);
select pg_temp.check((select count(*) from public.notifications where user_id = pg_temp.id('X')) = 0, 'staff are not told their own decision');

-- Rejected, with the reason staff must give.
select pg_temp.act('X'); set local role authenticated;
select public.ads_admin_reject_manual_deposit(pg_temp.id('D3'), 'Nothing arrived with this reference');
reset role;
select pg_temp.check((select count(*) from public.notifications where user_id = pg_temp.id('A') and type = 'payment_ad_deposit_rejected') = 1, 'reject: one notice');
select pg_temp.check((pg_temp.notice('payment_ad_deposit_rejected')).title = 'Depósito recusado no HIMMIH Ads'
  and (pg_temp.notice('payment_ad_deposit_rejected')).content = 'O depósito de 70.00 EUR pela transferência '
      || (select reference from public.ad_manual_deposits where id = pg_temp.id('D3')) || ' foi recusado: Nothing arrived with this reference',
  'reject text: ' || (pg_temp.notice('payment_ad_deposit_rejected')).content);
-- An update that keeps the status: nothing.
update public.ad_manual_deposits set handled_note = 'Nothing arrived, checked twice', updated_at = now() where id = pg_temp.id('D3');
select pg_temp.check((select count(*) from public.notifications) = 2, 'two decisions, two notices');

do $$ begin raise notice 'ALL ADS DECISION NOTICE TESTS PASSED'; end $$;
rollback;
