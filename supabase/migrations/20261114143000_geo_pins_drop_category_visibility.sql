-- Pins: remove category + visibility. Every pin is a public message; no
-- privacy tiers and no topic chips in create/edit or in the database.

-- 1) Policies that keyed off visibility → authenticated can read all non-expired pins.
drop policy if exists geo_pins_select on public.geo_pins;
create policy geo_pins_select on public.geo_pins
  for select to authenticated
  using (true);

drop policy if exists geo_pin_comments_select on public.geo_pin_comments;
create policy geo_pin_comments_select on public.geo_pin_comments
  for select to authenticated
  using (exists (select 1 from public.geo_pins gp where gp.id = pin_id));

drop policy if exists geo_pin_comments_insert on public.geo_pin_comments;
create policy geo_pin_comments_insert on public.geo_pin_comments
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.geo_pins gp where gp.id = pin_id)
  );

-- 2) Nearby RPC without category/visibility (keep author enrichment).
drop function if exists public.get_nearby_geo_pins(double precision, double precision, double precision);

create or replace function public.get_nearby_geo_pins(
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
set search_path = public, extensions
as $$
  select
    gp.id, gp.user_id, gp.latitude, gp.longitude, gp.altitude, gp.accuracy,
    gp.heading, gp.pitch, gp.roll, gp.tracking_mode, gp.anchor_id,
    gp.title, gp.message,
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

-- 3) Map-avatar bubbles: no private-pin filter.
create or replace function public.get_pin_map_avatars(
  p_west double precision,
  p_south double precision,
  p_east double precision,
  p_north double precision
)
returns table (
  user_id uuid,
  latitude double precision,
  longitude double precision,
  color text,
  icon text,
  placed boolean,
  updated_at timestamptz,
  author_name text,
  author_username text,
  author_avatar_url text,
  bubble_text text,
  bubble_pin_id uuid
)
language sql
stable
security invoker
set search_path = public, extensions
as $$
  with bounds as (
    select ST_MakeEnvelope(
      least(p_west, p_east),
      least(p_south, p_north),
      greatest(p_west, p_east),
      greatest(p_south, p_north),
      4326
    )::geography as geom
  ),
  visible as (
    select a.*
    from public.pin_map_avatars a, bounds b
    where (a.placed or a.user_id = auth.uid())
      and a.geom && b.geom
      and ST_Intersects(a.geom, b.geom)
    order by a.updated_at desc
    limit 200
  ),
  latest_comment as (
    select distinct on (c.user_id)
      c.user_id,
      c.body,
      c.pin_id,
      c.created_at
    from public.geo_pin_comments c
    where c.user_id in (select v.user_id from visible v)
      and c.created_at > now() - interval '24 hours'
    order by c.user_id, c.created_at desc
  ),
  latest_pin_message as (
    select distinct on (gp.user_id)
      gp.user_id,
      gp.message as body,
      gp.id as pin_id,
      gp.created_at
    from public.geo_pins gp
    where gp.user_id in (select v.user_id from visible v)
      and gp.message is not null
      and btrim(gp.message) <> ''
      and (gp.expires_at is null or gp.expires_at > now())
    order by gp.user_id, gp.created_at desc
  )
  select
    v.user_id,
    v.latitude,
    v.longitude,
    v.color,
    v.icon,
    v.placed,
    v.updated_at,
    p.full_name as author_name,
    p.username as author_username,
    p.avatar_url as author_avatar_url,
    coalesce(lc.body, lm.body) as bubble_text,
    coalesce(lc.pin_id, lm.pin_id) as bubble_pin_id
  from visible v
  left join public.profiles p on p.id = v.user_id
  left join latest_comment lc on lc.user_id = v.user_id
  left join latest_pin_message lm on lm.user_id = v.user_id;
$$;

revoke all on function public.get_pin_map_avatars(double precision, double precision, double precision, double precision) from public, anon;
grant execute on function public.get_pin_map_avatars(double precision, double precision, double precision, double precision) to authenticated;

-- 4) Drop columns + index.
drop index if exists public.idx_geo_pins_visibility;
alter table public.geo_pins drop constraint if exists geo_pins_category_check;
alter table public.geo_pins drop constraint if exists geo_pins_visibility_check;
alter table public.geo_pins drop column if exists category;
alter table public.geo_pins drop column if exists visibility;
