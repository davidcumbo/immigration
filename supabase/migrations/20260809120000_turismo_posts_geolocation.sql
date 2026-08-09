-- Turismo stories on the map.
--
-- `turismo_posts` (the /turismo "Stories" grid) has never carried a position,
-- so the stories could only ever be browsed as a list. This adds an OPTIONAL
-- position plus the radius query the map needs, mirroring the shape already
-- proven by geo_pins (20260807100000_geo_pins.sql): plain lat/lon columns for
-- the client to read and write, a generated geography column for the index,
-- and one PostGIS RPC because a radius search cannot be expressed in PostgREST.
--
-- Deliberately nullable: posting a story must keep working when the browser
-- refuses geolocation. A story without coordinates simply never appears on the
-- map, and every existing row stays valid and visible in the grid as-is.

alter table public.turismo_posts
  add column if not exists latitude  double precision check (latitude  is null or latitude  between  -90 and  90),
  add column if not exists longitude double precision check (longitude is null or longitude between -180 and 180);

-- Both-or-neither: half a coordinate is a silent bug that would place a story
-- on the null island rather than fail.
alter table public.turismo_posts
  drop constraint if exists turismo_posts_coords_complete_check;
alter table public.turismo_posts
  add constraint turismo_posts_coords_complete_check
  check ((latitude is null) = (longitude is null));

alter table public.turismo_posts
  add column if not exists geom extensions.geography(Point, 4326)
  generated always as (
    case
      when latitude is null or longitude is null then null
      else extensions.ST_SetSRID(extensions.ST_MakePoint(longitude, latitude), 4326)::extensions.geography
    end
  ) stored;

create index if not exists turismo_posts_geom_gix on public.turismo_posts using gist (geom);

-- Radius query for the map layer.
--
-- SECURITY DEFINER for the same reason get_paginated_turismo_posts already is:
-- the author's name and avatar come from `profiles`, and the map is useless
-- without them. Because RLS is bypassed, every filter the SELECT policy would
-- have applied is restated explicitly below — unexpired only, and the column
-- list is fixed rather than `tp.*`, so a future column cannot leak by accident.
--
-- The radius is far wider than the pins one (metres there, tens of km here):
-- pins are AR notes you walk up to, stories are places worth travelling to.
create or replace function public.get_nearby_turismo_stories(
  p_latitude double precision,
  p_longitude double precision,
  p_radius_meters double precision default 25000
)
returns table (
  id uuid,
  user_id uuid,
  media_url text,
  description text,
  created_at timestamptz,
  expires_at timestamptz,
  latitude double precision,
  longitude double precision,
  reactions_count integer,
  views_count integer,
  distance_meters double precision,
  author_name text,
  author_avatar_url text
)
language sql
stable
security definer
set search_path = public
as $$
  select
    tp.id, tp.user_id, tp.media_url, tp.description, tp.created_at, tp.expires_at,
    tp.latitude, tp.longitude, tp.reactions_count, tp.views_count,
    extensions.ST_Distance(
      tp.geom,
      extensions.ST_SetSRID(extensions.ST_MakePoint(p_longitude, p_latitude), 4326)::extensions.geography
    ) as distance_meters,
    p.full_name as author_name,
    p.avatar_url as author_avatar_url
  from public.turismo_posts tp
  left join public.profiles p on p.id = tp.user_id
  where tp.geom is not null
    and extensions.ST_DWithin(
      tp.geom,
      extensions.ST_SetSRID(extensions.ST_MakePoint(p_longitude, p_latitude), 4326)::extensions.geography,
      least(greatest(coalesce(p_radius_meters, 25000), 100), 200000)
    )
    and (tp.expires_at is null or tp.expires_at > now())
  order by distance_meters asc
  limit 200;
$$;

revoke all on function public.get_nearby_turismo_stories(double precision, double precision, double precision) from public, anon;
grant execute on function public.get_nearby_turismo_stories(double precision, double precision, double precision) to authenticated;
