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
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid,
  business_id uuid,
  type text,
  title text,
  content text,
  scheduled_for timestamptz,
  is_read boolean default false,
  created_at timestamptz default now()
);
create index idx_notifications_user_id on public.notifications (user_id);
alter table public.notifications enable row level security;
create policy notifications_select_own on public.notifications for select to authenticated
  using (user_id = (select auth.uid()) and (scheduled_for is null or scheduled_for <= now()));
create policy notifications_select_business_owner on public.notifications for select to authenticated
  using (business_id is not null
         and business_id in (select bp.id from public.business_profiles bp where bp.owner_id = (select auth.uid()))
         and (scheduled_for is null or scheduled_for <= now()));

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
