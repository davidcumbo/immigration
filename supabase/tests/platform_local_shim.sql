-- The slice of the platform the integrity and privacy migrations of the architecture plan's
-- phase 0 read, on top of ads_local_shim.sql.
-- Used ONLY by supabase/tests/run_platform_db_tests.sh against a disposable *_test database.
--
-- `bookings`, `dating_profiles` and `dating_likes`, their policies and their grants are
-- written here AS THEY WERE IN PRODUCTION before 20261005310000_bookings_integrity.sql and
-- 20261005311000_dating_privacy_a_server_side_discovery.sql (read from pg_policies,
-- pg_constraint and information_schema on 2026-10-05), so the suites prove the migrations
-- against the real starting point rather than against tables that were already safe.

create table public.services (
  id uuid primary key default gen_random_uuid(),
  business_id uuid references public.business_profiles(id) on delete cascade,
  title text,
  status text default 'pending',
  available_days text[],
  available_hours text[]
);
alter table public.services enable row level security;
create policy services_select_public on public.services for select using (
  status = 'active'
  or exists (select 1 from public.business_profiles bp
              where bp.id = services.business_id and bp.owner_id = (select auth.uid()))
  or (select public.is_admin()));
create policy services_delete_owner on public.services for delete using (
  exists (select 1 from public.business_profiles bp
           where bp.id = services.business_id and bp.owner_id = (select auth.uid())));
revoke all on public.services from anon;

create table public.user_blocks (
  blocker_id uuid not null references public.profiles(id) on delete cascade,
  blocked_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null default 'block' check (kind in ('block', 'mute')),
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id)
);
alter table public.user_blocks enable row level security;
revoke all on public.user_blocks from anon, authenticated;

create function public.users_are_blocked(p_a uuid, p_b uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, public as $$
  select exists (
    select 1 from public.user_blocks b
     where b.kind = 'block'
       and ((b.blocker_id = p_a and b.blocked_id = p_b)
         or (b.blocker_id = p_b and b.blocked_id = p_a))
  );
$$;

-- The platform's one exclusion set for discovery surfaces (20260906090000_user_blocks.sql):
-- people the viewer blocked or muted, and people who blocked the viewer.
create function public.rec_excluded_user_ids(p_user_id uuid) returns uuid[]
language sql stable security definer set search_path = pg_catalog, public as $$
  select coalesce(array_agg(distinct other), '{}'::uuid[])
    from (
      select b.blocked_id as other from public.user_blocks b where b.blocker_id = p_user_id
      union
      select b.blocker_id as other from public.user_blocks b where b.blocked_id = p_user_id and b.kind = 'block'
    ) s;
$$;

-- The counter enforce_write_rate_limit() writes to (20260821130000_community_management_rpcs.sql).
create table public.community_rate_limits (
  actor_id uuid not null,
  action text not null,
  window_start timestamptz not null,
  hits integer not null default 0,
  primary key (actor_id, action, window_start)
);
alter table public.community_rate_limits enable row level security;
revoke all on public.community_rate_limits from anon, authenticated;

create function public.has_pending_compliance() returns boolean language sql stable as $$ select false $$;
create function public.worker_has_permission(p_permission text) returns boolean language sql stable as $$ select false $$;

create table public.bookings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete cascade,
  business_id uuid references public.business_profiles(id) on delete cascade,
  status text,
  created_at timestamptz default now(),
  service_id uuid references public.services(id) on update cascade on delete set null,
  booking_date date,
  booking_time time
);
alter table public.bookings enable row level security;
revoke all on public.bookings from anon;
revoke all on public.bookings from authenticated;
grant select, insert, update, delete on public.bookings to authenticated;

create policy bookings_delete_allowed on public.bookings for delete
  using (((select auth.uid()) = user_id) or ((select auth.uid()) = business_id));
create policy bookings_insert_user on public.bookings for insert
  with check ((select auth.uid()) = user_id);
create policy bookings_select_member on public.bookings for select to authenticated
  using ((business_id in (select bp.id from public.business_profiles bp where bp.owner_id = (select auth.uid())))
         or (select public.is_admin())
         or (select public.worker_has_permission('geral')));
create policy bookings_select_public on public.bookings for select
  using ((user_id = (select auth.uid())) or (business_id = (select auth.uid())));
create policy bookings_update on public.bookings for update
  using ((user_id = (select auth.uid())) or (business_id = (select auth.uid()))
         or (business_id in (select bp.id from public.business_profiles bp where bp.owner_id = (select auth.uid()))))
  with check ((user_id = (select auth.uid())) or (business_id = (select auth.uid()))
         or (business_id in (select bp.id from public.business_profiles bp where bp.owner_id = (select auth.uid()))));
create policy compliance_gate_insert_bookings on public.bookings as restrictive for insert to authenticated
  with check (not (select public.has_pending_compliance()));
create policy compliance_gate_update_bookings on public.bookings as restrictive for update to authenticated
  using (not (select public.has_pending_compliance()));

-- ── Relationships ("Namoro & Amizade") ──────────────────────────────────────────────────────
-- The profile fields the page shows. In production `authenticated` holds a column-level SELECT
-- on exactly these (not on status, is_banned or email) and the row policy is `true`.
alter table public.profiles add column if not exists avatar_url text;
alter table public.profiles add column if not exists bio text;
alter table public.profiles add column if not exists gender text;
alter table public.profiles add column if not exists origin_city text;
alter table public.profiles add column if not exists origin_country text;
alter table public.profiles add column if not exists current_city text;
alter table public.profiles add column if not exists country text;

create table public.dating_profiles (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  participating boolean not null default false,
  looking_for text not null default 'both' check (looking_for in ('dating', 'friendship', 'both')),
  interests text[] not null default '{}',
  whatsapp text,
  instagram text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.dating_profiles enable row level security;
revoke all on public.dating_profiles from anon;
revoke all on public.dating_profiles from authenticated;
grant select, insert, update, delete on public.dating_profiles to authenticated;
create policy dating_profiles_select on public.dating_profiles for select to authenticated
  using (participating or (user_id = (select auth.uid())));
create policy dating_profiles_insert on public.dating_profiles for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy dating_profiles_update on public.dating_profiles for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy dating_profiles_delete on public.dating_profiles for delete to authenticated
  using (user_id = (select auth.uid()));

create table public.dating_likes (
  liker_id uuid not null references public.profiles(id) on delete cascade,
  liked_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (liker_id, liked_id),
  constraint dating_likes_no_self check (liker_id <> liked_id)
);
create index dating_likes_liked_id_idx on public.dating_likes (liked_id);
alter table public.dating_likes enable row level security;
revoke all on public.dating_likes from anon;
revoke all on public.dating_likes from authenticated;
grant select, insert, delete on public.dating_likes to authenticated;
create policy dating_likes_select on public.dating_likes for select to authenticated
  using ((liker_id = (select auth.uid())) or (liked_id = (select auth.uid())));
create policy dating_likes_insert on public.dating_likes for insert to authenticated
  with check (liker_id = (select auth.uid()));
create policy dating_likes_delete on public.dating_likes for delete to authenticated
  using (liker_id = (select auth.uid()));
