-- Members list: order by community role hierarchy first (Global Admin >
-- Country Leader > City Leader > Organizer > Member), then by whichever
-- sort the caller picked, within each tier. Requested by the owner after
-- seeing the Members tab list roles in arbitrary order.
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
     case r.community_role
       when 'global_admin' then 1
       when 'country_leader' then 2
       when 'city_leader' then 3
       when 'organizer' then 4
       else 5
     end asc,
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
