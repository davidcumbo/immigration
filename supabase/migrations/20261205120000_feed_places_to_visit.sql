-- Home Feed: "Locais para visitar em {país}" — ranked from companions, group
-- peers, destination and interests. Social-proof avatars of companions who
-- checked in. Soft-empty when signed out. Cap work for the feed path.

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
  -- Visits from people the viewer accompanies or shares a group with.
  ranked_visits as (
    select
      v.country_code,
      v.country_name,
      v.place_name,
      v.place_name_norm,
      v.user_id,
      s.is_companion,
      s.is_peer,
      (
        case when s.is_companion then 50 else 0 end
        + case when s.is_peer then 28 else 0 end
        + case when v_dest is not null and v.country_code = v_dest then 120 else 0 end
        + case when v_here is not null and v.country_code = v_here then 40 else 0 end
        + case when v_origin is not null and v.country_code = v_origin then 20 else 0 end
        -- Shared destination with the visitor (interest / journey signal).
        + case
            when exists (
              select 1 from public.profiles pr
              where pr.id = v.user_id
                and pr.destination_country_code is not null
                and pr.destination_country_code = v.country_code
                and (
                  v_dest is null
                  or pr.destination_country_code = v_dest
                )
            ) then 55
            else 0
          end
      )::numeric as row_score
    from public.profile_visits v
    join sources s on s.uid = v.user_id
    where not public.users_are_blocked(v_uid, v.user_id)
      and v.user_id <> v_uid
  ),
  place_agg as (
    select
      rv.country_code,
      max(rv.country_name) as country_name,
      rv.place_name_norm,
      max(rv.place_name) as place_name,
      count(*)::integer as visit_count,
      count(*) filter (where rv.is_companion)::integer as companion_visits,
      sum(rv.row_score)::numeric as place_score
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
              case when exists (
                select 1 from companions c where c.uid = p.id
              ) then 0 else 1 end as rank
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
              and (
                exists (select 1 from companions c where c.uid = p.id)
                or exists (select 1 from group_peers g where g.uid = p.id)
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
        and (
          exists (select 1 from companions c where c.uid = p.id)
          or exists (select 1 from group_peers g where g.uid = p.id)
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
      sum(pr.place_score)::numeric as country_score,
      sum(pr.companion_visits)::integer as companion_visits,
      count(*)::integer as place_total,
      case
        when v_dest is not null and pr.country_code = v_dest then 'in_destination'
        when sum(pr.companion_visits) >= 1 then 'mutual_companions'
        else 'shared_community'
      end as reason
    from places_ranked pr
    where pr.place_rank <= 5
    group by pr.country_code
  ),
  country_places as (
    select
      ca.country_code,
      ca.country_name,
      ca.country_score,
      ca.companion_visits,
      ca.place_total,
      ca.reason,
      coalesce(
        jsonb_agg(
          jsonb_build_object(
            'place_name', pr.place_name,
            'place_name_norm', pr.place_name_norm,
            'visit_count', pr.visit_count,
            'proof_avatars', pr.proof_avatars,
            'proof_count', pr.proof_count
          )
          order by pr.place_rank
        ),
        '[]'::jsonb
      ) as places
    from country_agg ca
    join places_ranked pr
      on pr.country_code = ca.country_code
     and pr.place_rank <= 5
    group by ca.country_code, ca.country_name, ca.country_score, ca.companion_visits, ca.place_total, ca.reason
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
      order by cp.country_score desc, cp.companion_visits desc, cp.country_code
    ),
    '[]'::jsonb
  )
  into v_items
  from (
    select *
    from country_places
    order by country_score desc, companion_visits desc, country_code
    limit v_limit
  ) cp;

  return jsonb_build_object('items', coalesce(v_items, '[]'::jsonb));
end;
$$;

revoke all on function public.feed_places_to_visit(integer) from public;
grant execute on function public.feed_places_to_visit(integer) to authenticated;

comment on function public.feed_places_to_visit(integer) is
  'Home Feed Visitas suggestions: countries with places from companions / group peers, destination boost, companion proof avatars.';
