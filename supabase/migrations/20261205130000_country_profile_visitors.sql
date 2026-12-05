-- Country page Turismo tab: members who checked in in this country (Visitas).
-- One row per visitor (latest visit). Public read; blocks honoured when signed in.

set local lock_timeout = '5s';

create index if not exists idx_profile_visits_country_visited
  on public.profile_visits (country_code, visited_at desc, user_id);

create or replace function public.country_profile_visitors(
  p_country_code text,
  p_limit integer default 48
)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := (select auth.uid());
  v_code text := upper(trim(both from coalesce(p_country_code, '')));
  v_limit integer := least(greatest(coalesce(p_limit, 48), 1), 96);
  v_items jsonb;
  v_total integer;
begin
  if v_code !~ '^[A-Z]{2}$' then
    return jsonb_build_object('items', '[]'::jsonb, 'total', 0);
  end if;

  select count(distinct v.user_id)::integer
    into v_total
  from public.profile_visits v
  where v.country_code = v_code
    and (
      v_uid is null
      or v.user_id = v_uid
      or not public.users_are_blocked(v_uid, v.user_id)
    );

  select coalesce(jsonb_agg(row_to_json(q)::jsonb), '[]'::jsonb)
    into v_items
  from (
    select
      s.user_id as id,
      left(coalesce(nullif(trim(p.full_name), ''), ''), 120) as full_name,
      left(coalesce(nullif(trim(p.username), ''), ''), 64) as username,
      nullif(btrim(p.avatar_url), '') as avatar_url,
      left(s.place_name, 200) as place_name,
      s.visited_at
    from (
      select distinct on (v.user_id)
        v.user_id,
        v.place_name,
        v.visited_at
      from public.profile_visits v
      where v.country_code = v_code
        and (
          v_uid is null
          or v.user_id = v_uid
          or not public.users_are_blocked(v_uid, v.user_id)
        )
      order by v.user_id, v.visited_at desc, v.id desc
    ) s
    join public.profiles p on p.id = s.user_id
    where not coalesce(p.is_banned, false)
    order by s.visited_at desc, s.user_id
    limit v_limit
  ) q;

  return jsonb_build_object(
    'items', coalesce(v_items, '[]'::jsonb),
    'total', coalesce(v_total, 0)
  );
end;
$$;

revoke all on function public.country_profile_visitors(text, integer) from public;
grant execute on function public.country_profile_visitors(text, integer) to anon, authenticated;

comment on function public.country_profile_visitors(text, integer) is
  'Turismo tab on /countries/:code — distinct Visitas check-in visitors, newest first.';
