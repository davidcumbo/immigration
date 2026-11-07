-- HIMMIH Business and HIMMIH Ads follow the account's look — the rules of
-- 20261107100000_looks_business_ads.sql as executable checks. Runs in BEGIN ... ROLLBACK on a
-- DISPOSABLE database (supabase/tests/run_business_db_tests.sh), after the migration was applied twice.
--
--   BUSINESS  every look (dark, light, pink, mono) is saved from Business and comes back in its bootstrap;
--             anything else is refused
--   ADS       the member reads and saves their own account's look, and only theirs; anonymous callers
--             and unknown looks are refused
--   ROLLBACK  the replaced Business definitions are kept, closed to every client role

\set QUIET on
\pset tuples_only on
\pset format unaligned
begin;

create function pg_temp.act(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', p_user::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', p_user, 'role', 'authenticated', 'aal', 'aal1')::text, true);
end $$;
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
grant execute on all functions in schema pg_temp to authenticated, anon;

insert into auth.users (id) values ('00000000-0000-4000-8000-00000000a001'), ('00000000-0000-4000-8000-00000000a002');
insert into public.profiles (id, theme) values ('00000000-0000-4000-8000-00000000a001', 'dark'), ('00000000-0000-4000-8000-00000000a002', 'light');

-- BUSINESS
select pg_temp.act('00000000-0000-4000-8000-00000000a001'); set local role authenticated;
do $$
declare t text;
begin
  foreach t in array array['pink', 'mono', 'light', 'dark', 'pink'] loop
    perform public.business_set_preferences(t, null);
    perform pg_temp.check((public.business_bootstrap() #>> '{preferences,theme}') = t, 'Business keeps the look ' || t);
  end loop;
end $$;
select pg_temp.expect_error($q$select public.business_set_preferences('neon', null)$q$, 'invalid request');

-- ADS
select pg_temp.check((public.ads_account_preferences() ->> 'theme') = 'pink', 'Ads reads the look Business saved');
select public.ads_set_account_theme('mono');
select pg_temp.check((public.ads_account_preferences() ->> 'theme') = 'mono', 'Ads saves the look');
select pg_temp.check((public.business_bootstrap() #>> '{preferences,theme}') = 'mono', 'Business follows what Ads saved');
select pg_temp.expect_error($q$select public.ads_set_account_theme('neon')$q$, 'invalid appearance');
select pg_temp.expect_error($q$select public.ads_set_account_theme(null)$q$, 'invalid appearance');
reset role;
select pg_temp.check((select theme = 'light' from public.profiles where id = '00000000-0000-4000-8000-00000000a002'), 'another account is untouched');

set local role anon;
select pg_temp.expect_error($q$select public.ads_account_preferences()$q$, 'permission denied');
select pg_temp.expect_error($q$select public.ads_set_account_theme('pink')$q$, 'permission denied');
reset role;

-- ROLLBACK
select pg_temp.check((select count(*) = 2 from public.business_rollback_20261107100000), 'both replaced definitions kept');
select pg_temp.check(not has_table_privilege('authenticated', 'public.business_rollback_20261107100000', 'select'), 'rollback closed');

\echo ALL LOOKS BUSINESS ADS TESTS PASSED
rollback;
