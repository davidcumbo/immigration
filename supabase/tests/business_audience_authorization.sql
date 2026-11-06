-- Audience insights for Panfilo.ai for business (20261106160200_himmih_business_audience.sql): only
-- groups of 20 or more, rounded down to tens, from what members show on their profiles; read with what
-- a Panfilo.ai turn needs; made once a day (or by a Business administrator, at most once an hour).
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

-- A: owner of OA (verified).  M: a plain member.  X: HIMMIH Business administrator.  S: reviewer.
do $$
declare
  n text;
  v uuid;
begin
  foreach n in array array['A', 'M', 'X', 'S'] loop
    v := gen_random_uuid();
    perform set_config('test.' || n, v::text, false);
    insert into auth.users (id, email) values (v, lower(n) || '-' || left(v::text, 8) || '@audience-test.invalid');
    insert into public.profiles (id, full_name, username) values (v, 'User ' || n, 'au_' || lower(n) || left(v::text, 6));
  end loop;
  insert into public.user_roles (user_id, business_role) values (pg_temp.id('S'), 'reviewer'), (pg_temp.id('X'), 'admin')
  on conflict (user_id) do update set business_role = excluded.business_role;
  update public.business_settings set value = 'true' where key in ('business.enabled', 'business.talent.enabled');
end $$;

select pg_temp.act('A'); set local role authenticated;
select set_config('test.OA', (public.business_create_organization('A Travel', 'A Travel Lda', 'TRAVEL_AGENCY', 'PT', '123456789') ->> 'id'), false);
reset role;
insert into public.organization_members (organization_id, user_id, role) values (pg_temp.id('OA'), pg_temp.id('M'), 'MEMBER');
update public.organizations set verification_status = 'VERIFIED' where id = pg_temp.id('OA');

-- The members: 23 going to Portugal (21 from Brazil, 2 from Angola), 5 to Spain, and 4 who would
-- push Portugal's count but must not count (banned, deactivated).
do $$
declare
  v uuid;
  i integer;
begin
  for i in 1..32 loop
    v := gen_random_uuid();
    insert into auth.users (id, email) values (v, 'member' || i || '@audience-test.invalid');
    insert into public.profiles (id, full_name, username, destination_country_code, country_code, interests, is_banned, status)
    values (v, 'Member ' || i, 'au_member_' || i,
            case when i <= 23 or i > 28 then 'PT' else 'ES' end,
            case when i <= 21 then 'BR' when i <= 23 then 'AO' else 'BR' end,
            case when i <= 23 then array['interestStudy', 'interestEmployment'] else array['interestTourism'] end,
            i between 29 and 30, case when i between 31 and 32 then 'deactivated' else 'active' end);
    -- 22 discoverable Professional Profiles targeting Portugal, all listing "Tourism" and speaking Portuguese.
    if i <= 22 then
      insert into public.talent_profiles (id, user_id, full_name, headline, target_country_codes)
      values (gen_random_uuid(), v, 'Talent ' || i, 'Guide', array['PT']);
      insert into public.talent_profile_skills (profile_id, name) select t.id, ' Tourism ' from public.talent_profiles t where t.user_id = v;
      insert into public.talent_profile_languages (profile_id, language) select t.id, 'Portuguese' from public.talent_profiles t where t.user_id = v;
    end if;
  end loop;
  -- One of them chose not to be found: it is not counted (21 left, still a group).
  update public.talent_profiles set discoverable = false where full_name = 'Talent 22';
end $$;

-- ── 1. Nothing to read before a snapshot; the tables are the functions' alone ──────────────
set local role authenticated;
select pg_temp.expect_error($q$select * from public.business_audience_groups$q$, 'permission denied');
select pg_temp.expect_error($q$select * from public.business_audience_runs$q$, 'permission denied');
select pg_temp.expect_error($q$select public.business_audience_refresh(null)$q$, 'permission denied');
select pg_temp.expect_error($q$select public.business_audience_daily()$q$, 'permission denied');
reset role;

-- ── 2. The daily job does nothing while Panfilo.ai for business is off ─────────────────────
select pg_temp.check(public.business_audience_daily() ->> 'skipped' = 'panfilo_off', 'off: the job only checks the switch');
select pg_temp.check(not exists (select 1 from public.business_audience_groups), 'off: no snapshot');
update public.business_settings set value = 'true' where key = 'business.panfilo.enabled';
select pg_temp.check((public.business_audience_daily() ->> 'ok')::boolean, 'on: the job makes the snapshot');

-- ── 3. Only groups of 20 or more are stored ─────────────────────────────────────────────────
select pg_temp.check((select min(members) from public.business_audience_groups) >= 20, 'no group under 20 is stored');
select pg_temp.check((select members from public.business_audience_groups where dimension = 'destination' and key = 'PT') = 23, 'Portugal: 23 (banned and deactivated left out)');
select pg_temp.check(not exists (select 1 from public.business_audience_groups where key = 'ES'), 'Spain (5) is too small to exist');
select pg_temp.check(not exists (select 1 from public.business_audience_groups where dimension = 'destination_residence' and key = 'AO'), 'Angola → Portugal (2) is too small');
select pg_temp.check((select members from public.business_audience_groups where dimension = 'destination_residence' and scope = 'PT' and key = 'BR') = 21, 'Brazil → Portugal: 21');
select pg_temp.check((select members from public.business_audience_groups where dimension = 'destination_interest' and scope = 'PT' and key = 'study') = 23, 'interests by readable name');
select pg_temp.check(not exists (select 1 from public.business_audience_groups where dimension = 'interest' and key = 'tourism'), 'tourism (5) is too small');
select pg_temp.check((select members from public.business_audience_groups where dimension = 'talent_target' and key = 'PT') = 21, 'discoverable profiles only (21)');
select pg_temp.check((select members from public.business_audience_groups where dimension = 'talent_skill' and key = 'tourism') = 21, 'skills folded to lower case, trimmed');
select pg_temp.check((select members from public.business_audience_groups where dimension = 'target_skill' and scope = 'PT' and key = 'tourism') = 21, 'skills of a target country');
select pg_temp.check(not exists (select 1 from public.business_audience_groups where key ~* 'member|talent [0-9]|@'), 'no name or e-mail in the snapshot');

-- ── 4. Reading: a Panfilo.ai user, rounded down to tens ─────────────────────────────────────
select pg_temp.act('A'); set local role authenticated;
select pg_temp.check(public.business_audience_insights(pg_temp.id('OA')) -> 'members_by_destination' -> 0 = '{"country": "PT", "members": 20}'::jsonb, 'Portugal reads as 20 (23 rounded down)');
select pg_temp.check((public.business_audience_insights(pg_temp.id('OA'), 'PT') ->> 'members_going')::integer = 20, 'one destination');
select pg_temp.check(public.business_audience_insights(pg_temp.id('OA'), 'PT') -> 'members_by_country' -> 0 = '{"country": "BR", "members": 20}'::jsonb, 'where they are, for that destination');
select pg_temp.check(public.business_audience_insights(pg_temp.id('OA'), 'ES') ->> 'members_going' is null, 'a destination too small reads as nothing');
select pg_temp.check((public.business_audience_insights(pg_temp.id('OA'), 'PT') -> 'talent_skills' -> 0 ->> 'profiles')::integer = 20, 'talents for that destination');
select pg_temp.check((public.business_audience_insights(pg_temp.id('OA')) ->> 'min_group')::integer = 20, 'says the smallest group');
select pg_temp.check(not (public.business_audience_insights(pg_temp.id('OA'))::text ~* 'member [0-9]|talent [0-9]|@audience'), 'no person in what it reads');
select pg_temp.expect_error(format($q$select public.business_audience_insights(%L, 'Portugal')$q$, pg_temp.id('OA')), 'choose a country');
reset role;
select pg_temp.act('M'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.business_audience_insights(%L)$q$, pg_temp.id('OA')), 'does not allow');
reset role;
select pg_temp.act('X'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.business_audience_insights(%L)$q$, pg_temp.id('OA')), 'not found');
reset role;
-- With plans on, it needs a plan that includes Panfilo.ai, like a turn.
update public.business_settings set value = 'true' where key = 'business.plans.enabled';
update public.organization_plans set trial_ends_at = now() - interval '1 minute' where organization_id = pg_temp.id('OA');
select pg_temp.act('A'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.business_audience_insights(%L)$q$, pg_temp.id('OA')), 'needs an active HIMMIH Business plan');
reset role;
update public.business_settings set value = 'false' where key = 'business.plans.enabled';

-- ── 5. Staff: the state; a fresh snapshot at most once an hour, by an administrator ──────────
select pg_temp.act('S'); set local role authenticated;
select pg_temp.check((public.business_admin_audience() ->> 'groups')::integer > 0 and (public.business_admin_audience() ->> 'can_change')::boolean = false, 'a reviewer reads the state');
select pg_temp.expect_error($q$select public.business_admin_audience_refresh()$q$, 'not found');
reset role;
select pg_temp.act('X'); set local role authenticated;
select pg_temp.expect_error($q$select public.business_admin_audience_refresh()$q$, 'less than an hour ago');
reset role;
update public.business_audience_runs set computed_at = now() - interval '2 hours';
select pg_temp.act('X'); set local role authenticated;
select pg_temp.check((public.business_admin_audience_refresh() ->> 'groups')::integer > 0, 'an administrator refreshes it');
reset role;
select pg_temp.check(exists (select 1 from public.organization_audit_logs where action = 'panfilo.audience_refreshed' and actor_kind = 'staff'), 'audited');
select pg_temp.check((select count(*) from public.business_audience_runs where requested_by = pg_temp.id('X')) = 1, 'the run says who asked');

do $$ begin raise notice 'ALL BUSINESS AUDIENCE TESTS PASSED'; end $$;
rollback;
