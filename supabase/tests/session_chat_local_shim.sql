-- Local stand-in for the production tables the session/chat read functions touch.
-- Used ONLY by supabase/tests/run_session_chat_db_tests.sh against a disposable *_test
-- database, on top of ads_local_shim.sql (roles, auth.uid(), profiles, user_roles, is_admin).
--
-- Every table, policy and grant below is copied from the live catalog as it stood on
-- 2026-10-05 (pg_policies, information_schema.role_table_grants, pg_get_viewdef) — the
-- point of the suite is to run the new functions against production's actual row-level
-- security, so this file describes what production HAS, not what it ought to have.

-- ── profiles: column-restricted for clients, full row through profiles_private ──────────
alter table public.profiles
  add column if not exists email text,
  add column if not exists avatar_url text,
  add column if not exists preferred_language text,
  add column if not exists theme text,
  add column if not exists deactivated_until timestamptz;
alter table public.profiles enable row level security;
create policy profiles_select_all on public.profiles for select to authenticated using (true);
-- The PII columns (email, moderation fields, birth_date) are not granted to clients.
revoke all on public.profiles from anon, authenticated;
grant select (id, full_name, role, avatar_url, preferred_language, theme) on public.profiles to authenticated;

create table public.workers (
  id uuid primary key references auth.users(id),
  permissions jsonb not null default '[]'::jsonb,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.workers enable row level security;
revoke all on public.workers from anon, authenticated;
grant select on public.workers to authenticated;

create function public.current_user_id() returns uuid language sql stable as $$ select auth.uid() $$;
create function public.is_active_worker() returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.workers w where w.id = auth.uid() and w.is_active);
$$;
create function public.worker_has_permission(p_permission text) returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.workers
    where id = auth.uid() and is_active
      and permissions @> to_jsonb(array[p_permission])
  );
$$;
-- Production: is_admin() or a financial rank. The rank system is not part of this suite.
create function public.fin_can_view() returns boolean language sql stable security definer set search_path = public as $$
  select public.is_admin();
$$;
create policy workers_select on public.workers for select to authenticated
  using ((select public.is_admin()) or id = (select auth.uid()));

create view public.profiles_private as
  select p.id, p.email, p.full_name, p.role, p.avatar_url, p.status, p.is_banned,
         p.preferred_language, p.theme, p.birth_date, p.deactivated_until
    from public.profiles p
   where p.id = (select auth.uid())
      or (select public.is_admin())
      or (select public.is_active_worker())
      or (select public.fin_can_view());
revoke all on public.profiles_private from anon, authenticated;
grant select on public.profiles_private to authenticated;

-- ── one-to-one messages ─────────────────────────────────────────────────────────────────
create table public.admin_user_messages (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid,
  receiver_id uuid,
  message text,
  image_url text,
  is_read boolean default false,
  created_at timestamptz default now(),
  reply_to_id uuid
);
create index admin_user_messages_sender_idx on public.admin_user_messages (sender_id);
create index admin_user_messages_receiver_idx on public.admin_user_messages (receiver_id);
alter table public.admin_user_messages enable row level security;
create policy admin_user_messages_select on public.admin_user_messages for select to authenticated
  using ((select public.is_admin()) or sender_id = (select auth.uid()) or receiver_id = (select auth.uid())
         or public.worker_has_permission('messages'));

create table public.direct_messages (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid,
  receiver_id uuid,
  content text,
  accommodation_id uuid,
  is_read boolean default false,
  created_at timestamptz default now(),
  business_id uuid,
  story_id uuid,
  story_preview_url text
);
create index direct_messages_sender_idx on public.direct_messages (sender_id);
create index direct_messages_receiver_idx on public.direct_messages (receiver_id);
create index idx_direct_messages_unread on public.direct_messages (receiver_id) where is_read = false;
alter table public.direct_messages enable row level security;
create policy "Usuários vêem suas próprias mensagens diretas" on public.direct_messages for select
  using ((select auth.uid()) = sender_id or (select auth.uid()) = receiver_id);

-- ── notifications: a scheduled row is invisible to its owner until it is due ────────────
-- Production's columns (the NOT NULLs without a default are relaxed so fixtures stay short) and
-- production's six policies as they were on 2026-10-10, before 20261015140000 — including the three
-- business-owner policies that migration removes. Grants: the default ALL to authenticated.
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid,
  business_id uuid,
  booking_id uuid,
  type text,
  title text,
  content text,
  status text default 'pending',
  scheduled_for timestamptz,
  is_read boolean not null default false,
  dedupe_key text unique,
  created_at timestamptz default now(),
  email_status text default 'skip',
  email_sent_at timestamptz,
  email_params jsonb,
  link_path text
);
create index idx_notifications_user_id on public.notifications (user_id);
alter table public.notifications enable row level security;
create policy notifications_select_own on public.notifications for select to authenticated
  using (user_id = (select auth.uid()) and (scheduled_for is null or scheduled_for <= now()));
create policy notifications_select_business_owner on public.notifications for select to authenticated
  using (business_id is not null
         and business_id in (select bp.id from public.business_profiles bp where bp.owner_id = (select auth.uid()))
         and (scheduled_for is null or scheduled_for <= now()));
create policy notifications_insert_own_or_business on public.notifications for insert to authenticated
  with check (user_id = (select auth.uid())
              or (business_id is not null
                  and business_id in (select bp.id from public.business_profiles bp where bp.owner_id = (select auth.uid()))));
create policy notifications_update_own on public.notifications for update to authenticated
  using (user_id = (select auth.uid()) and (scheduled_for is null or scheduled_for <= now()))
  with check (user_id = (select auth.uid()) and (scheduled_for is null or scheduled_for <= now()));
create policy notifications_update_business_owner on public.notifications for update to authenticated
  using (business_id is not null
         and business_id in (select bp.id from public.business_profiles bp where bp.owner_id = (select auth.uid())))
  with check (business_id is not null
              and business_id in (select bp.id from public.business_profiles bp where bp.owner_id = (select auth.uid())));
create policy notifications_delete_business_owner on public.notifications for delete to authenticated
  using (business_id is not null
         and business_id in (select bp.id from public.business_profiles bp where bp.owner_id = (select auth.uid())));

-- ── compliance demands: read-only for clients ──────────────────────────────────────────
create table public.compliance_demands (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  demand_type text not null,
  status text not null default 'pending',
  reason text,
  requested_at timestamptz not null default now()
);
create unique index compliance_demands_one_pending on public.compliance_demands (user_id, demand_type) where status = 'pending';
alter table public.compliance_demands enable row level security;
revoke all on public.compliance_demands from anon, authenticated;
grant select on public.compliance_demands to authenticated;
create policy "Users read own compliance demands" on public.compliance_demands for select to authenticated
  using ((select auth.uid()) = user_id or (select public.is_admin()));

-- ── group chat ─────────────────────────────────────────────────────────────────────────
create table public.group_members (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null,
  user_id uuid not null,
  role text default 'member',
  notifications boolean not null default true,
  unique (group_id, user_id)
);
create index idx_group_members_user_group on public.group_members (user_id, group_id);
alter table public.group_members enable row level security;
create policy group_members_select on public.group_members for select to authenticated using (true);

create table public.group_topics (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null,
  name text
);
create table public.journey_documents (id uuid primary key default gen_random_uuid(), user_id uuid);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  group_id uuid,
  sender_id uuid,
  user_id uuid,
  text text,
  type text default 'text',
  topic_id uuid,
  is_anonymous boolean default false,
  created_at timestamptz default now()
);
create index idx_messages_group_topic on public.messages (group_id, topic_id);
alter table public.messages enable row level security;
create policy messages_select_authenticated on public.messages for select to authenticated
  using (user_id = public.current_user_id()
         or exists (select 1 from public.group_members gm
                     where gm.user_id = (select auth.uid()) and gm.group_id = messages.group_id)
         or public.worker_has_permission('reports'));

-- ── the Realtime publication, with the six tables production publishes ─────────────────
create publication supabase_realtime for table
  public.admin_user_messages, public.direct_messages, public.group_topics,
  public.journey_documents, public.messages, public.notifications;

-- Production: anon holds no grant on any public table (migration
-- 20260827104755_revoke_all_anon_access_require_authentication).
revoke all on all tables in schema public from anon;

-- ── the Home Feed's interaction tables and the recommendation engine's seams ───────────
-- feed_viewer_overlay() reads the three interaction tables under the caller's RLS and
-- delegates blocking and ranking to the engine's own functions. The engine itself is far
-- too large to stand in here; what matters to this suite is the composition, so the four
-- functions it calls are stubs with production's signatures and a deterministic answer.
create table public.posts (
  id uuid primary key default gen_random_uuid(),
  author_id uuid,
  created_at timestamptz not null default now()
);
create table public.stamps (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null,
  author_id uuid not null,
  unique (post_id, author_id)
);
create index idx_stamps_author_post on public.stamps (author_id, post_id);
alter table public.stamps enable row level security;
create policy "Qualquer pessoa pode ver carimbos" on public.stamps for select using (true);

create table public.reposts (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null,
  author_id uuid not null,
  unique (post_id, author_id)
);
create index idx_reposts_author_post on public.reposts (author_id, post_id);
alter table public.reposts enable row level security;
create policy "Anyone can see reposts" on public.reposts for select using (true);

create table public.saved_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  post_id uuid,
  item_type text
);
create index idx_saved_items_user_id on public.saved_items (user_id);
alter table public.saved_items enable row level security;
create policy "Users can view own saved items" on public.saved_items for select to authenticated
  using ((select auth.uid()) = user_id);

create table public.user_blocks (blocker_id uuid not null, blocked_id uuid not null);
create function public.users_are_blocked(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.user_blocks
     where (blocker_id = a and blocked_id = b) or (blocker_id = b and blocked_id = a)
  );
$$;
-- Production's own body (2026-10-05).
create function public.rec_blocked_among(p_ids uuid[]) returns uuid[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(distinct a), '{}'::uuid[])
    from unnest(p_ids[1:500]) a
   where a is not null
     and public.users_are_blocked((select auth.uid()), a);
$$;
-- Stub: ranks whatever posts exist — OLDEST first for the home feed, NEWEST first for the
-- stories surface — the opposite of each list's natural order, so a test can tell a ranked
-- answer from an unranked one, and the two rankings from each other. Records nothing.
create function public.rec_recommend(p_surface text, p_limit integer, p_offset integer) returns jsonb
language sql volatile security definer set search_path = public as $$
  select jsonb_build_object(
    'surface', p_surface,
    'personalized', true,
    'items', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'reason', 'test')
                       order by case when p_surface = 'stories' then -extract(epoch from p.created_at) else extract(epoch from p.created_at) end)
        from (select id, created_at from public.posts order by created_at asc limit p_limit) p
    ), '[]'::jsonb)
  );
$$;
create function public.rec_get_config() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('enabled', true, 'homeFeedSessions', false);
$$;

-- ── reviews: the ratings /specialists shows ─────────────────────────────────────────────
-- specialist_review_summaries() aggregates them under the caller's RLS. Production's policy
-- lets every account read every review (reviews_public_select, `true`).
create table public.reviews (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  user_id uuid,
  rating smallint not null,
  comment text,
  created_at timestamptz not null default now()
);
create index idx_reviews_business_id on public.reviews (business_id);
alter table public.reviews enable row level security;
create policy reviews_public_select on public.reviews for select using (true);
revoke all on all tables in schema public from anon;
