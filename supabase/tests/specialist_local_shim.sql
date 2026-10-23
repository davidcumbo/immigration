-- The slice of production the specialist profile migrations read (20261023100000,
-- 20261023101000 and 20261023102000), as production has it (pg_trigger, pg_policy,
-- information_schema.columns and role_table_grants read on 2026-10-22), on top of the Ads,
-- platform, discovery, geo, group and posts shims.
-- Used ONLY by supabase/tests/run_platform_db_tests.sh / the PGlite runner against a disposable
-- *_test database.
--
-- The functions declared here are placeholders carrying their production privileges; the runner
-- replaces each body with the production one, verbatim from its migration (extract() in
-- run_platform_db_tests.sh), before any migration runs. The two of set_business_public_id_trigger
-- exist only in the live database (no migration file) and are copied from pg_get_functiondef.
-- `if not exists` throughout, like the shims before it.

-- ── The columns the migrations read, mirror and back up ───────────────────────────────────
alter table public.profiles
  add column if not exists deactivated_until timestamptz,
  add column if not exists companions_count integer not null default 0,
  add column if not exists accompanying_count integer not null default 0;
alter table public.business_profiles
  add column if not exists cover_url text,
  add column if not exists cover_background_id text,
  add column if not exists continent_id uuid,
  add column if not exists country_id uuid,
  add column if not exists deactivation_reason text,
  add column if not exists followers_count integer not null default 0;

-- ── The live-only trigger that numbers a page ─────────────────────────────────────────────
-- specialist_register never sends a public_id: the suite proves the number is the trigger's.
CREATE OR REPLACE FUNCTION public.generate_business_public_id()
 RETURNS text
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
    new_id TEXT;
    done BOOL;
BEGIN
    done := false;
    WHILE NOT done LOOP
        new_id := 'EDXIMMIG-USR-' || UPPER(substring(md5(random()::text), 1, 6));
        done := NOT EXISTS (SELECT 1 FROM business_profiles WHERE public_id = new_id);
    END LOOP;
    RETURN new_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.trg_set_business_public_id()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
    IF NEW.public_id IS NULL THEN
        NEW.public_id := generate_business_public_id();
    END IF;
    RETURN NEW;
END;
$function$;

drop trigger if exists set_business_public_id_trigger on public.business_profiles;
create trigger set_business_public_id_trigger before insert on public.business_profiles
  for each row execute function public.trg_set_business_public_id();

-- ── The follow relations as production has them ───────────────────────────────────────────
-- user_follows (discovery_local_shim.sql) takes no direct client write; its counters trigger is
-- 20260908090000's.
revoke all on public.user_follows from anon, authenticated;
grant select on public.user_follows to authenticated;
create or replace function public.sync_user_follows_count() returns trigger language plpgsql as $$ begin return null; end $$;
revoke all on function public.sync_user_follows_count() from public, anon, authenticated;
drop trigger if exists user_follows_count_sync on public.user_follows;
create trigger user_follows_count_sync after insert or delete on public.user_follows
  for each row execute function public.sync_user_follows_count();

-- business_followers (discovery_local_shim.sql): the unique pair the mirror's ON CONFLICT names,
-- the counter trigger, the grants and the four policies of 20260726000004 — the starting point
-- 20261023101000 closes.
create unique index if not exists business_followers_business_id_user_id_key
  on public.business_followers (business_id, user_id);
create or replace function public.sync_business_followers_count() returns trigger language plpgsql as $$ begin return null; end $$;
revoke all on function public.sync_business_followers_count() from public, anon, authenticated;
drop trigger if exists business_followers_count_sync on public.business_followers;
create trigger business_followers_count_sync after insert or delete on public.business_followers
  for each row execute function public.sync_business_followers_count();
revoke all on public.business_followers from anon, authenticated;
grant select, insert, delete on public.business_followers to authenticated;
drop policy if exists "Followers are visible to signed-in users" on public.business_followers;
create policy "Followers are visible to signed-in users" on public.business_followers for select to authenticated using (true);
drop policy if exists "Users follow as themselves" on public.business_followers;
create policy "Users follow as themselves" on public.business_followers for insert
  with check ((select auth.uid()) = user_id);
drop policy if exists "Users unfollow their own follow" on public.business_followers;
create policy "Users unfollow their own follow" on public.business_followers for delete
  using ((select auth.uid()) = user_id or (select public.is_admin()));
drop policy if exists compliance_gate_insert_business_followers on public.business_followers;
create policy compliance_gate_insert_business_followers on public.business_followers as restrictive for insert to authenticated
  with check (not (select public.has_pending_compliance()));

-- ── The accompany RPCs and the block (20260908090000) ─────────────────────────────────────
-- The client follows a specialist through these now. Placeholders with production's privileges
-- and parameter names; the runner extracts the bodies. block_user and follow_user count through
-- rec_rate_limit, and a block writes user_blocks.reason and user_negative_feedback.
create or replace function public.notify_new_follow(p_follower_id uuid, p_target_id uuid) returns void language plpgsql as $$ begin end $$;
revoke all on function public.notify_new_follow(uuid, uuid) from public, anon, authenticated;
create or replace function public.follow_user(p_user_id uuid) returns jsonb language plpgsql as $$ begin end $$;
create or replace function public.unfollow_user(p_user_id uuid) returns jsonb language plpgsql as $$ begin end $$;
create or replace function public.block_user(p_user_id uuid, p_kind text default 'block', p_reason text default null) returns jsonb language plpgsql as $$ begin end $$;
revoke all on function public.follow_user(uuid), public.unfollow_user(uuid), public.block_user(uuid, text, text) from public, anon;
grant execute on function public.follow_user(uuid), public.unfollow_user(uuid), public.block_user(uuid, text, text) to authenticated;

alter table public.user_blocks add column if not exists reason text;
create table if not exists public.user_negative_feedback (
  user_id uuid not null references public.profiles(id) on delete cascade,
  scope text not null,
  key text not null,
  entity_kind text,
  reason text,
  created_at timestamptz not null default now(),
  expires_at timestamptz,
  primary key (user_id, scope, key)
);
alter table public.user_negative_feedback enable row level security;
revoke all on public.user_negative_feedback from anon, authenticated;

-- The per-user limiter of the recommendation engine (20260905220000): specialist_register and
-- specialist_update count through it. Deny-all table, as production: RLS on, no policy, no grant.
create table if not exists public.recommendation_rate_limits (
  actor_id uuid not null,
  action text not null,
  window_start timestamptz not null,
  hits integer not null default 0,
  primary key (actor_id, action, window_start)
);
alter table public.recommendation_rate_limits enable row level security;
revoke all on public.recommendation_rate_limits from anon, authenticated;
create or replace function public.rec_rate_limit(p_action text, p_max integer, p_window_seconds integer)
returns boolean language plpgsql as $$ begin return true; end $$;
revoke all on function public.rec_rate_limit(text, integer, integer) from public, anon, authenticated;

-- rec_surface_specialists declares `s public.recommendation_settings`: plpgsql resolves the row
-- type when the function is created. Only the columns its body names; it is not called here.
create table if not exists public.recommendation_settings (
  id boolean primary key default true check (id),
  surfaces jsonb not null default '{}'::jsonb,
  weights jsonb not null default '{}'::jsonb,
  limits jsonb not null default '{}'::jsonb
);
alter table public.recommendation_settings enable row level security;
revoke all on public.recommendation_settings from anon, authenticated;

-- ── What the SQL-language readers name (checked when they are created) ────────────────────
-- public_sitemap_data: accommodations and blog posts by date, Talent jobs through their rule
-- (nothing under test lists a job: the rule answers false).
alter table public.accommodations add column if not exists created_at timestamptz default now();
alter table public.blog_posts add column if not exists created_at timestamptz default now();
create table if not exists public.talent_jobs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid,
  status text,
  closes_at timestamptz,
  published_at timestamptz,
  updated_at timestamptz default now()
);
alter table public.talent_jobs enable row level security;
revoke all on public.talent_jobs from anon, authenticated;
create or replace function public.talent_job_publicly_open(p_org_id uuid, p_status text, p_closes_at timestamptz)
returns boolean language sql stable as $$ select false $$;

-- get_cached_profile_view stays SECURITY INVOKER and the Worker calls it with the viewer's own
-- token: what its rating and has_menu read is what production lets a member read (pg_policy,
-- 2026-10-22) — every review, and a menu when it is active, the owner's or an administrator's.
drop policy if exists reviews_public_select on public.reviews;
create policy reviews_public_select on public.reviews for select using (true);
drop policy if exists interactive_menus_select_public on public.interactive_menus;
create policy interactive_menus_select_public on public.interactive_menus for select to anon, authenticated
  using (status = 'active'
         or exists (select 1 from public.business_profiles bp
                     where bp.id = interactive_menus.business_id and bp.owner_id = (select auth.uid()))
         or (select public.is_admin()));
