-- ============================================================================
-- Performance: indexes on the foreign keys the hottest queries actually join on.
--
-- PostgreSQL does NOT create an index for a foreign-key column automatically —
-- only for the PRIMARY KEY / UNIQUE side. Every column below is an FK that the
-- app filters or joins on many times per page view, and none of them had one.
-- (Telling detail found during the audit: `idx_reports_post_id` existed, but
-- `comments(post_id)` — read on every single feed page — did not.)
--
-- Plain CREATE INDEX (not CONCURRENTLY): the tool this migration is applied
-- through (Supabase MCP apply_migration) runs its query inside an explicit
-- transaction, and CREATE INDEX CONCURRENTLY cannot execute inside one
-- (verified: it fails immediately with "cannot run inside a transaction
-- block"). CONCURRENTLY's whole purpose is avoiding a write lock during a
-- build long enough to matter on a large table — every table here is tiny
-- right now (profiles sits at 16 rows total as of 2026-08-08), so the plain
-- SHARE-lock build is a brief, safe operation today. If this project's data
-- volume grows enough that a blocking index build becomes a real concern
-- before this file would need re-running anyway, build the specific new index
-- CONCURRENTLY by hand outside this migration mechanism (a bare `execute_sql`
-- call, autocommitted, one statement, no surrounding transaction) rather than
-- reintroducing CONCURRENTLY here.
--
-- IF NOT EXISTS keeps the file idempotent.
-- ============================================================================

-- The feed's two most expensive lookups. Before this, counting or fetching the
-- stamps and comments belonging to a post meant a sequential scan of the whole
-- table, once per feed page.
CREATE INDEX IF NOT EXISTS idx_comments_post_id
  ON public.comments (post_id);

CREATE INDEX IF NOT EXISTS idx_stamps_post_id
  ON public.stamps (post_id);

-- "Did I like this post?" — the batched lookup that replaces the feed's old
-- unbounded `stamps:stamps(author_id)` embed. Composite so it is an index-only
-- scan for the (author, set-of-posts) shape the feed issues.
CREATE INDEX IF NOT EXISTS idx_stamps_author_post
  ON public.stamps (author_id, post_id);

-- Comment threads (parent_id) are walked when rendering nested replies.
CREATE INDEX IF NOT EXISTS idx_comments_parent_id
  ON public.comments (parent_id) WHERE parent_id IS NOT NULL;

-- ProfilePage / Dashboard ("posts by this user") and BusinessPage ("posts by
-- this business"). Both were seq scans of `posts`.
CREATE INDEX IF NOT EXISTS idx_posts_author_created
  ON public.posts (author_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_posts_business_created
  ON public.posts (business_id, created_at DESC) WHERE business_id IS NOT NULL;

-- MessagesPage loads a conversation with
--   .or('and(sender_id.eq.X,receiver_id.eq.Y),and(sender_id.eq.Y,receiver_id.eq.X)')
-- which, with only idx_direct_messages_business_id present, scanned the entire
-- DM table on every conversation open. Two directional indexes cover both arms.
CREATE INDEX IF NOT EXISTS idx_direct_messages_sender_receiver
  ON public.direct_messages (sender_id, receiver_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_direct_messages_receiver_sender
  ON public.direct_messages (receiver_id, sender_id, created_at DESC);

-- Unread badge: partial index keeps it tiny regardless of table size.
CREATE INDEX IF NOT EXISTS idx_direct_messages_unread
  ON public.direct_messages (receiver_id) WHERE is_read = false;

-- Required by the membership-scoped `messages` policies (see
-- 20260808103000_rls_hardening.sql) — without it, every message read/insert
-- would run a seq scan of group_members to evaluate RLS.
CREATE INDEX IF NOT EXISTS idx_group_members_group_user
  ON public.group_members (group_id, user_id);

-- Group chat: messages are always read per-group, newest first.
CREATE INDEX IF NOT EXISTS idx_messages_group_created
  ON public.messages (group_id, created_at DESC);

-- Feed sources other than `posts`, all of which order by created_at DESC.
CREATE INDEX IF NOT EXISTS idx_turismo_journeys_created
  ON public.turismo_journeys (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_events_created
  ON public.events (created_at DESC);
