-- Global Admins never appeared in the Team roster at all — only leaders,
-- city leaders and organizers were selected. Adds admins who are members of
-- this country's community (same test the Members tab already uses via
-- community_member_ids) so the person at the top of the hierarchy shows up
-- automatically, without anyone having to "assign" them a community role.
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
  with team_rows as (
    select p.id, p.full_name, p.username, p.avatar_url,
           'global_admin'::text as role,
           p.current_city as city, null::uuid as event_id, null::text as event_title,
           'active'::text as status, coalesce(ur.updated_at, p.created_at) as assigned_at,
           null::timestamptz as revoked_at,
           null::uuid as assignment_id
      from public.user_roles ur
      join public.profiles p on p.id = ur.user_id
     where ur.role = 'admin'
       and exists (select 1 from public.community_member_ids(v_country, v_city_key) m where m.user_id = p.id)
    union all
    select p.id, p.full_name, p.username, p.avatar_url,
           case p.platform_role when 'leader' then 'country_leader' else 'city_leader' end as role,
           p.leadership_city as city, null::uuid as event_id, null::text as event_title,
           'active'::text as status, p.appointed_at as assigned_at,
           null::timestamptz as revoked_at,
           (select a.id from public.community_role_assignments a
             where a.user_id = p.id and a.country_id = v_country and a.status = 'active'
               and a.role in ('country_leader', 'city_leader')
             order by a.assigned_at desc limit 1) as assignment_id
      from public.profiles p
     where p.leadership_country_id = v_country
       and p.platform_role in ('leader', 'coordinator')
       and (v_city_key is null
            or p.platform_role = 'leader'
            or public.community_city_key(p.leadership_city) = v_city_key)
    union all
    select p.id, p.full_name, p.username, p.avatar_url,
           'organizer' as role, e.city, e.id, e.title, a.status, a.assigned_at, a.revoked_at, a.id
      from public.community_role_assignments a
      join public.events e on e.id = a.event_id
      join public.profiles p on p.id = a.user_id
     where a.role = 'organizer'
       and e.country_id = v_country
       and (v_city_key is null or public.community_city_key(e.city) = v_city_key)
  )
  select * from team_rows
   order by
     -- team_rows.role, not bare `role` — the function's own `role` OUT
     -- parameter (from `returns table`) otherwise shadows the CTE column.
     case team_rows.role
       when 'global_admin' then 1
       when 'country_leader' then 2
       when 'city_leader' then 3
       when 'organizer' then 4
       else 5
     end,
     team_rows.assigned_at desc nulls last;
end;
$$;

revoke all on function public.community_team(uuid, text) from public, anon;
grant execute on function public.community_team(uuid, text) to authenticated;
