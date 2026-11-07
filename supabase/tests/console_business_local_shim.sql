-- What 20261107210000_console_business_requests.sql builds on and the HIMMIH Business test database does not have:
-- the workers of the staff console. run_business_db_tests.sh loads this shim, then appends, extracted verbatim from
-- their migrations, account_in_good_standing() (20261107193000), worker_has_permission() (20261107194000) and
-- worker_log_action() (20260813140000), so the section is tested against the predicates production runs.
--
-- staff_second_factor_ok() is the one stand-in: its real body reads auth.sessions and the enrolment deadline, which
-- run_staff_second_factor_db_tests.sh tests on its own. Here it answers the test's switch `test.second_factor`
-- ('off' = the session lacks the second factor), so the suite can show the section follows it.

create table if not exists public.workers (
  id uuid primary key references public.profiles(id) on delete cascade,
  permissions jsonb not null default '[]'::jsonb,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null,
  constraint workers_permissions_is_array check (jsonb_typeof(permissions) = 'array')
);
alter table public.workers enable row level security;
revoke all on public.workers from anon, authenticated;

create table if not exists public.worker_action_log (
  id bigint generated always as identity primary key,
  worker_id uuid not null references public.workers(id) on delete cascade,
  permission text not null,
  action text not null,
  entity_type text,
  entity_id uuid,
  created_at timestamptz not null default now()
);
alter table public.worker_action_log enable row level security;
revoke all on public.worker_action_log from anon, authenticated;

create or replace function public.staff_second_factor_ok()
returns boolean language sql stable security definer set search_path = pg_catalog, public as $$
  select coalesce(nullif(current_setting('test.second_factor', true), ''), 'on') = 'on';
$$;
revoke all on function public.staff_second_factor_ok() from public, anon, authenticated;
