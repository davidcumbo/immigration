-- Community Management — audit writer, rate limiting, scope resolution, and the
-- read/write RPCs the UI talks to.
--
-- Every function here follows the same shape:
--   authenticate -> resolve trusted scope -> verify the request is inside it
--   -> rate limit (writes) -> execute -> write an audit record
-- and fails closed on anything uncertain. Nothing accepts a role, scope or admin
-- flag from the caller: the country/city arguments are *filters*, always
-- re-validated against public.community_can() before a single row is read.

-- ---------------------------------------------------------------------------
-- 1. Audit writer (internal — never callable from a session)
-- ---------------------------------------------------------------------------

create or replace function public.community_audit_write(
  p_action text,
  p_outcome text default 'success',
  p_target_user_id uuid default null,
  p_target_resource text default null,
  p_target_id uuid default null,
  p_country_id uuid default null,
  p_city text default null,
  p_event_id uuid default null,
  p_previous_state jsonb default null,
  p_new_state jsonb default null
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  insert into public.community_audit_log (
    actor_id, actor_role, action, target_user_id, target_resource, target_id,
    country_id, city, event_id, previous_state, new_state, outcome
  ) values (
    auth.uid(), public.community_role(), p_action, p_target_user_id, p_target_resource,
    p_target_id, p_country_id, p_city, p_event_id, p_previous_state, p_new_state, p_outcome
  );
end;
$$;

-- Privileged writer: only other SECURITY DEFINER functions in this schema may
-- reach it. Exposing it would let anyone forge audit history.
revoke all on function public.community_audit_write(text, text, uuid, text, uuid, uuid, text, uuid, jsonb, jsonb)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Rate limiting
-- ---------------------------------------------------------------------------

create table if not exists public.community_rate_limits (
  actor_id uuid not null,
  action text not null,
  window_start timestamptz not null,
  hits integer not null default 0,
  primary key (actor_id, action, window_start)
);

alter table public.community_rate_limits enable row level security;
revoke all on public.community_rate_limits from anon, authenticated;

create or replace function public.community_rate_limit(
  p_action text,
  p_max integer,
  p_window_seconds integer
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_window timestamptz;
  v_hits integer;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  -- Fixed windows: cheap, index-free on a tiny table, and good enough to stop
  -- enumeration and bulk-messaging abuse without a background job.
  v_window := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);

  insert into public.community_rate_limits (actor_id, action, window_start, hits)
  values (auth.uid(), p_action, v_window, 1)
  on conflict (actor_id, action, window_start)
  do update set hits = public.community_rate_limits.hits + 1
  returning hits into v_hits;

  -- Opportunistic self-cleanup: bounded to this caller's own stale rows.
  delete from public.community_rate_limits
   where actor_id = auth.uid() and window_start < now() - interval '1 day';

  if v_hits > p_max then
    perform public.community_audit_write('rate_limit_exceeded', 'denied', null, p_action);
    raise exception 'Too many requests. Please wait and try again.' using errcode = '53400';
  end if;
end;
$$;

revoke all on function public.community_rate_limit(text, integer, integer) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Scope resolution — turns a *requested* filter into a *trusted* scope
-- ---------------------------------------------------------------------------

-- Returns the country/city the caller is actually allowed to act on, given what
-- they asked for. A leader who asks for someone else's country does not get
-- silently redirected to their own — they get a hard 42501, which is what makes
-- a tampered ?country= param a dead end rather than a probe.
create or replace function public.community_resolve_scope(
  p_permission text,
  p_country_id uuid default null,
  p_city text default null
)
returns table (country_id uuid, city text)
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_role text;
  v_country uuid;
  v_city text;
  v_city_key text;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  v_role := public.community_role();

  if v_role = 'global_admin' then
    country_id := p_country_id;
    city := nullif(btrim(coalesce(p_city, '')), '');
    if not public.community_role_grants(v_role, p_permission) then
      raise exception 'Not authorized' using errcode = '42501';
    end if;
    return next;
    return;
  end if;

  v_country := public.community_scope_country();
  if v_country is null then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  -- An omitted country means "my own scope"; a different country is a refusal.
  if p_country_id is not null and p_country_id <> v_country then
    perform public.community_audit_write(
      'unauthorized_scope_attempt', 'denied', null, p_permission, null, p_country_id, p_city);
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  v_city := nullif(btrim(coalesce(p_city, '')), '');

  if v_role = 'city_leader' then
    v_city_key := public.community_scope_city_key();
    if v_city_key is null then
      raise exception 'Not authorized' using errcode = '42501';
    end if;
    if v_city is not null and public.community_city_key(v_city) is distinct from v_city_key then
      perform public.community_audit_write(
        'unauthorized_scope_attempt', 'denied', null, p_permission, null, v_country, v_city);
      raise exception 'Not authorized' using errcode = '42501';
    end if;
    -- A City Leader's scope is their city, whether or not they asked for it.
    select p.leadership_city into v_city from public.profiles p where p.id = auth.uid();
  end if;

  if not public.community_can(p_permission, v_country, v_city) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  country_id := v_country;
  city := v_city;
  return next;
end;
$$;

revoke all on function public.community_resolve_scope(text, uuid, text) from public, anon;
grant execute on function public.community_resolve_scope(text, uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Membership derivation (reads existing data — no new membership table)
-- ---------------------------------------------------------------------------

-- A member of country X is a profile that states X as its country, or that has
-- taken part in an event held in X. City works the same way, via current_city or
-- the city of the events they joined. This mirrors how notify_new_event()
-- already decides who "belongs" to a country.
create or replace function public.community_member_ids(p_country_id uuid, p_city_key text)
returns table (user_id uuid)
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select p.id
    from public.profiles p
   where p_country_id is not null
     and public.community_city_key(p.country) =
         (select public.community_city_key(c.name) from public.countries c where c.id = p_country_id)
     and (p_city_key is null or public.community_city_key(p.current_city) = p_city_key)
  union
  select ep.user_id
    from public.event_participants ep
    join public.events e on e.id = ep.event_id
   where p_country_id is not null
     and e.country_id = p_country_id
     and ep.status <> 'cancelou'
     and (p_city_key is null or public.community_city_key(e.city) = p_city_key);
$$;

revoke all on function public.community_member_ids(uuid, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5. Bootstrap context for the UI
-- ---------------------------------------------------------------------------

-- The frontend never decides what it may see: it asks for this, and renders
-- exactly what comes back. Returns 'member'/'anonymous' with no permissions for
-- everyone who has no business here, so the page can render a clean 403 without
-- ever having loaded restricted data first.
create or replace function public.community_context()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_role text;
  v_country uuid;
  v_city text;
  v_perms text[];
  v_countries jsonb;
  v_events jsonb;
begin
  if auth.uid() is null then
    return jsonb_build_object('role', 'anonymous', 'permissions', '[]'::jsonb);
  end if;

  v_role := public.community_role();

  select array_agg(perm order by perm) into v_perms
  from unnest(array[
    'community.dashboard.read','community.members.read','community.members.manage',
    'community.team.read','community.organizers.assign','community.city_leaders.assign',
    'community.country_leaders.assign','community.events.read','community.attendance.read',
    'community.contributions.read','community.communications.send','community.incidents.read',
    'community.incidents.manage','community.reports.read','community.reports.create',
    'community.audit.read','community.admin.override'
  ]) as perm
  where public.community_role_grants(v_role, perm);

  if v_role = 'global_admin' then
    select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name) order by c.name), '[]'::jsonb)
      into v_countries from public.countries c;
  elsif v_role in ('country_leader', 'city_leader') then
    v_country := public.community_scope_country();
    select p.leadership_city into v_city from public.profiles p where p.id = auth.uid();
    if v_role = 'country_leader' then v_city := null; end if;
    select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name)), '[]'::jsonb)
      into v_countries from public.countries c where c.id = v_country;
  else
    v_countries := '[]'::jsonb;
  end if;

  -- Organizers get an explicit list of the events they may operate on; there is
  -- no country or city dimension to their access at all.
  if v_role = 'organizer' then
    select coalesce(jsonb_agg(jsonb_build_object(
             'id', e.id, 'title', e.title, 'city', e.city, 'country_id', e.country_id,
             'event_date', e.event_date) order by e.event_date desc), '[]'::jsonb)
      into v_events
      from public.events e
     where e.organizer_id = auth.uid()
        or exists (select 1 from public.community_role_assignments a
                    where a.user_id = auth.uid() and a.role = 'organizer'
                      and a.status = 'active' and a.event_id = e.id);
  else
    v_events := '[]'::jsonb;
  end if;

  return jsonb_build_object(
    'role', v_role,
    'permissions', to_jsonb(coalesce(v_perms, array[]::text[])),
    'country_id', v_country,
    'country_name', (select c.name from public.countries c where c.id = v_country),
    'city', v_city,
    'countries', coalesce(v_countries, '[]'::jsonb),
    'events', coalesce(v_events, '[]'::jsonb),
    -- Contributions are produced by the participation flow, not by this module.
    -- No contribution store exists on this platform yet, so the UI must show the
    -- metric as unavailable rather than invent or duplicate one.
    'contributions_tracked', false
  );
end;
$$;

revoke all on function public.community_context() from public, anon;
grant execute on function public.community_context() to authenticated;

-- ---------------------------------------------------------------------------
-- 6. Overview metrics
-- ---------------------------------------------------------------------------

create or replace function public.community_overview(
  p_country_id uuid default null,
  p_city text default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_scope record;
  v_country uuid;
  v_city_key text;
  v_members bigint;
  v_new_members bigint;
  v_suspended bigint;
  v_cities bigint;
  v_upcoming bigint;
  v_past bigint;
  v_confirmed bigint;
  v_attended bigint;
  v_leaders bigint;
  v_organizers bigint;
begin
  select * into v_scope from public.community_resolve_scope('community.dashboard.read', p_country_id, p_city);
  v_country := v_scope.country_id;
  v_city_key := public.community_city_key(v_scope.city);

  if v_country is null then
    -- Global Admin, global scope: platform-wide totals, no per-country joins.
    select count(*) into v_members from public.profiles;
    select count(*) into v_new_members from public.profiles
      where created_at >= date_trunc('month', now());
    select count(distinct public.community_city_key(e.city)) into v_cities from public.events e;
    select count(*) filter (where (e.event_date + coalesce(e.end_time, e.start_time)) >= now()),
           count(*) filter (where (e.event_date + coalesce(e.end_time, e.start_time)) <  now())
      into v_upcoming, v_past from public.events e;
    select count(*) filter (where ep.status <> 'cancelou'),
           count(*) filter (where ep.status = 'presente')
      into v_confirmed, v_attended from public.event_participants ep;
    select count(*) into v_leaders from public.profiles
      where platform_role in ('leader', 'coordinator');
    select count(distinct a.user_id) into v_organizers
      from public.community_role_assignments a where a.role = 'organizer' and a.status = 'active';
    select count(*) into v_suspended from public.community_member_status where status = 'suspended';
  else
    select count(*) into v_members from public.community_member_ids(v_country, v_city_key);

    select count(*) into v_new_members
      from public.community_member_ids(v_country, v_city_key) m
      join public.profiles p on p.id = m.user_id
     where p.created_at >= date_trunc('month', now());

    select count(*) into v_suspended
      from public.community_member_ids(v_country, v_city_key) m
      join public.community_member_status s on s.user_id = m.user_id
     where s.status = 'suspended';

    select count(distinct public.community_city_key(e.city)) into v_cities
      from public.events e
     where e.country_id = v_country
       and (v_city_key is null or public.community_city_key(e.city) = v_city_key);

    select count(*) filter (where (e.event_date + coalesce(e.end_time, e.start_time)) >= now()),
           count(*) filter (where (e.event_date + coalesce(e.end_time, e.start_time)) <  now())
      into v_upcoming, v_past
      from public.events e
     where e.country_id = v_country
       and (v_city_key is null or public.community_city_key(e.city) = v_city_key);

    select count(*) filter (where ep.status <> 'cancelou'),
           count(*) filter (where ep.status = 'presente')
      into v_confirmed, v_attended
      from public.event_participants ep
      join public.events e on e.id = ep.event_id
     where e.country_id = v_country
       and (v_city_key is null or public.community_city_key(e.city) = v_city_key);

    select count(*) into v_leaders
      from public.profiles p
     where p.leadership_country_id = v_country
       and p.platform_role in ('leader', 'coordinator')
       and (v_city_key is null
            or p.platform_role = 'leader'
            or public.community_city_key(p.leadership_city) = v_city_key);

    select count(distinct a.user_id) into v_organizers
      from public.community_role_assignments a
      join public.events e on e.id = a.event_id
     where a.role = 'organizer' and a.status = 'active'
       and e.country_id = v_country
       and (v_city_key is null or public.community_city_key(e.city) = v_city_key);
  end if;

  return jsonb_build_object(
    'country_id', v_country,
    'city', v_scope.city,
    'total_members', coalesce(v_members, 0),
    'active_members', greatest(coalesce(v_members, 0) - coalesce(v_suspended, 0), 0),
    'suspended_members', coalesce(v_suspended, 0),
    'new_members_this_month', coalesce(v_new_members, 0),
    'cities', coalesce(v_cities, 0),
    'upcoming_events', coalesce(v_upcoming, 0),
    'past_events', coalesce(v_past, 0),
    -- Three separate concepts, deliberately never collapsed into one field.
    'confirmed_participants', coalesce(v_confirmed, 0),
    'qr_attendances', coalesce(v_attended, 0),
    'attendance_rate', case when coalesce(v_confirmed, 0) = 0 then null
                            else round((v_attended::numeric / v_confirmed) * 100, 1) end,
    'confirmed_contributions', null,
    'contributions_tracked', false,
    'community_leaders', coalesce(v_leaders, 0),
    'organizers', coalesce(v_organizers, 0)
  );
end;
$$;

revoke all on function public.community_overview(uuid, text) from public, anon;
grant execute on function public.community_overview(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 7. Members list (server-side search, filter, sort, pagination)
-- ---------------------------------------------------------------------------

-- Returns a community-focused projection only. Email, birth date, gender, ban
-- flags and every other account/security field are deliberately absent: a
-- community leader has no operational need for them.
create or replace function public.community_members(
  p_country_id uuid,
  p_city text default null,
  p_search text default null,
  p_status text default null,
  p_sort text default 'name',
  p_limit integer default 25,
  p_offset integer default 0
)
returns table (
  user_id uuid,
  full_name text,
  username text,
  avatar_url text,
  country text,
  city text,
  community_role text,
  member_since timestamptz,
  events_joined bigint,
  confirmed_participations bigint,
  qr_attendances bigint,
  last_community_activity timestamptz,
  community_status text,
  total_count bigint
)
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_scope record;
  v_country uuid;
  v_city_key text;
  v_limit integer;
  v_offset integer;
  v_pattern text;
  v_sort text;
begin
  if p_country_id is null then
    -- Listing is always inside a country. The Overview covers global totals;
    -- an unbounded platform-wide member dump is not something this page offers.
    raise exception 'A country is required' using errcode = '22023';
  end if;

  select * into v_scope from public.community_resolve_scope('community.members.read', p_country_id, p_city);
  v_country := v_scope.country_id;
  v_city_key := public.community_city_key(v_scope.city);

  perform public.community_rate_limit('members.search', 120, 60);

  v_limit := least(greatest(coalesce(p_limit, 25), 1), 100);
  v_offset := greatest(coalesce(p_offset, 0), 0);
  v_sort := case when coalesce(p_sort, 'name') in
                 ('name', 'recent', 'attendance', 'activity') then p_sort else 'name' end;

  if nullif(btrim(coalesce(p_search, '')), '') is not null then
    -- Wildcards are escaped so a search term can never widen its own pattern.
    v_pattern := '%' || replace(replace(replace(btrim(p_search), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;

  return query
  with scoped as (
    select m.user_id from public.community_member_ids(v_country, v_city_key) m
  ),
  stats as (
    select ep.user_id,
           count(*) as events_joined,
           count(*) filter (where ep.status <> 'cancelou') as confirmed,
           count(*) filter (where ep.status = 'presente') as attended,
           max(greatest(ep.registered_at, coalesce(ep.checkin_at, ep.registered_at))) as last_activity
      from public.event_participants ep
      join public.events e on e.id = ep.event_id
     where e.country_id = v_country
       and (v_city_key is null or public.community_city_key(e.city) = v_city_key)
     group by ep.user_id
  ),
  member_rows as (
    select p.id,
           p.full_name,
           p.username,
           p.avatar_url,
           p.country,
           p.current_city,
           case
             when exists (select 1 from public.user_roles ur where ur.user_id = p.id and ur.role = 'admin')
               then 'global_admin'
             when p.platform_role = 'leader' and p.leadership_country_id = v_country then 'country_leader'
             when p.platform_role = 'coordinator' and p.leadership_country_id = v_country then 'city_leader'
             when exists (select 1 from public.community_role_assignments a
                           join public.events e2 on e2.id = a.event_id
                          where a.user_id = p.id and a.role = 'organizer'
                            and a.status = 'active' and e2.country_id = v_country)
               then 'organizer'
             when exists (select 1 from public.events e3 where e3.organizer_id = p.id and e3.country_id = v_country)
               then 'organizer'
             else 'member'
           end as community_role,
           p.created_at,
           coalesce(st.events_joined, 0) as events_joined,
           coalesce(st.confirmed, 0) as confirmed,
           coalesce(st.attended, 0) as attended,
           st.last_activity,
           coalesce(cms.status, 'active') as community_status
      from scoped s
      join public.profiles p on p.id = s.user_id
      left join stats st on st.user_id = p.id
      left join public.community_member_status cms on cms.user_id = p.id
     where (v_pattern is null
            or p.full_name ilike v_pattern
            or p.username ilike v_pattern)
       and (p_status is null or coalesce(cms.status, 'active') = p_status)
  ),
  counted as (select count(*) as n from member_rows)
  select r.id, r.full_name, r.username, r.avatar_url, r.country, r.current_city,
         r.community_role, r.created_at, r.events_joined, r.confirmed, r.attended,
         r.last_activity, r.community_status, c.n
    from member_rows r cross join counted c
   order by
     case when v_sort = 'name' then lower(coalesce(r.full_name, r.username, '')) end asc,
     case when v_sort = 'recent' then r.created_at end desc,
     case when v_sort = 'attendance' then r.attended end desc,
     case when v_sort = 'activity' then r.last_activity end desc,
     r.id
   limit v_limit offset v_offset;
end;
$$;

revoke all on function public.community_members(uuid, text, text, text, text, integer, integer) from public, anon;
grant execute on function public.community_members(uuid, text, text, text, text, integer, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- 8. Member detail (community-focused, never account-focused)
-- ---------------------------------------------------------------------------

create or replace function public.community_member_detail(
  p_user_id uuid,
  p_country_id uuid,
  p_city text default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_scope record;
  v_country uuid;
  v_city_key text;
  v_profile record;
  v_stats record;
  v_history jsonb;
  v_recent jsonb;
begin
  if p_country_id is null or p_user_id is null then
    raise exception 'A country and a member are required' using errcode = '22023';
  end if;

  select * into v_scope from public.community_resolve_scope('community.members.read', p_country_id, p_city);
  v_country := v_scope.country_id;
  v_city_key := public.community_city_key(v_scope.city);

  perform public.community_rate_limit('members.detail', 120, 60);

  -- The requested member must actually be inside the caller's scope. This is the
  -- check that makes /community-management?member=<someone-elses-id> useless.
  if not exists (select 1 from public.community_member_ids(v_country, v_city_key) m where m.user_id = p_user_id) then
    perform public.community_audit_write(
      'unauthorized_scope_attempt', 'denied', p_user_id, 'community_member', null, v_country, v_scope.city);
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  select p.id, p.full_name, p.username, p.avatar_url, p.country, p.current_city,
         p.created_at, p.community_visas, p.platform_role, p.leadership_city,
         p.leadership_country_id
    into v_profile
    from public.profiles p where p.id = p_user_id;

  select count(*) as events_joined,
         count(*) filter (where ep.status <> 'cancelou') as confirmed,
         count(*) filter (where ep.status = 'presente') as attended,
         count(*) filter (where ep.status = 'nao_compareceu') as no_shows,
         max(greatest(ep.registered_at, coalesce(ep.checkin_at, ep.registered_at))) as last_activity
    into v_stats
    from public.event_participants ep
    join public.events e on e.id = ep.event_id
   where ep.user_id = p_user_id
     and e.country_id = v_country
     and (v_city_key is null or public.community_city_key(e.city) = v_city_key);

  select coalesce(jsonb_agg(jsonb_build_object(
           'role', a.role, 'city', a.city, 'event_id', a.event_id,
           'status', a.status, 'assigned_at', a.assigned_at, 'revoked_at', a.revoked_at
         ) order by a.assigned_at desc), '[]'::jsonb)
    into v_history
    from public.community_role_assignments a
   where a.user_id = p_user_id and a.country_id = v_country;

  select coalesce(jsonb_agg(x order by x->>'event_date' desc), '[]'::jsonb) into v_recent
  from (
    select jsonb_build_object(
             'event_id', e.id, 'title', e.title, 'city', e.city,
             'event_date', e.event_date, 'status', ep.status,
             'checkin_at', ep.checkin_at) as x
      from public.event_participants ep
      join public.events e on e.id = ep.event_id
     where ep.user_id = p_user_id
       and e.country_id = v_country
       and (v_city_key is null or public.community_city_key(e.city) = v_city_key)
     order by e.event_date desc
     limit 20
  ) t;

  return jsonb_build_object(
    'user_id', v_profile.id,
    'full_name', v_profile.full_name,
    'username', v_profile.username,
    'avatar_url', v_profile.avatar_url,
    'country', v_profile.country,
    'city', v_profile.current_city,
    'member_since', v_profile.created_at,
    'community_visas', v_profile.community_visas,
    'community_role', case
      when v_profile.platform_role = 'leader' and v_profile.leadership_country_id = v_country then 'country_leader'
      when v_profile.platform_role = 'coordinator' and v_profile.leadership_country_id = v_country then 'city_leader'
      else 'member' end,
    'leadership_city', v_profile.leadership_city,
    'events_joined', coalesce(v_stats.events_joined, 0),
    'confirmed_participations', coalesce(v_stats.confirmed, 0),
    'qr_attendances', coalesce(v_stats.attended, 0),
    'no_shows', coalesce(v_stats.no_shows, 0),
    'confirmed_contributions', null,
    'contributions_tracked', false,
    'last_community_activity', v_stats.last_activity,
    'community_status', coalesce(
      (select s.status from public.community_member_status s where s.user_id = p_user_id), 'active'),
    'community_status_reason',
      (select s.reason from public.community_member_status s where s.user_id = p_user_id),
    'role_history', v_history,
    'recent_events', v_recent
  );
end;
$$;

revoke all on function public.community_member_detail(uuid, uuid, text) from public, anon;
grant execute on function public.community_member_detail(uuid, uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 9. Team, cities, events
-- ---------------------------------------------------------------------------

create or replace function public.community_team(
  p_country_id uuid,
  p_city text default null
)
returns table (
  user_id uuid,
  full_name text,
  username text,
  avatar_url text,
  role text,
  city text,
  event_id uuid,
  event_title text,
  status text,
  assigned_at timestamptz,
  revoked_at timestamptz,
  assignment_id uuid
)
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_scope record;
  v_country uuid;
  v_city_key text;
begin
  if p_country_id is null then
    raise exception 'A country is required' using errcode = '22023';
  end if;

  select * into v_scope from public.community_resolve_scope('community.team.read', p_country_id, p_city);
  v_country := v_scope.country_id;
  v_city_key := public.community_city_key(v_scope.city);

  return query
  -- Leaders and city leaders come from profiles, the live source of truth;
  -- assignment rows carry the history, not the current state.
  select p.id, p.full_name, p.username, p.avatar_url,
         case p.platform_role when 'leader' then 'country_leader' else 'city_leader' end,
         p.leadership_city, null::uuid, null::text, 'active'::text, p.appointed_at,
         null::timestamptz,
         (select a.id from public.community_role_assignments a
           where a.user_id = p.id and a.country_id = v_country and a.status = 'active'
             and a.role in ('country_leader', 'city_leader')
           order by a.assigned_at desc limit 1)
    from public.profiles p
   where p.leadership_country_id = v_country
     and p.platform_role in ('leader', 'coordinator')
     and (v_city_key is null
          or p.platform_role = 'leader'
          or public.community_city_key(p.leadership_city) = v_city_key)
  union all
  select p.id, p.full_name, p.username, p.avatar_url,
         'organizer', e.city, e.id, e.title, a.status, a.assigned_at, a.revoked_at, a.id
    from public.community_role_assignments a
    join public.events e on e.id = a.event_id
    join public.profiles p on p.id = a.user_id
   where a.role = 'organizer'
     and e.country_id = v_country
     and (v_city_key is null or public.community_city_key(e.city) = v_city_key)
   order by 5, 10 desc nulls last;
end;
$$;

revoke all on function public.community_team(uuid, text) from public, anon;
grant execute on function public.community_team(uuid, text) to authenticated;

create or replace function public.community_cities(p_country_id uuid)
returns table (city text, city_key text, events bigint, members bigint, city_leaders bigint)
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_scope record;
  v_country uuid;
  v_city_key text;
begin
  if p_country_id is null then
    raise exception 'A country is required' using errcode = '22023';
  end if;

  select * into v_scope from public.community_resolve_scope('community.dashboard.read', p_country_id, null);
  v_country := v_scope.country_id;
  v_city_key := public.community_city_key(v_scope.city);

  return query
  with keys as (
    select public.community_city_key(e.city) as k, min(e.city) as label
      from public.events e where e.country_id = v_country
       and public.community_city_key(e.city) is not null
     group by 1
    union
    select public.community_city_key(p.leadership_city), min(p.leadership_city)
      from public.profiles p
     where p.leadership_country_id = v_country and p.platform_role = 'coordinator'
       and public.community_city_key(p.leadership_city) is not null
     group by 1
  )
  select k.label, k.k,
         (select count(*) from public.events e
           where e.country_id = v_country and public.community_city_key(e.city) = k.k),
         (select count(*) from public.community_member_ids(v_country, k.k)),
         (select count(*) from public.profiles p
           where p.leadership_country_id = v_country and p.platform_role = 'coordinator'
             and public.community_city_key(p.leadership_city) = k.k)
    from keys k
   where v_city_key is null or k.k = v_city_key
   order by 1;
end;
$$;

revoke all on function public.community_cities(uuid) from public, anon;
grant execute on function public.community_cities(uuid) to authenticated;

create or replace function public.community_events(
  p_country_id uuid,
  p_city text default null,
  p_timeframe text default 'upcoming',
  p_search text default null,
  p_limit integer default 25,
  p_offset integer default 0
)
returns table (
  event_id uuid,
  title text,
  category text,
  city text,
  event_date date,
  start_time time,
  end_time time,
  organizer_id uuid,
  organizer_name text,
  max_participants integer,
  registered bigint,
  confirmed_participants bigint,
  qr_attendances bigint,
  no_shows bigint,
  attendance_rate numeric,
  total_count bigint
)
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_role text := public.community_role();
  v_scope record;
  v_country uuid;
  v_city_key text;
  v_limit integer := least(greatest(coalesce(p_limit, 25), 1), 100);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_pattern text;
  v_timeframe text := case when coalesce(p_timeframe, 'upcoming') in ('upcoming', 'past', 'all')
                           then p_timeframe else 'upcoming' end;
begin
  if nullif(btrim(coalesce(p_search, '')), '') is not null then
    v_pattern := '%' || replace(replace(replace(btrim(p_search), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;

  if v_role = 'organizer' then
    -- Event-scoped role: the country/city filters are ignored entirely and the
    -- list is exactly the events this organizer is assigned to. Nothing else.
    return query
    with base as (
      select e.* from public.events e
       where public.community_is_organizer_of(e.id)
         and (v_pattern is null or e.title ilike v_pattern)
         and (v_timeframe = 'all'
              or (v_timeframe = 'upcoming' and (e.event_date + coalesce(e.end_time, e.start_time)) >= now())
              or (v_timeframe = 'past' and (e.event_date + coalesce(e.end_time, e.start_time)) < now()))
    ), counted as (select count(*) as n from base)
    select b.id, b.title, b.category, b.city, b.event_date, b.start_time, b.end_time,
           b.organizer_id, op.full_name, b.max_participants,
           (select count(*) from public.event_participants ep where ep.event_id = b.id),
           (select count(*) from public.event_participants ep where ep.event_id = b.id and ep.status <> 'cancelou'),
           (select count(*) from public.event_participants ep where ep.event_id = b.id and ep.status = 'presente'),
           (select count(*) from public.event_participants ep where ep.event_id = b.id and ep.status = 'nao_compareceu'),
           case when (select count(*) from public.event_participants ep where ep.event_id = b.id and ep.status <> 'cancelou') = 0
                then null
                else round((select count(*) from public.event_participants ep where ep.event_id = b.id and ep.status = 'presente')::numeric
                     / (select count(*) from public.event_participants ep where ep.event_id = b.id and ep.status <> 'cancelou') * 100, 1)
           end,
           c.n
      from base b cross join counted c
      left join public.profiles op on op.id = b.organizer_id
     order by b.event_date desc
     limit v_limit offset v_offset;
    return;
  end if;

  select * into v_scope from public.community_resolve_scope('community.events.read', p_country_id, p_city);
  v_country := v_scope.country_id;
  v_city_key := public.community_city_key(v_scope.city);

  return query
  with base as (
    select e.* from public.events e
     where (v_country is null or e.country_id = v_country)
       and (v_city_key is null or public.community_city_key(e.city) = v_city_key)
       and (v_pattern is null or e.title ilike v_pattern)
       and (v_timeframe = 'all'
            or (v_timeframe = 'upcoming' and (e.event_date + coalesce(e.end_time, e.start_time)) >= now())
            or (v_timeframe = 'past' and (e.event_date + coalesce(e.end_time, e.start_time)) < now()))
  ), counted as (select count(*) as n from base)
  select b.id, b.title, b.category, b.city, b.event_date, b.start_time, b.end_time,
         b.organizer_id, op.full_name, b.max_participants,
         (select count(*) from public.event_participants ep where ep.event_id = b.id),
         (select count(*) from public.event_participants ep where ep.event_id = b.id and ep.status <> 'cancelou'),
         (select count(*) from public.event_participants ep where ep.event_id = b.id and ep.status = 'presente'),
         (select count(*) from public.event_participants ep where ep.event_id = b.id and ep.status = 'nao_compareceu'),
         case when (select count(*) from public.event_participants ep where ep.event_id = b.id and ep.status <> 'cancelou') = 0
              then null
              else round((select count(*) from public.event_participants ep where ep.event_id = b.id and ep.status = 'presente')::numeric
                   / (select count(*) from public.event_participants ep where ep.event_id = b.id and ep.status <> 'cancelou') * 100, 1)
         end,
         c.n
    from base b cross join counted c
    left join public.profiles op on op.id = b.organizer_id
   order by b.event_date desc
   limit v_limit offset v_offset;
end;
$$;

revoke all on function public.community_events(uuid, text, text, text, integer, integer) from public, anon;
grant execute on function public.community_events(uuid, text, text, text, integer, integer) to authenticated;

-- Participant list for a single event. Reuses the existing QR attendance state
-- as the source of truth and never returns the QR secret itself.
create or replace function public.community_event_participants(
  p_event_id uuid,
  p_status text default null,
  p_limit integer default 50,
  p_offset integer default 0
)
returns table (
  registration_id uuid,
  user_id uuid,
  full_name text,
  username text,
  avatar_url text,
  status text,
  registered_at timestamptz,
  checkin_at timestamptz,
  total_count bigint
)
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_event record;
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 200);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
begin
  select e.id, e.country_id, e.city into v_event from public.events e where e.id = p_event_id;
  if v_event.id is null then
    raise exception 'Not authorized' using errcode = '42501';  -- do not confirm existence
  end if;

  if not public.community_can('community.attendance.read', v_event.country_id, v_event.city, v_event.id) then
    perform public.community_audit_write(
      'unauthorized_scope_attempt', 'denied', null, 'event_participants', p_event_id,
      v_event.country_id, v_event.city, p_event_id);
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  return query
  with base as (
    select ep.* from public.event_participants ep
     where ep.event_id = p_event_id
       and (p_status is null or ep.status = p_status)
  ), counted as (select count(*) as n from base)
  select b.id, b.user_id, p.full_name, p.username, p.avatar_url, b.status,
         b.registered_at, b.checkin_at, c.n
    from base b cross join counted c
    join public.profiles p on p.id = b.user_id
   order by b.registered_at
   limit v_limit offset v_offset;
end;
$$;

revoke all on function public.community_event_participants(uuid, text, integer, integer) from public, anon;
grant execute on function public.community_event_participants(uuid, text, integer, integer) to authenticated;
