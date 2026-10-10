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
--   * DELETE (rare: a sender deletes a message, an admin a conversation): announced from here.
--
-- SCHEDULED NOTIFICATIONS. A notification scheduled for later is hidden from its owner until it is
-- due, so its flag flips at a moment no write happens. When a statement touches a future-scheduled
-- unread notification, the event carries that account's upcoming due times (at most 16); the Worker
-- keeps them and never caches the flags past the next one.
--
-- BOUNDS. At most 100 accounts per event, chunked. A statement that changes more than 5 000
-- accounts (more than the largest community broadcast, 20260821140000) sends nothing; those badges
-- correct within the safety TTL. Above 1 000 changed accounts the exact flip probe is skipped and
-- every changed account is announced (an extra announcement only costs that account one cache
-- miss), so a broadcast costs at most 50 events and no per-account probes. Due times for at most 20
-- accounts per statement. A statement touching more than 20 000 rows (a backfill) is not examined
-- at all, so the trigger's memory stays bounded; an account gaining more than 1 000 counting rows in
-- one statement is announced without the exact flip probe.
--
-- TRUST. The same Vault secrets and the same signature as feed_notify_edge()
-- (20261007121000_feed_db_events.sql): X-Himmih-Signature: t=<unix s>,v1=<hex HMAC-SHA256(secret,
-- t || '.' || body)>, verified by the Worker before anything else. INERT until both secrets exist.
--
-- COST. Per statement on these tables: the touched rows read from the transition tables, then, for
-- each account whose contributing rows changed (up to 1 000), one or two index probes
-- (idx_direct_messages_unread, admin_user_messages_unread_idx, notifications_unread_idx,
-- compliance_demands_user_status) to tell a flip from no change. Only a flip reads Vault and
-- queues one row in pg_net's unlogged queue; the transaction itself does no network I/O. Each
-- event then costs pg_net's background worker a response row (0.51 ms) and a share of its
-- dequeue (1.5 ms) and cleanup (3.1 ms) batches (pg_stat_statements, 2026-10-10). Never raises: a
-- failed notification must never fail the write it describes (the cache then corrects itself
-- within its safety TTL).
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

create or replace function public.session_pulse_notify_edge()
returns trigger
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  c_chunk constant int := 100;
  -- More than the largest statement the product writes (a community broadcast, 5 000 recipients).
  c_max_members constant int := 5000;
  -- Above this many changed accounts: announce them all, without the per-account flip probe.
  c_probe_members constant int := 1000;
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
  -- (0) Too many rows for one event to describe: send nothing (the safety TTL corrects those badges).
  --     The LIMIT keeps the count itself bounded however large the statement was. Nested IFs, not
  --     one AND: plpgsql plans an expression whole, and a transition table this operation does not
  --     have (old_rows on INSERT) would fail to plan, silently ending every event of that trigger.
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
  v_probe := jsonb_array_length(v_changes) <= c_probe_members;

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

  -- (6) One signed event per chunk of accounts.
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
  'AFTER statement trigger on notifications / compliance_demands (every write) and direct_messages / admin_user_messages (DELETE only; a message insert is announced by the Worker send route): posts the ids of the accounts whose session_pulse() flags flipped (and the due times of their scheduled notifications) to the Worker through pg_net, signed, so their cached pulse is dropped. Ids and times only. Inert until the vault secrets feed_webhook_url / feed_webhook_secret exist. Never raises.';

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
