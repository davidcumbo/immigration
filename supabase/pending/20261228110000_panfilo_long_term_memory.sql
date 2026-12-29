-- Fase 1 (Panfilo agent) — long-term user memory + periodic summaries.
-- PENDING: do NOT apply before January 2027. Apply with the Fase 1 runtime
-- code (apps/ai). The runtime keeps the rolling summary in the LangGraph
-- checkpoint today; these tables are the durable memory the agent reads
-- across sessions (facts, preferences, and per-session summaries, with
-- vector search over the memories themselves).
--
-- panfilo_user_memories: one durable fact/preference/summary per row.
-- `embedding` lets the agent retrieve memories semantically (same 1536-dim
-- model as the regulatory corpus). `importance` 1-5 ranks what survives
-- pruning; `source_session_id` traces a memory back to its conversation.
-- panfilo_session_summaries: the periodic summary of one session (the agent
-- writes one when the context window fills), kept apart from the live
-- session row so history stays append-only.

create extension if not exists "vector";

create table if not exists public.panfilo_user_memories (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.panfilo_tenants (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null default 'fact'
    check (kind in ('fact', 'preference', 'summary')),
  content text not null,
  embedding vector(1536),
  importance int not null default 3 check (importance between 1 and 5),
  source_session_id uuid references public.panfilo_chat_sessions (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists panfilo_user_memories_embedding_hnsw_idx
  on public.panfilo_user_memories
  using hnsw (embedding vector_cosine_ops)
  with (m = 16, ef_construction = 64);
create index if not exists panfilo_user_memories_user_idx
  on public.panfilo_user_memories (user_id, created_at desc);

create table if not exists public.panfilo_session_summaries (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.panfilo_chat_sessions (id) on delete cascade,
  summary text not null,
  message_count int not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists panfilo_session_summaries_session_idx
  on public.panfilo_session_summaries (session_id, created_at desc);

alter table public.panfilo_user_memories enable row level security;
alter table public.panfilo_session_summaries enable row level security;

-- Memories are strictly own-rows: a member never reads another member's
-- long-term memory, even inside a shared tenant.
drop policy if exists panfilo_user_memories_own on public.panfilo_user_memories;
create policy panfilo_user_memories_own on public.panfilo_user_memories
  for all using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists panfilo_session_summaries_own on public.panfilo_session_summaries;
create policy panfilo_session_summaries_own on public.panfilo_session_summaries
  for all using (
    exists (
      select 1 from public.panfilo_chat_sessions s
      where s.id = session_id and s.user_id = auth.uid()
    )
  );

revoke all on public.panfilo_user_memories from public, anon;
revoke all on public.panfilo_session_summaries from public, anon;
grant select, insert, update, delete on public.panfilo_user_memories to authenticated;
grant select, insert, update, delete on public.panfilo_session_summaries to authenticated;

-- Semantic memory search for one user only. The caller passes its own id;
-- the function never returns another user's rows.
create or replace function public.panfilo_match_user_memories(
  query_embedding vector(1536),
  p_user_id uuid,
  match_count int default 5
)
returns table (
  memory_id uuid,
  content text,
  kind text,
  similarity float
)
language sql
stable
as $$
  select
    m.id,
    m.content,
    m.kind,
    1 - (m.embedding <=> query_embedding) as similarity
  from panfilo_user_memories m
  where m.user_id = p_user_id
    and m.embedding is not null
  order by m.embedding <=> query_embedding
  limit greatest(match_count, 1);
$$;

revoke all on function public.panfilo_match_user_memories(vector, uuid, int)
  from public, anon;
grant execute on function public.panfilo_match_user_memories(vector, uuid, int)
  to authenticated, service_role;

comment on table public.panfilo_user_memories is
  'Fase 1: long-term user memory (facts, preferences, summaries) with vector search.';
comment on table public.panfilo_session_summaries is
  'Fase 1: periodic per-session summaries feeding long-term memory.';
