-- Defense-in-depth rate limiting for the two highest-abuse direct-to-PostgREST writes
-- (comments, messages), found during authorized load testing.
--
-- RLS decides WHO may insert a row; nothing decided HOW OFTEN, so a scripted client could
-- hammer either table at line speed straight from the browser (spam/harassment-at-volume for
-- comments, unsolicited-messaging-at-volume for direct messages). This adds a BEFORE INSERT
-- throttle at the table itself, so it holds regardless of which client path the write takes.
--
-- This is the DB-side check the phase-5 backlog had deferred over hot-path load. Two things make
-- it safe now:
--   1. A BEFORE INSERT trigger runs INSIDE the insert's own transaction — it opens NO new
--      database connection, so it cannot reproduce the connection-exhaustion failure mode of the
--      free-tier pg_cron incident (which was about jobs each opening a client connection).
--   2. Steady-state cost is a single O(1) upsert on the existing community_rate_limits primary
--      key. The only unbounded work — reclaiming stale counter rows — is made probabilistic
--      (~1% of inserts), and NO pg_cron job is added (deliberately, given this project's history).
--
-- The counter reuses the existing community_rate_limits table (actor_id, action, window_start,
-- hits) and the same fixed-window pattern as community_rate_limit(), but is self-contained: it
-- does NOT write the community audit log, so comments/messages are not coupled to that subsystem.

create or replace function public.enforce_write_rate_limit()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_action text    := tg_argv[0];
  v_max    integer := tg_argv[1]::integer;
  v_window integer := tg_argv[2]::integer;
  v_start  timestamptz;
  v_hits   integer;
begin
  -- Only throttle real end-user writes. Trusted server-side paths (migrations, admin SQL, any
  -- future service-role job) run with no JWT, so auth.uid() is null there and must never be
  -- blocked. Every user INSERT on these tables already requires author/sender = auth.uid() via
  -- RLS, so a null uid here is never the abuse vector.
  if auth.uid() is null then
    return new;
  end if;

  v_start := to_timestamp(floor(extract(epoch from now()) / v_window) * v_window);

  insert into public.community_rate_limits (actor_id, action, window_start, hits)
  values (auth.uid(), v_action, v_start, 1)
  on conflict (actor_id, action, window_start)
  do update set hits = public.community_rate_limits.hits + 1
  returning hits into v_hits;

  -- Opportunistic cleanup, bounded to this caller's own rows and only ~1% of the time, so the
  -- steady-state per-insert cost stays at the single upsert above.
  if random() < 0.01 then
    delete from public.community_rate_limits
     where actor_id = auth.uid() and window_start < now() - interval '1 day';
  end if;

  if v_hits > v_max then
    -- PostgREST convention: SQLSTATE 'PGRST' returns a real 429 with a Retry-After header to the
    -- browser. From a plain SQL path it is simply an aborting error, which is still correct.
    raise sqlstate 'PGRST' using
      message = '{"code":"429","message":"Too many requests. Please slow down.","hint":"rate_limited"}',
      detail  = '{"status":429,"status_text":"Too Many Requests","headers":{"Retry-After":"60"}}';
  end if;

  return new;
end;
$$;

-- Never reachable as an RPC: a trigger function needs no caller EXECUTE, and revoking keeps it
-- off the public API surface (and out of the security-definer-executable advisor list).
revoke all on function public.enforce_write_rate_limit() from public;
revoke all on function public.enforce_write_rate_limit() from anon;
revoke all on function public.enforce_write_rate_limit() from authenticated;

-- Generous ceilings: far above any human pace, low enough to stop a scripted flood.
drop trigger if exists rate_limit_comment_insert on public.comments;
create trigger rate_limit_comment_insert
  before insert on public.comments
  for each row execute function public.enforce_write_rate_limit('comment_insert', '30', '60');

drop trigger if exists rate_limit_message_insert on public.messages;
create trigger rate_limit_message_insert
  before insert on public.messages
  for each row execute function public.enforce_write_rate_limit('message_insert', '60', '60');
