-- The slice of the platform the integrity and privacy migrations of the architecture plan's
-- phase 0 read, on top of ads_local_shim.sql.
-- Used ONLY by supabase/tests/run_platform_db_tests.sh against a disposable *_test database.
--
-- `bookings`, `dating_profiles` and `dating_likes`, their policies and their grants are
-- written here AS THEY WERE IN PRODUCTION before 20261005310000_bookings_integrity.sql and
-- 20261005311000_dating_privacy_a_server_side_discovery.sql (read from pg_policies,
-- pg_constraint and information_schema on 2026-10-05), so the suites prove the migrations
-- against the real starting point rather than against tables that were already safe.
-- `services`, `notifications`, `financial_currencies` and the functions declared below are
-- written as production had them before 20261017130000_services_scheduling_v2.sql (pg_catalog,
-- 2026-10-16), for the same reason.

-- btree_gist, which the scheduling overlap constraints need, lives in this schema in production.
create schema if not exists extensions;

-- Production functions that 20261017130000 rewrites in place, drops, or re-attaches to a
-- trigger, declared with their production signature and privileges (pg_proc.proacl,
-- 2026-10-16). The runner replaces each body with the production one, verbatim from its
-- migration (extract() in run_platform_db_tests.sh), before any migration runs. CREATE OR
-- REPLACE keeps the privileges declared here, as it keeps production's: that is what the
-- scheduling suite asserts after the rewrite. Privileges: "service" functions keep only
-- postgres and service_role; "client" ones add authenticated.
create function public.render_notification_email(p_kind text, p_lang text, p_params jsonb)
returns table (subject text, body text, cta_text text) language plpgsql as $$ begin end $$;
create function public.dispatch_notification_email(p_notification_id uuid) returns void language plpgsql as $$ begin end $$;
create function public.create_booking_reminders() returns void language plpgsql as $$ begin end $$;
create function public.enforce_service_moderation() returns trigger language plpgsql as $$ begin end $$;
create function public.notify_owner_pending_booking() returns trigger language plpgsql as $$ begin end $$;
create function public.search_sync_row() returns trigger language plpgsql as $$ begin end $$;
create function public.search_project_entity(p_entity_type text, p_entity_id uuid) returns void language plpgsql as $$ begin end $$;
revoke all on function public.render_notification_email(text, text, jsonb), public.dispatch_notification_email(uuid),
  public.create_booking_reminders(), public.enforce_service_moderation(), public.notify_owner_pending_booking(),
  public.search_sync_row(), public.search_project_entity(text, uuid)
  from public, anon, authenticated;

create function public.moderate_service(p_service_id uuid, p_status text, p_note text default null)
returns jsonb language plpgsql as $$ begin end $$;
create function public.fin_pending_approval_modules() returns table (module text, pending_count bigint)
language plpgsql as $$ begin end $$;
create function public.hub_overview() returns jsonb language plpgsql as $$ begin end $$;
create function public.hub_clients(p_stage text default null, p_search text default null, p_limit integer default 50, p_offset integer default 0)
returns table (client_id uuid, full_name text, avatar_url text, stage text, bookings_total bigint, bookings_pending bigint,
               next_appointment_at timestamptz, last_interaction_at timestamptz, note_count bigint)
language plpgsql as $$ begin end $$;
create function public.hub_client_detail(p_client_id uuid) returns jsonb language plpgsql as $$ begin end $$;
create function public.hub_finance_summary() returns jsonb language plpgsql as $$ begin end $$;
create function public.hub_analytics() returns jsonb language plpgsql as $$ begin end $$;
create function public.search_hydrate_v1(p_candidates jsonb) returns jsonb language plpgsql as $$ begin end $$;
create function public.get_cached_business_suggestions(p_business_id uuid) returns jsonb language plpgsql as $$ begin end $$;
revoke all on function public.moderate_service(uuid, text, text), public.fin_pending_approval_modules(),
  public.hub_overview(), public.hub_clients(text, text, integer, integer), public.hub_client_detail(uuid),
  public.hub_finance_summary(), public.hub_analytics(), public.search_hydrate_v1(jsonb),
  public.get_cached_business_suggestions(uuid)
  from public, anon;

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

-- community_rate_limit() (extracted verbatim by the runner: the scheduling RPCs apply it) writes an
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

-- services as production has it: created outside the migrations, with the owner write policies
-- and the restrictive compliance gates 20261017130000 drops, and the moderation and search
-- triggers it re-attaches.
create table public.services (
  id uuid primary key default gen_random_uuid(),
  business_id uuid references public.business_profiles(id) on delete cascade,
  title text,
  description text,
  price numeric,
  amount numeric,
  currency varchar(20),
  created_at timestamptz default now(),
  duration text,
  name text,
  available_days text[],
  available_hours text[],
  status text not null default 'pending',
  admin_message text,
  moderated_at timestamptz,
  moderated_by uuid,
  constraint services_status_check check (status in ('pending', 'active', 'rejected')),
  constraint services_admin_message_len check (admin_message is null or char_length(admin_message) <= 2000)
);
alter table public.services enable row level security;
revoke all on public.services from anon, authenticated;
grant select, insert, update, delete on public.services to authenticated;
create policy services_select_public on public.services for select using (
  status = 'active'
  or exists (select 1 from public.business_profiles bp
              where bp.id = services.business_id and bp.owner_id = (select auth.uid()))
  or (select public.is_admin()));
create policy services_select_staff on public.services for select to authenticated
  using ((select public.worker_has_permission('approvals')) or (select public.worker_has_permission('geral')));
create policy services_insert_owner on public.services for insert with check (
  exists (select 1 from public.business_profiles bp
           where bp.id = services.business_id and bp.owner_id = (select auth.uid())));
create policy services_update_owner on public.services for update
  using (exists (select 1 from public.business_profiles bp
                  where bp.id = services.business_id and bp.owner_id = (select auth.uid())))
  with check (exists (select 1 from public.business_profiles bp
                       where bp.id = services.business_id and bp.owner_id = (select auth.uid())));
create policy services_delete_owner on public.services for delete using (
  exists (select 1 from public.business_profiles bp
           where bp.id = services.business_id and bp.owner_id = (select auth.uid())));
create policy compliance_gate_insert_services on public.services as restrictive for insert to authenticated
  with check (not (select public.has_pending_compliance()));
create policy compliance_gate_update_services on public.services as restrictive for update to authenticated
  using (not (select public.has_pending_compliance()));
create trigger enforce_service_moderation_trg before insert or update on public.services
  for each row execute function public.enforce_service_moderation();
create trigger search_sync_services
  after insert or delete or update of title, name, description, duration, business_id, status, moderated_at
  on public.services for each row execute function public.search_sync_row();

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
create trigger trg_notify_owner_pending_booking after insert on public.bookings
  for each row execute function public.notify_owner_pending_booking();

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
  looking_for text not null default 'both' check (looking_for in ('dating', 'friendship', 'both', 'solo_travel')),
  interests text[] not null default '{}',
  countries_to_visit text[] not null default '{}',
  interested_in text check (interested_in is null or interested_in in ('masculino', 'feminino')),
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
  add column if not exists email text, add column if not exists language text default 'en',
  add column if not exists preferred_language character varying default 'en';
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

-- notifications as production has it after 20261015140000: members read their own rows and flip
-- is_read; every write is a SECURITY DEFINER function's.
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  business_id uuid,
  booking_id uuid references public.bookings(id) on delete cascade,
  type text not null default 'appointment_reminder',
  title text,
  content text,
  status text not null default 'pending',
  scheduled_for timestamptz,
  is_read boolean not null default false,
  dedupe_key text not null,
  created_at timestamptz not null default now(),
  email_status text not null default 'skip',
  email_sent_at timestamptz,
  email_params jsonb,
  link_path text,
  constraint notifications_dedupe_key_unique unique (dedupe_key),
  constraint notifications_email_status_check check (email_status in ('pending', 'sending', 'sent', 'failed', 'skip'))
);
create index idx_notifications_booking_id on public.notifications (booking_id);
alter table public.notifications enable row level security;
revoke all on public.notifications from anon, authenticated;
grant select, delete on public.notifications to authenticated;
grant update (is_read) on public.notifications to authenticated;
create policy notifications_select_own on public.notifications for select to authenticated
  using (user_id = (select auth.uid()) and (scheduled_for is null or scheduled_for <= now()));
create policy notifications_update_own on public.notifications for update to authenticated
  using (user_id = (select auth.uid()) and (scheduled_for is null or scheduled_for <= now()))
  with check (user_id = (select auth.uid()) and (scheduled_for is null or scheduled_for <= now()) and is_read);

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

-- moderate_business() bills through this one from the financial system; the verification suite
-- only needs it to answer. Its gate, fin_can_moderate(), is the real one: the runner extracts it
-- (and fin_my_rank, fin_role_rank) from their migrations.
create function public.fin_record(
  p_kind text, p_category_code text, p_idempotency_key text, p_entity_type text, p_entity_id uuid,
  p_subject_user_id uuid, p_business_id uuid, p_employee_id uuid, p_approval_action text, p_description text
) returns void language plpgsql as $$ begin end $$;

-- ---------------------------------------------------------------------------
-- Search directory text (20261006130000) — what search_project_entity reads for the business,
-- service and market_item branches. The projection's writers are stood in for by a recorder:
-- the suite asserts on the text a document WOULD be indexed with, not on the index itself.
-- ---------------------------------------------------------------------------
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

-- ---------------------------------------------------------------------------
-- Services and scheduling v2 (20261017130000) — what it reads besides the tables above, as
-- production has it (information_schema and pg_policies on 2026-10-16).
-- ---------------------------------------------------------------------------
create table public.financial_currencies (
  code text primary key constraint financial_currencies_code_check check (code ~ '^[A-Z]{3}$'),
  name text not null,
  symbol text,
  minor_units smallint not null default 2 constraint financial_currencies_minor_units_check check (minor_units between 0 and 4),
  is_active boolean not null default true,
  sort_order integer not null default 100
);
alter table public.financial_currencies enable row level security;
revoke all on public.financial_currencies from anon, authenticated;
grant select on public.financial_currencies to authenticated;
create policy financial_currencies_select on public.financial_currencies for select to anon, authenticated using (true);
insert into public.financial_currencies (code, name, symbol, minor_units, sort_order) values
  ('USD', 'US Dollar', '$', 2, 1), ('EUR', 'Euro', '€', 2, 2), ('AOA', 'Kwanza angolano', 'Kz', 2, 3),
  ('CVE', 'Escudo cabo-verdiano', '$', 2, 4), ('XOF', 'Franco CFA (BCEAO)', 'F', 0, 5),
  ('XAF', 'Franco CFA (BEAC)', 'F', 0, 6), ('MZN', 'Metical moçambicano', 'MT', 2, 7),
  ('GBP', 'Libra esterlina', '£', 2, 8), ('BRL', 'Real brasileiro', 'R$', 2, 9);

-- The Professional Hub's CRM tables and the counted tables of the Hub and approval summaries,
-- with the columns those functions read.
create table public.professional_client_relationships (
  business_id uuid not null references public.business_profiles(id) on delete cascade,
  client_id uuid not null references public.profiles(id) on delete cascade,
  stage text not null default 'new_lead',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (business_id, client_id)
);
create table public.professional_client_notes (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.business_profiles(id) on delete cascade,
  client_id uuid not null references public.profiles(id) on delete cascade,
  author_id uuid not null references public.profiles(id) on delete cascade,
  body text not null,
  created_at timestamptz not null default now()
);
create table public.reviews (
  id uuid primary key default gen_random_uuid(),
  business_id uuid references public.business_profiles(id) on delete cascade,
  user_id uuid,
  rating smallint,
  created_at timestamptz default now()
);
create table public.accommodations (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid,
  status text default 'pending'
);
create table public.interactive_menus (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  status text not null default 'pending'
);
alter table public.professional_client_relationships enable row level security;
alter table public.professional_client_notes enable row level security;
alter table public.reviews enable row level security;
alter table public.accommodations enable row level security;
alter table public.interactive_menus enable row level security;

-- The e-mail path: dispatch_notification_email reads the Resend key from Vault and posts through
-- pg_net. Here the key is a fixed test value and every post is captured in net.http_requests, so
-- a suite reads the html an e-mail would carry.
create schema net;
create table net.http_requests (
  id bigint generated always as identity primary key,
  url text, body jsonb, params jsonb, headers jsonb, timeout_milliseconds integer
);
create function net.http_post(url text, body jsonb default '{}', params jsonb default '{}',
                              headers jsonb default '{"Content-Type": "application/json"}', timeout_milliseconds integer default 5000)
returns bigint language sql as $$
  insert into net.http_requests (url, body, params, headers, timeout_milliseconds)
  values (url, body, params, headers, timeout_milliseconds) returning id;
$$;
create schema vault;
create table vault.decrypted_secrets (name text primary key, decrypted_secret text);
insert into vault.decrypted_secrets (name, decrypted_secret) values ('resend_api_key', 'test-resend-key');

-- The search projection the scheduling release keeps from production (search_project_entity, re-pulled
-- 2026-10-17): its market branch reads the listing's organization and details, its article branch reads
-- post_moderation (created by 20261015190000, which the runner applies before the release, as production
-- did). Production has subcategory NOT NULL; the shim keeps it nullable, the fixtures predate it.
create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null
);
alter table public.market_items
  add column organization_id uuid references public.organizations(id) on delete cascade,
  add column brand text,
  add column subcategory text;

-- business_profiles' write policies as production has them before 20261017130000 (pg_policy read
-- 2026-10-17), which narrows both to the owner. Inert here — the shim's table has no RLS;
-- scheduling_v2.sql turns RLS on inside its own transaction to prove the narrowing.
create policy business_profiles_insert on public.business_profiles for insert
  with check ((owner_id = (select auth.uid())) or (id = (select auth.uid())));
create policy business_profiles_update on public.business_profiles for update
  using ((owner_id = (select auth.uid())) or (id = (select auth.uid())) or (select public.is_admin()))
  with check ((owner_id = (select auth.uid())) or (id = (select auth.uid())) or (select public.is_admin()));
