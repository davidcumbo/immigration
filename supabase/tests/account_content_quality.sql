-- Settings › Qualidade dos conteúdos follows the account.
-- Runs in BEGIN ... ROLLBACK on a disposable database, after 20261113120000 was applied twice.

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

insert into auth.users (id) values ('00000000-0000-4000-8000-00000000d001'), ('00000000-0000-4000-8000-00000000d002');
insert into public.profiles (id, theme) values ('00000000-0000-4000-8000-00000000d001', 'dark'), ('00000000-0000-4000-8000-00000000d002', 'light');

select pg_temp.check(public.content_quality_prefs_valid(null)
  and public.content_quality_prefs_valid('{}')
  and public.content_quality_prefs_valid('{"less_mobile_data":true,"high_upload":false,"hdr_off":true}')
  and public.content_quality_prefs_valid('{"auto_manage":false}')
  and public.content_quality_prefs_valid('{"app_sounds":false,"shorts_sound":true,"stories_sound":false,"shorts_advance":true}'),
  'the booleans are accepted');
select pg_temp.check(not public.content_quality_prefs_valid('{"less_mobile_data":1}')
  and not public.content_quality_prefs_valid('{"less_mobile_data":"true"}')
  and not public.content_quality_prefs_valid('{"html":"<b>"}')
  and not public.content_quality_prefs_valid('{"shorts_advance":"true"}')
  and not public.content_quality_prefs_valid('{"app_sounds":"<b>"}')
  and not public.content_quality_prefs_valid('[true]'),
  'anything else is refused');

select pg_temp.act('00000000-0000-4000-8000-00000000d001');
set role authenticated;
select public.account_set_content_quality('{"less_mobile_data":true,"high_upload":false,"hdr_off":true}');
select pg_temp.check((select content_quality->>'less_mobile_data' from public.profiles where id = '00000000-0000-4000-8000-00000000d001') = 'true',
  'the caller saved their own row');
select pg_temp.check((select content_quality is null from public.profiles where id = '00000000-0000-4000-8000-00000000d002'),
  'another account is untouched');
select pg_temp.expect_error($q$select public.account_set_content_quality('{"evil":true}')$q$, 'invalid content quality');
select pg_temp.expect_error($q$select public.account_set_content_quality(null)$q$, 'invalid content quality');
reset role;

set role anon;
select pg_temp.expect_error($q$select public.account_set_content_quality('{}')$q$, 'permission denied');
reset role;

select 'ALL ACCOUNT CONTENT QUALITY TESTS PASSED';
rollback;
