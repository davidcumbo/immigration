-- HIMMIH Talent — jobs of verified organizations only, and the stronger no-external-apply pattern
-- (20261107195100_himmih_business_talent_hardening.sql).
--
--   psql "$BUSINESS_TEST_DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/business_talent_hardening.sql
--
-- Runs in BEGIN ... ROLLBACK on a DISPOSABLE database (the one run_business_db_tests.sh leaves behind) —
-- never production. Reaching "ALL TALENT HARDENING TESTS PASSED" means every case held.

\set QUIET on
\pset tuples_only on
\pset format unaligned
begin;

create function pg_temp.act(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(current_setting('test.' || p_user, true), ''), true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', current_setting('test.' || p_user, true), 'role', 'authenticated', 'aal', 'aal2')::text, true);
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
create function pg_temp.listed(p_job text) returns boolean language sql as $$
  select exists (select 1 from jsonb_array_elements(public.talent_list_open_jobs() -> 'jobs') j where j ->> 'id' = current_setting('test.' || p_job))
$$;
grant execute on all functions in schema pg_temp to anon, authenticated, service_role;

-- A: owner of a verified organization. R: its recruiter. C: a candidate.
do $$
declare n text; v uuid;
begin
  foreach n in array array['A', 'R', 'C'] loop
    v := gen_random_uuid();
    perform set_config('test.' || n, v::text, false);
    insert into auth.users (id, email) values (v, lower(n) || '-' || left(v::text, 8) || '@talent-hardening.invalid');
    insert into public.profiles (id, full_name, profession) values (v, 'User ' || n, 'Engineer');
  end loop;
  update public.business_settings set value = 'true' where key in ('business.enabled', 'business.talent.enabled');
end $$;
select pg_temp.act('A'); set local role authenticated;
select set_config('test.OA', (public.business_create_organization('A Tech', 'A Tech Lda', 'COMPANY', 'PT', '123456789') ->> 'id'), false);
reset role;
insert into public.organization_members (organization_id, user_id, role) values (pg_temp.id('OA'), pg_temp.id('R'), 'RECRUITER');
update public.organizations set verification_status = 'VERIFIED' where id = pg_temp.id('OA');

-- ── 2. No way out of talent_apply() ──────────────────────────────────────────────────────────
select pg_temp.act('R'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.business_talent_save_job(%L, null, 'Engineer', 'Apply at careers.acme.com/jobs today please', 'FULL_TIME', 'HYBRID', 'PT')$q$, pg_temp.id('OA')), 'cannot contain links');
select pg_temp.expect_error(format($q$select public.business_talent_save_job(%L, null, 'Engineer', 'Send your CV via wa.me/351912345678 today', 'FULL_TIME', 'HYBRID', 'PT')$q$, pg_temp.id('OA')), 'cannot contain links');
select pg_temp.expect_error(format($q$select public.business_talent_save_job(%L, null, 'Engineer', 'Questions? Write to t.me/acmejobs any time you like', 'FULL_TIME', 'HYBRID', 'PT')$q$, pg_temp.id('OA')), 'cannot contain links');
select pg_temp.expect_error(format($q$select public.business_talent_save_job(%L, null, 'Engineer', repeat('Build things. ', 5), 'FULL_TIME', 'HYBRID', 'PT', p_details => '{"skills": ["bit.ly/acme"]}'::jsonb)$q$, pg_temp.id('OA')), 'cannot contain links');
-- Ordinary technical text still saves.
select set_config('test.J1', (public.business_talent_save_job(pg_temp.id('OA'), null, 'Software Engineer',
  'Experience with ASP.NET and C# required for this role; Node.js/Express is a plus.', 'FULL_TIME', 'HYBRID', 'PT',
  p_details => '{"skills": ["ASP.NET/C#", "Node.js"]}'::jsonb) ->> 'id'), false);
select public.business_talent_set_job_status(pg_temp.id('OA'), pg_temp.id('J1'), 'OPEN');
reset role;
select pg_temp.check(not has_function_privilege('authenticated', 'public.talent_text_has_external_contact(text)', 'execute')
                     and not has_function_privilege('anon', 'public.talent_text_has_external_contact(text)', 'execute'), 'the pattern helper is internal');

-- ── 1. Jobs of verified organizations only ────────────────────────────────────────────────────
select pg_temp.act('C'); set local role authenticated;
select public.talent_profile_save(null, '{"full_name": "User C", "headline": "Engineer"}'::jsonb);
select pg_temp.check(pg_temp.listed('J1'), 'a verified organization''s job is listed');
reset role;

-- Staff rejection (or a tax-ID change) takes the verification away: the job is paused and hidden at once.
update public.organizations set verification_status = 'REJECTED' where id = pg_temp.id('OA');
select pg_temp.check((select status from public.talent_jobs where id = pg_temp.id('J1')) = 'PAUSED', 'losing verification pauses the open jobs');
select pg_temp.check((select count(*) from public.organization_audit_logs where organization_id = pg_temp.id('OA') and action = 'verification.jobs_paused') = 1, 'the pause is audited');
-- Even a job forced back to OPEN is not public while the organization is unverified.
update public.talent_jobs set status = 'OPEN' where id = pg_temp.id('J1');
select pg_temp.check(not public.talent_job_publicly_open(pg_temp.id('OA'), 'OPEN', null), 'the predicate requires verification');
select pg_temp.act('C'); set local role authenticated;
select pg_temp.check(not pg_temp.listed('J1'), 'the job is not listed');
select pg_temp.check(public.talent_get_public_job(pg_temp.id('J1')) is null, 'the job page is gone');
select pg_temp.check((select count(*) from public.talent_jobs where id = pg_temp.id('J1')) = 0, 'the public read policy hides it');
select pg_temp.expect_error(format($q$select public.talent_apply(%L)$q$, pg_temp.id('J1')), 'no longer accepting');
reset role;
set local role anon;
select pg_temp.check(public.talent_get_public_job(pg_temp.id('J1')) is null, 'anonymous readers do not see it');
reset role;
-- The team still reads its job and cannot publish until verified again.
update public.talent_jobs set status = 'PAUSED' where id = pg_temp.id('J1');
select pg_temp.act('R'); set local role authenticated;
select pg_temp.check(jsonb_array_length(public.business_talent_list_jobs(pg_temp.id('OA'))) = 1, 'the recruiter still reads the job');
select pg_temp.expect_error(format($q$select public.business_talent_set_job_status(%L, %L, 'OPEN')$q$, pg_temp.id('OA'), pg_temp.id('J1')), 'verify your organization');
reset role;
-- Verified again: the team re-opens it and candidates see it.
update public.organizations set verification_status = 'VERIFIED' where id = pg_temp.id('OA');
select pg_temp.act('R'); set local role authenticated;
select public.business_talent_set_job_status(pg_temp.id('OA'), pg_temp.id('J1'), 'OPEN');
reset role;
select pg_temp.act('C'); set local role authenticated;
select pg_temp.check(pg_temp.listed('J1'), 'listed again once verified');
select pg_temp.check((public.talent_apply(pg_temp.id('J1')) ->> 'id') is not null, 'candidates apply again');
reset role;

do $$ begin raise notice 'ALL TALENT HARDENING TESTS PASSED'; end $$;
rollback;
