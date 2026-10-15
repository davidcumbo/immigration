-- ════════════════════════════════════════════════════════════════════════════════════════
-- Session pulse at the edge: the database tells the Worker whose badge flags may have changed
-- ════════════════════════════════════════════════════════════════════════════════════════
--
-- WHY. Every visible signed-in tab asks session_pulse() once a minute (three booleans: unread
-- messages, unread notifications, pending compliance demand). The Worker now answers that from a
-- per-account cache (worker/session/pulse.ts) and asks Postgres only on a miss. This trigger is
-- what keeps the cache honest: when a write can flip one of the three flags, the affected
-- account ids are posted to the Worker, which drops those accounts' cached pulses
-- (worker/events/pulseEvents.ts). Without it a badge could lag by the cache's safety TTL (10 min).
--
-- WHAT IS SENT. Ids and times only, never a message, a notification or a demand:
--   {"v":1, "kind":"session_pulse", "table":…, "op":…, "members":[uuid…],
--    "due":{uuid:[epoch seconds…]}   -- only for scheduled notifications, see below
--    "at":…}
--
-- WHEN. One AFTER … FOR EACH STATEMENT trigger per table and operation, with transition tables,
-- so "mark everything read" (one UPDATE of many rows) is ONE event, not one per row. And only for
-- accounts whose flag actually FLIPPED in that statement: a second unread notification to someone
-- who already has one changes no flag and sends nothing.
--   notifications, compliance_demands     INSERT, UPDATE, DELETE
--   direct_messages, admin_user_messages  DELETE only (see CHAT below)
-- The flags are computed exactly as session_pulse() computes them (and as its SECURITY INVOKER
-- reads see them; every row these predicates select for account m is visible to m under the live
-- policies, verified 2026-10-09):
--   unread_messages       direct_messages or admin_user_messages: receiver_id = m and is_read = false
--   unread_notifications  notifications: user_id = m and is_read = false and due
--                         (scheduled_for is null or scheduled_for <= now(), the select policy)
--   pending_compliance    compliance_demands: user_id = m and status = 'pending'
--
-- CHAT. A message is not announced from here. In an open conversation the app marks every
-- incoming message read with its own UPDATE (MessagesPage), so the receiver's flag flips
-- false -> true on the INSERT and back on the UPDATE: with triggers on those two operations that
-- is two signed pg_net requests from the database host per chat message (rehearsed 2026-10-10:
-- 20 events for 10 messages). Instead:
--   * INSERT: the app writes every message through the Worker's send routes (/api/social/message,
--     /api/social/admin-message; no SQL function, edge function or other Worker route writes these
--     tables, checked 2026-10-10), and the Worker drops the receiver's cached pulse itself after
--     the insert commits (worker/events/pulseEvents.ts, invalidatePulseAfterSend). No database
--     work. `authenticated` can still INSERT through PostgREST directly (RLS allows a sender); such
--     a message — from no current app path — reaches the receiver's badge within the safety TTL.
--   * UPDATE (read): only the receiver marks a message read. Opening a conversation asks a fresh
--     pulse right after (`?fresh=1`), which REPLACES the shared per-account entry for every tab and
--     device. A message read inside an open conversation is usually read before the Worker's drop
--     for its send runs (2 s after the send), so the next pulse reads it as read. When it is not
--     (a slow network, a lost fresh request), the Worker keeps an entry that says "unread
--     messages: yes" for two minutes at most (TTL.SESSION_PULSE_UNREAD_MESSAGES), which bounds it.
--   * DELETE (rare: an admin removing messages; a member deleting a support message they sent or
--     received — members cannot delete direct messages): announced from here.
--
-- SCHEDULED NOTIFICATIONS. A notification scheduled for later is hidden from its owner until it is
-- due, so its flag flips at a moment no write happens. When a statement touches a future-scheduled
-- unread notification, the event carries that account's upcoming due times (at most 16); the Worker
-- keeps them and never caches the flags past the next one.
--
-- BOUNDS. At most 100 accounts per event, chunked. Due times for at most 20 accounts per statement.
-- A statement touching more than 20 000 rows (a backfill) is not examined at all, so the trigger's
-- memory stays bounded; an account gaining more than 1 000 counting rows in one statement is
-- announced without the exact flip probe. Then, by who is writing:
--   * PER TRANSACTION, everyone: at most 32 events (a transaction-local counter,
--     himmih.pulse_events). Each event is a pg_net row written inside this function's EXCEPTION
--     block, i.e. one subtransaction XID per announcing statement, and a backend caches only 64
--     before every other connection's snapshots slow down (subxid overflow). A loop that flips flags
--     row by row (create_journey_document_reminders inserts one notification per user) therefore
--     announces its first 32 flips and nothing after; those badges correct within the safety TTL.
--   * A MEMBER's statement (auth.uid() is set: PostgREST with the member's token, directly or
--     through a SECURITY DEFINER function such as follow_user or community_send_communication) is
--     always probed, and spends that member's budget: per fixed 60-second window, one unit per
--     account announced and at least 10 per event, 200 units (so at most 200 accounts or 20 events
--     a minute). A member statement that changes more than 200 accounts, or would go over the
--     budget, announces nothing. The budget lives in community_rate_limits (action
--     'session_pulse_announce'), the same table and fixed windows as enforce_write_rate_limit(), one
--     row per member (a new window's first announcement deletes that member's older windows).
--   * A system statement (no token: cron, service paths) changing more than 5 000 accounts sends
--     nothing; above 1 000 every changed account is announced without the per-account probe (an
--     extra announcement only costs that account one cache miss). The product has unbounded
--     writers: notify_new_event() notifies every profile of a country in one statement — a member's
--     statement, so it is announced only up to the member budget.
--
-- WHO CAN MAKE IT SEND. Apply 20261015140000 first: before it, any member who created a business
-- page could write and toggle notifications for any account, and every such statement would have
-- been a signed event naming those accounts. After it, a member's own statements reach these tables
-- only to mark their own notifications read (once per notification the platform wrote them: is_read
-- can only become true) and to delete a support message they sent or received (members cannot
-- delete notifications: 20261015140000). Everything else that announces is written by SECURITY DEFINER functions — under
-- the member's token when the member called them (follow_user, the bookings trigger
-- notify_owner_pending_booking, community broadcasts), so the member budget applies there as well.
--
-- TRUST. The same Vault secrets and the same signature as feed_notify_edge()
-- (20261007121000_feed_db_events.sql): X-Himmih-Signature: t=<unix s>,v1=<hex HMAC-SHA256(secret,
-- t || '.' || body)>, verified by the Worker before anything else. INERT until both secrets exist.
--
-- COST. Per statement on these tables: the touched rows read from the transition tables, then, for
-- each account whose contributing rows changed (up to 1 000; 200 for a member), one or two index
-- probes (idx_direct_messages_unread, admin_user_messages_unread_idx, notifications_unread_idx,
-- compliance_demands_user_status) to tell a flip from no change. Only a flip reads Vault and
-- queues one row in pg_net's unlogged queue; a member's flip also upserts one community_rate_limits
-- row. The transaction itself does no network I/O. Each event then costs pg_net's background worker
-- a response row (0.51 ms) and a share of its dequeue (1.5 ms) and cleanup (3.1 ms) batches
-- (pg_stat_statements, 2026-10-10). Never raises: a failed notification must never fail the write
-- it describes (the cache then corrects itself within its safety TTL). lock_timeout 100 ms inside the
-- function: two concurrent transactions of one member wait on the budget row for at most that long,
-- then the second one simply announces nothing.
--
-- ROLLBACK (the Worker's pulse route keeps working; badges then lag by up to the safety TTL, so
-- switch SESSION_PULSE_EDGE off first):
--   drop trigger if exists session_pulse_edge_del on public.direct_messages;
--   drop trigger if exists session_pulse_edge_del on public.admin_user_messages;
--   drop trigger if exists session_pulse_edge_ins on public.notifications;
--   drop trigger if exists session_pulse_edge_upd on public.notifications;
--   drop trigger if exists session_pulse_edge_del on public.notifications;
--   drop trigger if exists session_pulse_edge_ins on public.compliance_demands;
--   drop trigger if exists session_pulse_edge_upd on public.compliance_demands;
--   drop trigger if exists session_pulse_edge_del on public.compliance_demands;
--   drop function if exists public.session_pulse_notify_edge();
--   delete from public.community_rate_limits where action = 'session_pulse_announce';

-- The member budget writes into this table (see BOUNDS); without it every member statement would
-- silently announce nothing, so its absence must stop the migration instead.
do $check$
begin
  if to_regclass('public.community_rate_limits') is null
     or not exists (select 1 from pg_index x
                     where x.indrelid = 'public.community_rate_limits'::regclass and x.indisunique
                       and (select array_agg(a.attname::text order by k.ord)
                              from unnest(x.indkey::int2[]) with ordinality k(attnum, ord)
                              join pg_attribute a on a.attrelid = x.indrelid and a.attnum = k.attnum)
                           = array['actor_id', 'action', 'window_start']) then
    raise exception 'public.community_rate_limits with a unique (actor_id, action, window_start) is required';
  end if;
end
$check$;

create or replace function public.session_pulse_notify_edge()
returns trigger
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
set lock_timeout to '100ms'
as $function$
declare
  c_chunk constant int := 100;
  -- System statements only (members are bounded by their budget below). The product has writers
  -- with no recipient bound at all (notify_new_event: every profile of a country); above this,
  -- nothing is sent and those badges correct within the safety TTL.
  c_max_members constant int := 5000;
  -- System statements only: above this many changed accounts, announce them all without the probe.
  c_probe_members constant int := 1000;
  -- Per transaction: every announcing statement writes inside this function's EXCEPTION block, one
  -- subtransaction XID each; a backend caches 64. At most this many events per transaction.
  c_max_tx_events constant int := 32;
  -- Per member and fixed window: one unit per account announced, at least c_member_event_units per
  -- event; over c_member_budget units, nothing more is announced for that member in that window.
  c_member_window constant int := 60;
  c_member_budget constant int := 200;
  c_member_event_units constant int := 10;
  v_actor uuid;
  v_tx_events int;
  v_send int;
  v_units int;
  v_spent int;
  v_window timestamptz;
  v_probe boolean;
  c_max_due_members constant int := 20;
  c_max_due_times constant int := 16;
  -- Memory bound: a statement touching more rows than this (a backfill, a mass cleanup) is not
  -- normalised at all — building jsonb over millions of rows could exhaust memory, and an
  -- out-of-memory error is not something "exception when others" can be trusted to catch.
  c_max_rows constant int := 20000;
  -- CPU bound: one account gaining more counting rows than this in one statement is announced
  -- without the exact before/after probe (whose "id <> all(gained)" is rows × gained). An extra
  -- event is harmless: it only costs that account one cache miss.
  c_max_gained constant int := 1000;
  -- The touched rows, normalised: [[id, account, counts toward the flag, future due epoch|null], …]
  v_old jsonb := '[]'::jsonb;
  v_new jsonb := '[]'::jsonb;
  v_changes jsonb;
  v_change jsonb;
  v_member uuid;
  v_gained uuid[];
  v_lost boolean;
  v_other boolean;
  v_before boolean;
  v_after boolean;
  v_members uuid[] := '{}';
  v_due_members uuid[];
  v_due jsonb := '{}'::jsonb;
  v_list jsonb;
  v_url text;
  v_secret text;
  v_offset int;
  v_chunk uuid[];
  v_chunk_due jsonb;
  v_body jsonb;
  v_ts bigint;
  v_sig text;
begin
  -- (0) This transaction's announcements so far (a transaction-local setting, written in (7)). At
  --     the cap nothing more is even examined. Unreadable or negative counts as spent: fail closed.
  v_tx_events := coalesce(nullif(current_setting('himmih.pulse_events', true), ''), '0')::int;
  if v_tx_events < 0 or v_tx_events >= c_max_tx_events then
    return null;
  end if;
  -- The member behind this statement: the token PostgREST verified (also inside SECURITY DEFINER
  -- functions it calls). Null for cron and service paths.
  v_actor := auth.uid();

  -- Too many rows for one event to describe: send nothing (the safety TTL corrects those badges).
  -- The LIMIT keeps the count itself bounded however large the statement was. Nested IFs, not one
  -- AND: plpgsql plans an expression whole, and a transition table this operation does not have
  -- (old_rows on INSERT) would fail to plan, silently ending every event of that trigger.
  if tg_op in ('UPDATE', 'DELETE') then
    if (select count(*) from (select 1 from old_rows limit c_max_rows + 1) r) > c_max_rows then
      return null;
    end if;
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    if (select count(*) from (select 1 from new_rows limit c_max_rows + 1) r) > c_max_rows then
      return null;
    end if;
  end if;

  -- (1) Normalise the rows this statement touched. Static SQL per table: plpgsql compiles a
  --     trigger function once per trigger, so each statement is planned against its own table.
  if tg_table_name in ('direct_messages', 'admin_user_messages') then
    if tg_op in ('UPDATE', 'DELETE') then
      select coalesce(jsonb_agg(jsonb_build_array(o.id, o.receiver_id, coalesce(o.is_read = false, false), null)), '[]'::jsonb)
        into v_old from old_rows o;
    end if;
    if tg_op in ('INSERT', 'UPDATE') then
      select coalesce(jsonb_agg(jsonb_build_array(n.id, n.receiver_id, coalesce(n.is_read = false, false), null)), '[]'::jsonb)
        into v_new from new_rows n;
    end if;
  elsif tg_table_name = 'notifications' then
    if tg_op in ('UPDATE', 'DELETE') then
      select coalesce(jsonb_agg(jsonb_build_array(
               o.id, o.user_id,
               coalesce(o.is_read = false and (o.scheduled_for is null or o.scheduled_for <= now()), false),
               case when o.is_read = false and o.scheduled_for > now() then ceil(extract(epoch from o.scheduled_for))::bigint end)), '[]'::jsonb)
        into v_old from old_rows o;
    end if;
    if tg_op in ('INSERT', 'UPDATE') then
      select coalesce(jsonb_agg(jsonb_build_array(
               n.id, n.user_id,
               coalesce(n.is_read = false and (n.scheduled_for is null or n.scheduled_for <= now()), false),
               case when n.is_read = false and n.scheduled_for > now() then ceil(extract(epoch from n.scheduled_for))::bigint end)), '[]'::jsonb)
        into v_new from new_rows n;
    end if;
  elsif tg_table_name = 'compliance_demands' then
    if tg_op in ('UPDATE', 'DELETE') then
      select coalesce(jsonb_agg(jsonb_build_array(o.id, o.user_id, coalesce(o.status = 'pending', false), null)), '[]'::jsonb)
        into v_old from old_rows o;
    end if;
    if tg_op in ('INSERT', 'UPDATE') then
      select coalesce(jsonb_agg(jsonb_build_array(n.id, n.user_id, coalesce(n.status = 'pending', false), null)), '[]'::jsonb)
        into v_new from new_rows n;
    end if;
  else
    return null;
  end if;

  -- (2) Per account: the rows that started counting (gained) and whether any row stopped (lost).
  with o as (
    select (e->>0)::uuid as id, (e->>1)::uuid as m, (e->>2)::boolean as c from jsonb_array_elements(v_old) e
  ), n as (
    select (e->>0)::uuid as id, (e->>1)::uuid as m, (e->>2)::boolean as c from jsonb_array_elements(v_new) e
  ), gained as (
    select n.m, array_agg(n.id) as ids
      from n left join o on o.id = n.id
     where n.c and (o.id is null or not o.c or o.m is distinct from n.m)
     group by n.m
  ), lost as (
    select distinct o.m
      from o left join n on n.id = o.id
     where o.c and (n.id is null or not n.c or n.m is distinct from o.m)
  )
  select coalesce(jsonb_agg(jsonb_build_object('m', coalesce(g.m, l.m), 'g', coalesce(to_jsonb(g.ids), '[]'::jsonb), 'l', l.m is not null)), '[]'::jsonb)
    into v_changes
    from gained g full join lost l on l.m = g.m
   where coalesce(g.m, l.m) is not null;

  -- A broadcast to more accounts than one statement may announce: send nothing.
  if jsonb_array_length(v_changes) > c_max_members then
    return null;
  end if;
  if v_actor is not null then
    -- A member's statement: never more accounts than one window's budget, and always probed.
    if jsonb_array_length(v_changes) > c_member_budget then
      return null;
    end if;
    v_probe := true;
  else
    v_probe := jsonb_array_length(v_changes) <= c_probe_members;
  end if;

  -- (3) Keep only the accounts whose flag FLIPPED. before = some row counted before this statement
  --     (a lost one, or one still counting that this statement did not add); after = some row counts now.
  for v_change in select value from jsonb_array_elements(v_changes) loop
    v_member := (v_change->>'m')::uuid;
    v_gained := array(select jsonb_array_elements_text(v_change->'g')::uuid);
    v_lost := (v_change->>'l')::boolean;
    v_other := false;

    if not v_probe or cardinality(v_gained) > c_max_gained then
      v_members := v_members || v_member;
      continue;
    end if;

    if tg_table_name = 'direct_messages' then
      -- The flag also counts admin messages: with one of those unread, nothing here can flip it.
      v_other := exists (select 1 from public.admin_user_messages t where t.receiver_id = v_member and t.is_read = false);
      if not v_other then
        v_after := exists (select 1 from public.direct_messages t where t.receiver_id = v_member and t.is_read = false);
        v_before := v_lost or exists (select 1 from public.direct_messages t
                                       where t.receiver_id = v_member and t.is_read = false and t.id <> all(v_gained));
      end if;
    elsif tg_table_name = 'admin_user_messages' then
      v_other := exists (select 1 from public.direct_messages t where t.receiver_id = v_member and t.is_read = false);
      if not v_other then
        v_after := exists (select 1 from public.admin_user_messages t where t.receiver_id = v_member and t.is_read = false);
        v_before := v_lost or exists (select 1 from public.admin_user_messages t
                                       where t.receiver_id = v_member and t.is_read = false and t.id <> all(v_gained));
      end if;
    elsif tg_table_name = 'notifications' then
      v_after := exists (select 1 from public.notifications t
                          where t.user_id = v_member and t.is_read = false
                            and (t.scheduled_for is null or t.scheduled_for <= now()));
      v_before := v_lost or exists (select 1 from public.notifications t
                                     where t.user_id = v_member and t.is_read = false
                                       and (t.scheduled_for is null or t.scheduled_for <= now())
                                       and t.id <> all(v_gained));
    else
      v_after := exists (select 1 from public.compliance_demands t where t.user_id = v_member and t.status = 'pending');
      v_before := v_lost or exists (select 1 from public.compliance_demands t
                                     where t.user_id = v_member and t.status = 'pending' and t.id <> all(v_gained));
    end if;

    if not v_other and v_before is distinct from v_after then
      v_members := v_members || v_member;
    end if;
  end loop;

  -- (4) Scheduled notifications: the upcoming due times of every account whose future-scheduled,
  --     unread notifications this statement touched (it also drops that account's cached pulse).
  if tg_table_name = 'notifications' then
    select coalesce(array_agg(distinct x.m), '{}') into v_due_members from (
      select (e->>1)::uuid as m from jsonb_array_elements(v_old) e where e->>3 is not null
      union all
      select (e->>1)::uuid from jsonb_array_elements(v_new) e where e->>3 is not null
    ) x where x.m is not null;
    if cardinality(v_due_members) <= c_max_due_members then
      foreach v_member in array v_due_members loop
        select coalesce(jsonb_agg(x.s order by x.s), '[]'::jsonb) into v_list from (
          select ceil(extract(epoch from t.scheduled_for))::bigint as s
            from public.notifications t
           where t.user_id = v_member and t.is_read = false and t.scheduled_for > now()
           order by t.scheduled_for
           limit c_max_due_times
        ) x;
        v_due := v_due || jsonb_build_object(v_member::text, v_list);
        if not (v_member = any(v_members)) then
          v_members := v_members || v_member;
        end if;
      end loop;
    end if;
  end if;

  if cardinality(v_members) = 0 then
    return null;
  end if;

  -- (5) Configuration from Vault (shared with feed_notify_edge). Absent or malformed: do nothing.
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'feed_webhook_url' limit 1;
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'feed_webhook_secret' limit 1;
  if v_url is null or v_url !~ '^https://[a-z0-9.-]+/api/internal/db-event$' or v_secret is null or char_length(v_secret) < 32 then
    return null;
  end if;

  -- (6) What this statement may send: whole chunks, within what is left of the transaction's cap.
  v_send := least(ceil(cardinality(v_members)::numeric / c_chunk)::int, c_max_tx_events - v_tx_events);
  v_members := v_members[1 : v_send * c_chunk];

  -- (7) A member's statement spends the member's budget first. Over it: nothing is announced, and
  --     the row just written still took this subtransaction an XID, so it counts once toward the
  --     transaction's cap. One row per member: the first announcement of a new window (the upsert
  --     inserted, so the total is exactly what this statement spent) deletes that member's earlier
  --     windows of this action — a random 1 % cleanup would leave ~100 rows per active member.
  if v_actor is not null then
    v_units := greatest(cardinality(v_members), v_send * c_member_event_units);
    v_window := to_timestamp(floor(extract(epoch from now()) / c_member_window) * c_member_window);
    insert into public.community_rate_limits as l (actor_id, action, window_start, hits)
    values (v_actor, 'session_pulse_announce', v_window, v_units)
    on conflict (actor_id, action, window_start) do update set hits = l.hits + excluded.hits
    returning l.hits into v_spent;
    if v_spent = v_units then
      delete from public.community_rate_limits
       where actor_id = v_actor and action = 'session_pulse_announce' and window_start < v_window;
    end if;
    if v_spent > c_member_budget then
      perform set_config('himmih.pulse_events', (v_tx_events + 1)::text, true);
      return null;
    end if;
  end if;
  -- Counted before sending, so the next statement of this transaction sees it. If anything below
  -- raises, the EXCEPTION block undoes the count together with the queued rows.
  perform set_config('himmih.pulse_events', (v_tx_events + v_send)::text, true);

  -- (8) One signed event per chunk of accounts.
  v_offset := 0;
  while v_offset < cardinality(v_members) and v_offset < c_max_members loop
    v_chunk := v_members[v_offset + 1 : v_offset + c_chunk];
    select coalesce(jsonb_object_agg(d.key, d.value), '{}'::jsonb) into v_chunk_due
      from jsonb_each(v_due) d
     where d.key::uuid = any(v_chunk);
    v_body := jsonb_build_object('v', 1, 'kind', 'session_pulse', 'table', tg_table_name, 'op', tg_op,
                                 'members', to_jsonb(v_chunk), 'at', now());
    if v_chunk_due <> '{}'::jsonb then
      v_body := v_body || jsonb_build_object('due', v_chunk_due);
    end if;
    v_ts := extract(epoch from clock_timestamp())::bigint;
    v_sig := encode(extensions.hmac(convert_to(v_ts::text || '.' || v_body::text, 'UTF8'),
                                    convert_to(v_secret, 'UTF8'), 'sha256'), 'hex');
    perform net.http_post(
      url := v_url,
      body := v_body,
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'User-Agent', 'himmih-db-events/1',
        'X-Himmih-Signature', format('t=%s,v1=%s', v_ts, v_sig)
      ),
      timeout_milliseconds := 5000
    );
    v_offset := v_offset + c_chunk;
  end loop;
  return null;
exception when others then
  -- Never fail the write being described. The cached pulse expires on its own (10 min at most).
  return null;
end;
$function$;

-- Trigger functions fire through the trigger mechanism, not through a caller's EXECUTE
-- privilege; nobody calls this directly, so nobody may.
revoke all on function public.session_pulse_notify_edge() from public, anon, authenticated;

comment on function public.session_pulse_notify_edge() is
  'AFTER statement trigger on notifications / compliance_demands (every write) and direct_messages / admin_user_messages (DELETE only; a message insert is announced by the Worker send route): posts the ids of the accounts whose session_pulse() flags flipped (and the due times of their scheduled notifications) to the Worker through pg_net, signed, so their cached pulse is dropped. Ids and times only. At most 32 events per transaction (setting himmih.pulse_events); a statement under a member''s token spends that member''s budget (community_rate_limits, action session_pulse_announce: 200 units a minute, one per account, at least 10 per event). Inert until the vault secrets feed_webhook_url / feed_webhook_secret exist. Never raises.';

-- Transition tables require one trigger per event and no column list (PostgreSQL rule).
-- Messages: DELETE only (see CHAT above). The INSERT/UPDATE drops are no-ops on production, where
-- those triggers never existed; they remove an earlier draft of this migration wherever it ran.
drop trigger if exists session_pulse_edge_ins on public.direct_messages;
drop trigger if exists session_pulse_edge_upd on public.direct_messages;
drop trigger if exists session_pulse_edge_del on public.direct_messages;
create trigger session_pulse_edge_del after delete on public.direct_messages
  referencing old table as old_rows
  for each statement execute function public.session_pulse_notify_edge();

drop trigger if exists session_pulse_edge_ins on public.admin_user_messages;
drop trigger if exists session_pulse_edge_upd on public.admin_user_messages;
drop trigger if exists session_pulse_edge_del on public.admin_user_messages;
create trigger session_pulse_edge_del after delete on public.admin_user_messages
  referencing old table as old_rows
  for each statement execute function public.session_pulse_notify_edge();

drop trigger if exists session_pulse_edge_ins on public.notifications;
create trigger session_pulse_edge_ins after insert on public.notifications
  referencing new table as new_rows
  for each statement execute function public.session_pulse_notify_edge();
drop trigger if exists session_pulse_edge_upd on public.notifications;
create trigger session_pulse_edge_upd after update on public.notifications
  referencing old table as old_rows new table as new_rows
  for each statement execute function public.session_pulse_notify_edge();
drop trigger if exists session_pulse_edge_del on public.notifications;
create trigger session_pulse_edge_del after delete on public.notifications
  referencing old table as old_rows
  for each statement execute function public.session_pulse_notify_edge();

drop trigger if exists session_pulse_edge_ins on public.compliance_demands;
create trigger session_pulse_edge_ins after insert on public.compliance_demands
  referencing new table as new_rows
  for each statement execute function public.session_pulse_notify_edge();
drop trigger if exists session_pulse_edge_upd on public.compliance_demands;
create trigger session_pulse_edge_upd after update on public.compliance_demands
  referencing old table as old_rows new table as new_rows
  for each statement execute function public.session_pulse_notify_edge();
drop trigger if exists session_pulse_edge_del on public.compliance_demands;
create trigger session_pulse_edge_del after delete on public.compliance_demands
  referencing old table as old_rows
  for each statement execute function public.session_pulse_notify_edge();
