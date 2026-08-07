-- IMMIH Spatial Engine + IMMIH Pins (v1): geolocated AR pins.
-- postgis installed into `extensions` (matches this project's convention for
-- pgcrypto/uuid-ossp) so every symbol below is schema-qualified rather than
-- relying on search_path.
create extension if not exists postgis with schema extensions;

create table public.geo_pins (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  altitude double precision,
  accuracy double precision,
  heading double precision check (heading is null or (heading >= 0 and heading < 360)),
  pitch double precision,
  roll double precision,
  tracking_mode text not null check (tracking_mode in ('GPS','WEBXR','ARCORE','ARKIT')),
  anchor_id text,
  title text not null check (btrim(title) <> ''),
  message text,
  category text not null check (category in (
    'information','tip','alert','job','housing','immigration','event','safety','recommendation','other'
  )),
  visibility text not null default 'all' check (visibility in ('all','community','private')),
  -- Indexing/query-only column, never selected directly by the client.
  geom extensions.geography(Point, 4326) generated always as (
    extensions.ST_SetSRID(extensions.ST_MakePoint(longitude, latitude), 4326)::extensions.geography
  ) stored,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  expires_at timestamptz
);

create index geo_pins_geom_gix on public.geo_pins using gist (geom);
create index idx_geo_pins_user_id on public.geo_pins (user_id);
create index idx_geo_pins_visibility on public.geo_pins (visibility);

create table public.geo_pin_reactions (
  id uuid primary key default gen_random_uuid(),
  pin_id uuid not null references public.geo_pins(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  reaction text not null check (reaction in ('like','dislike')),
  created_at timestamptz not null default now(),
  unique (pin_id, user_id)
);

create index idx_geo_pin_reactions_pin_id on public.geo_pin_reactions (pin_id);
create index idx_geo_pin_reactions_user_id on public.geo_pin_reactions (user_id);

-- Same additive shape as 20260731150000_add_post_reports.sql (post_id): the
-- existing reports table already has no target-column restriction in its
-- insert policy, so this is a pure additive column.
alter table public.reports
  add column if not exists pin_id uuid references public.geo_pins(id) on delete set null;

create index if not exists idx_reports_pin_id on public.reports (pin_id);

create or replace function public.set_geo_pins_updated_at()
returns trigger language plpgsql set search_path = public as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger trg_geo_pins_updated_at
  before update on public.geo_pins
  for each row execute function public.set_geo_pins_updated_at();

alter table public.geo_pins enable row level security;
alter table public.geo_pin_reactions enable row level security;

-- This project's default privileges grant ALL on new public tables to both
-- anon and authenticated (see reference_supabase memory) — revoke from anon
-- explicitly rather than relying on RLS alone.
revoke all on public.geo_pins from anon;
revoke all on public.geo_pin_reactions from anon;

create policy geo_pins_select on public.geo_pins
  for select to authenticated
  using (
    visibility <> 'private'
    or user_id = (select auth.uid())
    or (select public.is_admin())
  );

create policy geo_pins_insert on public.geo_pins
  for insert to authenticated
  with check (user_id = (select auth.uid()));

create policy geo_pins_update on public.geo_pins
  for update to authenticated
  using (user_id = (select auth.uid()) or (select public.is_admin()))
  with check (user_id = (select auth.uid()) or (select public.is_admin()));

create policy geo_pins_delete on public.geo_pins
  for delete to authenticated
  using (user_id = (select auth.uid()) or (select public.is_admin()));

create policy geo_pin_reactions_select on public.geo_pin_reactions
  for select to authenticated
  using (exists (select 1 from public.geo_pins gp where gp.id = pin_id));

create policy geo_pin_reactions_insert on public.geo_pin_reactions
  for insert to authenticated
  with check (user_id = (select auth.uid()));

create policy geo_pin_reactions_update on public.geo_pin_reactions
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy geo_pin_reactions_delete on public.geo_pin_reactions
  for delete to authenticated
  using (user_id = (select auth.uid()));

-- Spatial radius query. security invoker (default) so it composes with the
-- RLS policies above rather than bypassing them; radius is clamped server-side
-- as defense-in-depth even though the client always sends 50m in v1.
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
  category text,
  visibility text,
  created_at timestamptz,
  updated_at timestamptz,
  expires_at timestamptz,
  distance_meters double precision,
  like_count bigint,
  dislike_count bigint,
  user_reaction text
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
    mine.reaction as user_reaction
  from public.geo_pins gp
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
