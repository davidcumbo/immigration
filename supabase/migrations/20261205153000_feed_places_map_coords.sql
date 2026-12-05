-- Locais para visitar: include average check-in coordinates per place so the
-- feed map button can open the recorded point (falls back to place name search).

set local lock_timeout = '5s';

create or replace function public.feed_places_to_visit(p_limit integer default 6)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := (select auth.uid());
  v_limit integer := least(greatest(coalesce(p_limit, 6), 1), 12);
  v_origin text;
  v_here text;
  v_dest text;
  v_items jsonb;
begin
  if v_uid is null then
    return jsonb_build_object('items', '[]'::jsonb);
  end if;

  select p.origin_country_code, p.country_code, p.destination_country_code
    into v_origin, v_here, v_dest
  from public.profiles p
  where p.id = v_uid;

  with companions as (
    select uf.followed_id as uid
    from public.user_follows uf
    where uf.follower_id = v_uid
    limit 400
  ),
  group_peers as (
    select distinct gm2.user_id as uid
    from public.group_members gm1
    join public.group_members gm2
      on gm2.group_id = gm1.group_id
     and gm2.user_id <> v_uid
    where gm1.user_id = v_uid
    limit 500
  ),
  sources as (
    select c.uid, true as is_companion, false as is_peer
    from companions c
    union
    select g.uid, false, true
    from group_peers g
    where not exists (select 1 from companions c where c.uid = g.uid)
  ),
  -- Platform heat per country (all Visitas). Drives which countries go viral.
  country_heat as (
    select
      v.country_code,
      max(v.country_name) as country_name,
      count(*)::integer as heat_visits,
      count(distinct v.user_id)::integer as heat_visitors
    from public.profile_visits v
    where v.user_id <> v_uid
      and not public.users_are_blocked(v_uid, v.user_id)
    group by v.country_code
  ),
  -- Visits from companions / group peers (personal).
  personal_visits as (
    select
      v.country_code,
      v.country_name,
      v.place_name,
      v.place_name_norm,
      v.lat,
      v.lon,
      v.user_id,
      s.is_companion,
      s.is_peer,
      true as is_personal,
      (
        case when s.is_companion then 50 else 0 end
        + case when s.is_peer then 28 else 0 end
        + case when v_dest is not null and v.country_code = v_dest then 120 else 0 end
        + case when v_here is not null and v.country_code = v_here then 40 else 0 end
        + case when v_origin is not null and v.country_code = v_origin then 20 else 0 end
        + case
            when exists (
              select 1 from public.profiles pr
              where pr.id = v.user_id
                and pr.destination_country_code is not null
                and pr.destination_country_code = v.country_code
                and (v_dest is null or pr.destination_country_code = v_dest)
            ) then 55
            else 0
          end
      )::numeric as row_score
    from public.profile_visits v
    join sources s on s.uid = v.user_id
    where not public.users_are_blocked(v_uid, v.user_id)
      and v.user_id <> v_uid
  ),
  -- Hot countries (top by heat) contribute places even without a personal tie.
  viral_visits as (
    select
      v.country_code,
      v.country_name,
      v.place_name,
      v.place_name_norm,
      v.lat,
      v.lon,
      v.user_id,
      false as is_companion,
      false as is_peer,
      false as is_personal,
      (
        18
        + case when v_dest is not null and v.country_code = v_dest then 80 else 0 end
        + case when v_here is not null and v.country_code = v_here then 25 else 0 end
        + least(60, ln(1.0 + coalesce(ch.heat_visits, 0)::numeric) * 12)
      )::numeric as row_score
    from public.profile_visits v
    join country_heat ch on ch.country_code = v.country_code
    where v.user_id <> v_uid
      and not public.users_are_blocked(v_uid, v.user_id)
      and ch.heat_visits >= 2
      and not exists (
        select 1 from personal_visits pv
        where pv.country_code = v.country_code
          and pv.place_name_norm = v.place_name_norm
          and pv.user_id = v.user_id
      )
      and ch.country_code in (
        select ch2.country_code
        from country_heat ch2
        order by ch2.heat_visits desc, ch2.heat_visitors desc, ch2.country_code
        limit 24
      )
  ),
  ranked_visits as (
    select * from personal_visits
    union all
    select * from viral_visits
  ),
  place_agg as (
    select
      rv.country_code,
      max(rv.country_name) as country_name,
      rv.place_name_norm,
      max(rv.place_name) as place_name,
      count(*)::integer as visit_count,
      count(*) filter (where rv.is_companion)::integer as companion_visits,
      bool_or(rv.is_personal) as has_personal,
      sum(rv.row_score)::numeric as place_score,
      avg(rv.lat)::double precision as lat,
      avg(rv.lon)::double precision as lon
    from ranked_visits rv
    group by rv.country_code, rv.place_name_norm
  ),
  place_faces as (
    select
      pa.country_code,
      pa.place_name_norm,
      coalesce(
        (
          select jsonb_agg(sub.url order by sub.rank, sub.full_name, sub.id)
          from (
            select
              nullif(btrim(p.avatar_url), '') as url,
              p.full_name,
              p.id,
              case
                when exists (select 1 from companions c where c.uid = p.id) then 0
                when exists (select 1 from group_peers g where g.uid = p.id) then 1
                else 2
              end as rank
            from public.profiles p
            where nullif(btrim(p.avatar_url), '') is not null
              and not public.users_are_blocked(v_uid, p.id)
              and exists (
                select 1
                from public.profile_visits pv
                where pv.user_id = p.id
                  and pv.country_code = pa.country_code
                  and pv.place_name_norm = pa.place_name_norm
              )
            order by rank, p.full_name, p.id
            limit 3
          ) sub
          where sub.url is not null
        ),
        '[]'::jsonb
      ) as proof_avatars,
      (
        select count(*)::integer
        from public.profiles p
        where exists (
          select 1
          from public.profile_visits pv
          where pv.user_id = p.id
            and pv.country_code = pa.country_code
            and pv.place_name_norm = pa.place_name_norm
        )
        and not public.users_are_blocked(v_uid, p.id)
      ) as proof_count
    from place_agg pa
  ),
  places_ranked as (
    select
      pa.*,
      pf.proof_avatars,
      pf.proof_count,
      row_number() over (
        partition by pa.country_code
        order by pa.place_score desc, pa.companion_visits desc, pa.visit_count desc, pa.place_name_norm
      ) as place_rank
    from place_agg pa
    join place_faces pf
      on pf.country_code = pa.country_code
     and pf.place_name_norm = pa.place_name_norm
  ),
  country_agg as (
    select
      pr.country_code,
      max(pr.country_name) as country_name,
      (
        sum(pr.place_score)
        + least(200, ln(1.0 + coalesce(ch.heat_visits, 0)::numeric) * 35)
        + least(80, coalesce(ch.heat_visitors, 0)::numeric * 2)
      )::numeric as country_score,
      sum(pr.companion_visits)::integer as companion_visits,
      count(*)::integer as place_total,
      coalesce(ch.heat_visits, 0) as heat_visits,
      case
        when v_dest is not null and pr.country_code = v_dest then 'in_destination'
        when sum(pr.companion_visits) >= 1 then 'mutual_companions'
        when bool_or(pr.has_personal) then 'shared_community'
        when coalesce(ch.heat_visits, 0) >= 8 then 'popular'
        else 'discovery'
      end as reason
    from places_ranked pr
    left join country_heat ch on ch.country_code = pr.country_code
    where pr.place_rank <= 5
    group by pr.country_code, ch.heat_visits, ch.heat_visitors
  ),
  country_places as (
    select
      ca.country_code,
      ca.country_name,
      ca.country_score,
      ca.companion_visits,
      ca.place_total,
      ca.reason,
      ca.heat_visits,
      coalesce(
        jsonb_agg(
          jsonb_build_object(
            'place_name', pr.place_name,
            'place_name_norm', pr.place_name_norm,
            'visit_count', pr.visit_count,
            'proof_avatars', pr.proof_avatars,
            'proof_count', pr.proof_count,
            'lat', pr.lat,
            'lon', pr.lon
          )
          order by pr.place_rank
        ),
        '[]'::jsonb
      ) as places
    from country_agg ca
    join places_ranked pr
      on pr.country_code = ca.country_code
     and pr.place_rank <= 5
    group by ca.country_code, ca.country_name, ca.country_score, ca.companion_visits,
             ca.place_total, ca.reason, ca.heat_visits
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', lower(cp.country_code),
        'country_code', cp.country_code,
        'country_name', left(cp.country_name, 120),
        'reason', cp.reason,
        'place_total', cp.place_total,
        'places', cp.places
      )
      order by cp.country_score desc, cp.heat_visits desc, cp.companion_visits desc, cp.country_code
    ),
    '[]'::jsonb
  )
  into v_items
  from (
    select *
    from country_places
    order by country_score desc, heat_visits desc, companion_visits desc, country_code
    limit v_limit
  ) cp;

  return jsonb_build_object('items', coalesce(v_items, '[]'::jsonb));
end;
$$;

revoke all on function public.feed_places_to_visit(integer) from public;
grant execute on function public.feed_places_to_visit(integer) to authenticated;

comment on function public.feed_places_to_visit(integer) is
  'Home Feed Visitas: personal affinity + country heat; places include avg lat/lon for the map button.';
