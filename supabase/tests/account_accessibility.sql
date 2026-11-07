-- Settings › Acessibilidade follows the account — the rules of 20261107200000_account_accessibility.sql as
-- executable checks. Runs in BEGIN ... ROLLBACK on a DISPOSABLE database (supabase/tests/run_business_db_tests.sh),
-- after the migration was applied twice.
--
--   SHAPE     text_scale ∈ {1, 1.15, 1.3, 1.5, 1.75, 2}; reading_spacing, high_contrast, reduce_motion,
--             vision_preset booleans; no other key — refused by the function AND by the column's CHECK
--   BUSINESS  saved from Business, read back in its bootstrap (preferences.accessibility)
--   ADS       saved from Ads, read back in ads_account_preferences; the two sites see each other's
--   OWN ROW   only the caller's account changes; anonymous callers are refused
--   ROLLBACK  the replaced definitions are kept, closed to every client role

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

insert into auth.users (id) values ('00000000-0000-4000-8000-00000000c001'), ('00000000-0000-4000-8000-00000000c002');
insert into public.profiles (id, theme) values ('00000000-0000-4000-8000-00000000c001', 'dark'), ('00000000-0000-4000-8000-00000000c002', 'light');

-- SHAPE (the rule itself)
select pg_temp.check(public.accessibility_prefs_valid(null) and public.accessibility_prefs_valid('{}')
  and public.accessibility_prefs_valid('{"text_scale":1.15,"reading_spacing":true,"high_contrast":false,"reduce_motion":true,"vision_preset":false}'),
  'the allowed values pass');
select pg_temp.check(not public.accessibility_prefs_valid('{"text_scale":1.2}') and not public.accessibility_prefs_valid('{"text_scale":"2"}')
  and not public.accessibility_prefs_valid('{"reduce_motion":1}') and not public.accessibility_prefs_valid('{"html":"<b>"}')
  and not public.accessibility_prefs_valid('[1]'), 'anything else is refused');

-- BUSINESS
select pg_temp.act('00000000-0000-4000-8000-00000000c001'); set local role authenticated;
select pg_temp.check(public.business_bootstrap() #> '{preferences,accessibility}' = 'null'::jsonb
  or public.business_bootstrap() #> '{preferences,accessibility}' is null, 'nothing saved yet');
select public.business_set_accessibility('{"text_scale":1.5,"reading_spacing":true,"high_contrast":true,"reduce_motion":true,"vision_preset":true}');
select pg_temp.check((public.business_bootstrap() #>> '{preferences,accessibility,text_scale}') = '1.5', 'Business reads back what it saved');
select pg_temp.expect_error($q$select public.business_set_accessibility('{"text_scale":5}')$q$, 'invalid accessibility');
select pg_temp.expect_error($q$select public.business_set_accessibility(null)$q$, 'invalid accessibility');

-- ADS (the same account, the other site)
select pg_temp.check((public.ads_account_preferences() #>> '{accessibility,high_contrast}') = 'true', 'Ads reads what Business saved');
select public.ads_set_account_accessibility('{"text_scale":2}');
select pg_temp.check((public.business_bootstrap() #>> '{preferences,accessibility,text_scale}') = '2', 'Business follows what Ads saved');
select pg_temp.check((public.ads_account_preferences() ->> 'theme') = 'dark', 'the look still comes with it');
select pg_temp.expect_error($q$select public.ads_set_account_accessibility('{"evil":true}')$q$, 'invalid accessibility');
reset role;

-- OWN ROW, and the CHECK guards a direct write as well
select pg_temp.check((select accessibility is null from public.profiles where id = '00000000-0000-4000-8000-00000000c002'), 'another account is untouched');
select pg_temp.expect_error($q$update public.profiles set accessibility = '{"text_scale":7}' where id = '00000000-0000-4000-8000-00000000c002'$q$, 'profiles_accessibility_check');

set local role anon;
select pg_temp.expect_error($q$select public.business_set_accessibility('{}')$q$, 'permission denied');
select pg_temp.expect_error($q$select public.ads_set_account_accessibility('{}')$q$, 'permission denied');
select pg_temp.expect_error($q$select public.account_set_accessibility('{}')$q$, 'permission denied');
reset role;

-- ROLLBACK (the shim has no profiles_private view: the two functions here)
select pg_temp.check((select count(*) >= 2 from public.accessibility_rollback_20261107200000), 'the replaced definitions are kept');
select pg_temp.check(not has_table_privilege('authenticated', 'public.accessibility_rollback_20261107200000', 'select'), 'rollback closed');

\echo ALL ACCOUNT ACCESSIBILITY TESTS PASSED
