-- Local stand-in for the Shorts tables the engagement pipeline touches, AS PRODUCTION HAS THEM
-- (columns, defaults, checks and keys copied from the live catalog on 2026-10-06).
-- Used ONLY by supabase/tests/run_engagement_db_tests.sh, on top of ads_local_shim.sql, against a
-- DISPOSABLE *_test database. The real helper functions (shorts_check_rate_limit,
-- shorts_is_visible, shorts_recompute_score) and the PREVIOUS shorts_record_engagement are
-- extracted from their migrations by the runner, so the suite exercises them verbatim.

create table public.shorts (
  id uuid default gen_random_uuid() not null primary key,
  business_page_id uuid not null references public.business_profiles(id) on delete cascade,
  author_user_id uuid not null,
  caption text,
  category text,
  language text,
  country_id uuid,
  status text default 'initialized'::text not null,
  moderation_status text default 'pending'::text not null,
  moderation_reason text,
  moderated_by uuid,
  moderated_at timestamp with time zone,
  failure_reason text,
  visibility text default 'public'::text not null,
  playback_type text default 'mp4'::text not null,
  duration_seconds numeric,
  width integer,
  height integer,
  aspect_ratio numeric,
  frame_rate numeric,
  video_codec text,
  audio_codec text,
  source_size_bytes bigint,
  processed_size_bytes bigint,
  video_path text,
  master_manifest_path text,
  poster_path text,
  thumbnail_path text,
  is_sponsored boolean default false not null,
  views_count bigint default 0 not null,
  unique_viewers_count bigint default 0 not null,
  impressions_count bigint default 0 not null,
  likes_count integer default 0 not null,
  comments_count integer default 0 not null,
  shares_count integer default 0 not null,
  saves_count integer default 0 not null,
  completions_count bigint default 0 not null,
  follows_from_short_count integer default 0 not null,
  total_watch_ms bigint default 0 not null,
  negative_signals_count integer default 0 not null,
  exploration_stage smallint default 0 not null,
  quality_score numeric default 0 not null,
  ranking_score numeric default 0 not null,
  scored_at timestamp with time zone,
  published_at timestamp with time zone,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  deleted_at timestamp with time zone,
  hashtags text[] default '{}'::text[] not null,
  route_phrase text,
  route_origin_country_id uuid,
  route_destination_country_id uuid
);

create table public.shorts_settings (
  id boolean default true not null primary key check (id),
  ranking jsonb default jsonb_build_object(
    'weight_watch', 3.0, 'weight_completion', 2.5, 'weight_like', 1.5, 'weight_comment', 2.0,
    'weight_share', 3.0, 'weight_save', 2.5, 'weight_follow', 4.0, 'weight_profile_visit', 1.0,
    'penalty_skip', 1.0, 'penalty_not_interested', 6.0, 'penalty_report', 12.0, 'confidence_k', 50,
    'prior_quality', 0.15, 'freshness_half_life_hours', 36, 'affinity_following', 0.45,
    'affinity_category', 0.18, 'affinity_country', 0.12, 'exploration_boost', 0.35,
    'exploration_stages', '[300, 1500, 8000, 40000, 200000]'::jsonb,
    'exploration_thresholds', '[0.12, 0.18, 0.24, 0.30, 0.36]'::jsonb, 'max_per_page_in_page', 2) not null,
  updated_at timestamp with time zone default now() not null
);
insert into public.shorts_settings (id) values (true);

create table public.business_followers (
  id uuid default gen_random_uuid() not null primary key,
  business_id uuid not null,
  user_id uuid not null,
  created_at timestamp with time zone default now() not null
);

create table public.short_user_signals (
  short_id uuid not null references public.shorts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  first_seen_at timestamp with time zone default now() not null,
  last_seen_at timestamp with time zone default now() not null,
  impressions integer default 0 not null check (impressions >= 0),
  max_watch_ms integer default 0 not null check (max_watch_ms >= 0),
  max_percent smallint default 0 not null check (max_percent >= 0 and max_percent <= 100),
  replays integer default 0 not null check (replays >= 0),
  counted_view_at timestamp with time zone,
  completed boolean default false not null,
  liked boolean default false not null,
  saved boolean default false not null,
  shared boolean default false not null,
  commented boolean default false not null,
  visited_page boolean default false not null,
  followed_after_view boolean default false not null,
  not_interested boolean default false not null,
  reported boolean default false not null,
  updated_at timestamp with time zone default now() not null,
  primary key (short_id, user_id)
);

create table public.short_daily_metrics (
  short_id uuid not null references public.shorts(id) on delete cascade,
  day date not null,
  business_page_id uuid not null references public.business_profiles(id) on delete cascade,
  impressions bigint default 0 not null,
  views bigint default 0 not null,
  unique_viewers bigint default 0 not null,
  watch_ms bigint default 0 not null,
  completions bigint default 0 not null,
  likes integer default 0 not null,
  comments integer default 0 not null,
  shares integer default 0 not null,
  saves integer default 0 not null,
  follows integer default 0 not null,
  profile_visits integer default 0 not null,
  negatives integer default 0 not null,
  primary key (short_id, day)
);

create table public.shorts_rate_limits (
  user_id uuid not null references public.profiles(id) on delete cascade,
  bucket text not null,
  window_start timestamp with time zone not null,
  hits integer default 0 not null,
  primary key (user_id, bucket, window_start)
);

create table public.short_view_events (
  id bigint generated always as identity primary key,
  short_id uuid not null references public.shorts(id) on delete cascade,
  user_id uuid references public.profiles(id) on delete set null,
  business_page_id uuid references public.business_profiles(id) on delete set null,
  event_type text not null check (event_type = any (array['impression', 'view', 'watch', 'completed', 'replayed', 'skipped', 'liked', 'unliked', 'shared', 'saved', 'unsaved', 'commented', 'profile_visit', 'followed', 'not_interested', 'reported'])),
  watch_ms integer check (watch_ms is null or watch_ms >= 0),
  percent_watched smallint check (percent_watched is null or (percent_watched >= 0 and percent_watched <= 100)),
  surface text check (surface is null or surface = any (array['for_you', 'following', 'page', 'direct'])),
  created_at timestamp with time zone default now() not null
);

-- The recommendation bridge is its own system with its own suite (recommendations_authorization).
-- Here it is a recorder, so the suite can assert it is called with the same arguments by both paths.
create table public.rec_bridge_calls (
  n bigint generated always as identity primary key,
  short_id uuid, user_id uuid, percent_gain integer, completions integer, replays integer,
  shares integer, follows integer, profile_visits integer, negatives integer
);
create function public.rec_bridge_short_engagement(
  p_short_id uuid, p_user_id uuid, p_percent_gain integer, p_completions integer, p_replays integer,
  p_shares integer, p_follows integer, p_profile_visits integer, p_negatives integer
) returns void language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  insert into public.rec_bridge_calls (short_id, user_id, percent_gain, completions, replays, shares, follows, profile_visits, negatives)
  values (p_short_id, p_user_id, p_percent_gain, p_completions, p_replays, p_shares, p_follows, p_profile_visits, p_negatives);
end $$;
revoke all on function public.rec_bridge_short_engagement(uuid, uuid, integer, integer, integer, integer, integer, integer, integer)
  from public, anon, authenticated;
