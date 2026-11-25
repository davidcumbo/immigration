-- Local stand-in for the tables rec_discovery_profile reads (migration 20261009100000).
-- Used ONLY by supabase/tests/run_platform_db_tests.sh against a disposable *_test database,
-- on top of ads_local_shim.sql (roles, auth.uid(), profiles).
--
-- Each table is created as production has it in the columns this function touches, with the
-- same grants posture: user_follows / group_members / business_followers are readable by the
-- owner under RLS, and path_signal_events has NO grants to client roles at all — which is
-- exactly why the week's record has to come through a SECURITY DEFINER function.
--
-- `if not exists` throughout: group_members and business_followers also exist in the chat and
-- engagement shims, so this file composes with them instead of fighting them.

create table if not exists public.user_follows (
  follower_id uuid not null references public.profiles(id) on delete cascade,
  followed_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (follower_id, followed_id),
  constraint user_follows_not_self check (follower_id <> followed_id)
);
alter table public.user_follows enable row level security;
drop policy if exists user_follows_select_own on public.user_follows;
create policy user_follows_select_own on public.user_follows
  for select to authenticated using (follower_id = auth.uid() or followed_id = auth.uid());

create table if not exists public.group_members (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null,
  user_id uuid not null,
  role text default 'member',
  joined_at timestamptz not null default now(),
  unique (group_id, user_id)
);
alter table public.group_members add column if not exists joined_at timestamptz not null default now();
alter table public.group_members add column if not exists notifications boolean not null default true;
alter table public.group_members enable row level security;
drop policy if exists group_members_select_own on public.group_members;
create policy group_members_select_own on public.group_members
  for select to authenticated using (user_id = auth.uid());

create table if not exists public.business_followers (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  user_id uuid not null,
  created_at timestamptz not null default now()
);
alter table public.business_followers enable row level security;
drop policy if exists business_followers_select_own on public.business_followers;
create policy business_followers_select_own on public.business_followers
  for select to authenticated using (user_id = auth.uid());

-- The behavioural log. Only the four columns this function aggregates over; the real table's
-- event_type CHECK is not reproduced because the fixtures are written as postgres and the
-- vocabulary is asserted where it is enforced (the ingestion function's own suite).
create table if not exists public.path_signal_events (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  event_type text not null,
  surface text,
  created_at timestamptz not null default now()
);
create index if not exists path_signal_events_user_time_idx
  on public.path_signal_events (user_id, created_at desc);
alter table public.path_signal_events enable row level security;
-- As in production: no client role may read this table directly.
revoke all on public.path_signal_events from anon, authenticated;
