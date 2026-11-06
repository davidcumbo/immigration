-- =====================================================================================
-- HIMMIH Business — audience insights for Panfilo.ai for business (docs/himmih-business.md §4h)
--
-- OWNER (2026-11-06): Panfilo.ai for business must suggest "grupos alvos na plataforma para talentos
-- ou vendas" and "estratégias de vendas para vários países alvos de acordo ao nicho" — "SEM PESAR A
-- PLATAFORMA".
--
-- WHAT AN ORGANIZATION LEARNS: how many HIMMIH members show, on their own profile, a destination
-- country, a country and travel interests — and how many discoverable Professional Profiles target a
-- country, speak a language or list a skill. ONLY AS TOTALS OF GROUPS OF 20 OR MORE, rounded down to
-- tens. Never a list, a name or a member's details; never journey_profiles (a private dossier: legal
-- status, refusals — owner and admins only), never anything a member did not put on their profile.
--
-- LIGHT: one snapshot a day (03:36 UTC, a minute no other job uses), skipped while Panfilo.ai for
-- business is off. Groups under 20 are never even stored. Reading it is one indexed query on a small
-- table — nothing per member, nothing at the moment of the question.
--
-- Not applied by the session that wrote it. Additive: two new tables, four functions, one cron job.
-- =====================================================================================

-- ---------------------------------------------------------------------------
-- 1. The snapshot
-- ---------------------------------------------------------------------------

/** The smallest group an organization ever hears about. */
create or replace function public.business_audience_min_group()
returns integer language sql immutable
set search_path = pg_catalog
as $$ select 20 $$;

create table if not exists public.business_audience_groups (
  dimension text not null check (dimension in (
    'destination', 'residence', 'interest', 'destination_residence', 'destination_interest',
    'talent_target', 'talent_language', 'talent_skill', 'target_skill')),
  -- The destination (or talent target country) a pair is about; '' for a dimension of its own.
  scope text not null default '' check (scope = '' or scope ~ '^[A-Z]{2}$'),
  key text not null check (char_length(key) between 1 and 60),
  members integer not null check (members >= 20),
  primary key (dimension, scope, key)
);
alter table public.business_audience_groups enable row level security;
revoke all on public.business_audience_groups from public, anon, authenticated;

create table if not exists public.business_audience_runs (
  id bigint generated always as identity primary key,
  computed_at timestamptz not null default now(),
  -- Who asked for it: null for the daily job.
  requested_by uuid,
  members integer not null,
  talents integer not null,
  groups integer not null
);
alter table public.business_audience_runs enable row level security;
revoke all on public.business_audience_runs from public, anon, authenticated;
create index if not exists business_audience_runs_recent on public.business_audience_runs (computed_at desc);

-- ---------------------------------------------------------------------------
-- 2. Making it (the daily job; a Business administrator may ask for it once an hour)
-- ---------------------------------------------------------------------------

create or replace function public.business_audience_refresh(p_requested_by uuid default null)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_min integer := public.business_audience_min_group();
  v_members integer;
  v_talents integer;
  v_groups integer;
begin
  -- Members who count: active accounts, each with only what their profile shows.
  drop table if exists pg_temp.business_audience_members;
  create temporary table business_audience_members on commit drop as
    select p.destination_country_code as destination, p.country_code as residence,
           array(select lower(substr(i, 9)) from unnest(coalesce(p.interests, '{}'::text[])) i where i ~ '^interest[A-Z][A-Za-z]{1,40}$') as interests
      from public.profiles p
     where not coalesce(p.is_banned, false) and coalesce(p.status, 'active') not in ('deactivated', 'banned');
  select count(*) into v_members from business_audience_members;

  -- Professional Profiles that chose to be found by organizations (talent_discoverable).
  drop table if exists pg_temp.business_audience_talents;
  create temporary table business_audience_talents on commit drop as
    select t.id, t.target_country_codes as targets
      from public.talent_profiles t
     where public.talent_discoverable(t);
  select count(*) into v_talents from business_audience_talents;

  delete from public.business_audience_groups where true;

  insert into public.business_audience_groups (dimension, scope, key, members)
  select 'destination', '', m.destination, count(*) from business_audience_members m
   where m.destination ~ '^[A-Z]{2}$' group by m.destination having count(*) >= v_min;
  insert into public.business_audience_groups (dimension, scope, key, members)
  select 'residence', '', m.residence, count(*) from business_audience_members m
   where m.residence ~ '^[A-Z]{2}$' group by m.residence having count(*) >= v_min;
  insert into public.business_audience_groups (dimension, scope, key, members)
  select 'interest', '', i, count(*) from business_audience_members m cross join unnest(m.interests) i
   group by i having count(*) >= v_min;
  insert into public.business_audience_groups (dimension, scope, key, members)
  select 'destination_residence', m.destination, m.residence, count(*) from business_audience_members m
   where m.destination ~ '^[A-Z]{2}$' and m.residence ~ '^[A-Z]{2}$' and m.residence <> m.destination
   group by m.destination, m.residence having count(*) >= v_min;
  insert into public.business_audience_groups (dimension, scope, key, members)
  select 'destination_interest', m.destination, i, count(*) from business_audience_members m cross join unnest(m.interests) i
   where m.destination ~ '^[A-Z]{2}$'
   group by m.destination, i having count(*) >= v_min;

  insert into public.business_audience_groups (dimension, scope, key, members)
  select 'talent_target', '', c, count(*) from business_audience_talents t cross join unnest(coalesce(t.targets, '{}'::text[])) c
   where c ~ '^[A-Z]{2}$' group by c having count(*) >= v_min;
  insert into public.business_audience_groups (dimension, scope, key, members)
  select 'talent_language', '', left(lower(btrim(l.language)), 60), count(distinct t.id)
    from business_audience_talents t join public.talent_profile_languages l on l.profile_id = t.id
   where btrim(coalesce(l.language, '')) <> ''
   group by left(lower(btrim(l.language)), 60) having count(distinct t.id) >= v_min;
  insert into public.business_audience_groups (dimension, scope, key, members)
  select 'talent_skill', '', left(lower(btrim(s.name)), 60), count(distinct t.id)
    from business_audience_talents t join public.talent_profile_skills s on s.profile_id = t.id
   where btrim(coalesce(s.name, '')) <> ''
   group by left(lower(btrim(s.name)), 60) having count(distinct t.id) >= v_min;
  insert into public.business_audience_groups (dimension, scope, key, members)
  select 'target_skill', c, left(lower(btrim(s.name)), 60), count(distinct t.id)
    from business_audience_talents t
    cross join unnest(coalesce(t.targets, '{}'::text[])) c
    join public.talent_profile_skills s on s.profile_id = t.id
   where c ~ '^[A-Z]{2}$' and btrim(coalesce(s.name, '')) <> ''
   group by c, left(lower(btrim(s.name)), 60) having count(distinct t.id) >= v_min;

  select count(*) into v_groups from public.business_audience_groups;
  insert into public.business_audience_runs (requested_by, members, talents, groups) values (p_requested_by, v_members, v_talents, v_groups);
  -- A short history is enough.
  delete from public.business_audience_runs where computed_at < now() - interval '90 days';
  return jsonb_build_object('ok', true, 'groups', v_groups);
end;
$$;

/** The daily job: nothing while Panfilo.ai for business is off. */
create or replace function public.business_audience_daily()
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  if not public.business_flag('business.panfilo.enabled') then
    return jsonb_build_object('ok', true, 'skipped', 'panfilo_off');
  end if;
  return public.business_audience_refresh(null);
end;
$$;

comment on function public.business_audience_daily() is
  'Daily at 03:36 UTC (cron job business-audience-daily): with Panfilo.ai for business on, recomputes the audience groups organizations may read (only groups of 20 members or more are stored).';

/** HIMMIH Business administrators: a fresh snapshot now (to prepare the launch), at most once an hour. */
create or replace function public.business_admin_audience_refresh()
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  perform public.business_require_staff(true);
  if exists (select 1 from public.business_audience_runs r where r.computed_at > now() - interval '1 hour') then
    raise exception 'business: the statistics were refreshed less than an hour ago' using errcode = '54000';
  end if;
  perform public.business_audience_refresh(auth.uid());
  perform public.business_audit('panfilo.audience_refreshed', null, 'business_audience', null,
    jsonb_build_object('groups', (select count(*) from public.business_audience_groups)), 'staff');
  return public.business_audience_state();
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Reading it
-- ---------------------------------------------------------------------------

/** When the snapshot was made and how big it is (staff's view; no group in it). */
create or replace function public.business_audience_state()
returns jsonb language sql stable security definer
set search_path = pg_catalog, public
as $$
  select jsonb_build_object(
    'min_group', public.business_audience_min_group(),
    'computed_at', (select r.computed_at from public.business_audience_runs r order by r.computed_at desc limit 1),
    'groups', (select count(*) from public.business_audience_groups));
$$;

/**
 * What Panfilo.ai for business reads (worker/business/panfilo/tools.ts, get_audience_insights): the
 * largest groups, or those of one destination — every figure rounded down to tens. Needs what a turn
 * needs (business_panfilo_require: role, switch, account, plan).
 */
create or replace function public.business_audience_insights(p_org_id uuid, p_destination text default null)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare
  v_role text := public.business_panfilo_require(p_org_id);
  v_destination text := nullif(btrim(coalesce(p_destination, '')), '');
begin
  if v_destination is not null and v_destination !~ '^[A-Z]{2}$' then
    raise exception 'business: choose a country' using errcode = '22023';
  end if;
  return jsonb_build_object(
    'min_group', public.business_audience_min_group(),
    'rounded_down_to', 10,
    'computed_at', (select r.computed_at from public.business_audience_runs r order by r.computed_at desc limit 1),
    'destination', v_destination,
    'members_by_destination', case when v_destination is null then coalesce((
      select jsonb_agg(jsonb_build_object('country', g.key, 'members', (g.members / 10) * 10) order by g.members desc, g.key)
        from (select * from public.business_audience_groups where dimension = 'destination' order by members desc, key limit 12) g), '[]'::jsonb) end,
    'members_going', case when v_destination is not null then (
      select (g.members / 10) * 10 from public.business_audience_groups g where g.dimension = 'destination' and g.key = v_destination) end,
    'members_by_country', coalesce((
      select jsonb_agg(jsonb_build_object('country', g.key, 'members', (g.members / 10) * 10) order by g.members desc, g.key)
        from (select * from public.business_audience_groups
               where dimension = case when v_destination is null then 'residence' else 'destination_residence' end
                 and scope = coalesce(v_destination, '')
               order by members desc, key limit 10) g), '[]'::jsonb),
    'members_by_interest', coalesce((
      select jsonb_agg(jsonb_build_object('interest', g.key, 'members', (g.members / 10) * 10) order by g.members desc, g.key)
        from (select * from public.business_audience_groups
               where dimension = case when v_destination is null then 'interest' else 'destination_interest' end
                 and scope = coalesce(v_destination, '')
               order by members desc, key limit 10) g), '[]'::jsonb),
    'talents_by_target', case when v_destination is null then coalesce((
      select jsonb_agg(jsonb_build_object('country', g.key, 'profiles', (g.members / 10) * 10) order by g.members desc, g.key)
        from (select * from public.business_audience_groups where dimension = 'talent_target' order by members desc, key limit 10) g), '[]'::jsonb) end,
    'talents_targeting', case when v_destination is not null then (
      select (g.members / 10) * 10 from public.business_audience_groups g where g.dimension = 'talent_target' and g.key = v_destination) end,
    'talent_skills', coalesce((
      select jsonb_agg(jsonb_build_object('skill', g.key, 'profiles', (g.members / 10) * 10) order by g.members desc, g.key)
        from (select * from public.business_audience_groups
               where dimension = case when v_destination is null then 'talent_skill' else 'target_skill' end
                 and scope = coalesce(v_destination, '')
               order by members desc, key limit 12) g), '[]'::jsonb),
    'talent_languages', case when v_destination is null then coalesce((
      select jsonb_agg(jsonb_build_object('language', g.key, 'profiles', (g.members / 10) * 10) order by g.members desc, g.key)
        from (select * from public.business_audience_groups where dimension = 'talent_language' order by members desc, key limit 10) g), '[]'::jsonb) end
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Staff's view in Administração › Panfilo.ai (business_admin_panfilo), plus the snapshot's state
-- ---------------------------------------------------------------------------
-- business_admin_panfilo (20261106160100) is left as it is; the page reads the state with its own call.
create or replace function public.business_admin_audience()
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
begin
  perform public.business_require_staff(false);
  return public.business_audience_state() || jsonb_build_object('can_change', public.business_is_admin());
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Once a day, on a minute no other job uses (20261005313000: minutes ending in 1, 3, 6 or 8;
--    03:36 is free). With Panfilo.ai for business off, the job only checks the switch.
-- ---------------------------------------------------------------------------
do $cron$
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then
    raise notice 'pg_cron is not installed; business-audience-daily not scheduled';
    return;
  end if;
  if exists (select 1 from cron.job where jobname = 'business-audience-daily') then
    perform cron.unschedule('business-audience-daily');
  end if;
  perform cron.schedule('business-audience-daily', '36 3 * * *', 'select public.business_audience_daily();');
end;
$cron$;

-- The rule, checked against what is scheduled now: no other active job may fire at 03:36.
do $cron_check$
declare
  v_other text;
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then
    return;
  end if;
  with jobs as (
    select jobname, split_part(btrim(schedule), ' ', 1) as m, split_part(btrim(schedule), ' ', 2) as h
      from cron.job
     where active and jobname <> 'business-audience-daily'
  )
  select string_agg(j.jobname, ', ' order by j.jobname) into v_other
    from jobs j
   where (j.h = '*' or (j.h ~ '^\d+$' and j.h::integer = 3) or (j.h ~ '^\*/\d+$' and 3 % split_part(j.h, '/', 2)::integer = 0))
     and (j.m = '*'
       or (j.m ~ '^\d+$' and j.m::integer = 36)
       or (j.m ~ '^\*/\d+$' and 36 % split_part(j.m, '/', 2)::integer = 0)
       or (j.m ~ '^\d+-\d+/\d+$'
           and 36 between split_part(split_part(j.m, '/', 1), '-', 1)::integer and split_part(split_part(j.m, '/', 1), '-', 2)::integer
           and (36 - split_part(split_part(j.m, '/', 1), '-', 1)::integer) % split_part(j.m, '/', 2)::integer = 0));
  if v_other is not null then
    raise exception 'business-audience-daily would share 03:36 with: %', v_other;
  end if;
end;
$cron_check$;

-- ---------------------------------------------------------------------------
-- 6. Grants
-- ---------------------------------------------------------------------------
revoke all on function public.business_audience_min_group() from public, anon, authenticated;
revoke all on function public.business_audience_refresh(uuid) from public, anon, authenticated;
revoke all on function public.business_audience_daily() from public, anon, authenticated;
revoke all on function public.business_audience_state() from public, anon, authenticated;
grant execute on function public.business_audience_daily() to service_role;

-- As the member, through Panfilo.ai for business's tool (the Worker, the member's own token).
revoke all on function public.business_audience_insights(uuid, text) from public, anon;
grant execute on function public.business_audience_insights(uuid, text) to authenticated;

-- HIMMIH staff, through the Business gateway.
revoke all on function public.business_admin_audience() from public, anon;
revoke all on function public.business_admin_audience_refresh() from public, anon;
grant execute on function public.business_admin_audience() to authenticated;
grant execute on function public.business_admin_audience_refresh() to authenticated;

NOTIFY pgrst, 'reload schema';
