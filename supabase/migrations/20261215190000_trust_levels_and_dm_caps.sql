-- Trust levels + restrictions + moderation spine (Phase 1 foundation).
-- Closes audit C1 at the database: DM flood window was 150/min for every account.
--
-- Levels (brief):
--   L0 New Account — view/like/follow; 3 DMs/day; no privileged creates (enforced later PRs)
--   L1 Basic Verified — email+phone+photo (promotion is a later Worker/cron; rows start at 0)
--   L2 Trusted Member — 30 days clean + 10 posts (cron later)
--   L3 Specialist / Business — documents submitted
--   L4 Verified Badge — approved + clean history
--
-- DM caps (stricter of Phase 1 day-cap for L0 + Phase 2 hourly for L1+):
--   L0: 3 / day
--   L1: 20 / hour
--   L2: 60 / hour
--   L3–L4: 90 / hour
-- Plus a hard burst backstop of 10 / 10s for every level (stops scripted spikes).
--
-- Fail closed: missing trust_levels row is treated as L0.
-- Existing reports / post_moderation / moderation_log stay; these tables are the new spine.

-- ── Tables ────────────────────────────────────────────────────────────────────────────────

create table if not exists public.trust_levels (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  level integer not null default 0 check (level between 0 and 4),
  points integer not null default 0 check (points >= 0),
  strikes integer not null default 0 check (strikes >= 0),
  last_violation_at timestamptz,
  updated_at timestamptz not null default now()
);

comment on table public.trust_levels is
  'Per-account trust level 0–4. Written by Worker/staff RPCs and signup trigger; members read their own row.';

create table if not exists public.restrictions (
  user_id uuid not null references public.profiles(id) on delete cascade,
  feature text not null check (char_length(feature) between 1 and 64),
  until timestamptz not null,
  reason text not null check (char_length(btrim(reason)) between 1 and 500),
  created_at timestamptz not null default now(),
  primary key (user_id, feature)
);

comment on table public.restrictions is
  'Active feature locks (dm, comment, post, service, dating, …) until a timestamp. Fail closed in gates.';

create index if not exists restrictions_until_idx
  on public.restrictions (user_id, until);

create table if not exists public.moderation_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  target_type text not null check (target_type in (
    'post', 'short', 'story', 'comment', 'message', 'user', 'topic', 'service',
    'accommodation', 'job', 'product', 'event', 'dating_profile'
  )),
  target_id uuid not null,
  reason text not null check (char_length(btrim(reason)) between 1 and 500),
  status text not null default 'pending' check (status in ('pending', 'reviewing', 'resolved', 'dismissed')),
  created_at timestamptz not null default now()
);

create index if not exists moderation_reports_status_created_idx
  on public.moderation_reports (status, created_at desc);
create index if not exists moderation_reports_target_idx
  on public.moderation_reports (target_type, target_id);

create table if not exists public.moderation_actions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  target_type text not null check (char_length(target_type) between 1 and 64),
  target_id uuid,
  action text not null check (char_length(action) between 1 and 64),
  reason text not null check (char_length(btrim(reason)) between 1 and 1000),
  points integer not null default 0,
  expires_at timestamptz,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists moderation_actions_user_created_idx
  on public.moderation_actions (user_id, created_at desc);

create table if not exists public.moderation_queue (
  id uuid primary key default gen_random_uuid(),
  content_type text not null check (char_length(content_type) between 1 and 64),
  content_id uuid not null,
  reason text not null check (char_length(btrim(reason)) between 1 and 500),
  status text not null default 'pending' check (status in ('pending', 'assigned', 'resolved', 'dismissed')),
  assigned_to uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists moderation_queue_status_created_idx
  on public.moderation_queue (status, created_at);

-- ── RLS ───────────────────────────────────────────────────────────────────────────────────

alter table public.trust_levels enable row level security;
alter table public.restrictions enable row level security;
alter table public.moderation_reports enable row level security;
alter table public.moderation_actions enable row level security;
alter table public.moderation_queue enable row level security;

revoke all on public.trust_levels from public, anon, authenticated;
revoke all on public.restrictions from public, anon, authenticated;
revoke all on public.moderation_reports from public, anon, authenticated;
revoke all on public.moderation_actions from public, anon, authenticated;
revoke all on public.moderation_queue from public, anon, authenticated;

grant select on public.trust_levels to authenticated;
grant select on public.restrictions to authenticated;

-- Members see only their own trust + restrictions. Staff with reports/users see via RPCs later.
drop policy if exists trust_levels_select_own on public.trust_levels;
create policy trust_levels_select_own on public.trust_levels
  for select to authenticated
  using (user_id = (select auth.uid()) or coalesce((select public.is_admin()), false));

drop policy if exists restrictions_select_own on public.restrictions;
create policy restrictions_select_own on public.restrictions
  for select to authenticated
  using (user_id = (select auth.uid()) or coalesce((select public.is_admin()), false));

-- Reports: reporter may insert own pending row and read own rows; staff later via RPC.
grant select, insert on public.moderation_reports to authenticated;

drop policy if exists moderation_reports_select_own on public.moderation_reports;
create policy moderation_reports_select_own on public.moderation_reports
  for select to authenticated
  using (
    reporter_id = (select auth.uid())
    or coalesce((select public.is_admin()), false)
    or coalesce((select public.worker_has_permission('reports')), false)
  );

drop policy if exists moderation_reports_insert_own on public.moderation_reports;
create policy moderation_reports_insert_own on public.moderation_reports
  for insert to authenticated
  with check (
    reporter_id = (select auth.uid())
    and status = 'pending'
  );

-- Actions + queue: no client writes; service_role / SECURITY DEFINER only.
grant select, insert, update, delete on public.trust_levels to service_role;
grant select, insert, update, delete on public.restrictions to service_role;
grant select, insert, update, delete on public.moderation_reports to service_role;
grant select, insert, update, delete on public.moderation_actions to service_role;
grant select, insert, update, delete on public.moderation_queue to service_role;

-- ── Helpers ───────────────────────────────────────────────────────────────────────────────

create or replace function public.trust_ensure_row(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if p_user_id is null then
    return;
  end if;
  insert into public.trust_levels (user_id, level, points, strikes)
  values (p_user_id, 0, 0, 0)
  on conflict (user_id) do nothing;
end;
$$;

revoke all on function public.trust_ensure_row(uuid) from public, anon, authenticated;
grant execute on function public.trust_ensure_row(uuid) to service_role;

create or replace function public.trust_levels_on_profile()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  perform public.trust_ensure_row(new.id);
  return new;
end;
$$;

revoke all on function public.trust_levels_on_profile() from public, anon, authenticated;

drop trigger if exists trust_levels_on_profile on public.profiles;
create trigger trust_levels_on_profile
  after insert on public.profiles
  for each row execute function public.trust_levels_on_profile();

-- Backfill every existing profile as L0 (promotion is explicit later).
insert into public.trust_levels (user_id, level, points, strikes)
select p.id, 0, 0, 0
  from public.profiles p
  on conflict (user_id) do nothing;

create or replace function public.trust_level_of(p_user_id uuid default auth.uid())
returns integer
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_level integer;
begin
  if p_user_id is null then
    return 0;
  end if;
  select t.level into v_level from public.trust_levels t where t.user_id = p_user_id;
  return coalesce(v_level, 0);
end;
$$;

revoke all on function public.trust_level_of(uuid) from public, anon;
grant execute on function public.trust_level_of(uuid) to authenticated, service_role;

create or replace function public.trust_feature_restricted(p_feature text, p_user_id uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select exists (
    select 1
      from public.restrictions r
     where r.user_id = p_user_id
       and r.feature = p_feature
       and r.until > now()
  );
$$;

revoke all on function public.trust_feature_restricted(text, uuid) from public, anon;
grant execute on function public.trust_feature_restricted(text, uuid) to authenticated, service_role;

/** Hourly DM cap for a level. L0 uses a day window in the trigger; this returns the hourly figure for L1+. */
create or replace function public.trust_dm_hourly_cap(p_level integer)
returns integer
language sql
immutable
as $$
  select case
    when p_level <= 0 then 3   -- unused for L0 (day window); kept for Redis/Worker parity docs
    when p_level = 1 then 20
    when p_level = 2 then 60
    else 90
  end;
$$;

revoke all on function public.trust_dm_hourly_cap(integer) from public, anon;
grant execute on function public.trust_dm_hourly_cap(integer) to authenticated, service_role;

create or replace function public.trust_dm_day_cap(p_level integer)
returns integer
language sql
immutable
as $$
  select case when p_level <= 0 then 3 else 100000 end;
$$;

revoke all on function public.trust_dm_day_cap(integer) from public, anon;
grant execute on function public.trust_dm_day_cap(integer) to authenticated, service_role;

/** Snapshot for Account Status / Worker Redis seed. Own row only. */
create or replace function public.trust_my_snapshot()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.trust_levels%rowtype;
  v_restrictions jsonb;
begin
  if v_uid is null then
    raise sqlstate 'PGRST' using
      message = '{"code":"401","message":"Sign in required.","hint":"auth_required"}',
      detail  = '{"status":401,"headers":{}}';
  end if;

  perform public.trust_ensure_row(v_uid);
  select * into v_row from public.trust_levels where user_id = v_uid;

  select coalesce(jsonb_agg(jsonb_build_object(
           'feature', r.feature,
           'until', r.until,
           'reason', r.reason
         ) order by r.until), '[]'::jsonb)
    into v_restrictions
    from public.restrictions r
   where r.user_id = v_uid
     and r.until > now();

  return jsonb_build_object(
    'level', v_row.level,
    'points', v_row.points,
    'strikes', v_row.strikes,
    'last_violation_at', v_row.last_violation_at,
    'updated_at', v_row.updated_at,
    'dm_hourly_cap', public.trust_dm_hourly_cap(v_row.level),
    'dm_day_cap', public.trust_dm_day_cap(v_row.level),
    'restricted_dm', public.trust_feature_restricted('dm', v_uid),
    'restrictions', coalesce(v_restrictions, '[]'::jsonb)
  );
end;
$$;

revoke all on function public.trust_my_snapshot() from public, anon;
grant execute on function public.trust_my_snapshot() to authenticated;

-- ── DM rate limit (replaces 150/min backstop) ─────────────────────────────────────────────

create or replace function public.enforce_dm_trust_rate_limit()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_level integer;
  v_max integer;
  v_window integer;
  v_action text;
  v_start timestamptz;
  v_hits integer;
  v_burst_hits integer;
  v_burst_start timestamptz;
begin
  if v_uid is null then
    return new;
  end if;

  if public.trust_feature_restricted('dm', v_uid) then
    raise sqlstate 'PGRST' using
      message = '{"code":"403","message":"Messaging is restricted on this account.","hint":"trust_restricted"}',
      detail  = '{"status":403,"headers":{}}';
  end if;

  perform public.trust_ensure_row(v_uid);
  v_level := public.trust_level_of(v_uid);

  -- Burst: 10 / 10s for every level.
  v_burst_start := to_timestamp(floor(extract(epoch from now()) / 10) * 10);
  insert into public.community_rate_limits (actor_id, action, window_start, hits)
  values (v_uid, 'direct_message_burst', v_burst_start, 1)
  on conflict (actor_id, action, window_start)
  do update set hits = public.community_rate_limits.hits + 1
  returning hits into v_burst_hits;
  if v_burst_hits > 10 then
    raise sqlstate 'PGRST' using
      message = '{"code":"429","message":"Too many messages. Please slow down.","hint":"rate_limited"}',
      detail  = '{"status":429,"status_text":"Too Many Requests","headers":{"Retry-After":"10"}}';
  end if;

  if v_level <= 0 then
    v_action := 'direct_message_day';
    v_window := 86400;
    v_max := public.trust_dm_day_cap(0);
  else
    v_action := 'direct_message_hour';
    v_window := 3600;
    v_max := public.trust_dm_hourly_cap(v_level);
  end if;

  v_start := to_timestamp(floor(extract(epoch from now()) / v_window) * v_window);
  insert into public.community_rate_limits (actor_id, action, window_start, hits)
  values (v_uid, v_action, v_start, 1)
  on conflict (actor_id, action, window_start)
  do update set hits = public.community_rate_limits.hits + 1
  returning hits into v_hits;

  if random() < 0.01 then
    delete from public.community_rate_limits
     where actor_id = v_uid and window_start < now() - interval '2 days';
  end if;

  if v_hits > v_max then
    raise sqlstate 'PGRST' using
      message = '{"code":"429","message":"Daily or hourly message limit reached for your account level.","hint":"trust_dm_cap"}',
      detail  = format(
        '{"status":429,"status_text":"Too Many Requests","headers":{"Retry-After":"%s"}}',
        case when v_level <= 0 then '86400' else '3600' end
      );
  end if;

  return new;
end;
$$;

revoke all on function public.enforce_dm_trust_rate_limit() from public, anon, authenticated;

drop trigger if exists rate_limit_direct_message_insert on public.direct_messages;
create trigger rate_limit_direct_message_insert
  before insert on public.direct_messages
  for each row execute function public.enforce_dm_trust_rate_limit();

-- Self-check: L0 day cap is 3; L1 hourly is 20.
do $$
begin
  if public.trust_dm_day_cap(0) <> 3 then
    raise exception 'trust: L0 day cap must be 3';
  end if;
  if public.trust_dm_hourly_cap(1) <> 20 then
    raise exception 'trust: L1 hourly cap must be 20';
  end if;
  if to_regclass('public.trust_levels') is null
     or to_regclass('public.restrictions') is null
     or to_regclass('public.moderation_queue') is null then
    raise exception 'trust: required tables missing';
  end if;
end;
$$;
