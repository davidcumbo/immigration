-- community_member_detail had two bugs, both visible to the owner viewing a
-- Global Admin's row as a National Leader (Lider Nacional):
--   1. Its community_role computation never checked user_roles.role='admin'
--      (unlike community_members' list version), so a Global Admin's own
--      detail card displayed community_role = 'member'. The Members tab
--      then read that wrong role and rendered the Suspend control, which
--      would have failed server-side anyway (community_set_member_status
--      already shields admin targets) but is misleading and looks broken.
--   2. Nothing stopped a non-global-admin leader from opening a Global
--      Admin's detail card at all. Admins are "out of reach of local
--      community discipline" for status changes already (see
--      community_set_member_status) — this applies the same shield to
--      viewing, not just to acting.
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
  v_target_is_admin boolean;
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

  v_target_is_admin := exists (select 1 from public.user_roles ur where ur.user_id = p_user_id and ur.role = 'admin');
  if v_target_is_admin and public.community_role() <> 'global_admin' then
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
      when v_target_is_admin then 'global_admin'
      when v_profile.platform_role = 'leader' and v_profile.leadership_country_id = v_country then 'country_leader'
      when v_profile.platform_role = 'coordinator' and v_profile.leadership_country_id = v_country then 'city_leader'
      when exists (select 1 from public.community_role_assignments a
                    join public.events e2 on e2.id = a.event_id
                   where a.user_id = v_profile.id and a.role = 'organizer'
                     and a.status = 'active' and e2.country_id = v_country)
        then 'organizer'
      when exists (select 1 from public.events e3 where e3.organizer_id = v_profile.id and e3.country_id = v_country)
        then 'organizer'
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
