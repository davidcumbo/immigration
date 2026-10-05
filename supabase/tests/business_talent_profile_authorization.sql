-- HIMMIH Talent Profile ("Perfil Profissional") — ownership, validation, concurrency, privacy by
-- audience, recruiter access and application snapshots. BEGIN ... ROLLBACK, disposable database.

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

-- C: candidate. D: another member. A: owner of organization OA (with job J). B: owner of OB.
-- H: hiring manager in OA. M: plain member of OA.
do $$
declare
  n text;
  v uuid;
begin
  foreach n in array array['C', 'D', 'A', 'B', 'H', 'M'] loop
    v := gen_random_uuid();
    perform set_config('test.' || n, v::text, false);
    insert into auth.users (id, email) values (v, lower(n) || '-' || left(v::text, 8) || '@profile-test.invalid');
    insert into public.profiles (id, full_name, avatar_url) values (v, 'User ' || n, '/media/avatars/' || v || '/a.jpg');
  end loop;
  update public.business_settings set value = 'true' where key in ('business.enabled', 'business.talent.enabled');
end $$;

select pg_temp.act('A'); set local role authenticated;
select set_config('test.OA', (public.business_create_organization('A Tech', 'A Tech Lda', 'COMPANY', 'PT', '123456789') ->> 'id'), false);
reset role;
select pg_temp.act('B'); set local role authenticated;
select set_config('test.OB', (public.business_create_organization('B Co', 'B Co Lda', 'COMPANY', 'PT', '501964843') ->> 'id'), false);
reset role;
insert into public.organization_members (organization_id, user_id, role) values
  (pg_temp.id('OA'), pg_temp.id('H'), 'HIRING_MANAGER'), (pg_temp.id('OA'), pg_temp.id('M'), 'MEMBER');
update public.organizations set verification_status = 'VERIFIED' where id = pg_temp.id('OA');
select pg_temp.act('A'); set local role authenticated;
select set_config('test.J', (public.business_talent_save_job(pg_temp.id('OA'), null, 'Engineer', repeat('Build reliable software. ', 3), 'FULL_TIME', 'REMOTE', 'PT') ->> 'id'), false);
select public.business_talent_set_job_status(pg_temp.id('OA'), pg_temp.id('J'), 'OPEN');
reset role;

-- ── 1. Create with almost nothing; edit; sections ─────────────────────────────────────
select pg_temp.act('C'); set local role authenticated;
select pg_temp.check(public.talent_profile_get_mine() is null, 'no profile yet');
select set_config('test.V', (public.talent_profile_save(null, '{}'::jsonb) ->> 'version'), false);
select pg_temp.check((public.talent_profile_get_mine() ->> 'visibility') = 'recruiters', 'default visibility is recruiters');
select pg_temp.check((public.talent_profile_get_mine() ->> 'phone_visibility') = 'hidden', 'contact hidden by default');
-- A second create without the version is a conflict, not a duplicate.
select pg_temp.expect_error($q$select public.talent_profile_save(null, '{}'::jsonb)$q$, 'changed in another window');
select set_config('test.V', (public.talent_profile_save(current_setting('test.V')::int, $j${
  "full_name": "Fatima Diallo", "headline": "Portuguese teacher", "summary": "Five years teaching.",
  "phone": "+351 912 345 678", "phone_visibility": "recruiters",
  "professional_email": "fatima@example.org", "email_visibility": "public",
  "address": "Rua A, Lisboa", "address_visibility": "hidden",
  "city": "Lisboa", "country_code": "PT", "linkedin_url": "https://www.linkedin.com/in/fatima",
  "target_country_codes": ["PT", "ES"], "open_to_relocation": true, "remote_availability": "hybrid", "needs_visa_sponsorship": false,
  "references_visibility": "recruiters", "template_id": "modern", "accent": "navy", "photo_source": "himmih",
  "hidden_sections": ["interests"], "visibility": "recruiters", "status": "active"
}$j$::jsonb, $j${
  "experiences": [{"job_title": "Teacher", "company": "Escola Dakar", "start_year": 2019, "start_month": 9, "is_current": true, "description": "Taught Portuguese."},
                  {"company": "Freelance", "start_year": 2017, "end_year": 2019}],
  "education": [{"qualification": "BA Languages", "institution": "UCAD", "end_year": 2017}],
  "certificates": [{"name": "CELTA", "issuer": "Cambridge", "issue_year": 2020, "credential_url": "https://cert.example.org/x"}],
  "skills": [{"name": "Teaching", "level": 5}, {"name": "Excel"}],
  "languages": [{"language": "Português", "level": "C2"}, {"language": "Wolof", "level": "NATIVE"}],
  "characteristics": [{"label": "Teamwork"}], "interests": [{"label": "Travel"}],
  "references": [{"name": "Dr. Ndiaye", "position": "Director", "email": "ndiaye@example.org"}]
}$j$::jsonb) ->> 'version'), false);
select pg_temp.check(jsonb_array_length(public.talent_profile_get_mine() -> 'experiences') = 2, 'two experiences');
select pg_temp.check((public.talent_profile_get_mine() -> 'experiences' -> 0 ->> 'job_title') = 'Teacher', 'order kept');
select pg_temp.check((public.talent_profile_get_mine() ->> 'template_id') = 'modern', 'template saved');
select pg_temp.check((public.talent_profile_get_mine() ->> 'photo') = '/media/avatars/' || pg_temp.id('C') || '/a.jpg', 'HIMMIH photo resolved');
-- Only changed sections are sent: skills alone; experiences stay.
select set_config('test.V', (public.talent_profile_save(current_setting('test.V')::int,
  (public.talent_profile_get_mine() - 'experiences' - 'education'), '{"skills": [{"name": "Teaching", "level": 4}]}'::jsonb) ->> 'version'), false);
select pg_temp.check(jsonb_array_length(public.talent_profile_get_mine() -> 'experiences') = 2, 'untouched sections stay');
select pg_temp.check((public.talent_profile_get_mine() -> 'skills' -> 0 ->> 'level')::int = 4, 'skill edited');
-- Delete an experience, reorder the rest.
select set_config('test.V', (public.talent_profile_save(current_setting('test.V')::int, public.talent_profile_get_mine(),
  '{"experiences": [{"company": "Freelance", "start_year": 2017}]}'::jsonb) ->> 'version'), false);
select pg_temp.check(jsonb_array_length(public.talent_profile_get_mine() -> 'experiences') = 1, 'experience deleted');
-- Stale version refused.
select pg_temp.expect_error($q$select public.talent_profile_save(1, '{}'::jsonb)$q$, 'changed in another window');

-- ── 2. Validation ──────────────────────────────────────────────────────────────────────
select pg_temp.expect_error(format($q$select public.talent_profile_save(%s, '{"linkedin_url": "javascript:alert(1)"}'::jsonb)$q$, current_setting('test.V')), 'LinkedIn');
select pg_temp.expect_error(format($q$select public.talent_profile_save(%s, '{"linkedin_url": "https://evil.example/linkedin.com/x"}'::jsonb)$q$, current_setting('test.V')), 'LinkedIn');
select pg_temp.expect_error(format($q$select public.talent_profile_save(%s, '{"portfolio_url": "http://insecure.example.org"}'::jsonb)$q$, current_setting('test.V')), 'https');
select pg_temp.expect_error(format($q$select public.talent_profile_save(%s, '{"portfolio_url": "https://user@evil.example.org"}'::jsonb)$q$, current_setting('test.V')), 'https');
select pg_temp.expect_error(format($q$select public.talent_profile_save(%s, '{}'::jsonb, '{"certificates": [{"name": "X", "credential_url": "data:text/html,x"}]}'::jsonb)$q$, current_setting('test.V')), 'credential link');
select pg_temp.expect_error(format($q$select public.talent_profile_save(%s, '{"photo_source": "upload", "photo_url": "/media/talent-photos/%s/%s.jpg"}'::jsonb)$q$, current_setting('test.V'), pg_temp.id('D'), gen_random_uuid()), 'upload the photo again');
select pg_temp.expect_error(format($q$select public.talent_profile_save(%s, '{"headline": "%s"}'::jsonb)$q$, current_setting('test.V'), repeat('x', 101)), 'too long');
select pg_temp.expect_error(format($q$select public.talent_profile_save(%s, '{"template_id": "<script>"}'::jsonb)$q$, current_setting('test.V')), 'not valid');
select pg_temp.expect_error(format($q$select public.talent_profile_save(%s, '{"visibility": "everyone"}'::jsonb)$q$, current_setting('test.V')), 'not valid');
select pg_temp.expect_error(format($q$select public.talent_profile_save(%s, '{"target_country_codes": ["pt"]}'::jsonb)$q$, current_setting('test.V')), 'countries');
select pg_temp.expect_error(format($q$select public.talent_profile_save(%s, '{}'::jsonb, '{"skills": %s}'::jsonb)$q$, current_setting('test.V'),
  (select jsonb_agg(jsonb_build_object('name', 'S' || g)) from generate_series(1, 41) g)), 'too many entries');
select pg_temp.expect_error(format($q$select public.talent_profile_save(%s, '{}'::jsonb, '{"experiences": [{"description": "no title or company"}]}'::jsonb)$q$, current_setting('test.V')), 'not valid');
select pg_temp.expect_error(format($q$select public.talent_profile_save(%s, '{}'::jsonb, '{"languages": [{"language": "Pt", "level": "EXPERT"}]}'::jsonb)$q$, current_setting('test.V')), 'not valid');
select pg_temp.expect_error(format($q$select public.talent_profile_save(%s, '{"accent": "gold"}'::jsonb)$q$, current_setting('test.V')), 'not valid');
select pg_temp.expect_error(format($q$select public.talent_profile_save(%s, '{"template_id": "af_unknown"}'::jsonb)$q$, current_setting('test.V')), 'not valid');
-- A style dropped from the catalogue (20261005230000) is refused.
select pg_temp.expect_error(format($q$select public.talent_profile_save(%s, '{"template_id": "eu_nordic"}'::jsonb)$q$, current_setting('test.V')), 'not valid');
-- The first drafts' African ids were renamed (20261005240000) and are refused too.
select pg_temp.expect_error(format($q$select public.talent_profile_save(%s, '{"template_id": "af_kente"}'::jsonb)$q$, current_setting('test.V')), 'not valid');
select pg_temp.expect_error(format($q$select public.talent_profile_save(%s, '{"template_id": "us_academic"}'::jsonb)$q$, current_setting('test.V')), 'not valid');
-- A failed save changes nothing.
select pg_temp.check((public.talent_profile_get_mine() ->> 'version')::int = current_setting('test.V')::int, 'failed saves do not bump the version');
-- The regional styles and their colours save (20261005220000 … 20261005250000).
select set_config('test.V', (public.talent_profile_save(current_setting('test.V')::int,
  public.talent_profile_get_mine() || '{"template_id": "af_panfilo", "accent": "earth"}'::jsonb) ->> 'version'), false);
select pg_temp.check((public.talent_profile_get_mine() ->> 'template_id') = 'af_panfilo' and (public.talent_profile_get_mine() ->> 'accent') = 'earth', 'African style and colour saved');
select set_config('test.V', (public.talent_profile_save(current_setting('test.V')::int,
  public.talent_profile_get_mine() || '{"template_id": "eu_swiss", "accent": "indigo"}'::jsonb) ->> 'version'), false);
select pg_temp.check((public.talent_profile_get_mine() ->> 'template_id') = 'eu_swiss', 'European style saved');
select set_config('test.V', (public.talent_profile_save(current_setting('test.V')::int,
  public.talent_profile_get_mine() || '{"template_id": "af_empunu", "accent": "blue"}'::jsonb) ->> 'version'), false);
select pg_temp.check((public.talent_profile_get_mine() ->> 'template_id') = 'af_empunu', 'Empunú saved (20261005250000)');
select set_config('test.V', (public.talent_profile_save(current_setting('test.V')::int,
  public.talent_profile_get_mine() || '{"template_id": "modern", "accent": "navy"}'::jsonb) ->> 'version'), false);
-- No direct writes.
select pg_temp.expect_error($q$update public.talent_profiles set visibility = 'public'$q$, 'permission denied');
select pg_temp.expect_error($q$insert into public.talent_profile_skills (profile_id, name) select id, 'x' from public.talent_profiles$q$, 'permission denied');
select pg_temp.expect_error($q$select public.talent_profile_json(gen_random_uuid(), 'owner')$q$, 'permission denied');
reset role;

-- ── 3. Nobody else reads it ────────────────────────────────────────────────────────────
select pg_temp.act('D'); set local role authenticated;
select pg_temp.check((select count(*) from public.talent_profiles) = 0, 'another member sees no profile rows');
select pg_temp.check((select count(*) from public.talent_profile_references) = 0, 'another member sees no references');
select pg_temp.check(public.talent_profile_get_public((select id from public.talent_profiles where false) ) is null, 'null id');
reset role;
select set_config('test.P', (select id::text from public.talent_profiles where user_id = pg_temp.id('C')), false);
select pg_temp.act('D'); set local role authenticated;
select pg_temp.check(public.talent_profile_get_public(pg_temp.id('P')) is null, 'recruiters-only profile is not public');
reset role;
set local role anon;
select pg_temp.expect_error(format($q$select public.talent_profile_get_public(%L)$q$, pg_temp.id('P')), 'permission denied');
reset role;

-- ── 4. Applying snapshots the profile, filtered for recruiters ─────────────────────────
select pg_temp.act('C'); set local role authenticated;
select set_config('test.APP', (public.talent_apply(pg_temp.id('J'), 'Hello') ->> 'id'), false);
reset role;
select pg_temp.act('H'); set local role authenticated;
select pg_temp.check((public.business_talent_application_profile(pg_temp.id('OA'), pg_temp.id('APP')) ->> 'full_name') = 'Fatima Diallo', 'reviewer reads the snapshot');
select pg_temp.check((public.business_talent_application_profile(pg_temp.id('OA'), pg_temp.id('APP')) ->> 'phone') = '+351 912 345 678', 'recruiter-visible phone included');
select pg_temp.check((public.business_talent_application_profile(pg_temp.id('OA'), pg_temp.id('APP')) ->> 'address') is null, 'hidden address excluded');
select pg_temp.check(jsonb_array_length(public.business_talent_application_profile(pg_temp.id('OA'), pg_temp.id('APP')) -> 'references') = 1, 'recruiter-visible references included');
select pg_temp.check(public.business_talent_application_profile(pg_temp.id('OA'), pg_temp.id('APP')) ? 'version' is false, 'no internal fields in the snapshot');
reset role;
-- A member without a Talent role, and another organization, get nothing.
select pg_temp.act('M'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.business_talent_application_profile(%L, %L)$q$, pg_temp.id('OA'), pg_temp.id('APP')), 'does not allow');
reset role;
select pg_temp.act('B'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.business_talent_application_profile(%L, %L)$q$, pg_temp.id('OB'), pg_temp.id('APP')), 'not found');
select pg_temp.expect_error(format($q$select public.business_talent_application_profile(%L, %L)$q$, pg_temp.id('OA'), pg_temp.id('APP')), 'not found');
reset role;

-- The candidate edits, hides references, then deletes the profile: the snapshot never changes.
select pg_temp.act('C'); set local role authenticated;
select set_config('test.V', (public.talent_profile_save(current_setting('test.V')::int,
  public.talent_profile_get_mine() || '{"full_name": "Fatima D.", "references_visibility": "hidden", "phone_visibility": "hidden"}'::jsonb) ->> 'version'), false);
reset role;
select pg_temp.act('H'); set local role authenticated;
select pg_temp.check((public.business_talent_application_profile(pg_temp.id('OA'), pg_temp.id('APP')) ->> 'full_name') = 'Fatima Diallo', 'snapshot stable after edit');
select pg_temp.check((public.business_talent_application_profile(pg_temp.id('OA'), pg_temp.id('APP'), true) ->> 'full_name') = 'Fatima D.', 'current version available while visible to recruiters');
select pg_temp.check((public.business_talent_application_profile(pg_temp.id('OA'), pg_temp.id('APP'), true) ->> 'phone') is null, 'current version follows the new phone choice');
select pg_temp.check(jsonb_array_length(public.business_talent_application_profile(pg_temp.id('OA'), pg_temp.id('APP'), true) -> 'references') = 0, 'current version follows the new references choice');
reset role;
select pg_temp.act('C'); set local role authenticated;
select set_config('test.V', (public.talent_profile_save(current_setting('test.V')::int,
  public.talent_profile_get_mine() || '{"visibility": "private"}'::jsonb) ->> 'version'), false);
reset role;
select pg_temp.act('H'); set local role authenticated;
select pg_temp.check(public.business_talent_application_profile(pg_temp.id('OA'), pg_temp.id('APP'), true) is null, 'private profile: no current version');
select pg_temp.check(public.business_talent_application_profile(pg_temp.id('OA'), pg_temp.id('APP')) is not null, 'private profile: snapshot still there');
reset role;

-- Public profile for signed-in members, without private contact or references.
select pg_temp.act('C'); set local role authenticated;
select set_config('test.V', (public.talent_profile_save(current_setting('test.V')::int,
  public.talent_profile_get_mine() || '{"visibility": "public", "references_visibility": "recruiters", "address_visibility": "recruiters"}'::jsonb) ->> 'version'), false);
reset role;
select pg_temp.act('D'); set local role authenticated;
select pg_temp.check((public.talent_profile_get_public(pg_temp.id('P')) ->> 'professional_email') = 'fatima@example.org', 'public e-mail shown to members');
select pg_temp.check((public.talent_profile_get_public(pg_temp.id('P')) ->> 'address') is null, 'recruiter-only address not shown to members');
select pg_temp.check(jsonb_array_length(public.talent_profile_get_public(pg_temp.id('P')) -> 'references') = 0, 'references never shown to members');
select pg_temp.check(public.talent_profile_get_public(pg_temp.id('P')) ? 'phone_visibility' is false or (public.talent_profile_get_public(pg_temp.id('P')) ->> 'phone_visibility') is null, 'visibility settings stay private');
reset role;

select pg_temp.act('C'); set local role authenticated;
select public.talent_profile_delete();
select pg_temp.check(public.talent_profile_get_mine() is null, 'profile deleted');
-- A late autosave from before the deletion must not bring the profile back.
select pg_temp.expect_error(format($q$select public.talent_profile_save(%s, '{"headline": "late"}'::jsonb)$q$, current_setting('test.V')), 'changed in another window');
select pg_temp.check(public.talent_profile_get_mine() is null, 'a stale save never recreates a deleted profile');
select pg_temp.expect_error(format($q$select public.talent_apply(%L)$q$, gen_random_uuid()), 'Professional Profile');
reset role;
select pg_temp.act('H'); set local role authenticated;
select pg_temp.check((public.business_talent_application_profile(pg_temp.id('OA'), pg_temp.id('APP')) ->> 'full_name') = 'Fatima Diallo', 'snapshot survives deletion');
reset role;
select pg_temp.check((select count(*) from public.talent_profile_skills where profile_id = pg_temp.id('P')) = 0, 'sections deleted with the profile');
select pg_temp.check((select array_agg(kind order by id) from public.talent_profile_events where user_id = pg_temp.id('C')) = array['CREATED', 'VISIBILITY_CHANGED', 'VISIBILITY_CHANGED', 'DELETED'], 'created, visibility changes and deletion recorded');
select pg_temp.expect_error($q$delete from public.talent_profile_events$q$, 'append-only');
-- Account erasure removes the events with the account.
delete from public.profiles where id = pg_temp.id('C');
delete from auth.users where id = pg_temp.id('C');
select pg_temp.check((select count(*) from public.talent_profile_events where user_id = pg_temp.id('C')) = 0, 'erasure cascades');

do $$ begin raise notice 'ALL TALENT PROFILE TESTS PASSED'; end $$;
rollback;
