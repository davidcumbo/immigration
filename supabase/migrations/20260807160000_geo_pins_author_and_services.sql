-- IMMIH Pins, round 2: the AR cards show the author (avatar + name) and the
-- list groups by category, so the nearby query has to return author identity
-- instead of the client doing an N+1 lookup per pin. Also adds the 'services'
-- category that the product design calls for.

alter table public.geo_pins drop constraint if exists geo_pins_category_check;
alter table public.geo_pins add constraint geo_pins_category_check
  check (category in (
    'information','tip','alert','job','housing','immigration',
    'event','safety','recommendation','services','other'
  ));

-- Return type changes, so the old signature has to go first.
drop function if exists public.get_nearby_geo_pins(double precision, double precision, double precision);

create function public.get_nearby_geo_pins(
  p_latitude double precision,
  p_longitude double precision,
  p_radius_meters double precision default 50
)
returns table (
  id uuid,
  user_id uuid,
  latitude double precision,
  longitude double precision,
  altitude double precision,
  accuracy double precision,
  heading double precision,
  pitch double precision,
  roll double precision,
  tracking_mode text,
  anchor_id text,
  title text,
  message text,
  category text,
  visibility text,
  created_at timestamptz,
  updated_at timestamptz,
  expires_at timestamptz,
  distance_meters double precision,
  like_count bigint,
  dislike_count bigint,
  user_reaction text,
  author_name text,
  author_username text,
  author_avatar_url text
)
language sql
stable
set search_path = public
as $$
  select
    gp.id, gp.user_id, gp.latitude, gp.longitude, gp.altitude, gp.accuracy,
    gp.heading, gp.pitch, gp.roll, gp.tracking_mode, gp.anchor_id,
    gp.title, gp.message, gp.category, gp.visibility,
    gp.created_at, gp.updated_at, gp.expires_at,
    extensions.ST_Distance(
      gp.geom,
      extensions.ST_SetSRID(extensions.ST_MakePoint(p_longitude, p_latitude), 4326)::extensions.geography
    ) as distance_meters,
    coalesce(counts.like_count, 0) as like_count,
    coalesce(counts.dislike_count, 0) as dislike_count,
    mine.reaction as user_reaction,
    author.full_name as author_name,
    author.username as author_username,
    author.avatar_url as author_avatar_url
  from public.geo_pins gp
  left join public.profiles author on author.id = gp.user_id
  left join lateral (
    select
      count(*) filter (where r.reaction = 'like') as like_count,
      count(*) filter (where r.reaction = 'dislike') as dislike_count
    from public.geo_pin_reactions r
    where r.pin_id = gp.id
  ) counts on true
  left join lateral (
    select r2.reaction
    from public.geo_pin_reactions r2
    where r2.pin_id = gp.id and r2.user_id = (select auth.uid())
    limit 1
  ) mine on true
  where extensions.ST_DWithin(
    gp.geom,
    extensions.ST_SetSRID(extensions.ST_MakePoint(p_longitude, p_latitude), 4326)::extensions.geography,
    least(greatest(coalesce(p_radius_meters, 50), 1), 500)
  )
  and (gp.expires_at is null or gp.expires_at > now())
  order by distance_meters asc
  limit 200;
$$;

revoke all on function public.get_nearby_geo_pins(double precision, double precision, double precision) from public, anon;
grant execute on function public.get_nearby_geo_pins(double precision, double precision, double precision) to authenticated;
