-- First-visit guide — the rules of 20261107180000_first_visit_guide.sql as executable checks. Runs in
-- BEGIN ... ROLLBACK on a DISPOSABLE database (supabase/tests/run_platform_db_tests.sh).
--
--   EMPTY     a member who has not started reads enabled=true and no chapters
--   WRITES    set() writes only the caller's row; the step moves forward and back while in progress
--   DONE      a done chapter stays done: a later set() can neither reopen it nor move its step
--   REFUSED   an unknown chapter, a step out of range and an anonymous caller are refused
--   SWITCH    with the switch off, get() says enabled=false (the app shows nothing)
--   GRANTS    the table is reached through the two member functions only; anon holds nothing
--   PRODUCTS  HIMMIH Ads and Business reach only their own chapters, through their own doors (20261107190000)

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

do $$
declare
  n text;
  v uuid;
begin
  foreach n in array array['A', 'B'] loop
    v := gen_random_uuid();
    perform set_config('test.' || n, v::text, false);
    insert into auth.users (id, email) values (v, lower(n) || '-' || left(v::text, 8) || '@guide-test.invalid');
  end loop;
end $$;

-- ── EMPTY ──────────────────────────────────────────────────────────────────────────────────
select pg_temp.act('A');
select pg_temp.check(public.first_visit_guide_get() = '{"enabled": true, "chapters": {}}'::jsonb,
  'a member who has not started reads the guide on and no chapters');

-- ── WRITES ─────────────────────────────────────────────────────────────────────────────────
select public.first_visit_guide_set('feed', 3, false);
select pg_temp.check(public.first_visit_guide_get() -> 'chapters' -> 'feed' = '{"step": 3, "done": false}'::jsonb, 'step 3 recorded');
select public.first_visit_guide_set('feed', 1, false);
select pg_temp.check((public.first_visit_guide_get() #>> '{chapters,feed,step}')::int = 1,
  'in progress, the step can go back (the story was abandoned: the chapter rewinds to the +)');
select public.first_visit_guide_set('jobs', 0, false);
select pg_temp.act('B');
select pg_temp.check(public.first_visit_guide_get() -> 'chapters' = '{}'::jsonb, 'B does not read A''s chapters');
select public.first_visit_guide_set('feed', 5, false);
select pg_temp.act_none();
select pg_temp.check((select count(*) = 3 from public.first_visit_guide_progress), 'three rows: two for A, one for B');
select pg_temp.check((select step = 1 from public.first_visit_guide_progress where user_id = pg_temp.id('A') and chapter = 'feed'),
  'B''s write did not touch A''s row');

-- ── DONE ───────────────────────────────────────────────────────────────────────────────────
select pg_temp.act('A');
select public.first_visit_guide_set('feed', 7, true);
select pg_temp.check(public.first_visit_guide_get() -> 'chapters' -> 'feed' = '{"step": 7, "done": true}'::jsonb, 'feed is done at step 7');
select public.first_visit_guide_set('feed', 0, false);
select pg_temp.check(public.first_visit_guide_get() -> 'chapters' -> 'feed' = '{"step": 7, "done": true}'::jsonb,
  'a done chapter never reopens and keeps its step');
select public.first_visit_guide_set('feed', 2, true);
select pg_temp.check((public.first_visit_guide_get() #>> '{chapters,feed,step}')::int = 7, 'not even a second "done" moves it');

-- ── REFUSED ────────────────────────────────────────────────────────────────────────────────
select pg_temp.expect_state($q$select public.first_visit_guide_set('not_a_page', 0, false)$q$, '22023');
select pg_temp.expect_state($q$select public.first_visit_guide_set(null, 0, false)$q$, '22023');
select pg_temp.expect_state($q$select public.first_visit_guide_set('jobs', -1, false)$q$, '22023');
select pg_temp.expect_state($q$select public.first_visit_guide_set('jobs', 21, false)$q$, '22023');
select pg_temp.expect_state($q$insert into public.first_visit_guide_progress (user_id, chapter) values (gen_random_uuid(), 'nowhere')$q$, '23514');
select pg_temp.act_none();
select pg_temp.expect_state($q$select public.first_visit_guide_set('feed', 0, false)$q$, '42501');
select pg_temp.check(public.first_visit_guide_get() -> 'chapters' = '{}'::jsonb, 'no one signed in reads no chapters');

-- ── SWITCH ─────────────────────────────────────────────────────────────────────────────────
update public.platform_settings set bool_value = false where key = 'first_visit_guide_enabled';
select pg_temp.act('A');
select pg_temp.check((public.first_visit_guide_get() ->> 'enabled')::boolean = false, 'switch off: enabled=false');
select pg_temp.check(public.first_visit_guide_get() -> 'chapters' ? 'feed', 'the progress itself is kept while off');
update public.platform_settings set bool_value = true where key = 'first_visit_guide_enabled';
select pg_temp.act_none();

-- ── GRANTS ─────────────────────────────────────────────────────────────────────────────────
select pg_temp.check(not has_table_privilege('anon', 'public.first_visit_guide_progress', 'select,insert,update,delete')
                     and not has_table_privilege('authenticated', 'public.first_visit_guide_progress', 'select,insert,update,delete'),
  'no client role touches the table directly');
select pg_temp.check((select relrowsecurity from pg_class where oid = 'public.first_visit_guide_progress'::regclass), 'RLS is on');
select pg_temp.check((select count(*) = 0 from pg_policy where polrelid = 'public.first_visit_guide_progress'::regclass),
  'no policy: the two functions are the only way in');
select pg_temp.check(has_function_privilege('authenticated', 'public.first_visit_guide_get()', 'execute')
                     and has_function_privilege('authenticated', 'public.first_visit_guide_set(text, integer, boolean)', 'execute')
                     and not has_function_privilege('anon', 'public.first_visit_guide_get()', 'execute')
                     and not has_function_privilege('anon', 'public.first_visit_guide_set(text, integer, boolean)', 'execute'),
  'members run get/set; anon runs neither');

-- ── PRODUCTS (20261107190000) ──────────────────────────────────────────────────────────────
-- Each product's own door, as the member: the same rules, and only that product's chapters.
select pg_temp.act('B');
select pg_temp.check(public.ads_guide_get() = '{"enabled": true, "chapters": {}}'::jsonb,
  'B reads HIMMIH Ads'' guide empty: the social feed chapter is not in it');
select public.ads_guide_set('ads_overview', 1, true);
select pg_temp.check(public.ads_guide_get() -> 'chapters' = '{"ads_overview": {"step": 1, "done": true}}'::jsonb, 'an Ads chapter is recorded and read back alone');
select pg_temp.check(public.business_guide_get() -> 'chapters' = '{}'::jsonb, 'Business does not see the Ads chapter');
select pg_temp.check(public.first_visit_guide_get() -> 'chapters' ? 'ads_overview' and public.first_visit_guide_get() -> 'chapters' ? 'feed',
  'the member''s one progress holds both products');
select pg_temp.expect_state($q$select public.ads_guide_set('feed', 0, false)$q$, '22023');
select pg_temp.expect_state($q$select public.ads_guide_set('biz_jobs', 0, false)$q$, '22023');
select pg_temp.expect_state($q$select public.business_guide_set('ads_overview', 0, false)$q$, '22023');
select pg_temp.expect_state($q$select public.business_guide_set('biz_nowhere', 0, false)$q$, '22023');
select public.business_guide_set('biz_jobs', 0, false);
select pg_temp.check(public.business_guide_get() -> 'chapters' = '{"biz_jobs": {"step": 0, "done": false}}'::jsonb, 'a Business chapter is recorded through its own door');
select public.ads_guide_set('ads_overview', 0, false);
select pg_temp.check((public.ads_guide_get() #>> '{chapters,ads_overview,done}')::boolean, 'a finished Ads chapter never reopens either');
select pg_temp.act_none();
select pg_temp.expect_state($q$select public.ads_guide_set('ads_overview', 0, false)$q$, '42501');
select pg_temp.check(not has_function_privilege('anon', 'public.ads_guide_get()', 'execute')
                     and not has_function_privilege('anon', 'public.business_guide_set(text, integer, boolean)', 'execute')
                     and has_function_privilege('authenticated', 'public.ads_guide_set(text, integer, boolean)', 'execute')
                     and has_function_privilege('authenticated', 'public.business_guide_get()', 'execute'),
  'the product doors are for signed-in members only');
select pg_temp.check((select prosecdef from pg_proc where oid = 'public.ads_guide_set(text, integer, boolean)'::regprocedure) = false
                     and (select prosecdef from pg_proc where oid = 'public.business_guide_get()'::regprocedure) = false,
  'the product doors run as the member (security invoker)');

do $$ begin raise notice 'ALL FIRST VISIT GUIDE TESTS PASSED'; end $$;
rollback;
