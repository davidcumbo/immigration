-- The slice of the platform the bookings integrity migration reads, on top of ads_local_shim.sql.
-- Used ONLY by supabase/tests/run_bookings_db_tests.sh against a disposable *_test database.
--
-- `bookings`, its policies and its grants are written here AS THEY WERE IN PRODUCTION before
-- 20261005300000_bookings_integrity.sql (read from pg_policies, pg_constraint and
-- information_schema on 2026-10-05), so the suite proves the migration against the real
-- starting point rather than against a table that was already safe.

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
