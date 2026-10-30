-- reports as production has it (pg_attribute and pg_policies read on 2026-10-30), on top of the Ads
-- and platform shims: the staff's one report queue, which no migration file creates. A member writes
-- their own row and never reads it back (no SELECT policy names the reporter); the staff read through
-- worker_has_permission('reports') or as administrators. 20261030100000 adds panfilo_request_id, its
-- foreign key and the one-report-per-request index on top of this starting point.
-- Used ONLY by supabase/tests/run_platform_db_tests.sh / the PGlite runner against a disposable
-- *_test database.
create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  message_id uuid,
  reporter_id uuid,
  reported_user_id uuid,
  reason text,
  status text,
  created_at timestamptz not null default now(),
  post_id uuid,
  pin_id uuid,
  short_id uuid
);
alter table public.reports enable row level security;
revoke all on public.reports from anon, authenticated;
grant select, insert, update on public.reports to authenticated;
drop policy if exists reports_insert_own on public.reports;
create policy reports_insert_own on public.reports for insert
  with check ((select auth.uid()) = reporter_id);
drop policy if exists reports_select_admin on public.reports;
create policy reports_select_admin on public.reports for select
  using (exists (select 1 from public.profiles where profiles.id = (select auth.uid()) and profiles.role = 'admin'));
drop policy if exists reports_select_worker on public.reports;
create policy reports_select_worker on public.reports for select
  using (public.worker_has_permission('reports'));
drop policy if exists reports_update_admin on public.reports;
create policy reports_update_admin on public.reports for update
  using (exists (select 1 from public.profiles where profiles.id = (select auth.uid()) and profiles.role = 'admin'));
