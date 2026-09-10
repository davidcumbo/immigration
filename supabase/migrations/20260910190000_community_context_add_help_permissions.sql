-- community_context() has its own hardcoded permission allowlist (separate
-- from community_role_grants()'s CASE statement, which already includes the
-- two new permissions). Without this, the frontend's CommunityContext.permissions
-- array would never contain community.help.read/manage even for a real leader,
-- so the UI mirror (communityPermissions.ts can()) would hide every Help
-- control -- a UX bug, not a security one (the RPCs re-derive authorization
-- independently), but it would make the feature unusable from the UI.

create or replace function public.community_context()
returns jsonb
language plpgsql
stable
security definer
set search_path to 'pg_catalog', 'public'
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
    'community.contributions.read','community.contributions.manage',
    'community.help.read','community.help.manage',
    'community.communications.send','community.incidents.read',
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
    'contributions_tracked', true
  );
end;
$$;
