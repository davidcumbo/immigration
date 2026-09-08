-- First real consumer of the `moderacao` Cloudflare Queue: it previously existed only as a
-- stub that console.log'd a post id and did nothing else (immigration-social, deployed
-- outside this repo). Scoped to comments and journey comments only -- those are the only
-- content types that actually flow through the Worker (handleCommentCreate in
-- worker/index.ts). Posts are written directly from the browser to Supabase with no Worker
-- touchpoint to enqueue from, and private messages (direct_messages, group messages) are
-- deliberately excluded from automated moderation -- see the mission notes on private-message
-- handling. Shorts/stories already have their own admin-driven moderation_status columns and
-- are not wired into this queue in this change.
--
-- This is an audit trail of AI verdicts for human review, not an enforcement mechanism: unlike
-- public.posts/public.shorts (which have their own admin-owned status columns), comments and
-- journey comments have no moderation state of their own today, and this migration does not
-- add one. A "flagged" or "review_required" verdict here does not hide or delete anything --
-- see the mission notes on never auto-enforcing an LLM's uncertain output.
--
-- Deny-all by design (same shape as public.chat_history / public.community_rate_limits): RLS
-- enabled, no policies, no grants to anon/authenticated. Only the immigration-social Worker's
-- Supabase service-role key can write here.
create table public.moderation_log (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null unique,
  target_id uuid not null,
  user_id uuid not null references public.profiles(id) on delete cascade,
  content_type text not null check (content_type in ('comment', 'journey_comment')),
  verdict text not null check (verdict in ('safe', 'flagged', 'review_required')),
  categories text[] not null default '{}',
  model text,
  created_at timestamptz not null default now()
);

create index moderation_log_target_id_idx on public.moderation_log (target_id);
create index moderation_log_verdict_created_at_idx on public.moderation_log (verdict, created_at desc) where verdict <> 'safe';

alter table public.moderation_log enable row level security;
revoke all on public.moderation_log from anon, authenticated;
