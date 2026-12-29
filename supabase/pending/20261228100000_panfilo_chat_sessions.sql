-- Fase 1 (Panfilo agent) — chat sessions as an entity.
-- PENDING: do NOT apply before January 2027. Apply with the Fase 1 runtime
-- code (apps/ai). The runtime keeps conversation history in LangGraph
-- checkpoints today; this table is the durable session entity the product
-- needs next (list / rename / archive / resume a conversation, per surface).
--
-- One row per conversation. `surface` separates the Social side from the
-- HIMMIH BUSINESS side (business.immitrip.com): a business session belongs
-- to an organisation desk case, never to a personal journey. `summary` holds
-- the rolling summary the agent keeps when the context window fills.
-- `message_count` / `last_message_at` are maintained by the application.
-- No trigger is created here on purpose: the repo has no shared
-- updated_at trigger to reuse, and this table must not invent one.

create table if not exists public.panfilo_chat_sessions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.panfilo_tenants (id) on delete cascade,
  case_id uuid references public.panfilo_cases (id) on delete set null,
  user_id uuid not null references auth.users (id) on delete cascade,
  surface text not null default 'social'
    check (surface in ('social', 'business')),
  org_id uuid,
  title text,
  status text not null default 'open'
    check (status in ('open', 'archived', 'closed')),
  summary text,
  message_count int not null default 0,
  last_message_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists panfilo_chat_sessions_tenant_idx
  on public.panfilo_chat_sessions (tenant_id, last_message_at desc);
create index if not exists panfilo_chat_sessions_user_idx
  on public.panfilo_chat_sessions (user_id, last_message_at desc);
create index if not exists panfilo_chat_sessions_case_idx
  on public.panfilo_chat_sessions (case_id);

alter table public.panfilo_chat_sessions enable row level security;

-- Tenant members read the sessions of their tenant; writes are own-rows only.
drop policy if exists panfilo_chat_sessions_select on public.panfilo_chat_sessions;
create policy panfilo_chat_sessions_select on public.panfilo_chat_sessions
  for select using (public.panfilo_is_tenant_member(tenant_id));

drop policy if exists panfilo_chat_sessions_insert on public.panfilo_chat_sessions;
create policy panfilo_chat_sessions_insert on public.panfilo_chat_sessions
  for insert with check (
    public.panfilo_is_tenant_member(tenant_id) and user_id = auth.uid()
  );

drop policy if exists panfilo_chat_sessions_update on public.panfilo_chat_sessions;
create policy panfilo_chat_sessions_update on public.panfilo_chat_sessions
  for update using (
    public.panfilo_is_tenant_member(tenant_id) and user_id = auth.uid()
  );

drop policy if exists panfilo_chat_sessions_delete on public.panfilo_chat_sessions;
create policy panfilo_chat_sessions_delete on public.panfilo_chat_sessions
  for delete using (
    public.panfilo_is_tenant_member(tenant_id) and user_id = auth.uid()
  );

revoke all on public.panfilo_chat_sessions from public, anon;
grant select, insert, update, delete on public.panfilo_chat_sessions to authenticated;

comment on table public.panfilo_chat_sessions is
  'Fase 1: chat sessions as an entity (Social + Business surfaces), with title, status and rolling summary.';
