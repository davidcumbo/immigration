-- Community groups, for the group moderation suite (migration 20261009240000).
--
-- Loaded after the Ads, platform and discovery shims: auth.uid(), profiles, user_roles,
-- is_admin(), has_pending_compliance() and worker_has_permission() come from them, and
-- group_members already exists (discovery_local_shim.sql, with a select policy narrowed for
-- its own suite — group_moderation.sql restores production's inside its transaction).
--
-- The columns are the ones the page and the policies touch; the foreign keys (the cascades a
-- topic delete relies on) and every policy are copied from the live catalog as it stood on
-- 2026-10-09. `if not exists` throughout, like the shims before it.

create or replace function public.current_user_id() returns uuid language sql stable as $$
  select auth.uid()
$$;

create table if not exists public.community_groups (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text,
  created_by uuid,
  members_count integer default 0,
  created_at timestamptz default now()
);
alter table public.community_groups enable row level security;
drop policy if exists groups_select_public on public.community_groups;
create policy groups_select_public on public.community_groups for select using (true);
drop policy if exists "Admins can manage community groups" on public.community_groups;
create policy "Admins can manage community groups" on public.community_groups for all
  using (exists (select 1 from public.profiles
                  where profiles.id = (select auth.uid()) and profiles.role = 'admin'));

-- group_members: production's join and leave, beside the discovery shim's select.
alter table public.group_members enable row level security;
drop policy if exists "Users can join groups" on public.group_members;
create policy "Users can join groups" on public.group_members for insert to authenticated
  with check ((select auth.uid()) = user_id);
drop policy if exists "Users can leave groups" on public.group_members;
create policy "Users can leave groups" on public.group_members for delete to authenticated
  using ((select auth.uid()) = user_id);
grant select, insert, update, delete on public.group_members to authenticated;

create table if not exists public.group_topics (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.community_groups(id) on delete cascade,
  name text not null,
  created_by uuid,
  created_at timestamptz default now(),
  expires_at timestamptz default now() + interval '1 year',
  deleted_at timestamptz,
  color text
);
alter table public.group_topics enable row level security;
drop policy if exists group_topics_authenticated_select on public.group_topics;
create policy group_topics_authenticated_select on public.group_topics for select to authenticated
  using (true);
drop policy if exists group_topics_insert_members on public.group_topics;
create policy group_topics_insert_members on public.group_topics for insert to authenticated
  with check (created_by = (select auth.uid())
              and exists (select 1 from public.group_members gm
                           where gm.group_id = group_topics.group_id and gm.user_id = (select auth.uid())));
drop policy if exists compliance_gate_insert_group_topics on public.group_topics;
create policy compliance_gate_insert_group_topics on public.group_topics as restrictive
  for insert to authenticated with check (not (select public.has_pending_compliance()));
drop policy if exists compliance_gate_update_group_topics on public.group_topics;
create policy compliance_gate_update_group_topics on public.group_topics as restrictive
  for update to authenticated using (not (select public.has_pending_compliance()));
grant select, insert, update, delete on public.group_topics to authenticated;

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  group_id uuid references public.community_groups(id) on delete cascade,
  topic_id uuid references public.group_topics(id) on delete cascade,
  sender_id uuid,
  user_id uuid,
  text text,
  type text default 'text',
  is_anonymous boolean default false,
  created_at timestamptz default now()
);
alter table public.messages enable row level security;
drop policy if exists messages_select_authenticated on public.messages;
create policy messages_select_authenticated on public.messages for select to authenticated
  using (user_id = public.current_user_id()
         or exists (select 1 from public.group_members gm
                     where gm.user_id = (select auth.uid()) and gm.group_id = messages.group_id)
         or public.worker_has_permission('reports'));
drop policy if exists messages_delete_authenticated on public.messages;
create policy messages_delete_authenticated on public.messages for delete to authenticated
  using (user_id = public.current_user_id());
drop policy if exists messages_update_authenticated on public.messages;
create policy messages_update_authenticated on public.messages for update to authenticated
  using (user_id = public.current_user_id()) with check (user_id = public.current_user_id());
grant select, insert, update, delete on public.messages to authenticated;
