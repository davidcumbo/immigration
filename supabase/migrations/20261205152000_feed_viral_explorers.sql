-- Viral explorers for the Home Feed: people with the most Visitas check-ins,
-- only when the account is clean (same dampeners as rec_surface_people visits).

set local lock_timeout = '5s';

create or replace function public.feed_viral_explorers(p_limit integer default 8)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := (select auth.uid());
  v_limit integer := least(greatest(coalesce(p_limit, 8), 1), 12);
  v_items jsonb;
begin
  if v_uid is null then
    return jsonb_build_object('items', '[]'::jsonb);
  end if;

  with ranked as (
    select
      pr.id,
      pr.full_name,
      pr.username,
      pr.avatar_url,
      pr.country_code,
      pr.country,
      (
        select count(*)::integer
        from public.profile_visits pv
        where pv.user_id = pr.id
      ) as visit_count
    from public.profiles pr
    where pr.id <> v_uid
      and not coalesce(pr.is_banned, false)
      and coalesce(pr.status, 'active') = 'active'
      and (pr.deactivated_until is null or pr.deactivated_until < now())
      and not public.users_are_blocked(v_uid, pr.id)
      and exists (
        select 1 from public.profile_visits pv0 where pv0.user_id = pr.id
      )
      -- Clean account: few rejected posts, no chronically bad specialist rating.
      and (
        select count(*)::integer
        from public.posts po
        where po.author_id = pr.id
          and po.status = 'rejected'
      ) < 5
      and not exists (
        select 1
        from public.business_profiles b
        join lateral (
          select avg(r.rating)::numeric as avg_rating,
                 count(*)::integer as n
          from public.reviews r
          where r.business_id = b.id
        ) rv on true
        where b.owner_id = pr.id
          and coalesce(b.status, 'active') = 'active'
          and rv.n >= 3
          and rv.avg_rating < 3.5
      )
    order by
      (select count(*)::integer from public.profile_visits pv1 where pv1.user_id = pr.id) desc,
      pr.full_name nulls last,
      pr.id
    limit v_limit
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', r.id,
        'full_name', left(coalesce(nullif(btrim(r.full_name), ''), coalesce(r.username, '—')), 120),
        'username', left(coalesce(r.username, ''), 64),
        'avatar_url', nullif(btrim(r.avatar_url), ''),
        'visit_count', r.visit_count,
        'country_code', r.country_code,
        'country_name', left(coalesce(nullif(btrim(r.country), ''), coalesce(r.country_code, '')), 120)
      )
      order by r.visit_count desc, r.full_name nulls last, r.id
    ),
    '[]'::jsonb
  )
  into v_items
  from ranked r;

  return jsonb_build_object('items', coalesce(v_items, '[]'::jsonb));
end;
$$;

revoke all on function public.feed_viral_explorers(integer) from public;
grant execute on function public.feed_viral_explorers(integer) to authenticated;

comment on function public.feed_viral_explorers(integer) is
  'Home Feed Exploradores virais: top clean accounts by Visitas check-in count.';
