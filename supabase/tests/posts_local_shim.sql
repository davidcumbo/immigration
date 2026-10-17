-- Posts, as production has them BEFORE 20261015190000_post_moderation_record.sql, for the
-- moderation-record suite (post_moderation_privacy.sql).
-- Used ONLY by supabase/tests/run_platform_db_tests.sh / the PGlite runner, on top of the Ads,
-- platform, discovery, geo and group shims (roles, auth.uid(), profiles, business_profiles,
-- is_admin(), has_pending_compliance(), platform_settings, notifications, workers, countries).
--
-- `posts` carries all 24 production columns, its CHECKs, its seven policies verbatim and its
-- grants (pg_policies, pg_constraint, information_schema on 2026-10-16), and the two triggers the
-- migration's behaviour depends on, defined exactly as production defines them. Their functions
-- are placeholders here: the runner replaces them — and moderate_post and the three shared
-- projections — with the real bodies, extracted verbatim from their migrations, before any
-- migration runs. The other tables are the columns those projections read.
--
-- No rows: the posts written before the migration are post_moderation_legacy_rows.sql, loaded
-- after every other suite (discovery_profile.sql gives every auth.users row a profile of its own).
-- `if not exists` throughout, like the shims before it.

-- ── The columns the three projections read ─────────────────────────────────────────────────
alter table public.profiles
  add column if not exists created_at timestamptz default now(),
  add column if not exists poster_url text,
  add column if not exists poster_background_id text,
  add column if not exists language text,
  add column if not exists theme text,
  add column if not exists destination_country text,
  add column if not exists spoken_languages text[],
  add column if not exists profession text,
  add column if not exists platform_role text,
  add column if not exists leadership_country_id uuid,
  add column if not exists leadership_city text,
  add column if not exists appointed_at timestamptz,
  add column if not exists appointed_by uuid,
  add column if not exists community_visas jsonb;

create table if not exists public.blog_posts (
  id uuid primary key default gen_random_uuid(),
  title text, slug text, summary text, cover_image text, category text,
  is_published boolean default false
);

-- ── posts ──────────────────────────────────────────────────────────────────────────────────
create table if not exists public.posts (
  id uuid primary key default gen_random_uuid(),
  author_id uuid references public.profiles(id) on delete cascade,
  content text,
  created_at timestamptz default now(),
  business_id uuid references public.business_profiles(id) on update cascade on delete set null,
  image_url text,
  title text,
  youtube_url text,
  is_turismo boolean default false,
  status text not null default 'pending',
  moderated_at timestamptz,
  moderated_by uuid,
  moderation_note text,
  text_align text not null default 'center',
  vertical_align text not null default 'center',
  likes_count integer not null default 0,
  comments_count integer not null default 0,
  reposts_count integer not null default 0,
  background_id text,
  referenced_article_id uuid references public.blog_posts(id) on delete set null,
  hashtags text[] not null default '{}'::text[],
  route_phrase text,
  route_origin_country_id uuid references public.countries(id) on delete set null,
  route_destination_country_id uuid references public.countries(id) on delete set null,
  constraint posts_status_check check (status = any (array['pending', 'approved', 'rejected'])),
  constraint posts_background_id_check check (background_id is null or background_id ~ '^[a-z0-9-]{1,40}$'),
  constraint posts_route_phrase_bounded check (route_phrase is null or char_length(route_phrase) <= 120),
  constraint posts_text_align_check check (text_align = any (array['left', 'center', 'right'])),
  constraint posts_hashtags_bounded check (cardinality(hashtags) <= 10),
  constraint posts_moderation_note_len check (moderation_note is null or char_length(moderation_note) <= 2000),
  constraint posts_vertical_align_check check (vertical_align = any (array['top', 'center', 'bottom'])),
  constraint posts_content_length_check check (char_length(content) <= 50000)
);
alter table public.posts enable row level security;
revoke all on public.posts from anon, authenticated;
grant select, insert, update, delete on public.posts to authenticated;

drop policy if exists posts_delete on public.posts;
create policy posts_delete on public.posts for delete to authenticated
  using ((select public.is_admin()) or (author_id = (select auth.uid())));
drop policy if exists compliance_gate_insert_posts on public.posts;
create policy compliance_gate_insert_posts on public.posts as restrictive for insert to authenticated
  with check (not (select public.has_pending_compliance()));
drop policy if exists posts_insert_authenticated on public.posts;
create policy posts_insert_authenticated on public.posts for insert to authenticated
  with check ((select auth.uid()) = author_id);
drop policy if exists posts_select_public on public.posts;
create policy posts_select_public on public.posts for select
  using ((status = 'approved') or (author_id = (select auth.uid())) or (select public.is_admin()));
drop policy if exists posts_select_staff on public.posts;
create policy posts_select_staff on public.posts for select to authenticated
  using ((select public.worker_has_permission('approvals')) or (select public.worker_has_permission('geral'))
         or (select public.worker_has_permission('reports')));
drop policy if exists compliance_gate_update_posts on public.posts;
create policy compliance_gate_update_posts on public.posts as restrictive for update to authenticated
  using (not (select public.has_pending_compliance()));
drop policy if exists posts_update_owner on public.posts;
create policy posts_update_owner on public.posts for update
  using ((select auth.uid()) = author_id) with check ((select auth.uid()) = author_id);

-- Placeholders, replaced by the real bodies before the migrations run.
create or replace function public.enforce_post_moderation() returns trigger language plpgsql as $$
begin return new; end $$;
create or replace function public.search_sync_row() returns trigger language plpgsql as $$
begin return null; end $$;

drop trigger if exists enforce_post_moderation_trg on public.posts;
create trigger enforce_post_moderation_trg before insert or update on public.posts
  for each row execute function public.enforce_post_moderation();
drop trigger if exists search_sync_posts on public.posts;
create trigger search_sync_posts after insert or delete or update of title, content, image_url, status, moderated_at, hashtags, route_phrase
  on public.posts for each row execute function public.search_sync_row();

-- ── What a post card carries, and the rest of the feed page ────────────────────────────────
create table if not exists public.post_slides (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts(id) on delete cascade,
  position integer not null,
  background_color text not null default '#000000',
  title text, content text,
  text_align text not null default 'center',
  vertical_align text not null default 'center',
  created_at timestamptz not null default now()
);
create table if not exists public.polls (
  id uuid primary key default gen_random_uuid(),
  post_id uuid references public.posts(id) on delete cascade,
  question text, allow_multiple boolean default false,
  expires_at timestamptz, delete_at timestamptz, creator_id uuid
);
create table if not exists public.poll_options (
  id uuid primary key default gen_random_uuid(),
  poll_id uuid references public.polls(id) on delete cascade,
  position integer, label text, votes_count integer default 0
);
create table if not exists public.reposts (
  id uuid primary key default gen_random_uuid(),
  author_id uuid references public.profiles(id) on delete cascade,
  post_id uuid references public.posts(id) on delete cascade,
  created_at timestamptz default now()
);
create table if not exists public.turismo_journeys (
  id uuid primary key default gen_random_uuid(),
  user_id uuid, title text, status text,
  created_at timestamptz default now()
);
create table if not exists public.events (
  id uuid primary key default gen_random_uuid(),
  title text, description text, category text, city text, event_date date, start_time text,
  max_participants integer, participant_count integer,
  created_at timestamptz default now(),
  country_id uuid
);
-- The two lists the feed page draws from functions. Empty: nothing under test reads them.
create or replace function public.get_paginated_turismo_posts(p_cursor timestamptz default null, p_limit integer default 10)
returns table (id uuid, user_id uuid, created_at timestamptz)
language sql stable set search_path = pg_catalog, public as $$
  select null::uuid, null::uuid, null::timestamptz where false
$$;
create or replace function public.community_help_public_list(
  p_country_id uuid default null, p_local_chapter_id uuid default null, p_category text default null,
  p_limit integer default 12, p_offset integer default 0
) returns table (id uuid, title text, city text, country_name text, currency text, target_amount numeric,
                 confirmed_gross numeric, progress_pct numeric, reviewed_at timestamptz, created_at timestamptz)
language sql stable set search_path = pg_catalog, public as $$
  select null::uuid, null, null, null, null, null::numeric, null::numeric, null::numeric, null::timestamptz, null::timestamptz
   where false
$$;
