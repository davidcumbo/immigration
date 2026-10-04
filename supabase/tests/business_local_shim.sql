-- Extra platform surface the HIMMIH Business migrations read, on top of ads_local_shim.sql.
-- Used ONLY by supabase/tests/run_business_db_tests.sh against a disposable *_test database.
alter table public.profiles add column if not exists username text;
alter table public.profiles add column if not exists avatar_url text;
alter table public.business_profiles add column if not exists business_name text;
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  type text not null,
  title text,
  content text,
  status text not null default 'pending',
  link_path text,
  is_read boolean not null default false,
  dedupe_key text not null unique,
  created_at timestamptz not null default now()
);
alter table public.profiles add column if not exists current_city text;
alter table public.profiles add column if not exists country text;
alter table public.profiles add column if not exists profession text;
alter table public.profiles add column if not exists spoken_languages text[];
-- The legacy jobs board the Talent migration closes for writes.
create table if not exists public.jobs (id uuid primary key default gen_random_uuid(), author_id uuid, title text, description text, country text, location text, created_at timestamptz default now());
