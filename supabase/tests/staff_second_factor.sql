-- The database requires the staff's second factor (supabase/migrations/20261107194000_staff_second_factor.sql).
-- Run it through its runner, which builds the prelude it reads (the member reset functions of 20261107191000, the production
-- objects of staff_second_factor_local_shim.sql and the extracts of 20261107193000), on the DISPOSABLE platform_test database:
--
--   PLATFORM_TEST_DATABASE_URL=postgresql://postgres@localhost:5432/platform_test supabase/tests/run_staff_second_factor_db_tests.sh
--
-- Everything happens in one transaction that is rolled back. The migration is applied twice (it must be idempotent), then:
--   1. CATALOG   the rule is for clients, its internals for nobody; the inline policies read is_admin(); the deadline is not
--                readable by clients; the reset guard is on; without a token every predicate answers false.
--   2. ADMIN     an administrator with a factor: nothing at aal1 (the member view, no error), everything at aal2 — but only
--                while the session the token names still exists at aal2; the direct table writes follow the same rule.
--   3. DEADLINE  staff without a factor keep working until the administrator closes the window, and are refused after it; a
--                past date is refused to an administrator without a factor; an unreadable value never widens access.
--   4. WORKERS   a factor holder must present aal2; profiles_private's tiers (20261107193000) follow; finance ranks follow;
--                the good-standing conjunct of 20261107193000 survives.
--   5. HANDOFF   the Business/Ads grant records the HIMMIH session's assurance; a minted product session created right after a
--                redeem carries it; a password session, a late one, another user's, a malformed claim or none does not.
--   6. RESET     staff accounts never get an e-mailed reset (20261107191000's answer, and this file's table guard behind it);
--                the administrator resets a colleague behind the security code; never themself, a member, or at aal1.
--   7. ROLLBACK  the documented one-statement rollback restores the previous answers.

\set QUIET on
\pset tuples_only on
\pset format unaligned
begin;

\i :prelude

-- Helpers -------------------------------------------------------------------------------------------------------------------------
create function pg_temp.id(p_name text) returns uuid language sql as $$ select current_setting('test.' || p_name)::uuid $$;
create function pg_temp.check(p_ok boolean, p_label text) returns void language plpgsql as $$
begin
  if p_ok is not true then raise exception 'ASSERTION FAILED: %', p_label; end if;
end $$;
-- Impersonate p_user as GoTrue would: aal, amr and a session id. With p_session null the user's own session of that level is
-- named (created with the fixtures); 'none' leaves the claim out; anything else is passed as given.
create function pg_temp.claims(p_user text, p_aal text, p_session text) returns void language plpgsql as $$
declare
  v jsonb;
  v_sid text := case when p_session is null then current_setting('test.' || p_user || '_' || p_aal)
                     when p_session = 'none' then null else p_session end;
begin
  v := jsonb_build_object('sub', pg_temp.id(p_user)::text, 'role', 'authenticated', 'aal', p_aal,
                          'amr', case when p_aal = 'aal2' then '[{"method":"totp"},{"method":"password"}]'::jsonb
                                      else '[{"method":"password"}]'::jsonb end);
  if v_sid is not null then v := v || jsonb_build_object('session_id', v_sid); end if;
  perform set_config('request.jwt.claim.sub', pg_temp.id(p_user)::text, true);
  perform set_config('request.jwt.claims', v::text, true);
end $$;
create function pg_temp.nobody() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
end $$;
-- An expression, evaluated as the signed-in user.
create function pg_temp.as_json(p_user text, p_aal text, p_session text, p_expr text) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  perform pg_temp.claims(p_user, p_aal, p_session);
  execute 'set local role authenticated';
  begin
    execute 'select to_jsonb((' || p_expr || '))' into r;
  exception when others then
    execute 'reset role'; perform pg_temp.nobody(); raise;
  end;
  execute 'reset role'; perform pg_temp.nobody();
  return r;
end $$;
create function pg_temp.as_bool(p_user text, p_aal text, p_session text, p_expr text) returns boolean language sql as $$
  select (pg_temp.as_json(p_user, p_aal, p_session, p_expr))::text::boolean
$$;
create function pg_temp.as_int(p_user text, p_aal text, p_session text, p_expr text) returns bigint language sql as $$
  select (pg_temp.as_json(p_user, p_aal, p_session, p_expr))::text::bigint
$$;
-- A statement run as the signed-in user: null when it succeeded, else its SQLSTATE (the hint is kept in test.last_hint).
create function pg_temp.as_state(p_user text, p_aal text, p_session text, p_sql text) returns text language plpgsql as $$
declare v_hint text;
begin
  perform set_config('test.last_hint', '', true);
  perform pg_temp.claims(p_user, p_aal, p_session);
  execute 'set local role authenticated';
  begin
    execute p_sql;
  exception when others then
    get stacked diagnostics v_hint = pg_exception_hint;
    execute 'reset role'; perform pg_temp.nobody();
    perform set_config('test.last_hint', coalesce(v_hint, ''), true);
    return sqlstate;
  end;
  execute 'reset role'; perform pg_temp.nobody();
  return null;
end $$;
-- Rows a statement changed, as the signed-in user.
create function pg_temp.as_rows(p_user text, p_aal text, p_session text, p_sql text) returns integer language plpgsql as $$
declare n integer;
begin
  perform pg_temp.claims(p_user, p_aal, p_session);
  execute 'set local role authenticated';
  begin
    execute p_sql;
    get diagnostics n = row_count;
  exception when others then
    execute 'reset role'; perform pg_temp.nobody(); raise;
  end;
  execute 'reset role'; perform pg_temp.nobody();
  return n;
end $$;
-- A statement run as postgres that may fail: null or its SQLSTATE (the hint in test.last_hint).
create function pg_temp.state_of(p_sql text) returns text language plpgsql as $$
declare v_hint text;
begin
  perform set_config('test.last_hint', '', true);
  execute p_sql;
  return null;
exception when others then
  get stacked diagnostics v_hint = pg_exception_hint;
  perform set_config('test.last_hint', coalesce(v_hint, ''), true);
  return sqlstate;
end $$;
-- A session of p_user created at p_at with the authentication methods given; its id lands in test.<p_name>.
create function pg_temp.session(p_name text, p_user text, p_at timestamptz, p_methods text[], p_aal text default 'aal1') returns void
language plpgsql as $$
declare v uuid := gen_random_uuid(); m text;
begin
  insert into auth.sessions (id, user_id, created_at, aal) values (v, pg_temp.id(p_user), p_at, p_aal);
  foreach m in array p_methods loop
    insert into auth.mfa_amr_claims (session_id, authentication_method) values (v, m);
  end loop;
  perform set_config('test.' || p_name, v::text, false);
end $$;

-- Fixtures: ADM administrator with a factor; ADM2 administrator without; WU worker 'users' without; WF worker 'users' and
-- 'approvals' with a factor; WB worker 'blog' without; FIN finance employee without; FCEO finance CEO with a factor; ADSR Ads
-- reviewer without; BIZA Business administrator with a factor; MF member with a factor; M member without. Each one has an
-- aal1 password session and an aal2 session (the claims name them).
do $$
declare n text; v uuid;
begin
  foreach n in array array['ADM', 'ADM2', 'WU', 'WF', 'WB', 'FIN', 'FCEO', 'ADSR', 'BIZA', 'MF', 'M'] loop
    v := gen_random_uuid();
    perform set_config('test.' || n, v::text, false);
    insert into auth.users (id, email) values (v, lower(n) || '-' || left(v::text, 8) || '@staff2fa.invalid');
    insert into public.profiles (id, full_name, role, email, language, birth_date, created_at)
    values (v, 'Staff ' || n, case when n in ('ADM', 'ADM2') then 'admin' else 'user' end, lower(n) || '@staff2fa.invalid', 'pt',
            date '1990-01-01', now());
    perform pg_temp.session(n || '_aal1', n, now() - interval '1 hour', array['password']);
    perform pg_temp.session(n || '_aal2', n, now() - interval '1 hour', array['password', 'totp'], 'aal2');
  end loop;
  insert into public.user_roles (user_id, role) values (pg_temp.id('ADM'), 'admin'), (pg_temp.id('ADM2'), 'admin');
  insert into public.user_roles (user_id, role, financial_role) values (pg_temp.id('FIN'), 'user', 'employee'), (pg_temp.id('FCEO'), 'user', 'ceo');
  insert into public.user_roles (user_id, role, ads_role) values (pg_temp.id('ADSR'), 'user', 'reviewer');
  insert into public.user_roles (user_id, role, business_role) values (pg_temp.id('BIZA'), 'user', 'admin');
  insert into public.workers (id, permissions, is_active) values
    (pg_temp.id('WU'), '["users"]'::jsonb, true),
    (pg_temp.id('WF'), '["users", "approvals"]'::jsonb, true),
    (pg_temp.id('WB'), '["blog"]'::jsonb, true);
  foreach n in array array['ADM', 'WF', 'FCEO', 'BIZA', 'MF'] loop
    insert into auth.mfa_factors (id, user_id, status) values (gen_random_uuid(), pg_temp.id(n), 'verified');
  end loop;
  -- A staff reset token that exists before the migration; the migration spends it.
  perform set_config('test.old_token', encode(extensions.gen_random_bytes(32), 'hex'), false);
  insert into public.mfa_reset_tokens (user_id, token_hash, expires_at)
  values (pg_temp.id('WF'), encode(extensions.digest(current_setting('test.old_token'), 'sha256'), 'hex'), now() + interval '30 minutes');
end $$;
-- Every profile in the database (the platform database holds other suites' rows too).
create function pg_temp.nprof() returns bigint language sql as $$ select count(*) from public.profiles $$;
grant execute on all functions in schema pg_temp to authenticated;

-- The migration under test, twice -------------------------------------------------------------------------------------------------
\ir ../migrations/20261107194000_staff_second_factor.sql
\ir ../migrations/20261107194000_staff_second_factor.sql

-- 1. CATALOG -----------------------------------------------------------------------------------------------------------------------
select pg_temp.check(
  not has_function_privilege('authenticated', 'public.is_admin_role()', 'execute')
  and not has_function_privilege('authenticated', 'public.staff_handoff_assurance()', 'execute')
  and not has_function_privilege('authenticated', 'public.staff_second_factor_deadline()', 'execute')
  and not has_function_privilege('authenticated', 'public.staff_token_session()', 'execute')
  and has_function_privilege('authenticated', 'public.staff_second_factor_ok()', 'execute')
  and has_function_privilege('authenticated', 'public.staff_second_factor_status()', 'execute')
  and not has_function_privilege('anon', 'public.staff_second_factor_ok()', 'execute'),
  'the rule is for clients, its internals for nobody');
select pg_temp.check(
  not exists (select 1 from pg_policies where (coalesce(qual, '') || coalesce(with_check, '')) ~ 'user_roles')
  and (select count(*) from pg_policies where schemaname = 'public'
         and ((tablename = 'profiles' and policyname = 'admins_can_manage_all_profiles')
              or (tablename = 'journey_ai_instructions' and policyname like 'journey_ai_instructions_admin_%'))
         and (coalesce(qual, '') || coalesce(with_check, '')) ~ 'is_admin\(\)') = 5,
  'the five inline policies read is_admin(), and no policy reads user_roles');
select pg_temp.check(pg_temp.as_int('M', 'aal1', null, '(select count(*) from public.platform_settings where key = ''staff_second_factor'')') = 0
  and pg_temp.as_int('ADM', 'aal2', null, '(select count(*) from public.platform_settings where key = ''staff_second_factor'')') = 0,
  'clients do not read the deadline row, the administrator included (the status function answers it)');
select pg_temp.check(exists (select 1 from pg_trigger where tgrelid = 'public.mfa_reset_tokens'::regclass and tgname = 'mfa_reset_tokens_refuse_staff'),
  'the reset guard is on');
select pg_temp.check((select jsonb_value ->> 'enrol_by' is null from public.platform_settings where key = 'staff_second_factor'),
  'the deadline row exists and is not set');
select pg_temp.check(not public.staff_second_factor_ok() and not public.is_admin() and public.fin_my_rank() = 0,
  'without a token every predicate answers false');

-- 2. ADMIN --------------------------------------------------------------------------------------------------------------------------
select pg_temp.check(not pg_temp.as_bool('ADM', 'aal1', null, 'public.is_admin()')
  and (pg_temp.as_json('ADM', 'aal1', null, 'public.staff_second_factor_status()')) @> '{"staff": true, "ok": false, "aal": "aal1", "has_factor": true}'::jsonb,
  'the administrator with a factor is not an admin at aal1, and the status says why');
select pg_temp.check(pg_temp.as_int('ADM', 'aal1', null, 'public.fin_my_rank()') = 0 and not pg_temp.as_bool('ADM', 'aal1', null, 'public.fin_can_view()')
  and not pg_temp.as_bool('ADM', 'aal1', null, 'public.ads_is_admin()') and not pg_temp.as_bool('ADM', 'aal1', null, 'public.business_is_admin()')
  and not pg_temp.as_bool('ADM', 'aal1', null, 'public.fin_can_moderate()'),
  'nor finance, Ads or Business staff at aal1');
select pg_temp.check(pg_temp.as_bool('ADM', 'aal2', null, 'public.is_admin()') and pg_temp.as_int('ADM', 'aal2', null, 'public.fin_my_rank()') = 1
  and pg_temp.as_bool('ADM', 'aal2', null, 'public.ads_is_admin()') and pg_temp.as_bool('ADM', 'aal2', null, 'public.business_is_admin()')
  and pg_temp.as_bool('ADM', 'aal2', null, 'public.fin_can_view()'),
  'and everything at aal2');
select pg_temp.session('adm_gone', 'ADM', now() - interval '10 minutes', array['password', 'totp'], 'aal2');
select pg_temp.check(pg_temp.as_bool('ADM', 'aal2', current_setting('test.adm_gone'), 'public.is_admin()'),
  'an aal2 token of a live session counts');
delete from auth.sessions where id = current_setting('test.adm_gone')::uuid;
select pg_temp.check(not pg_temp.as_bool('ADM', 'aal2', current_setting('test.adm_gone'), 'public.is_admin()')
  and not pg_temp.as_bool('ADM', 'aal2', current_setting('test.ADM_aal1'), 'public.is_admin()')
  and not pg_temp.as_bool('ADM', 'aal2', 'none', 'public.is_admin()')
  and not pg_temp.as_bool('ADM', 'aal2', current_setting('test.MF_aal2'), 'public.is_admin()'),
  'an aal2 token whose session ended, names an aal1 session, names none or names another user''s counts for nothing');
select pg_temp.session('adm_timed_out', 'ADM', now() - interval '10 minutes', array['password', 'totp'], 'aal2');
update auth.sessions set not_after = now() - interval '1 minute' where id = current_setting('test.adm_timed_out')::uuid;
select pg_temp.check(not pg_temp.as_bool('ADM', 'aal2', current_setting('test.adm_timed_out'), 'public.is_admin()'),
  'an aal2 token of a session past its not_after counts for nothing');
select pg_temp.check((pg_temp.as_json('ADM', 'aal2', null, 'public.staff_second_factor_status()')) @> '{"staff": true, "ok": true, "aal": "aal2"}'::jsonb
  and (pg_temp.as_json('ADM', 'aal2', null, 'public.staff_second_factor_status()') ->> 'staff_without_factor')::integer = 5
  and (pg_temp.as_json('ADM', 'aal1', null, 'public.staff_second_factor_status()') ->> 'staff_without_factor') is null,
  'at aal2 the administrator sees five staff accounts without a factor; at aal1 not');
select pg_temp.check(pg_temp.as_state('ADM', 'aal1', null, 'select public.staff_assert_second_factor()') = '42501' and current_setting('test.last_hint') = 'aal2'
  and pg_temp.as_state('ADM', 'aal2', null, 'select public.staff_assert_second_factor()') is null,
  'staff_assert_second_factor raises 42501 with hint aal2 at aal1 only');
select pg_temp.check(pg_temp.as_rows('ADM', 'aal1', null, format('update public.profiles set bio = %L where id = %L', 'touched', pg_temp.id('M'))) = 0
  and pg_temp.as_rows('ADM', 'aal2', null, format('update public.profiles set bio = %L where id = %L', 'touched', pg_temp.id('M'))) = 1
  and pg_temp.as_rows('ADM', 'aal1', null, format('update public.profiles set bio = %L where id = %L', 'mine', pg_temp.id('ADM'))) = 1,
  'an administrator edits another profile at aal2 only, and their own at any level');
select pg_temp.check(pg_temp.as_state('ADM', 'aal1', null, 'insert into public.journey_ai_instructions (title, content) values (''t'', ''c'')') = '42501'
  and pg_temp.as_state('ADM', 'aal2', null, 'insert into public.journey_ai_instructions (title, content) values (''t'', ''c'')') is null
  and pg_temp.as_rows('ADM', 'aal1', null, 'delete from public.journey_ai_instructions where title = ''t''') = 0
  and pg_temp.as_rows('ADM', 'aal2', null, 'delete from public.journey_ai_instructions where title = ''t''') = 1,
  'journey_ai_instructions accepts the administrator at aal2 only');
select pg_temp.check(pg_temp.as_int('ADM', 'aal1', null, '(select count(*) from public.profiles_private)') = 1
  and pg_temp.as_int('ADM', 'aal2', null, '(select count(*) from public.profiles_private)') = pg_temp.nprof()
  and pg_temp.as_int('ADM', 'aal2', null, format('(select count(*) from public.profiles_private where id = %L and birth_date is not null)', pg_temp.id('M'))) = 1,
  'profiles_private: the administrator sees only their own row at aal1, every full record at aal2');

-- 3. DEADLINE -----------------------------------------------------------------------------------------------------------------------
select pg_temp.check(pg_temp.as_bool('ADM2', 'aal1', null, 'public.is_admin()'),
  'an administrator without a factor keeps working while the window is open');
select pg_temp.check(pg_temp.as_state('ADM2', 'aal1', null, 'select public.admin_set_staff_second_factor_deadline(now())') = '55000',
  'and cannot close the window on themself');
-- (A statement does not see what a function it calls wrote, so each write is checked by the next statement.)
select pg_temp.check(pg_temp.as_state('ADM2', 'aal1', null, 'select public.admin_set_staff_second_factor_deadline(now() + interval ''7 days'')') is null,
  'a future date is accepted');
select pg_temp.check((select (jsonb_value ->> 'enrol_by')::timestamptz > now() from public.platform_settings where key = 'staff_second_factor')
  and (select updated_by = pg_temp.id('ADM2') from public.platform_settings where key = 'staff_second_factor')
  and exists (select 1 from public.financial_audit_logs where action = 'staff_second_factor_deadline_set' and actor_id = pg_temp.id('ADM2')),
  'a future date is accepted, recorded and audited');
select pg_temp.check(pg_temp.as_bool('WU', 'aal1', null, 'public.worker_has_permission(''users'')') and pg_temp.as_int('FIN', 'aal1', null, 'public.fin_my_rank()') = 1
  and pg_temp.as_bool('ADSR', 'aal1', null, 'public.ads_is_staff()') and pg_temp.as_bool('WU', 'aal1', null, 'public.worker_is_active()'),
  'staff without a factor keep working before the deadline');
select set_config('test.dl', pg_temp.as_json('ADM', 'aal2', null, 'public.admin_set_staff_second_factor_deadline(now() - interval ''1 minute'')')::text, false);
select pg_temp.check((current_setting('test.dl')::jsonb ->> 'ok')::boolean and (current_setting('test.dl')::jsonb ->> 'staff_without_factor')::integer = 5,
  'the administrator with a factor closes the window and is told five accounts still lack a factor');
select pg_temp.check(not pg_temp.as_bool('WU', 'aal1', null, 'public.worker_has_permission(''users'')') and not pg_temp.as_bool('WU', 'aal1', null, 'public.is_active_worker()')
  and pg_temp.as_int('FIN', 'aal1', null, 'public.fin_my_rank()') = 0 and not pg_temp.as_bool('FIN', 'aal1', null, 'public.fin_can_view()')
  and not pg_temp.as_bool('ADSR', 'aal1', null, 'public.ads_is_staff()') and not pg_temp.as_bool('ADM2', 'aal1', null, 'public.is_admin()'),
  'after the deadline every staff account without a factor is refused');
select pg_temp.check((pg_temp.as_json('WU', 'aal1', null, 'public.staff_second_factor_status()')) @> '{"staff": true, "ok": false, "has_factor": false}'::jsonb
  and (pg_temp.as_json('WU', 'aal1', null, 'public.staff_second_factor_status()') ->> 'enrol_by') is not null,
  'and the status tells them so, with the deadline');
select pg_temp.check(pg_temp.as_int('WU', 'aal1', null, '(select count(*) from public.profiles_private)') = 1,
  'profiles_private closes to them too');
select pg_temp.check(pg_temp.as_bool('ADM', 'aal2', null, 'public.is_admin()')
  and not pg_temp.as_bool('M', 'aal1', null, 'public.is_admin() or public.fin_my_rank() <> 0 or public.worker_has_permission(''users'')'),
  'the administrator at aal2 and the members are untouched by the deadline');
update public.platform_settings set jsonb_value = jsonb_build_object('enrol_by', 'never') where key = 'staff_second_factor';
select pg_temp.check(not pg_temp.as_bool('WU', 'aal1', null, 'public.worker_has_permission(''users'')') and pg_temp.as_bool('ADM', 'aal2', null, 'public.is_admin()'),
  'an unreadable deadline refuses accounts without a factor and leaves aal2 untouched');
select pg_temp.check(pg_temp.as_state('ADM', 'aal2', null, 'select public.admin_set_staff_second_factor_deadline(null)') is null
  and pg_temp.as_bool('WU', 'aal1', null, 'public.worker_has_permission(''users'')'),
  'lifting the deadline reopens the window');
select pg_temp.check(pg_temp.as_state('WU', 'aal1', null, 'select public.admin_set_staff_second_factor_deadline(null)') = '42501'
  and pg_temp.as_state('M', 'aal2', null, 'select public.admin_set_staff_second_factor_deadline(null)') = '42501',
  'only an administrator moves the deadline');

-- 4. WORKERS AND FINANCE ------------------------------------------------------------------------------------------------------------
select pg_temp.check(not pg_temp.as_bool('WF', 'aal1', null, 'public.worker_has_permission(''users'')') and not pg_temp.as_bool('WF', 'aal1', null, 'public.worker_is_active()')
  and pg_temp.as_bool('WF', 'aal2', null, 'public.worker_has_permission(''users'')') and pg_temp.as_bool('WF', 'aal2', null, 'public.is_active_worker()')
  and not pg_temp.as_bool('WF', 'aal1', null, 'public.fin_can_moderate()') and pg_temp.as_bool('WF', 'aal2', null, 'public.fin_can_moderate()'),
  'a worker with a factor must present aal2 (fin_can_moderate composes it)');
select pg_temp.check(pg_temp.as_int('WF', 'aal1', null, '(select count(*) from public.profiles_private)') = 1
  and pg_temp.as_int('WF', 'aal2', null, '(select count(*) from public.profiles_private)') = pg_temp.nprof()
  and pg_temp.as_int('WU', 'aal1', null, '(select count(*) from public.profiles_private)') = pg_temp.nprof(),
  'profiles_private follows: own row at aal1, every member at aal2 (or while exempt)');
select pg_temp.check(pg_temp.as_bool('WB', 'aal1', null, 'public.worker_has_permission(''blog'')')
  and pg_temp.as_int('WB', 'aal1', null, '(select count(*) from public.profiles_private)') = 1,
  'a blog worker keeps the blog and reads nobody else''s private row (20261107193000''s tiers)');
select pg_temp.check(pg_temp.as_int('FIN', 'aal1', null, '(select count(*) from public.profiles_private)') = pg_temp.nprof()
  and pg_temp.as_int('FIN', 'aal1', null, format('(select count(*) from public.profiles_private where id = %L and birth_date is null)', pg_temp.id('M'))) = 1,
  'a finance employee reads the directory columns only');
select pg_temp.check(not pg_temp.as_bool('FCEO', 'aal1', null, 'public.fin_is_ceo()') and not pg_temp.as_bool('FCEO', 'aal1', null, 'public.fin_can_manage()')
  and pg_temp.as_int('FCEO', 'aal1', null, 'public.fin_my_rank()') = 0
  and pg_temp.as_bool('FCEO', 'aal2', null, 'public.fin_is_ceo()') and pg_temp.as_bool('FCEO', 'aal2', null, 'public.fin_can_manage()')
  and pg_temp.as_int('FCEO', 'aal2', null, 'public.fin_my_rank()') = 3,
  'a finance CEO with a factor manages nothing at aal1, everything at aal2');
update public.profiles set is_banned = true where id = pg_temp.id('WU');
select pg_temp.check(not pg_temp.as_bool('WU', 'aal1', null, 'public.worker_has_permission(''users'')') and not pg_temp.as_bool('WU', 'aal1', null, 'public.worker_is_active()'),
  'a banned worker holds nothing (20261107193000''s conjunct survives)');
update public.profiles set is_banned = false where id = pg_temp.id('WU');
select pg_temp.check(pg_temp.as_int('M', 'aal2', null, '(select count(*) from public.profiles_private)') = 1
  and pg_temp.as_int('M', 'aal1', null, '(select count(*) from public.profiles_private)') = 1
  and (pg_temp.as_json('M', 'aal1', null, 'public.staff_second_factor_status()')) @> '{"staff": false}'::jsonb,
  'a member reads only their own private row and is not staff, whatever the token says');

-- 5. HANDOFF ------------------------------------------------------------------------------------------------------------------------
select set_config('test.chal', 'ChallengeChallengeChallengeChallengeChallen', false);
select set_config('test.hash1', encode(extensions.gen_random_bytes(32), 'hex'), false);
select pg_temp.check(pg_temp.as_state('BIZA', 'aal1', null, format('select public.platform_sso_issue(''business'', %L, %L)', current_setting('test.hash1'), current_setting('test.chal'))) = '42501',
  'a Business administrator with a factor cannot hand off from aal1');
select pg_temp.check(pg_temp.as_state('BIZA', 'aal2', null, format('select public.platform_sso_issue(''business'', %L, %L)', current_setting('test.hash1'), current_setting('test.chal'))) is null,
  'at aal2 the grant is issued');
select pg_temp.check((select aal = 'aal2' from public.platform_sso_grants where code_hash = current_setting('test.hash1')),
  'at aal2 the grant is issued and records aal2');
-- The Worker redeems (used_at) and mints the Business session 300 ms later, by magic link.
update public.platform_sso_grants set used_at = now() where code_hash = current_setting('test.hash1');
select pg_temp.session('s_ok', 'BIZA', now() + interval '300 milliseconds', array['otp']);
select pg_temp.session('s_pwd', 'BIZA', now() + interval '300 milliseconds', array['password']);
select pg_temp.session('s_mixed', 'BIZA', now() + interval '300 milliseconds', array['otp', 'password']);
select pg_temp.session('s_late', 'BIZA', now() + interval '40 seconds', array['otp']);
select pg_temp.session('s_other', 'M', now() + interval '300 milliseconds', array['otp']);
select pg_temp.check(pg_temp.as_json('BIZA', 'aal1', current_setting('test.s_ok'), 'public.staff_second_factor_status() ->> ''handoff''') = '"aal2"'::jsonb
  and pg_temp.as_bool('BIZA', 'aal1', current_setting('test.s_ok'), 'public.staff_second_factor_ok()')
  and pg_temp.as_bool('BIZA', 'aal1', current_setting('test.s_ok'), 'public.business_is_admin()')
  and not pg_temp.as_bool('BIZA', 'aal1', current_setting('test.s_ok'), 'public.is_admin() or public.ads_is_staff()'),
  'the minted Business session carries the handoff''s aal2: Business admin, and nothing it was not');
select pg_temp.check(not pg_temp.as_bool('BIZA', 'aal1', current_setting('test.s_pwd'), 'public.business_is_admin()')
  and not pg_temp.as_bool('BIZA', 'aal1', current_setting('test.s_mixed'), 'public.business_is_admin()')
  and not pg_temp.as_bool('BIZA', 'aal1', current_setting('test.s_late'), 'public.business_is_admin()')
  and not pg_temp.as_bool('BIZA', 'aal1', current_setting('test.s_other'), 'public.business_is_admin()')
  and not pg_temp.as_bool('BIZA', 'aal1', 'not-a-session-id', 'public.business_is_admin()')
  and not pg_temp.as_bool('BIZA', 'aal1', 'none', 'public.business_is_admin()')
  and not pg_temp.as_bool('BIZA', 'aal1', null, 'public.business_is_admin()'),
  'a password session, a mixed one, a late one, another user''s, a malformed claim or none: no staff power');
-- The administrator opens HIMMIH Ads from an aal2 session: Ads admin, and admin, in the minted Ads session.
select set_config('test.hash4', encode(extensions.gen_random_bytes(32), 'hex'), false);
select pg_temp.check(pg_temp.as_state('ADM', 'aal2', null, format('select public.ads_sso_issue(%L, %L)', current_setting('test.hash4'), current_setting('test.chal'))) is null,
  'the administrator hands off to Ads at aal2');
update public.ads_sso_grants set used_at = now() where code_hash = current_setting('test.hash4');
select pg_temp.session('s_adm_ads', 'ADM', now() + interval '150 milliseconds', array['otp']);
select pg_temp.check(pg_temp.as_bool('ADM', 'aal1', current_setting('test.s_adm_ads'), 'public.ads_is_admin() and public.is_admin() and public.fin_can_view()'),
  'the administrator''s Ads session keeps every staff screen');
-- An Ads reviewer without a factor hands off at aal1 while the window is open; the minted session is exempt, not elevated.
select set_config('test.hash2', encode(extensions.gen_random_bytes(32), 'hex'), false);
select pg_temp.check(pg_temp.as_state('ADSR', 'aal1', null, format('select public.ads_sso_issue(%L, %L)', current_setting('test.hash2'), current_setting('test.chal'))) is null,
  'an Ads reviewer without a factor hands off at aal1 while the window is open');
select pg_temp.check((select aal = 'aal1' from public.ads_sso_grants where code_hash = current_setting('test.hash2')),
  'an Ads reviewer without a factor hands off at aal1 while the window is open; the grant records aal1');
update public.ads_sso_grants set used_at = now() where code_hash = current_setting('test.hash2');
select pg_temp.session('s_ads', 'ADSR', now() + interval '200 milliseconds', array['otp']);
select pg_temp.check(pg_temp.as_json('ADSR', 'aal1', current_setting('test.s_ads'), 'public.staff_second_factor_status() ->> ''handoff''') = '"aal1"'::jsonb
  and pg_temp.as_bool('ADSR', 'aal1', current_setting('test.s_ads'), 'public.ads_is_staff()'),
  'the minted Ads session is exempt like the account');
update public.platform_settings set jsonb_value = jsonb_build_object('enrol_by', (now() - interval '1 minute')::text) where key = 'staff_second_factor';
select pg_temp.check(not pg_temp.as_bool('ADSR', 'aal1', current_setting('test.s_ads'), 'public.ads_is_staff()')
  and pg_temp.as_bool('BIZA', 'aal1', current_setting('test.s_ok'), 'public.business_is_admin()'),
  'once the window closes the aal1 handoff is worth nothing, the aal2 one still is');
select set_config('test.hash3', encode(extensions.gen_random_bytes(32), 'hex'), false);
select pg_temp.check(pg_temp.as_state('ADSR', 'aal1', null, format('select public.ads_sso_issue(%L, %L)', current_setting('test.hash3'), current_setting('test.chal'))) = '42501'
  and current_setting('test.last_hint') = 'aal2'
  and pg_temp.as_state('ADM2', 'aal1', null, format('select public.platform_sso_issue(''business'', %L, %L)', current_setting('test.hash3'), current_setting('test.chal'))) = '42501',
  'after the deadline the handoff refuses Ads and Business staff without a factor, with hint aal2');
select pg_temp.check(pg_temp.as_state('WU', 'aal1', null, format('select public.platform_sso_issue(''business'', %L, %L)', encode(extensions.gen_random_bytes(32), 'hex'), current_setting('test.chal'))) is null,
  'a worker who holds no Business role still opens Business as a member');
select pg_temp.check(pg_temp.as_state('M', 'aal1', null, format('select public.ads_sso_issue(%L, %L)', current_setting('test.hash3'), current_setting('test.chal'))) is null
  and pg_temp.as_state('MF', 'aal1', null, format('select public.platform_sso_issue(''business'', %L, %L)', encode(extensions.gen_random_bytes(32), 'hex'), current_setting('test.chal'))) = '42501'
  and pg_temp.as_state('MF', 'aal2', null, format('select public.platform_sso_issue(''business'', %L, %L)', encode(extensions.gen_random_bytes(32), 'hex'), current_setting('test.chal'))) is null,
  'members hand off as before: freely without a factor, at aal2 with one');
update public.platform_settings set jsonb_value = jsonb_build_object('enrol_by', null) where key = 'staff_second_factor';

-- 6. RESET --------------------------------------------------------------------------------------------------------------------------
select pg_temp.check((select used_at is not null from public.mfa_reset_tokens where user_id = pg_temp.id('WF')),
  'the staff token that existed before the migration is spent');
select pg_temp.check(pg_temp.as_json('WF', 'aal1', null, 'public.request_mfa_reset()') @> '{"sent": false, "reason": "staff_contact_admin"}'::jsonb
  and pg_temp.as_json('ADM', 'aal1', null, 'public.request_mfa_reset()') @> '{"sent": false, "reason": "staff_contact_admin"}'::jsonb
  and pg_temp.as_json('FCEO', 'aal1', null, 'public.request_mfa_reset()') @> '{"sent": false, "reason": "staff_contact_admin"}'::jsonb
  and pg_temp.as_json('BIZA', 'aal1', null, 'public.request_mfa_reset()') @> '{"sent": false, "reason": "staff_contact_admin"}'::jsonb,
  'no staff account gets an e-mailed reset, the administrator at aal1 included (20261107191000)');
select pg_temp.check(not exists (select 1 from public.mfa_reset_tokens t where t.used_at is null and public.staff_account(t.user_id)),
  'and no staff account holds a live token');
select pg_temp.check(pg_temp.state_of(format('insert into public.mfa_reset_tokens (user_id, token_hash, expires_at) values (%L, %L, now() + interval ''30 minutes'')',
    pg_temp.id('ADM'), encode(extensions.gen_random_bytes(32), 'hex'))) = '42501' and current_setting('test.last_hint') = 'staff_contact_admin'
  and pg_temp.state_of(format('insert into public.mfa_reset_tokens (user_id, token_hash, expires_at) values (%L, %L, now() + interval ''30 minutes'')',
    pg_temp.id('FIN'), encode(extensions.gen_random_bytes(32), 'hex'))) = '42501',
  'whatever a future request body does, the table refuses a token for a staff account');
select set_config('test.mf_reset', pg_temp.as_json('MF', 'aal1', null, 'public.request_mfa_reset()')::text, false);
select pg_temp.check(current_setting('test.mf_reset')::jsonb @> '{"sent": true}'::jsonb
  or current_setting('test.mf_reset')::jsonb @> '{"sent": false, "reason": "mail_unavailable"}'::jsonb,
  'a member with a factor still asks for a reset (sent, or the mail is unavailable in this database)');
select pg_temp.check((select count(*) from public.mfa_reset_tokens where user_id = pg_temp.id('MF') and used_at is null) = 1,
  'and gets a token');
select pg_temp.check(pg_temp.as_json('M', 'aal1', null, 'public.request_mfa_reset()') @> '{"sent": false, "reason": "no_factor"}'::jsonb,
  'a member without a factor is told there is nothing to reset');
select pg_temp.check((public.redeem_mfa_reset(current_setting('test.old_token')) ->> 'ok') = 'false', 'the spent staff token is refused');
select pg_temp.check(exists (select 1 from auth.mfa_factors where user_id = pg_temp.id('WF') and status = 'verified'),
  'the spent staff token redeems nothing and the factor stays');
-- The administrator resets a colleague.
select pg_temp.check(pg_temp.as_state('ADM', 'aal1', null, format('select public.admin_reset_staff_mfa(%L, ''x'')', pg_temp.id('WF'))) = '42501',
  'the administrator at aal1 cannot reset anyone');
select pg_temp.check(pg_temp.as_json('ADM', 'aal2', null, format('public.admin_reset_staff_mfa(%L, ''x'')', pg_temp.id('WF'))) @> '{"ok": false, "reason": "no_code"}'::jsonb,
  'without a security code for staff_mfa nothing happens');
insert into public.platform_security_codes (key, code_hash) values ('staff_mfa', extensions.crypt('Correct-Horse-9', extensions.gen_salt('bf', 4)));
select pg_temp.check(pg_temp.as_json('ADM', 'aal2', null, format('public.admin_reset_staff_mfa(%L, ''wrong'')', pg_temp.id('WF'))) @> '{"ok": false, "reason": "invalid_code"}'::jsonb,
  'a wrong code is refused');
select pg_temp.check((select count(*) from public.platform_security_attempts where key = 'staff_mfa' and not succeeded) = 1
  and exists (select 1 from auth.mfa_factors where user_id = pg_temp.id('WF')),
  'a wrong code is counted and changes nothing');
select pg_temp.check(pg_temp.as_json('ADM', 'aal2', null, format('public.admin_reset_staff_mfa(%L, ''Correct-Horse-9'')', pg_temp.id('ADM'))) @> '{"ok": false, "reason": "self"}'::jsonb
  and pg_temp.as_json('ADM', 'aal2', null, format('public.admin_reset_staff_mfa(%L, ''Correct-Horse-9'')', pg_temp.id('MF'))) @> '{"ok": false, "reason": "not_staff"}'::jsonb
  and exists (select 1 from auth.mfa_factors where user_id = pg_temp.id('ADM')) and exists (select 1 from auth.mfa_factors where user_id = pg_temp.id('MF')),
  'never themself, never a member');
select pg_temp.check(pg_temp.as_state('WU', 'aal1', null, format('select public.admin_reset_staff_mfa(%L, ''Correct-Horse-9'')', pg_temp.id('WF'))) = '42501'
  and pg_temp.as_state('FCEO', 'aal2', null, format('select public.admin_reset_staff_mfa(%L, ''Correct-Horse-9'')', pg_temp.id('WF'))) = '42501',
  'a worker or a finance CEO cannot reset a colleague');
select pg_temp.check(pg_temp.as_json('ADM', 'aal2', null, format('public.admin_reset_staff_mfa(%L, ''Correct-Horse-9'')', pg_temp.id('WF'))) @> '{"ok": true, "factors_removed": 1}'::jsonb,
  'with the code the administrator resets a colleague');
select pg_temp.check(not exists (select 1 from auth.mfa_factors where user_id = pg_temp.id('WF'))
  and not exists (select 1 from auth.sessions where user_id = pg_temp.id('WF'))
  and exists (select 1 from public.financial_audit_logs where action = 'staff_mfa_reset' and entity_id = pg_temp.id('WF') and actor_id = pg_temp.id('ADM'))
  and exists (select 1 from public.notifications where user_id = pg_temp.id('WF') and type = 'security_alert'),
  'with the code the colleague''s factors and sessions are gone, audited and notified');
select pg_temp.check(pg_temp.as_bool('WF', 'aal1', 'none', 'public.worker_has_permission(''users'')'),
  'the colleague, now without a factor, works again while the window is open and enrols at the next sign-in');

-- 7. ROLLBACK -----------------------------------------------------------------------------------------------------------------------
savepoint before_rollback;
create or replace function public.staff_second_factor_ok() returns boolean
  language sql stable security definer set search_path = pg_catalog, public as $$ select auth.uid() is not null $$;
drop trigger if exists mfa_reset_tokens_refuse_staff on public.mfa_reset_tokens;
select pg_temp.check(pg_temp.as_bool('BIZA', 'aal1', null, 'public.business_is_admin()') and pg_temp.as_bool('ADM', 'aal1', null, 'public.is_admin()')
  and pg_temp.as_int('ADM', 'aal1', null, '(select count(*) from public.profiles_private)') = pg_temp.nprof(),
  'the documented rollback restores the previous answers');
rollback to savepoint before_rollback;
select pg_temp.check(not pg_temp.as_bool('ADM', 'aal1', null, 'public.is_admin()'), 'and the rule is back');

do $$ begin raise notice 'ALL STAFF SECOND FACTOR TESTS PASSED'; end $$;
rollback;
