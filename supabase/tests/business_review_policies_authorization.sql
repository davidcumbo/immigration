-- HIMMIH Business — verification review page, creation location, policies and account preferences.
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

-- A: creates organizations. M: a member of A's organization. S: HIMMIH Business reviewer.
-- X: Business administrator. O: anyone else.
do $$
declare
  n text;
  v uuid;
begin
  foreach n in array array['A', 'M', 'S', 'X', 'O'] loop
    v := gen_random_uuid();
    perform set_config('test.' || n, v::text, false);
    insert into auth.users (id, email) values (v, lower(n) || '-' || left(v::text, 8) || '@review-test.invalid');
    insert into public.profiles (id, full_name, username, avatar_url, country, current_city)
    values (v, 'User ' || n, 'user_' || lower(n), '/media/avatars/' || v || '/a.webp', 'Angola', 'Luanda');
  end loop;
  insert into public.user_roles (user_id, business_role) values (current_setting('test.S')::uuid, 'reviewer'), (current_setting('test.X')::uuid, 'admin');
  update public.business_settings set value = 'true' where key = 'business.enabled';
end $$;

-- ── 1. Policies are seeded, the location policy is visible to the app ───────────────────────
select pg_temp.check((select count(*) from public.business_settings where key in (
  'business.organizations.requireLocation', 'business.organizations.maxPerAccount',
  'business.verification.requireRegistrationNumber', 'business.verification.requireWebsite')) = 4, 'policies seeded');
select pg_temp.act('A'); set local role authenticated;
select pg_temp.check((public.business_bootstrap() -> 'flags') ? 'business.organizations.requireLocation', 'location policy reaches the app');
select pg_temp.check(not ((public.business_bootstrap() -> 'flags') ? 'business.organizations.maxPerAccount'), 'non-public policy stays private');
-- The location table is closed to clients.
select pg_temp.expect_error($q$select * from public.organization_creation_locations$q$, 'permission denied');
reset role;

-- ── 2. Location at creation ───────────────────────────────────────────────────────────────
-- Policy off: the editor still deployed (no location) keeps working.
select pg_temp.act('A'); set local role authenticated;
select set_config('test.O1', (public.business_create_organization('Sem GPS', 'Sem GPS Lda', 'COMPANY', 'AO', '5417000001') ->> 'id'), false);
reset role;
select pg_temp.check(not exists (select 1 from public.organization_creation_locations where organization_id = pg_temp.id('O1')), 'no location row without a fix');

update public.business_settings set value = 'true' where key = 'business.organizations.requireLocation';
select pg_temp.act('A'); set local role authenticated;
select pg_temp.expect_error($q$select public.business_create_organization('Kubiiko', 'Casas Lda', 'COMPANY', 'AO', '5417000002')$q$, 'share your current location');
select pg_temp.expect_error($q$select public.business_create_organization('Kubiiko', 'Casas Lda', 'COMPANY', 'AO', '5417000002', p_latitude => -8.83)$q$, 'share your current location');
select pg_temp.expect_error($q$select public.business_create_organization('Kubiiko', 'Casas Lda', 'COMPANY', 'AO', '5417000002', p_latitude => 95, p_longitude => 13.2, p_located_at => now())$q$, 'share your current location');
select pg_temp.expect_error($q$select public.business_create_organization('Kubiiko', 'Casas Lda', 'COMPANY', 'AO', '5417000002', p_latitude => -8.83, p_longitude => 13.23, p_located_at => now() - interval '1 hour')$q$, 'out of date');
select pg_temp.expect_error($q$select public.business_create_organization('Kubiiko', 'Casas Lda', 'COMPANY', 'AO', '5417000002', null, null, null, 'https://:kubiiko.com', null, -8.83, 13.23, 12, now())$q$, 'https://');
select set_config('test.O2', (public.business_create_organization('Kubiiko', 'Casas Lda', 'COMPANY', 'AO', '5417000002',
  p_website_url => 'https://kubiiko.com', p_latitude => -8.838333123, p_longitude => 13.234444456, p_accuracy_m => 12.34,
  p_located_at => now(), p_network_country => 'AO', p_network_city => 'Luanda') ->> 'id'), false);
reset role;
select pg_temp.check((select latitude = -8.838333 and longitude = 13.234444 and accuracy_m = 12.3 and network_country = 'AO'
                        and network_city = 'Luanda' and recorded_by = pg_temp.id('A')
                      from public.organization_creation_locations where organization_id = pg_temp.id('O2')), 'location stored, rounded');
select pg_temp.check((select not (metadata ? 'latitude') and (metadata ->> 'location_recorded')::boolean
                      from public.organization_audit_logs where organization_id = pg_temp.id('O2') and action = 'organization.created'), 'audit never carries coordinates');
-- A forged network country is dropped.
select pg_temp.act('A'); set local role authenticated;
select set_config('test.O3', (public.business_create_organization('Terceira', 'Terceira Lda', 'COMPANY', 'AO', '5417000003',
  p_latitude => -8.8, p_longitude => 13.2, p_located_at => now(), p_network_country => 'angola') ->> 'id'), false);
reset role;
select pg_temp.check((select network_country is null from public.organization_creation_locations where organization_id = pg_temp.id('O3')), 'bad network country dropped');

-- ── 3. Organizations per account ───────────────────────────────────────────────────────────
update public.business_settings set value = '3' where key = 'business.organizations.maxPerAccount';
select pg_temp.act('A'); set local role authenticated;
select pg_temp.expect_error($q$select public.business_create_organization('Quarta', 'Quarta Lda', 'COMPANY', 'AO', '5417000004', p_latitude => -8.8, p_longitude => 13.2, p_located_at => now())$q$, 'limit of organizations');
reset role;
-- Only Business administrators change policies, and numbers stay in range.
select pg_temp.act('S'); set local role authenticated;
select pg_temp.expect_error($q$select public.business_admin_update_setting('business.organizations.maxPerAccount', '10'::jsonb)$q$, 'not found');
reset role;
select pg_temp.act('X'); set local role authenticated;
select pg_temp.expect_error($q$select public.business_admin_update_setting('business.organizations.maxPerAccount', '0'::jsonb)$q$, '1 to 50');
select pg_temp.expect_error($q$select public.business_admin_update_setting('business.organizations.maxPerAccount', '2.5'::jsonb)$q$, '1 to 50');
select pg_temp.expect_error($q$select public.business_admin_update_setting('business.organizations.requireLocation', '1'::jsonb)$q$, 'keep its type');
select public.business_admin_update_setting('business.organizations.maxPerAccount', '10'::jsonb);
reset role;
select pg_temp.check((select value = '10'::jsonb from public.business_settings where key = 'business.organizations.maxPerAccount'), 'admin changed the policy');

-- ── 4. Verification policies ───────────────────────────────────────────────────────────────
insert into public.organization_members (organization_id, user_id, role) values (pg_temp.id('O2'), pg_temp.id('M'), 'RECRUITER');
update public.business_settings set value = 'true' where key in ('business.verification.requireRegistrationNumber', 'business.verification.requireWebsite');
select pg_temp.act('A'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.business_request_verification(%L, 'Casas Lda', null, 'https://kubiiko.com')$q$, pg_temp.id('O2')), 'registration number');
select pg_temp.expect_error(format($q$select public.business_request_verification(%L, 'Casas Lda', 'REG-1', null)$q$, pg_temp.id('O2')), 'website of the organization');
select pg_temp.expect_error(format($q$select public.business_request_verification(%L, 'Casas Lda', 'REG-1', 'https://:kubiiko.com')$q$, pg_temp.id('O2')), 'https://');
select set_config('test.V2', (public.business_request_verification(pg_temp.id('O2'), 'Casas Lda', 'REG-1', 'https://kubiiko.com') ->> 'id'), false);
reset role;

-- ── 5. The review page: staff only, everything a reviewer needs, every read audited ─────────
select pg_temp.act('A'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.business_admin_verification_detail(%L)$q$, pg_temp.id('V2')), 'not found');
reset role;
select pg_temp.act('O'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.business_admin_verification_detail(%L)$q$, pg_temp.id('V2')), 'not found');
reset role;
select pg_temp.act('S'); set local role authenticated;
select set_config('test.D', public.business_admin_verification_detail(pg_temp.id('V2'))::text, false);
select pg_temp.expect_error(format($q$select public.business_admin_verification_detail(%L)$q$, gen_random_uuid()), 'not found');
reset role;
select pg_temp.check((current_setting('test.D')::jsonb #>> '{organization,name}') = 'Kubiiko', 'organization');
select pg_temp.check((current_setting('test.D')::jsonb #>> '{organization,tax_id,tax_id}') = '5417000002', 'tax ID for staff');
select pg_temp.check((current_setting('test.D')::jsonb #>> '{organization,members_count}')::int = 2, 'members counted');
select pg_temp.check((current_setting('test.D')::jsonb #>> '{creator,username}') = 'user_a', 'creator account');
select pg_temp.check((current_setting('test.D')::jsonb #>> '{creator,email}') like 'a-%@review-test.invalid', 'creator e-mail for staff');
select pg_temp.check((current_setting('test.D')::jsonb #>> '{creator,organizations_created}')::int = 3, 'creator organizations');
select pg_temp.check((current_setting('test.D')::jsonb #>> '{location,network_city}') = 'Luanda', 'creation location');
select pg_temp.check((current_setting('test.D')::jsonb #>> '{verification,registration_number}') = 'REG-1', 'request');
select pg_temp.check((select count(*) from public.organization_audit_logs where action = 'staff.verification_viewed'
                        and target_id = pg_temp.id('V2') and actor_id = pg_temp.id('S')) = 1, 'view audited');
-- An organization created before the location existed shows none.
select pg_temp.act('A'); set local role authenticated;
select set_config('test.V1', (public.business_request_verification(pg_temp.id('O1'), 'Sem GPS Lda', 'REG-2', 'https://semgps.ao') ->> 'id'), false);
reset role;
select pg_temp.act('S'); set local role authenticated;
select pg_temp.check((public.business_admin_verification_detail(pg_temp.id('V1')) -> 'location') = 'null'::jsonb, 'no location shown as none');
reset role;

-- ── 6. Account preferences follow the HIMMIH account ───────────────────────────────────────
update public.profiles set theme = 'light', preferred_language = 'fr' where id = pg_temp.id('M');
select pg_temp.act('M'); set local role authenticated;
select pg_temp.check((public.business_bootstrap() #>> '{preferences,theme}') = 'light', 'theme from the account');
select pg_temp.check((public.business_bootstrap() #>> '{preferences,language}') = 'fr', 'language from the account');
select public.business_set_preferences('dark', null);
select pg_temp.expect_error($q$select public.business_set_preferences('neon', null)$q$, 'invalid request');
select pg_temp.expect_error($q$select public.business_set_preferences(null, 'de')$q$, 'invalid request');
select public.business_set_preferences(null, 'en');
reset role;
select pg_temp.check((select theme = 'dark' and preferred_language = 'en' from public.profiles where id = pg_temp.id('M')), 'preferences saved to the account');
select pg_temp.check((select theme = 'dark' from public.profiles where id = pg_temp.id('A')), 'other accounts untouched');

-- Kiswahili (20261106160000): a pick in Business is saved to the account and adopted on the next load.
select pg_temp.act('M'); set local role authenticated;
select public.business_set_preferences(null, 'sw');
select pg_temp.check((public.business_bootstrap() #>> '{preferences,language}') = 'sw', 'Kiswahili adopted from the account');
select pg_temp.expect_error($q$select public.business_set_preferences(null, 'xx')$q$, 'invalid request');
reset role;
select pg_temp.check((select preferred_language = 'sw' from public.profiles where id = pg_temp.id('M')), 'Kiswahili saved to the account');
select pg_temp.check((select count(*) = 2 from public.business_rollback_20261106160000), 'both replaced definitions kept for rollback');
select pg_temp.check((select bool_and((definition #>> '{}') like '%(''en'', ''pt'', ''es'', ''fr'')%' and (definition #>> '{}') not like '%''sw''%')
                        from public.business_rollback_20261106160000), 'rollback holds the four-language definitions');
select pg_temp.check(not has_table_privilege('authenticated', 'public.business_rollback_20261106160000', 'select'), 'rollback table closed to clients');

do $$ begin raise notice 'ALL REVIEW AND POLICY TESTS PASSED'; end $$;
rollback;
