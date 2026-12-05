-- Profile Visitas social-proof faces: one avatar per country the member visited
-- (another visitor of that country). Summary adds a cheap country_key so the
-- client only re-fetches faces when a new country appears.

set local lock_timeout = '5s';

create or replace function public.profile_visits_summary(p_user_id uuid)
returns jsonb
language plpgsql
stable
security invoker
set search_path = pg_catalog, public
as $$
declare
  v_viewer uuid := (select auth.uid());
  v_count integer := 0;
  v_key text := '';
begin
  if p_user_id is null then
    return jsonb_build_object('count', 0, 'country_key', '');
  end if;
  if v_viewer is not null
     and v_viewer <> p_user_id
     and public.users_are_blocked(v_viewer, p_user_id) then
    return jsonb_build_object('count', 0, 'country_key', '');
  end if;

  select count(*)::integer
    into v_count
  from public.profile_visits v
  where v.user_id = p_user_id;

  select coalesce(string_agg(code, ',' order by code), '')
    into v_key
  from (
    select distinct v.country_code as code
    from public.profile_visits v
    where v.user_id = p_user_id
  ) d;

  return jsonb_build_object(
    'count', coalesce(v_count, 0),
    'country_key', coalesce(v_key, '')
  );
end;
$$;

revoke all on function public.profile_visits_summary(uuid) from public;
grant execute on function public.profile_visits_summary(uuid) to anon, authenticated;

comment on function public.profile_visits_summary(uuid) is
  'Visitas count + sorted country_key for cache invalidation of profile proof faces.';

create or replace function public.profile_visits_proof(
  p_user_id uuid,
  p_limit integer default 8
)
returns jsonb
language plpgsql
stable
security invoker
set search_path = pg_catalog, public
as $$
declare
  v_viewer uuid := (select auth.uid());
  v_limit integer := least(greatest(coalesce(p_limit, 8), 1), 12);
  v_faces jsonb;
begin
  if p_user_id is null then
    return jsonb_build_object('faces', '[]'::jsonb, 'country_key', '');
  end if;
  if v_viewer is not null
     and v_viewer <> p_user_id
     and public.users_are_blocked(v_viewer, p_user_id) then
    return jsonb_build_object('faces', '[]'::jsonb, 'country_key', '');
  end if;

  with owner_countries as (
    select code
    from (
      select distinct v.country_code as code
      from public.profile_visits v
      where v.user_id = p_user_id
    ) d
    order by code
    limit v_limit
  ),
  country_key as (
    select coalesce(string_agg(code, ',' order by code), '') as key
    from owner_countries
  ),
  picked as (
    select distinct on (oc.code)
      oc.code as country_code,
      pr.id as user_id,
      nullif(btrim(pr.avatar_url), '') as avatar_url
    from owner_countries oc
    join public.profile_visits pv
      on pv.country_code = oc.code
     and pv.user_id <> p_user_id
    join public.profiles pr on pr.id = pv.user_id
    where nullif(btrim(pr.avatar_url), '') is not null
      and not coalesce(pr.is_banned, false)
      and coalesce(pr.status, 'active') = 'active'
      and (pr.deactivated_until is null or pr.deactivated_until < now())
      and (v_viewer is null or not public.users_are_blocked(v_viewer, pr.id))
    order by oc.code, pv.visited_at desc, pr.id
  )
  select jsonb_build_object(
    'faces', coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'country_code', p.country_code,
            'user_id', p.user_id,
            'avatar_url', p.avatar_url
          )
          order by p.country_code
        )
        from picked p
      ),
      '[]'::jsonb
    ),
    'country_key', (select key from country_key)
  )
  into v_faces;

  return coalesce(v_faces, jsonb_build_object('faces', '[]'::jsonb, 'country_key', ''));
end;
$$;

revoke all on function public.profile_visits_proof(uuid, integer) from public;
grant execute on function public.profile_visits_proof(uuid, integer) to anon, authenticated;

comment on function public.profile_visits_proof(uuid, integer) is
  'One social-proof avatar per country this member visited (another visitor with a photo).';
