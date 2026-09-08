-- Persists /api/chat (GLM-4.7-Flash) conversations for the first time. The chatbot-historico
-- Cloudflare Queue already existed but its consumer (immigration-chatbot, deployed outside
-- this repo) was a stub that only console.log'd — no row was ever written. This table is the
-- write target now that the consumer does a real insert.
--
-- Deny-all by design (same shape as public.community_rate_limits): RLS is enabled with no
-- policies and no grants to anon/authenticated, so the only way in is the immigration-chatbot
-- Worker's Supabase service-role key, which bypasses RLS entirely. There is no product surface
-- reading this table yet, so there is nothing to grant SELECT for — add a scoped policy (e.g.
-- "own rows only") if/when a UI needs to read history back.
create table public.chat_history (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null unique,
  user_id uuid not null references public.profiles(id) on delete cascade,
  question text not null,
  answer text not null,
  created_at timestamptz not null default now()
);

create index chat_history_user_id_created_at_idx on public.chat_history (user_id, created_at desc);

alter table public.chat_history enable row level security;
revoke all on public.chat_history from anon, authenticated;
