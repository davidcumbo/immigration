-- The slice of the platform the integrity and privacy migrations of the architecture plan's
-- phase 0 read, on top of ads_local_shim.sql.
-- Used ONLY by supabase/tests/run_platform_db_tests.sh against a disposable *_test database.
--
-- `bookings`, `dating_profiles` and `dating_likes`, their policies and their grants are
-- written here AS THEY WERE IN PRODUCTION before 20261005310000_bookings_integrity.sql and
-- 20261005311000_dating_privacy_a_server_side_discovery.sql (read from pg_policies,
-- pg_constraint and information_schema on 2026-10-05), so the suites prove the migrations
-- against the real starting point rather than against tables that were already safe.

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

-- The platform's one exclusion set for discovery surfaces (20260906090000_user_blocks.sql):
-- people the viewer blocked or muted, and people who blocked the viewer.
create function public.rec_excluded_user_ids(p_user_id uuid) returns uuid[]
language sql stable security definer set search_path = pg_catalog, public as $$
  select coalesce(array_agg(distinct other), '{}'::uuid[])
    from (
      select b.blocked_id as other from public.user_blocks b where b.blocker_id = p_user_id
      union
      select b.blocker_id as other from public.user_blocks b where b.blocked_id = p_user_id and b.kind = 'block'
    ) s;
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

-- community_rate_limit() (extracted verbatim by the runner: hub_set_timezone applies it) writes an
-- audit row through this when it refuses a caller; the audit table is not under test here. The
-- parameter list is production's (20260821130000_community_management_rpcs.sql).
create function public.community_audit_write(
  p_action text, p_outcome text default 'success', p_target_user_id uuid default null,
  p_target_resource text default null, p_target_id uuid default null, p_country_id uuid default null,
  p_city text default null, p_event_id uuid default null, p_previous_state jsonb default null,
  p_new_state jsonb default null
) returns void language plpgsql as $$ begin end $$;

-- A suite flips the compliance lock with `set local test.pending_compliance = 'true'`.
create function public.has_pending_compliance() returns boolean language sql stable as $$
  select coalesce(nullif(current_setting('test.pending_compliance', true), '')::boolean, false)
$$;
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

-- ── Relationships ("Namoro & Amizade") ──────────────────────────────────────────────────────
-- The profile fields the page shows. In production `authenticated` holds a column-level SELECT
-- on exactly these (not on status, is_banned or email) and the row policy is `true`.
alter table public.profiles add column if not exists avatar_url text;
alter table public.profiles add column if not exists bio text;
alter table public.profiles add column if not exists gender text;
alter table public.profiles add column if not exists origin_city text;
alter table public.profiles add column if not exists origin_country text;
alter table public.profiles add column if not exists current_city text;
alter table public.profiles add column if not exists country text;

create table public.dating_profiles (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  participating boolean not null default false,
  looking_for text not null default 'both' check (looking_for in ('dating', 'friendship', 'both')),
  interests text[] not null default '{}',
  whatsapp text,
  instagram text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.dating_profiles enable row level security;
revoke all on public.dating_profiles from anon;
revoke all on public.dating_profiles from authenticated;
grant select, insert, update, delete on public.dating_profiles to authenticated;
create policy dating_profiles_select on public.dating_profiles for select to authenticated
  using (participating or (user_id = (select auth.uid())));
create policy dating_profiles_insert on public.dating_profiles for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy dating_profiles_update on public.dating_profiles for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy dating_profiles_delete on public.dating_profiles for delete to authenticated
  using (user_id = (select auth.uid()));

create table public.dating_likes (
  liker_id uuid not null references public.profiles(id) on delete cascade,
  liked_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (liker_id, liked_id),
  constraint dating_likes_no_self check (liker_id <> liked_id)
);
create index dating_likes_liked_id_idx on public.dating_likes (liked_id);
alter table public.dating_likes enable row level security;
revoke all on public.dating_likes from anon;
revoke all on public.dating_likes from authenticated;
grant select, insert, delete on public.dating_likes to authenticated;
create policy dating_likes_select on public.dating_likes for select to authenticated
  using ((liker_id = (select auth.uid())) or (liked_id = (select auth.uid())));
create policy dating_likes_insert on public.dating_likes for insert to authenticated
  with check (liker_id = (select auth.uid()));
create policy dating_likes_delete on public.dating_likes for delete to authenticated
  using (liker_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- Specialist verification (20261006140000) — the columns and tables it reads, as production has
-- them (information_schema on 2026-10-06). The functions it calls (business_* tax ID and website
-- helpers, business_account_blocked, worker_has_permission, worker_log_action and the
-- enforce_business_moderation guard) are extracted verbatim from their migrations by the runner.
-- ---------------------------------------------------------------------------
alter table public.profiles
  add column if not exists username text, add column if not exists avatar_url text,
  add column if not exists country text, add column if not exists current_city text,
  add column if not exists preferred_language text;
alter table public.business_profiles
  add column if not exists business_name text, add column if not exists logo_url text,
  add column if not exists categories text[], add column if not exists category text,
  add column if not exists address text, add column if not exists bio text,
  add column if not exists email text, add column if not exists phone text,
  add column if not exists public_id text, add column if not exists admin_message text,
  add column if not exists moderated_at timestamptz, add column if not exists moderated_by uuid,
  add column if not exists deactivated_until timestamptz,
  add column if not exists created_at timestamptz default now(),
  add column if not exists updated_at timestamptz default now();

create table public.platform_settings (
  key text primary key,
  bool_value boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by uuid
);
alter table public.platform_settings enable row level security;
create policy platform_settings_select on public.platform_settings for select to anon, authenticated using (true);
revoke all on public.platform_settings from anon, authenticated;
grant select on public.platform_settings to anon, authenticated;
insert into public.platform_settings (key, bool_value) values ('post_moderation_enabled', false);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid, business_id uuid, booking_id uuid,
  type text, title text, content text, status text, scheduled_for timestamptz,
  is_read boolean default false, dedupe_key text, created_at timestamptz default now(),
  email_status text default 'pending', email_sent_at timestamptz, email_params jsonb, link_path text
);

create table public.workers (
  id uuid primary key references public.profiles(id) on delete cascade,
  permissions jsonb not null default '[]'::jsonb,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);
create table public.worker_action_log (
  id bigint generated always as identity primary key,
  worker_id uuid not null references public.workers(id) on delete cascade,
  permission text not null,
  action text not null,
  entity_type text,
  entity_id uuid,
  created_at timestamptz not null default now()
);

-- moderate_business() calls these two from the financial system; the verification suite only
-- needs them to answer, not to bill.
create function public.fin_can_moderate() returns boolean language sql stable as $$
  select coalesce(public.is_admin(), false) or exists (
    select 1 from public.workers w where w.id = auth.uid() and w.is_active and w.permissions ? 'approvals');
$$;
create function public.fin_record(
  p_kind text, p_category_code text, p_idempotency_key text, p_entity_type text, p_entity_id uuid,
  p_subject_user_id uuid, p_business_id uuid, p_employee_id uuid, p_approval_action text, p_description text
) returns void language plpgsql as $$ begin end $$;

-- ---------------------------------------------------------------------------
-- Search directory text (20261006130000) — what search_project_entity reads for the business,
-- service and market_item branches. The projection's writers are stood in for by a recorder:
-- the suite asserts on the text a document WOULD be indexed with, not on the index itself.
-- ---------------------------------------------------------------------------
alter table public.services
  add column if not exists name text, add column if not exists description text,
  add column if not exists duration text, add column if not exists created_at timestamptz default now(),
  add column if not exists moderated_at timestamptz;
-- market_items as production has it (20260711000000 + what pg_policies and
-- information_schema.role_table_grants showed on 2026-10-07), so
-- 20261007160000_market_listing_details_and_cart.sql is proven against the real starting point.
-- `price` and `image` are nullable here only so the search suite's four-column insert still
-- works; nothing under test depends on those two being required.
create table public.market_items (
  id uuid primary key default gen_random_uuid(),
  seller_id uuid not null references public.profiles(id) on delete cascade,
  name text not null, description text not null, category text not null, image text,
  price numeric(10, 2) default 1.00,
  rating numeric(3, 2) default 5.00,
  sales_count integer not null default 0,
  is_digital boolean not null default false,
  status text not null default 'active' check (status in ('active', 'inactive', 'sold_out')),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
alter table public.market_items enable row level security;
grant select, insert, update, delete on public.market_items to authenticated;
create policy "Anyone authenticated can view active listings" on public.market_items for select to authenticated
  using (status = 'active' or (select auth.uid()) = seller_id);
create policy "Users can create their own listings" on public.market_items for insert to authenticated
  with check ((select auth.uid()) = seller_id);
create policy "Sellers can update their own listings" on public.market_items for update to authenticated
  using ((select auth.uid()) = seller_id) with check ((select auth.uid()) = seller_id);
create policy "Sellers can delete their own listings" on public.market_items for delete to authenticated
  using ((select auth.uid()) = seller_id);
create policy compliance_gate_insert_market_items on public.market_items as restrictive for insert to authenticated
  with check (not (select public.has_pending_compliance()));

-- saved_items as production has it (20240408 … 20261004220000, read from pg_constraint and
-- pg_policies on 2026-10-07). The target columns are plain uuids here: their foreign keys point
-- at tables this shim does not carry (posts, shorts, talent_jobs, …) and nothing under test
-- depends on them. market_item_id, and its foreign key, are added by the migration under test.
create table public.saved_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  item_type text not null,
  post_id uuid, job_id uuid, accommodation_id uuid, message_id uuid, direct_message_id uuid,
  short_id uuid, journey_id uuid,
  created_at timestamptz not null default now(),
  constraint saved_items_item_type_check
    check (item_type in ('post', 'job', 'accommodation', 'message', 'direct_message', 'short', 'journey')),
  constraint single_item_check check (
    (post_id is not null)::int + (job_id is not null)::int + (accommodation_id is not null)::int
    + (message_id is not null)::int + (direct_message_id is not null)::int + (short_id is not null)::int
    + (journey_id is not null)::int = 1
    and case item_type
      when 'post' then post_id is not null
      when 'job' then job_id is not null
      when 'accommodation' then accommodation_id is not null
      when 'message' then message_id is not null
      when 'direct_message' then direct_message_id is not null
      when 'short' then short_id is not null
      when 'journey' then journey_id is not null
      else false
    end
  ),
  constraint unique_user_post unique (user_id, post_id),
  constraint unique_user_job unique (user_id, job_id),
  constraint unique_user_short unique (user_id, short_id)
);
create unique index idx_unique_user_journey on public.saved_items (user_id, journey_id) where journey_id is not null;
alter table public.saved_items enable row level security;
grant select, insert, update, delete on public.saved_items to authenticated;
create policy "Users can view own saved items" on public.saved_items for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "Users can insert own saved items" on public.saved_items for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "Users can delete own saved items" on public.saved_items for delete to authenticated
  using ((select auth.uid()) = user_id);
create policy compliance_gate_insert_saved_items on public.saved_items as restrictive for insert to authenticated
  with check (not (select public.has_pending_compliance()));
create table public.search_projection_log (
  id bigint generated always as identity primary key,
  entity_type text, entity_id uuid, title text, summary text, extra text, category text, removed boolean
);
create function public.search_doc_upsert(
  p_entity_type text, p_entity_id uuid, p_owner_id uuid, p_title text, p_summary text, p_extra text,
  p_category text, p_country text, p_city text, p_language text, p_visibility text, p_thumbnail text,
  p_link_path text, p_created_at timestamptz, p_updated_at timestamptz
) returns void language sql as $$
  insert into public.search_projection_log (entity_type, entity_id, title, summary, extra, category, removed)
  values (p_entity_type, p_entity_id, p_title, p_summary, p_extra, p_category, false);
$$;
create function public.search_doc_remove(p_entity_type text, p_entity_id uuid) returns void language sql as $$
  insert into public.search_projection_log (entity_type, entity_id, removed) values (p_entity_type, p_entity_id, true);
$$;
