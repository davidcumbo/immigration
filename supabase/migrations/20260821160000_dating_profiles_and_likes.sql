-- Opt-in profile for the "Amores e Amizades" feature. A row exists only once a user
-- has engaged with the feature; `participating` is the actual discoverability switch,
-- so nobody is listed as a dating candidate without turning it on themselves.
create table if not exists public.dating_profiles (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  participating boolean not null default false,
  looking_for text not null default 'both' check (looking_for in ('dating','friendship','both')),
  interests text[] not null default '{}',
  whatsapp text,
  instagram text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.dating_profiles enable row level security;

-- Visible to signed-in users only while the owner opts in; owners always see their own row.
create policy dating_profiles_select on public.dating_profiles
  for select to authenticated
  using (participating or user_id = (select auth.uid()));

create policy dating_profiles_insert on public.dating_profiles
  for insert to authenticated
  with check (user_id = (select auth.uid()));

create policy dating_profiles_update on public.dating_profiles
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy dating_profiles_delete on public.dating_profiles
  for delete to authenticated
  using (user_id = (select auth.uid()));

create trigger dating_profiles_set_updated_at
  before update on public.dating_profiles
  for each row execute function public.set_updated_at();

-- One row per "I am interested in this person". A match is a mutual pair.
create table if not exists public.dating_likes (
  liker_id uuid not null references public.profiles(id) on delete cascade,
  liked_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (liker_id, liked_id),
  constraint dating_likes_no_self check (liker_id <> liked_id)
);

create index if not exists dating_likes_liked_id_idx on public.dating_likes (liked_id);

alter table public.dating_likes enable row level security;

-- You can read likes you sent and likes you received; the received side is what
-- lets the client detect a mutual match without exposing anyone else's likes.
create policy dating_likes_select on public.dating_likes
  for select to authenticated
  using (liker_id = (select auth.uid()) or liked_id = (select auth.uid()));

create policy dating_likes_insert on public.dating_likes
  for insert to authenticated
  with check (liker_id = (select auth.uid()));

create policy dating_likes_delete on public.dating_likes
  for delete to authenticated
  using (liker_id = (select auth.uid()));

-- This project's ALTER DEFAULT PRIVILEGES grants ALL on new public tables to both
-- anon and authenticated, so a plain GRANT would restrict nothing. Revoke first.
revoke all on public.dating_profiles from anon, authenticated;
revoke all on public.dating_likes from anon, authenticated;
grant select, insert, update, delete on public.dating_profiles to authenticated;
grant select, insert, delete on public.dating_likes to authenticated;
