-- HIMMIH Talent — authorization, no-external-apply, candidate privacy and pipeline tests.
-- Runs in BEGIN ... ROLLBACK on a DISPOSABLE database (supabase/tests/run_business_db_tests.sh).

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
grant execute on all functions in schema pg_temp to authenticated, service_role;

-- A: owner of a verified organization. R: its recruiter. H: its hiring manager. M: a plain member.
-- C, E: candidates. U: owner of an unverified organization. S: Business reviewer.
do $$
declare
  n text;
  v uuid;
begin
  foreach n in array array['A', 'R', 'H', 'M', 'C', 'E', 'U', 'S'] loop
    v := gen_random_uuid();
    perform set_config('test.' || n, v::text, false);
    insert into auth.users (id, email) values (v, lower(n) || '-' || left(v::text, 8) || '@talent-test.invalid');
    insert into public.profiles (id, full_name, profession) values (v, 'User ' || n, 'Engineer');
  end loop;
  insert into public.user_roles (user_id, business_role) values (pg_temp.id('S'), 'reviewer') on conflict (user_id) do update set business_role = 'reviewer';
  update public.business_settings set value = 'true' where key = 'business.enabled';
end $$;

select pg_temp.act('A'); set local role authenticated;
select set_config('test.OA', (public.business_create_organization('A Tech', 'A Tech Lda', 'COMPANY', 'PT', '123456789') ->> 'id'), false);
reset role;
select pg_temp.act('U'); set local role authenticated;
select set_config('test.OU', (public.business_create_organization('U Co', 'U Co Lda', 'COMPANY', 'PT', '501964843') ->> 'id'), false);
reset role;
-- Members and verification are set up directly: the core suite covers how they are reached.
insert into public.organization_members (organization_id, user_id, role) values
  (pg_temp.id('OA'), pg_temp.id('R'), 'RECRUITER'), (pg_temp.id('OA'), pg_temp.id('H'), 'HIRING_MANAGER'), (pg_temp.id('OA'), pg_temp.id('M'), 'MEMBER');
update public.organizations set verification_status = 'VERIFIED' where id = pg_temp.id('OA');

-- ── 1. Closed while the Talent flag is off ─────────────────────────────────────────────
select pg_temp.check((select bool_and(value = 'false'::jsonb) from public.business_settings where key = 'business.talent.enabled'), 'Talent starts OFF');
select pg_temp.act('R'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.business_talent_list_jobs(%L)$q$, pg_temp.id('OA')), 'Talent is not open yet');
select pg_temp.check((public.talent_list_open_jobs() ->> 'enabled')::boolean = false, 'public list closed');
reset role;
update public.business_settings set value = 'true' where key = 'business.talent.enabled';

-- ── 2. The legacy jobs board is gone ───────────────────────────────────────────────────
select pg_temp.check(to_regclass('public.jobs') is null, 'public.jobs dropped');
select pg_temp.check((select confrelid::regclass::text from pg_constraint where conname = 'saved_items_job_id_fkey') = 'talent_jobs', 'saved jobs reference Talent');

-- ── 3. Jobs: roles, validation, no external application path ───────────────────────────
select pg_temp.act('M'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.business_talent_list_jobs(%L)$q$, pg_temp.id('OA')), 'does not allow');
reset role;
select pg_temp.act('H'); set local role authenticated;
select pg_temp.check(jsonb_array_length(public.business_talent_list_jobs(pg_temp.id('OA'))) = 0, 'hiring manager reads jobs');
select pg_temp.expect_error(format($q$select public.business_talent_save_job(%L, null, 'Engineer', repeat('Build things. ', 5), 'FULL_TIME', 'HYBRID', 'PT')$q$, pg_temp.id('OA')), 'does not allow');
reset role;

select pg_temp.act('R'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.business_talent_save_job(%L, null, 'Engineer', 'Apply at https://careers.example.org/job/1 today please', 'FULL_TIME', 'HYBRID', 'PT')$q$, pg_temp.id('OA')), 'cannot contain links');
select pg_temp.expect_error(format($q$select public.business_talent_save_job(%L, null, 'Engineer', 'Send your CV to jobs@example.org and we will reply', 'FULL_TIME', 'HYBRID', 'PT')$q$, pg_temp.id('OA')), 'cannot contain links');
select pg_temp.expect_error(format($q$select public.business_talent_save_job(%L, null, 'Engineer', 'See www.example.org for the full job description now', 'FULL_TIME', 'HYBRID', 'PT')$q$, pg_temp.id('OA')), 'cannot contain links');
select pg_temp.expect_error(format($q$select public.business_talent_save_job(%L, null, 'Engineer', repeat('Build things. ', 5), 'FULL_TIME', 'HYBRID', 'PT', null, 5000, 3000, 'EUR', 'MONTH')$q$, pg_temp.id('OA')), 'salary');
select set_config('test.J1', (public.business_talent_save_job(pg_temp.id('OA'), null, 'Software Engineer', repeat('Build reliable software with us. ', 3),
  'FULL_TIME', 'HYBRID', 'PT', 'Lisboa', 2500, 3500, 'EUR', 'MONTH', true, true) ->> 'id'), false);
select set_config('test.J2', (public.business_talent_save_job(pg_temp.id('OA'), null, 'Designer', repeat('Design calm interfaces with us. ', 3),
  'PART_TIME', 'REMOTE', 'PT') ->> 'id'), false);
-- International mobility and requirements (20261005280000).
select public.business_talent_save_job(pg_temp.id('OA'), pg_temp.id('J1'), 'Software Engineer', repeat('Build reliable software with us. ', 3),
  'FULL_TIME', 'HYBRID', 'PT', 'Lisboa', 2500, 3500, 'EUR', 'MONTH', true, true, null,
  '{"accepts_foreign_candidates": true, "origin_country_codes": ["AO", "BR", "AO"], "min_experience_years": 3, "min_education": "BACHELOR",
    "languages": [{"language": "Português", "level": "C1"}, {"language": "English", "level": null}], "skills": ["TypeScript", "SQL", "typescript"]}'::jsonb);
reset role;
select pg_temp.check((select accepts_foreign_candidates and origin_country_codes = array['AO','BR'] and min_experience_years = 3
                        and min_education = 'BACHELOR' and jsonb_array_length(required_languages) = 2 and skills = array['TypeScript','SQL']
                      from public.talent_jobs where id = pg_temp.id('J1')), 'details saved, duplicates dropped');
set local role authenticated;
-- The editor still deployed (no p_details) keeps them.
select public.business_talent_save_job(pg_temp.id('OA'), pg_temp.id('J1'), 'Software Engineer', repeat('Build reliable software with us. ', 3),
  'FULL_TIME', 'HYBRID', 'PT', 'Lisboa', 2500, 3500, 'EUR', 'MONTH', true, true);
reset role;
select pg_temp.check((select min_experience_years = 3 and cardinality(skills) = 2 from public.talent_jobs where id = pg_temp.id('J1')), 'old editor keeps details');
set local role authenticated;
select pg_temp.expect_error(format($q$select public.business_talent_save_job(%L, null, 'Engineer', repeat('Build things. ', 5), 'FULL_TIME', 'HYBRID', 'PT', p_details => '{"skills": ["a","b","c","d","e","f","g","h","i"]}'::jsonb)$q$, pg_temp.id('OA')), 'at most 8');
select pg_temp.expect_error(format($q$select public.business_talent_save_job(%L, null, 'Engineer', repeat('Build things. ', 5), 'FULL_TIME', 'HYBRID', 'PT', p_details => '{"skills": ["see www.jobs.example"]}'::jsonb)$q$, pg_temp.id('OA')), 'cannot contain links');
select pg_temp.expect_error(format($q$select public.business_talent_save_job(%L, null, 'Engineer', repeat('Build things. ', 5), 'FULL_TIME', 'HYBRID', 'PT', p_details => '{"min_experience_years": 41}'::jsonb)$q$, pg_temp.id('OA')), '0 to 40');
select pg_temp.expect_error(format($q$select public.business_talent_save_job(%L, null, 'Engineer', repeat('Build things. ', 5), 'FULL_TIME', 'HYBRID', 'PT', p_details => '{"languages": [{"language": "Kimbundu", "level": "EXPERT"}]}'::jsonb)$q$, pg_temp.id('OA')), 'languages');
select pg_temp.expect_error(format($q$select public.business_talent_save_job(%L, null, 'Engineer', repeat('Build things. ', 5), 'FULL_TIME', 'HYBRID', 'PT', p_details => '{"origin_country_codes": ["angola"], "accepts_foreign_candidates": true}'::jsonb)$q$, pg_temp.id('OA')), 'mobility');
-- Countries of origin are dropped when foreign candidates are not accepted.
select set_config('test.J3', (public.business_talent_save_job(pg_temp.id('OA'), null, 'Local role', repeat('Work with our local team. ', 3), 'FULL_TIME', 'ONSITE', 'PT',
  p_details => '{"accepts_foreign_candidates": false, "origin_country_codes": ["AO"]}'::jsonb) ->> 'id'), false);
reset role;
select pg_temp.check((select accepts_foreign_candidates = false and origin_country_codes = '{}' from public.talent_jobs where id = pg_temp.id('J3')), 'origins need foreign candidates');
set local role authenticated;
-- A draft is not public and cannot be applied to.
select pg_temp.check(public.talent_get_public_job(pg_temp.id('J1')) is null, 'draft is not public');
select public.business_talent_set_job_status(pg_temp.id('OA'), pg_temp.id('J1'), 'OPEN');
select public.business_talent_set_job_status(pg_temp.id('OA'), pg_temp.id('J2'), 'OPEN');
select pg_temp.expect_error(format($q$select public.business_talent_set_job_status(%L, %L, 'DRAFT')$q$, pg_temp.id('OA'), pg_temp.id('J1')), 'cannot change to that status');
-- Another organization's job id is "not found".
select pg_temp.expect_error(format($q$select public.business_talent_set_job_status(%L, %L, 'CLOSED')$q$, pg_temp.id('OA'), gen_random_uuid()), 'not found');
reset role;
-- The constraint holds even for a direct (service) write.
select pg_temp.expect_error(format($q$update public.talent_jobs set description = 'Apply at https://x.example.org/apply right now please' where id = %L$q$, pg_temp.id('J1')), 'talent_jobs_no_external_apply');

-- Unverified organizations can draft but not publish.
select pg_temp.act('U'); set local role authenticated;
select set_config('test.JU', (public.business_talent_save_job(pg_temp.id('OU'), null, 'Helper', repeat('Help people settle in Portugal. ', 3), 'CONTRACT', 'ONSITE', 'PT') ->> 'id'), false);
select pg_temp.expect_error(format($q$select public.business_talent_set_job_status(%L, %L, 'OPEN')$q$, pg_temp.id('OU'), pg_temp.id('JU')), 'verify your organization');
select pg_temp.expect_error(format($q$select public.business_talent_list_jobs(%L)$q$, pg_temp.id('OA')), 'not found');
reset role;

-- ── 4. Candidates apply only through HIMMIH, with their own CV ─────────────────────────
-- Applying needs a Professional Profile (20261004230000); C and E create a minimal one.
select pg_temp.act('C'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.talent_apply(%L)$q$, pg_temp.id('J1')), 'Professional Profile');
select public.talent_profile_save(null, '{"full_name": "User C", "headline": "Engineer"}'::jsonb);
reset role;
select pg_temp.act('E'); set local role authenticated;
select public.talent_profile_save(null, '{"full_name": "User E"}'::jsonb);
reset role;
select pg_temp.act('M'); set local role authenticated;
select public.talent_profile_save(null, '{}'::jsonb);
reset role;
select pg_temp.act('C'); set local role authenticated;
select pg_temp.check(jsonb_array_length(public.talent_list_open_jobs() -> 'jobs') = 2, 'two open jobs listed');
select pg_temp.check(jsonb_array_length(public.talent_list_open_jobs('PT', 'REMOTE') -> 'jobs') = 1, 'workplace filter');
select pg_temp.check(jsonb_array_length(public.talent_list_open_jobs(null, null, 'software') -> 'jobs') = 1, 'title search');
select pg_temp.check(jsonb_array_length(public.talent_list_open_jobs(null, null, '%') -> 'jobs') = 0, 'search wildcards are literal');
select pg_temp.check((public.talent_get_public_job(pg_temp.id('J1')) -> 'organization' ->> 'verified')::boolean, 'public job shows verified organization');
select pg_temp.check(position('123456789' in public.talent_get_public_job(pg_temp.id('J1'))::text) = 0, 'no tax ID in public job');
select pg_temp.check((public.talent_get_public_job(pg_temp.id('J1')) ->> 'min_education') = 'BACHELOR'
                     and (public.talent_get_public_job(pg_temp.id('J1')) -> 'skills') = '["TypeScript", "SQL"]'::jsonb
                     and (public.talent_get_public_job(pg_temp.id('J1')) -> 'origin_country_codes') = '["AO", "BR"]'::jsonb, 'candidates see the requirements');
-- Someone else's CV key is refused.
select pg_temp.expect_error(format($q$select public.talent_apply(%L, 'Hello', 'private/talent-cv/%s/%s.pdf')$q$, pg_temp.id('J1'), pg_temp.id('E'), gen_random_uuid()), 'upload your CV again');
select pg_temp.expect_error(format($q$select public.talent_apply(%L, 'Hello', 'private/avatars/%s/x.pdf')$q$, pg_temp.id('J1'), pg_temp.id('C')), 'upload your CV again');
select set_config('test.AC', (public.talent_apply(pg_temp.id('J1'), 'I would love to join.', format('private/talent-cv/%s/%s.pdf', pg_temp.id('C'), gen_random_uuid())) ->> 'id'), false);
select pg_temp.expect_error(format($q$select public.talent_apply(%L, 'Again')$q$, pg_temp.id('J1')), 'already applied');
select pg_temp.check((public.talent_get_public_job(pg_temp.id('J1')) -> 'my_application' ->> 'stage') = 'APPLIED', 'candidate sees own application');
-- Candidates see only their own application rows, never the team's notes or events.
select pg_temp.check((select count(*) from public.talent_applications) = 1, 'candidate sees one application');
select pg_temp.check((select count(*) from public.talent_application_events) = 0, 'candidate sees no history rows');
select pg_temp.check((select count(*) from public.talent_jobs) = 2, 'candidate reads only the two open jobs, never the draft');
select pg_temp.expect_error($q$update public.talent_applications set stage = 'HIRED'$q$, 'permission denied');
reset role;

select pg_temp.act('E'); set local role authenticated;
select set_config('test.AE', (public.talent_apply(pg_temp.id('J1'), null, null) ->> 'id'), false);
select pg_temp.check((select count(*) from public.talent_applications) = 1, 'E sees only E''s application');
select pg_temp.expect_error(format($q$select public.talent_withdraw_application(%L)$q$, pg_temp.id('AC')), 'not found');
reset role;

-- Saved jobs, search and the public columns of an open job.
select pg_temp.act('C'); set local role authenticated;
select pg_temp.check((select count(*) from public.talent_jobs) = 2, 'members read open jobs (public columns)');
select pg_temp.expect_error($q$select created_by from public.talent_jobs$q$, 'permission denied');
select pg_temp.expect_error($q$select applications_count from public.talent_jobs$q$, 'permission denied');
reset role;
insert into public.saved_items (user_id, item_type, job_id) values (pg_temp.id('C'), 'job', pg_temp.id('J1'));
select pg_temp.check((select count(*) from public.search_documents where entity_type = 'job' and entity_id = pg_temp.id('J1') and deleted_at is null and link_path = '/jobs/' || pg_temp.id('J1')) = 1, 'open job is searchable');
select pg_temp.check((select count(*) from public.search_documents where entity_type = 'job' and entity_id = pg_temp.id('JU') and deleted_at is null) = 0, 'draft job is not searchable');

-- Members cannot apply to their own organization.
select pg_temp.act('M'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.talent_apply(%L)$q$, pg_temp.id('J1')), 'own organization');
reset role;

-- ── 5. Pipeline, notes, interviews, CV access ──────────────────────────────────────────
select pg_temp.act('H'); set local role authenticated;
select pg_temp.check(jsonb_array_length(public.business_talent_list_applications(pg_temp.id('OA'))) = 2, 'team sees both applications');
select pg_temp.check(position('@' in public.business_talent_list_applications(pg_temp.id('OA'))::text) = 0, 'no candidate e-mail in listings');
select public.business_talent_move_application(pg_temp.id('OA'), pg_temp.id('AC'), 'SCREENING');
select public.business_talent_add_note(pg_temp.id('OA'), pg_temp.id('AC'), 'Strong portfolio.');
select pg_temp.expect_error(format($q$select public.business_talent_move_application(%L, %L, 'WITHDRAWN')$q$, pg_temp.id('OA'), pg_temp.id('AC')), 'invalid stage');
-- Hiring managers review but do not schedule.
select pg_temp.expect_error(format($q$select public.business_talent_schedule_interview(%L, %L, now() + interval '2 days', 45, 'VIDEO')$q$, pg_temp.id('OA'), pg_temp.id('AC')), 'does not allow');
select pg_temp.check(public.business_talent_cv_key(pg_temp.id('OA'), pg_temp.id('AC')) like 'private/talent-cv/%', 'reviewer gets the CV key');
select pg_temp.expect_error(format($q$select public.business_talent_cv_key(%L, %L)$q$, pg_temp.id('OA'), pg_temp.id('AE')), 'not found');
reset role;

select pg_temp.act('R'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.business_talent_schedule_interview(%L, %L, now() - interval '1 day', 45, 'VIDEO')$q$, pg_temp.id('OA'), pg_temp.id('AC')), 'next 180 days');
select set_config('test.I1', (public.business_talent_schedule_interview(pg_temp.id('OA'), pg_temp.id('AC'), now() + interval '2 days', 45, 'VIDEO', 'Video call; the link is in HIMMIH messages.') ->> 'id'), false);
select pg_temp.check((public.business_talent_get_application(pg_temp.id('OA'), pg_temp.id('AC')) ->> 'stage') = 'INTERVIEW', 'scheduling moves to INTERVIEW');
select pg_temp.check(jsonb_array_length(public.business_talent_get_application(pg_temp.id('OA'), pg_temp.id('AC')) -> 'notes') = 1, 'recruiter sees notes');
select pg_temp.check(public.business_talent_get_application(pg_temp.id('OA'), pg_temp.id('AC')) -> 'events' @> '[{"kind": "CV_VIEWED"}]', 'CV access recorded');
select public.business_talent_move_application(pg_temp.id('OA'), pg_temp.id('AE'), 'REJECTED');
select pg_temp.expect_error(format($q$select public.business_talent_move_application(%L, %L, 'OFFER')$q$, pg_temp.id('OA'), pg_temp.id('AE')), 'already closed');
select pg_temp.check((public.business_talent_summary(pg_temp.id('OA')) -> 'applications' ->> 'INTERVIEW')::int = 1, 'summary counts stages');
reset role;

-- The candidate sees the interview and the outcome, never the notes.
select pg_temp.act('C'); set local role authenticated;
select pg_temp.check(jsonb_array_length(public.talent_my_applications() -> 0 -> 'interviews') = 1, 'candidate sees the interview');
select pg_temp.check(position('Strong portfolio' in public.talent_my_applications()::text) = 0, 'candidate never sees team notes');
select pg_temp.check((select count(*) from public.talent_notes) = 0, 'candidate reads no notes');
select public.talent_withdraw_application(pg_temp.id('AC'));
select pg_temp.check((public.talent_my_applications() -> 0 ->> 'stage') = 'WITHDRAWN', 'withdrawn');
select pg_temp.check((public.talent_my_applications() -> 0 -> 'interviews') = '[]'::jsonb, 'withdrawal cancels interviews');
reset role;
select pg_temp.check((select count(*) from public.notifications where user_id = pg_temp.id('C') and type = 'talent_application') = 1, 'candidate notified of the interview');
select pg_temp.check((select count(*) from public.notifications where user_id = pg_temp.id('E') and link_path = '/jobs/applications') = 1, 'rejection notified');

-- ── 6. History is append-only, and account erasure still works ─────────────────────────
select pg_temp.expect_error($q$update public.talent_application_events set kind = 'APPLIED'$q$, 'append-only');
select pg_temp.expect_error($q$delete from public.talent_application_events$q$, 'append-only');
delete from public.profiles where id = pg_temp.id('E');
delete from auth.users where id = pg_temp.id('E');
select pg_temp.check((select count(*) from public.talent_applications where id = pg_temp.id('AE')) = 0, 'erased candidate''s application is gone');

-- Closing a job removes it from the public list.
select pg_temp.act('R'); set local role authenticated;
select public.business_talent_set_job_status(pg_temp.id('OA'), pg_temp.id('J2'), 'CLOSED');
reset role;
select pg_temp.act('C'); set local role authenticated;
select pg_temp.check(jsonb_array_length(public.talent_list_open_jobs() -> 'jobs') = 1, 'closed job leaves the public list');
select pg_temp.check((select count(*) from public.talent_jobs) = 1, 'closed job is no longer readable by members');
reset role;
select pg_temp.check((select deleted_at is not null from public.search_documents where entity_type = 'job' and entity_id = pg_temp.id('J2')), 'closed job leaves search');

set local role anon;
select pg_temp.expect_error($q$select public.talent_list_open_jobs()$q$, 'permission denied');
reset role;

do $$ begin raise notice 'ALL TALENT AUTHORIZATION TESTS PASSED'; end $$;
rollback;
