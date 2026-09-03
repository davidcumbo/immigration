-- Completes the DB-side backstop recommended in the write-protection hardening project:
-- "Closing [the direct-REST bypass] for real requires a DB-side backstop (a BEFORE INSERT
-- trigger with its own per-user cooldown, since triggers fire regardless of caller) —
-- recommended ... for comments/turismo_journey_comments/direct_messages/admin_user_messages".
--
-- The previous migration covered `comments` and `messages` only. Two corrections here:
--
--  1. COVERAGE. The three remaining HIGH-risk tables get the same trigger:
--     turismo_journey_comments, direct_messages, admin_user_messages.
--
--  2. CALIBRATION. Each ceiling must sit ABOVE the Worker's own limit for that route, so the
--     Worker's (richer, burst+sustained) limiter is what a legitimate user meets first and this
--     trigger only ever catches a caller who bypassed the Worker by going straight to PostgREST.
--     A backstop tighter than the front door would turn this into the effective limit and reject
--     traffic the Worker had already allowed. Worker limits as of this migration:
--       comments / turismo_journey_comments : 8/min burst, 50/hour   -> backstop 30/min
--       direct_messages / admin_user_messages: 25/10s burst, 90/min  -> backstop 150/min
--     `messages` (group chat) is NOT behind the Worker — ChatGroupPage.tsx still writes it
--     directly — so its trigger is the only limit and is set to 90/min, inside the 60-120/min
--     band the messaging work used, rather than the 60/min first applied (which sat below the
--     comparable Worker route and was needlessly tight for an active group chat).
--
-- Function unchanged (see 20260903130000): counts only committed inserts, skips auth.uid()-null
-- server-side paths, one O(1) upsert per insert, ~1% probabilistic cleanup, returns a 429.

-- Group chat: relax 60 -> 90 per minute (only limiter on this path).
drop trigger if exists rate_limit_message_insert on public.messages;
create trigger rate_limit_message_insert
  before insert on public.messages
  for each row execute function public.enforce_write_rate_limit('message_insert', '90', '60');

-- Journey comments: same shape and same Worker route family as `comments`.
drop trigger if exists rate_limit_journey_comment_insert on public.turismo_journey_comments;
create trigger rate_limit_journey_comment_insert
  before insert on public.turismo_journey_comments
  for each row execute function public.enforce_write_rate_limit('journey_comment_insert', '30', '60');

-- Direct user-to-user messages: backstop above the Worker's 90/min sustained cap.
drop trigger if exists rate_limit_direct_message_insert on public.direct_messages;
create trigger rate_limit_direct_message_insert
  before insert on public.direct_messages
  for each row execute function public.enforce_write_rate_limit('direct_message_insert', '150', '60');

-- Support/admin messages. NOTE: admin_user_messages deliberately has NO compliance gate — it is
-- the safety valve that lets a locked or deactivated account still reach support. The ceiling is
-- therefore kept identical to direct_messages so this backstop never becomes the thing that
-- silences a user trying to appeal.
drop trigger if exists rate_limit_admin_message_insert on public.admin_user_messages;
create trigger rate_limit_admin_message_insert
  before insert on public.admin_user_messages
  for each row execute function public.enforce_write_rate_limit('admin_message_insert', '150', '60');
