-- HIMMIH Business — Talents (Professional Profile discovery): consent, audience and access tests.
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

-- A: owner of verified OA; R: its recruiter; N: its partner manager (no Talent role).
-- U: owner of unverified OU. C, D, E: members with Professional Profiles.
do $$
declare
  n text;
  v uuid;
begin
  foreach n in array array['A', 'R', 'N', 'U', 'C', 'D', 'E'] loop
    v := gen_random_uuid();
    perform set_config('test.' || n, v::text, false);
    insert into auth.users (id, email) values (v, lower(n) || '-' || left(v::text, 8) || '@talents-test.invalid');
    insert into public.profiles (id, full_name, profession) values (v, 'User ' || n, 'Engineer');
  end loop;
  update public.business_settings set value = 'true' where key in ('business.enabled', 'business.talent.enabled');
end $$;

select pg_temp.act('A'); set local role authenticated;
select set_config('test.OA', (public.business_create_organization('A Tech', 'A Tech Lda', 'COMPANY', 'PT', '123456789') ->> 'id'), false);
reset role;
select pg_temp.act('U'); set local role authenticated;
select set_config('test.OU', (public.business_create_organization('U Co', 'U Co Lda', 'COMPANY', 'PT', '501964843') ->> 'id'), false);
reset role;
insert into public.organization_members (organization_id, user_id, role) values
  (pg_temp.id('OA'), pg_temp.id('R'), 'RECRUITER'), (pg_temp.id('OA'), pg_temp.id('N'), 'PARTNER_MANAGER');
update public.organizations set verification_status = 'VERIFIED' where id = pg_temp.id('OA');

-- C: new profile (discoverable by default), phone for organizations applied to, e-mail public, a reference.
select pg_temp.act('C'); set local role authenticated;
select set_config('test.PC', (public.talent_profile_save(null, '{"full_name":"Fatima Diallo","headline":"Nurse","summary":"ICU care.","country_code":"PT","target_country_codes":["CA"],"open_to_relocation":true,"phone":"+351 912 345 678","phone_visibility":"recruiters","professional_email":"fatima@example.org","email_visibility":"public","references_visibility":"recruiters"}'::jsonb,
  '{"skills":[{"name":"Intensive care","level":5}],"languages":[{"language":"Wolof","level":"NATIVE"}],"references":[{"name":"Dr. N"}]}'::jsonb) ->> 'id'), false);
select pg_temp.check((public.talent_profile_get_mine() ->> 'discoverable')::boolean, 'new profile discoverable by default');
reset role;
-- D: opted out.  E: private (never discoverable, even if asked).
select pg_temp.act('D'); set local role authenticated;
select set_config('test.PD', (public.talent_profile_save(null, '{"full_name":"Diego Ruiz","headline":"Nurse","discoverable":false}'::jsonb) ->> 'id'), false);
reset role;
select pg_temp.act('E'); set local role authenticated;
select set_config('test.PE', (public.talent_profile_save(null, '{"full_name":"Eva Nurse","headline":"Nurse","visibility":"private","discoverable":true}'::jsonb) ->> 'id'), false);
select pg_temp.check(not (public.talent_profile_get_mine() ->> 'discoverable')::boolean, 'a private profile is never discoverable');
reset role;
select pg_temp.check((select array_agg(kind order by id) from public.talent_profile_events where user_id = pg_temp.id('D')) = array['CREATED'], 'opt-out at creation recorded in CREATED');

-- ── Access ─────────────────────────────────────────────────────────────────────────────
select pg_temp.act('N'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.business_talent_search(%L)$q$, pg_temp.id('OA')), 'does not allow');
reset role;
select pg_temp.act('U'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.business_talent_search(%L)$q$, pg_temp.id('OU')), 'verify your organization');
select pg_temp.expect_error(format($q$select public.business_talent_search(%L)$q$, pg_temp.id('OA')), 'not found');
reset role;
select pg_temp.act('C'); set local role authenticated;
select pg_temp.expect_error($q$select * from public.talent_profile_views$q$, 'permission denied');
reset role;

-- ── Search ─────────────────────────────────────────────────────────────────────────────
select pg_temp.act('R'); set local role authenticated;
select pg_temp.check(jsonb_array_length(public.business_talent_search(pg_temp.id('OA'))) = 1, 'only the discoverable profile is listed');
select pg_temp.check(public.business_talent_search(pg_temp.id('OA')) -> 0 ->> 'full_name' = 'Fatima Diallo', 'card');
-- The phone is matched with its spacing ("912 345"): a bare "912" also appears, now and then, inside a random uuid.
select pg_temp.check(not (public.business_talent_search(pg_temp.id('OA'))::text ~* 'phone|email|reference|Dr\. N|912 345'), 'cards carry no contacts or references');
select pg_temp.check(jsonb_array_length(public.business_talent_search(pg_temp.id('OA'), 'intensive')) = 1, 'skill match');
select pg_temp.check(jsonb_array_length(public.business_talent_search(pg_temp.id('OA'), '%')) = 0, 'LIKE wildcards are literal');
select pg_temp.check(jsonb_array_length(public.business_talent_search(pg_temp.id('OA'), null, 'PT', 'CA', 'wol', true)) = 1, 'all filters match');
select pg_temp.check(jsonb_array_length(public.business_talent_search(pg_temp.id('OA'), null, 'AO')) = 0, 'country filter');
select pg_temp.expect_error(format($q$select public.business_talent_search(%L, null, 'pt')$q$, pg_temp.id('OA')), 'not valid');

-- ── Profile view: member audience, recorded once a day ─────────────────────────────────
select pg_temp.check(public.business_talent_view_profile(pg_temp.id('OA'), pg_temp.id('PC')) ->> 'professional_email' = 'fatima@example.org', 'public e-mail shown');
select pg_temp.check(public.business_talent_view_profile(pg_temp.id('OA'), pg_temp.id('PC')) ->> 'phone' is null, 'phone for applied-to organizations hidden');
select pg_temp.check(jsonb_array_length(public.business_talent_view_profile(pg_temp.id('OA'), pg_temp.id('PC')) -> 'references') = 0, 'references hidden');
select pg_temp.check(public.business_talent_view_profile(pg_temp.id('OA'), pg_temp.id('PC')) ->> 'discoverable' is null, 'owner settings hidden');
select pg_temp.expect_error(format($q$select public.business_talent_view_profile(%L, %L)$q$, pg_temp.id('OA'), pg_temp.id('PD')), 'not found');
select pg_temp.expect_error(format($q$select public.business_talent_view_profile(%L, %L)$q$, pg_temp.id('OA'), pg_temp.id('PE')), 'not found');
reset role;
select pg_temp.check((select count(*) from public.talent_profile_views where profile_id = pg_temp.id('PC') and organization_id = pg_temp.id('OA')) = 1, 'views recorded, one per day');

-- ── Opting out takes effect at once ────────────────────────────────────────────────────
select pg_temp.act('C'); set local role authenticated;
select public.talent_profile_save((public.talent_profile_get_mine() ->> 'version')::int, (public.talent_profile_get_mine() - 'skills' - 'languages' - 'references') || '{"discoverable":false}'::jsonb);
reset role;
select pg_temp.check((select array_agg(kind order by id) from public.talent_profile_events where user_id = pg_temp.id('C')) = array['CREATED', 'DISCOVERY_CHANGED'], 'opt-out recorded');
select pg_temp.act('R'); set local role authenticated;
select pg_temp.check(jsonb_array_length(public.business_talent_search(pg_temp.id('OA'))) = 0, 'gone from search');
select pg_temp.expect_error(format($q$select public.business_talent_view_profile(%L, %L)$q$, pg_temp.id('OA'), pg_temp.id('PC')), 'not found');
reset role;
-- An editor that does not send the field keeps the member's choice.
select pg_temp.act('C'); set local role authenticated;
select public.talent_profile_save((public.talent_profile_get_mine() ->> 'version')::int, '{"full_name":"Fatima Diallo"}'::jsonb);
select pg_temp.check(not (public.talent_profile_get_mine() ->> 'discoverable')::boolean, 'choice kept when not sent');
reset role;

-- ── "My CV" on a HIMMIH profile (20261005270000, 20261005280000): only for a PUBLIC profile,
--    and only for signed-in members ───────────────────────────────────────────────────────
update public.talent_profiles set visibility = 'recruiters' where user_id = pg_temp.id('C');
select pg_temp.act('E'); set local role authenticated;
select pg_temp.check(public.talent_profile_public_cv(pg_temp.id('C')) is null, 'no CV button for a recruiters-only profile');
reset role;
update public.talent_profiles set visibility = 'public', status = 'active' where user_id = pg_temp.id('C');
select pg_temp.act('E'); set local role authenticated;
select pg_temp.check(public.talent_profile_public_cv(pg_temp.id('C')) = pg_temp.id('PC'), 'CV button for a public profile');
select pg_temp.check(public.talent_profile_public_cv(pg_temp.id('A')) is null, 'no CV button without a profile');
reset role;
update public.talent_profiles set visibility = 'private' where user_id = pg_temp.id('C');
select pg_temp.act('E'); set local role authenticated;
select pg_temp.check(public.talent_profile_public_cv(pg_temp.id('C')) is null, 'no CV button for a private profile');
reset role;

set local role anon;
select pg_temp.expect_error(format($q$select public.talent_profile_public_cv(%L)$q$, pg_temp.id('C')), 'permission denied');
reset role;

do $$ begin raise notice 'ALL TALENTS TESTS PASSED'; end $$;
rollback;
