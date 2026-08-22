-- The member detail RPC already computes a per-currency total + count
-- (contribution_totals), but the frontend has nowhere to show WHICH
-- contribution was how much, for which event, and when. Adds a per-row
-- history list, gated behind the same community.contributions.read check
-- v_totals already uses, so it appears/disappears together with the totals
-- (an org that can't see the money can't see the money either way).
CREATE OR REPLACE FUNCTION public.community_member_detail(p_user_id uuid, p_country_id uuid, p_city text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_scope record;
  v_country uuid;
  v_city_key text;
  v_profile record;
  v_stats record;
  v_history jsonb;
  v_recent jsonb;
  v_contributions bigint;
  v_totals jsonb;
  v_recent_contributions jsonb;
  v_can_see_money boolean;
  v_counts constant text[] := array['inscrito', 'presente', 'nao_compareceu'];
begin
  if p_country_id is null or p_user_id is null then
    raise exception 'A country and a member are required' using errcode = '22023';
  end if;

  select * into v_scope from public.community_resolve_scope('community.members.read', p_country_id, p_city);
  v_country := v_scope.country_id;
  v_city_key := public.community_city_key(v_scope.city);

  perform public.community_rate_limit('members.detail', 120, 60);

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
         count(*) filter (where ep.status = any(v_counts)) as confirmed,
         count(*) filter (where ep.status = 'presente') as attended,
         count(*) filter (where ep.status = 'nao_compareceu') as no_shows,
         max(greatest(ep.registered_at, coalesce(ep.checkin_at, ep.registered_at))) as last_activity
    into v_stats
    from public.event_participants ep
    join public.events e on e.id = ep.event_id
   where ep.user_id = p_user_id
     and e.country_id = v_country
     and (v_city_key is null or public.community_city_key(e.city) = v_city_key);

  -- Reading what a member contributed is its own permission: members.read alone
  -- opens this page, but the money stays hidden without contributions.read.
  v_can_see_money := public.community_can('community.contributions.read', v_country, v_scope.city);

  if v_can_see_money then
    select count(*) into v_contributions
      from public.community_contributions cc
     where cc.user_id = p_user_id and cc.status = 'confirmed'
       and cc.country_id = v_country
       and (v_city_key is null or cc.city_key = v_city_key);

    select coalesce(jsonb_agg(x order by x->>'currency'), '[]'::jsonb) into v_totals from (
      select jsonb_build_object('currency', cc.currency, 'total', sum(cc.amount), 'count', count(*)) as x
        from public.community_contributions cc
       where cc.user_id = p_user_id and cc.status = 'confirmed'
         and cc.country_id = v_country
         and (v_city_key is null or cc.city_key = v_city_key)
       group by cc.currency
    ) s;

    select coalesce(jsonb_agg(x order by x->>'confirmed_at' desc), '[]'::jsonb) into v_recent_contributions from (
      select jsonb_build_object(
               'event_id', cc.event_id, 'title', e.title, 'amount', cc.amount,
               'currency', cc.currency, 'confirmed_at', cc.confirmed_at
             ) as x
        from public.community_contributions cc
        join public.events e on e.id = cc.event_id
       where cc.user_id = p_user_id and cc.status = 'confirmed'
         and cc.country_id = v_country
         and (v_city_key is null or cc.city_key = v_city_key)
       order by cc.confirmed_at desc
       limit 20
    ) t;
  end if;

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
    'confirmed_contributions', case when v_can_see_money then coalesce(v_contributions, 0) end,
    'contribution_totals', case when v_can_see_money then coalesce(v_totals, '[]'::jsonb) end,
    'recent_contributions', case when v_can_see_money then coalesce(v_recent_contributions, '[]'::jsonb) end,
    'contributions_tracked', v_can_see_money,
    'last_community_activity', v_stats.last_activity,
    'community_status', coalesce(
      (select s.status from public.community_member_status s where s.user_id = p_user_id), 'active'),
    'community_status_reason',
      (select s.reason from public.community_member_status s where s.user_id = p_user_id),
    'role_history', v_history,
    'recent_events', v_recent
  );
end;
$function$;
