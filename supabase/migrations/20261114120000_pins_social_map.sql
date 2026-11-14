-- HIMMIH Pins social map: lightweight avatars on the flat map + public pin speech.
-- Positions are set by drag/tap only — never by continuous GPS tracking.

create table public.pin_map_avatars (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  latitude double precision not null default 38.7223
    check (latitude between -90 and 90),
  longitude double precision not null default -9.1393
    check (longitude between -180 and 180),
  color text not null default '#1d9bf0'
    check (color ~ '^#[0-9A-Fa-f]{6}$'),
  icon text not null default 'user'
    check (icon in ('user', 'plane', 'bag', 'home', 'star', 'heart')),
  placed boolean not null default false,
  updated_at timestamptz not null default now(),
  geom extensions.geography(Point, 4326) generated always as (
    extensions.ST_SetSRID(extensions.ST_MakePoint(longitude, latitude), 4326)::extensions.geography
  ) stored
);

create index pin_map_avatars_geom_gix on public.pin_map_avatars using gist (geom);
create index pin_map_avatars_updated_at_idx on public.pin_map_avatars (updated_at desc);

create or replace function public.set_pin_map_avatars_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger trg_pin_map_avatars_updated_at
  before update on public.pin_map_avatars
  for each row execute function public.set_pin_map_avatars_updated_at();

-- One avatar row per profile at registration (style only; place happens on the map).
create or replace function public.ensure_pin_map_avatar()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.pin_map_avatars (user_id)
  values (new.id)
  on conflict (user_id) do nothing;
  return new;
end;
$$;

drop trigger if exists trg_profiles_pin_map_avatar on public.profiles;
create trigger trg_profiles_pin_map_avatar
  after insert on public.profiles
  for each row execute function public.ensure_pin_map_avatar();

-- Existing members get a row on first /pins visit (client upsert). A full
-- profiles backfill would touch hundreds of thousands of rows for no gain.

create table public.geo_pin_comments (
  id uuid primary key default gen_random_uuid(),
  pin_id uuid not null references public.geo_pins(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  body text not null
    check (char_length(btrim(body)) between 1 and 280),
  created_at timestamptz not null default now()
);

create index geo_pin_comments_pin_id_created_idx
  on public.geo_pin_comments (pin_id, created_at desc);
create index geo_pin_comments_user_id_created_idx
  on public.geo_pin_comments (user_id, created_at desc);

alter table public.pin_map_avatars enable row level security;
alter table public.geo_pin_comments enable row level security;

revoke all on public.pin_map_avatars from anon, authenticated;
revoke all on public.geo_pin_comments from anon, authenticated;
grant select, insert, update on public.pin_map_avatars to authenticated;
grant select, insert, delete on public.geo_pin_comments to authenticated;

create policy pin_map_avatars_select on public.pin_map_avatars
  for select to authenticated
  using (true);

create policy pin_map_avatars_insert on public.pin_map_avatars
  for insert to authenticated
  with check (user_id = (select auth.uid()));

create policy pin_map_avatars_update on public.pin_map_avatars
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy geo_pin_comments_select on public.geo_pin_comments
  for select to authenticated
  using (
    exists (
      select 1 from public.geo_pins gp
      where gp.id = pin_id
        and (
          gp.visibility <> 'private'
          or gp.user_id = (select auth.uid())
          or (select public.is_admin())
        )
    )
  );

create policy geo_pin_comments_insert on public.geo_pin_comments
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.geo_pins gp
      where gp.id = pin_id
        and (
          gp.visibility <> 'private'
          or gp.user_id = (select auth.uid())
          or (select public.is_admin())
        )
    )
  );

create policy geo_pin_comments_delete on public.geo_pin_comments
  for delete to authenticated
  using (user_id = (select auth.uid()) or (select public.is_admin()));

-- Avatars currently inside the visible map rectangle (mercator bbox).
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
      and (gp.visibility <> 'private' or gp.user_id = auth.uid() or public.is_admin())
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
    coalesce(lc.body, lpm.body) as bubble_text,
    coalesce(lc.pin_id, lpm.pin_id) as bubble_pin_id
  from visible v
  left join public.profiles p on p.id = v.user_id
  left join latest_comment lc on lc.user_id = v.user_id
  left join latest_pin_message lpm on lpm.user_id = v.user_id;
$$;

revoke all on function public.get_pin_map_avatars(double precision, double precision, double precision, double precision) from public;
grant execute on function public.get_pin_map_avatars(double precision, double precision, double precision, double precision) to authenticated;

create or replace function public.list_geo_pin_comments(p_pin_id uuid, p_limit integer default 40)
returns table (
  id uuid,
  pin_id uuid,
  user_id uuid,
  body text,
  created_at timestamptz,
  author_name text,
  author_username text,
  author_avatar_url text
)
language sql
stable
security invoker
set search_path = public
as $$
  select
    c.id,
    c.pin_id,
    c.user_id,
    c.body,
    c.created_at,
    p.full_name,
    p.username,
    p.avatar_url
  from public.geo_pin_comments c
  left join public.profiles p on p.id = c.user_id
  where c.pin_id = p_pin_id
  order by c.created_at asc
  limit greatest(1, least(coalesce(p_limit, 40), 100));
$$;

revoke all on function public.list_geo_pin_comments(uuid, integer) from public;
grant execute on function public.list_geo_pin_comments(uuid, integer) to authenticated;
