-- Profile Visitas: places a member has checked in (GPS → reverse geocode on the Worker).
-- Public list grouped by country; owner inserts only through profile_visits_check_in.
-- Duplicates: same normalised place name, or another visit within ~800 m.

set local lock_timeout = '5s';

create table if not exists public.profile_visits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  place_name text not null,
  place_name_norm text not null,
  country_code text not null,
  country_name text not null,
  lat double precision not null,
  lon double precision not null,
  visited_at timestamptz not null default timezone('utc', now()),
  created_at timestamptz not null default timezone('utc', now()),
  constraint profile_visits_place_name_len check (char_length(place_name) between 1 and 200),
  constraint profile_visits_country_code_iso2 check (country_code ~ '^[A-Z]{2}$'),
  constraint profile_visits_country_name_len check (char_length(country_name) between 1 and 120),
  constraint profile_visits_lat check (lat >= -90::double precision and lat <= 90::double precision),
  constraint profile_visits_lon check (lon >= -180::double precision and lon <= 180::double precision)
);

create index if not exists idx_profile_visits_user_visited
  on public.profile_visits (user_id, visited_at desc, id desc);

create index if not exists idx_profile_visits_user_country
  on public.profile_visits (user_id, country_code, visited_at desc);

create index if not exists idx_profile_visits_user_place_norm
  on public.profile_visits (user_id, place_name_norm);

comment on table public.profile_visits is
  'Places a member checked in on their profile (Visitas). Public to read; writes only through profile_visits_check_in.';

alter table public.profile_visits enable row level security;

revoke all on table public.profile_visits from public;
revoke all on table public.profile_visits from anon, authenticated;

-- Public reads: anyone may list a profile's visits unless the two are blocked.
create policy profile_visits_select_public
  on public.profile_visits
  for select
  to anon, authenticated
  using (
    (select auth.uid()) is null
    or (select auth.uid()) = user_id
    or not public.users_are_blocked((select auth.uid()), user_id)
  );

grant select on table public.profile_visits to anon, authenticated;

create or replace function public.profile_visits_normalize_place(p_name text)
returns text
language sql
immutable
parallel safe
as $$
  select lower(trim(both from regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')));
$$;

comment on function public.profile_visits_normalize_place(text) is
  'Lower-case trimmed place label used for duplicate checks.';

revoke all on function public.profile_visits_normalize_place(text) from public;
grant execute on function public.profile_visits_normalize_place(text) to anon, authenticated;

create or replace function public.profile_visits_count(p_user_id uuid)
returns integer
language plpgsql
stable
security invoker
set search_path = pg_catalog, public
as $$
declare
  v_viewer uuid := (select auth.uid());
begin
  if p_user_id is null then
    return 0;
  end if;
  if v_viewer is not null
     and v_viewer <> p_user_id
     and public.users_are_blocked(v_viewer, p_user_id) then
    return 0;
  end if;
  return (
    select count(*)::integer
      from public.profile_visits v
     where v.user_id = p_user_id
  );
end;
$$;

revoke all on function public.profile_visits_count(uuid) from public;
grant execute on function public.profile_visits_count(uuid) to anon, authenticated;

comment on function public.profile_visits_count(uuid) is
  'How many Visitas a member has; 0 when the viewer is blocked.';

create or replace function public.profile_visits_list(
  p_user_id uuid,
  p_limit integer default 200
)
returns table (
  id uuid,
  place_name text,
  country_code text,
  country_name text,
  lat double precision,
  lon double precision,
  visited_at timestamptz
)
language plpgsql
stable
security invoker
set search_path = pg_catalog, public
as $$
#variable_conflict use_column
declare
  v_limit integer := least(greatest(coalesce(p_limit, 200), 1), 500);
  v_viewer uuid := (select auth.uid());
begin
  if p_user_id is null then
    return;
  end if;
  if v_viewer is not null
     and v_viewer <> p_user_id
     and public.users_are_blocked(v_viewer, p_user_id) then
    return;
  end if;

  return query
  select
    v.id,
    v.place_name,
    v.country_code,
    v.country_name,
    v.lat,
    v.lon,
    v.visited_at
  from public.profile_visits v
  where v.user_id = p_user_id
  order by v.visited_at desc, v.id desc
  limit v_limit;
end;
$$;

revoke all on function public.profile_visits_list(uuid, integer) from public;
grant execute on function public.profile_visits_list(uuid, integer) to anon, authenticated;

comment on function public.profile_visits_list(uuid, integer) is
  'Visitas of one member, newest first, hard-capped. Empty when the viewer and owner are blocked.';

-- Owner check-in. SECURITY DEFINER so insert is not granted to clients.
create or replace function public.profile_visits_check_in(
  p_place_name text,
  p_country_code text,
  p_country_name text,
  p_lat double precision,
  p_lon double precision
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := (select auth.uid());
  v_place text := left(trim(both from coalesce(p_place_name, '')), 200);
  v_norm text;
  v_code text := upper(trim(both from coalesce(p_country_code, '')));
  v_cname text := left(trim(both from coalesce(p_country_name, '')), 120);
  v_lat double precision := p_lat;
  v_lon double precision := p_lon;
  v_count integer;
  v_id uuid;
  v_visited timestamptz;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'error', 'auth_required');
  end if;
  if v_place = '' or v_cname = '' then
    return jsonb_build_object('ok', false, 'error', 'invalid_place');
  end if;
  if v_code !~ '^[A-Z]{2}$' then
    return jsonb_build_object('ok', false, 'error', 'invalid_country');
  end if;
  if v_lat is null or v_lon is null
     or v_lat < -90 or v_lat > 90
     or v_lon < -180 or v_lon > 180 then
    return jsonb_build_object('ok', false, 'error', 'invalid_coords');
  end if;

  v_norm := public.profile_visits_normalize_place(v_place);
  if v_norm = '' then
    return jsonb_build_object('ok', false, 'error', 'invalid_place');
  end if;

  select count(*)::integer into v_count
    from public.profile_visits v
   where v.user_id = v_uid;
  if v_count >= 2000 then
    return jsonb_build_object('ok', false, 'error', 'limit');
  end if;

  if exists (
    select 1
      from public.profile_visits v
     where v.user_id = v_uid
       and (
         v.place_name_norm = v_norm
         or extensions.ST_DWithin(
           extensions.ST_SetSRID(extensions.ST_MakePoint(v.lon, v.lat), 4326)::extensions.geography,
           extensions.ST_SetSRID(extensions.ST_MakePoint(v_lon, v_lat), 4326)::extensions.geography,
           800
         )
       )
  ) then
    return jsonb_build_object('ok', false, 'error', 'duplicate');
  end if;

  insert into public.profile_visits (
    user_id, place_name, place_name_norm, country_code, country_name, lat, lon
  ) values (
    v_uid, v_place, v_norm, v_code, v_cname, v_lat, v_lon
  )
  returning id, visited_at into v_id, v_visited;

  return jsonb_build_object(
    'ok', true,
    'visit', jsonb_build_object(
      'id', v_id,
      'place_name', v_place,
      'country_code', v_code,
      'country_name', v_cname,
      'lat', v_lat,
      'lon', v_lon,
      'visited_at', v_visited
    )
  );
end;
$$;

revoke all on function public.profile_visits_check_in(text, text, text, double precision, double precision) from public;
grant execute on function public.profile_visits_check_in(text, text, text, double precision, double precision) to authenticated;

comment on function public.profile_visits_check_in(text, text, text, double precision, double precision) is
  'Owner check-in for Visitas. Refuses duplicates by normalised name or ~800 m; caps at 2000 rows.';
