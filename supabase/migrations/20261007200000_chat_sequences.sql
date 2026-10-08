-- ════════════════════════════════════════════════════════════════════════════════════════
-- Chat sequences — the database half of the realtime hub (worker/realtime/)
-- ════════════════════════════════════════════════════════════════════════════════════════
-- Written, NOT applied: apply only with the owner's explicit go, after a begin…rollback
-- rehearsal on production. Number re-verified 2026-10-07 against production's
-- supabase_migrations.schema_migrations (latest 20261007150000), origin/main and every
-- C:/tmp/immi-* worktree: free.
--
-- WHY. Supabase Realtime is hard-capped at 10 000 connections and authorises every change once
-- per subscriber on one thread; the hub replaces it with Durable Objects that hold WebSockets
-- (hibernated) and fan out what the Worker publishes. The one thing a fan-out hub needs from the
-- database is an ORDER it can reason about: a per-conversation sequence that is dense, assigned
-- by the database, and commit-ordered, so that "give me everything after X" is exact and a
-- client that missed nothing can prove it with one number instead of one read.
--
-- WHAT THIS ADDS (additive; no existing behaviour changes):
--   1. chat_sequences               one counter row per conversation key. No client access.
--   2. chat_next_sequence(text)     the next number for a key (UPSERT … RETURNING). The counter
--                                   row stays locked until the inserting transaction commits
--                                   (PostgREST = one statement per transaction), so a second
--                                   insert cannot take N+1 before N has committed: sequences are
--                                   COMMIT-ordered and gapless, and `sequence > X` is exact.
--   3. messages / direct_messages / admin_user_messages
--      + sequence bigint            nullable, no default: a metadata-only ADD COLUMN, instant.
--                                   The three tables are table-granted (pg_attribute.attacl is
--                                   NULL on every column, checked 2026-10-07), so `select('*')`
--                                   keeps working — the ADD-COLUMN-narrows trap does not apply.
--   4. chat_assign_sequence()       BEFORE INSERT, named zz_… so it runs after every other
--                                   BEFORE trigger (rate_limit_*_insert, text safety): a refused
--                                   insert never touches the counter. The key is computed here,
--                                   never stored in a text column (the text-validation event
--                                   trigger is not involved). Assigned UNCONDITIONALLY — a
--                                   client-supplied value is ignored. A key that cannot be
--                                   formed (no group, no pair) leaves NULL; it never raises.
--   5. chat_pin_sequence()          BEFORE UPDATE: the sequence never changes once assigned.
--   6. Partial indexes on (…, sequence) where sequence is not null — empty at creation (every
--                                   existing row is NULL), so they build instantly inside the
--                                   transaction; they grow with new rows only.
--   7. chat_group_messages_after()  SECURITY INVOKER reads for the hub's catch-up: RLS applies
--      chat_pair_messages_after()   AND the group function checks membership explicitly; an
--                                   anonymous group message is returned without its sender.
--
-- KEYS.  messages            → 'group:<group_id>' (or the topic's group when group_id is null,
--                               mirroring messages_insert_authenticated_sender_group)
--        direct_messages     → 'pair:<least(sender,receiver)>:<greatest(…)>'
--        admin_user_messages → the same pair key: one order for a member's merged thread.
--
-- HOT ROW. One counter row per conversation: ≈ 300–1 000 inserts/s per conversation before the
-- row lock is the limit — far above human chat (the tables' own triggers cap a sender at 90 or
-- 150 a minute). fillfactor 70 and an eager autovacuum keep the row's heap page healthy; watch
-- pg_stat_activity lock waits on chat_sequences and n_dead_tup in the first weeks.
--
-- ROLLBACK (additive; the columns and indexes may stay — NULL costs nothing):
--   drop trigger if exists zz_chat_sequence_pin on public.admin_user_messages;
--   drop trigger if exists zz_chat_sequence on public.admin_user_messages;
--   drop trigger if exists zz_chat_sequence_pin on public.direct_messages;
--   drop trigger if exists zz_chat_sequence on public.direct_messages;
--   drop trigger if exists zz_chat_sequence_pin on public.messages;
--   drop trigger if exists zz_chat_sequence on public.messages;
--   drop function if exists public.chat_pair_messages_after(uuid, bigint, bigint, integer);
--   drop function if exists public.chat_group_messages_after(uuid, bigint, bigint, integer);
--   drop function if exists public.chat_pin_sequence();
--   drop function if exists public.chat_assign_sequence();
--   drop function if exists public.chat_next_sequence(text);
--   drop table if exists public.chat_sequences;

-- ════════════════════════════════════════════════════════════════════════════════════════
-- 1–2. The counter
-- ════════════════════════════════════════════════════════════════════════════════════════
create table if not exists public.chat_sequences (
  conversation_key text primary key,
  last_seq bigint not null default 0,
  updated_at timestamptz not null default now()
) with (fillfactor = 70, autovacuum_vacuum_scale_factor = 0, autovacuum_vacuum_threshold = 500);

alter table public.chat_sequences enable row level security;
revoke all on table public.chat_sequences from public, anon, authenticated;

comment on table public.chat_sequences is
  'One counter per chat conversation (group:<id> / pair:<a>:<b>). Advanced only by chat_assign_sequence() through chat_next_sequence(); no client role may read or write it.';

create or replace function public.chat_next_sequence(p_key text)
returns bigint
language sql
volatile
security definer
set search_path to 'pg_catalog', 'public'
as $function$
  insert into public.chat_sequences (conversation_key, last_seq, updated_at)
  values (p_key, 1, now())
  on conflict (conversation_key) do update
    set last_seq = public.chat_sequences.last_seq + 1, updated_at = now()
  returning last_seq
$function$;

revoke all on function public.chat_next_sequence(text) from public, anon, authenticated;

comment on function public.chat_next_sequence(text) is
  'Next sequence for a conversation key. The counter row lock is held to the end of the calling transaction, which makes sequences commit-ordered and gapless. Called only by chat_assign_sequence().';

-- ════════════════════════════════════════════════════════════════════════════════════════
-- 3. The column
-- ════════════════════════════════════════════════════════════════════════════════════════
alter table public.messages add column if not exists sequence bigint;
alter table public.direct_messages add column if not exists sequence bigint;
alter table public.admin_user_messages add column if not exists sequence bigint;

comment on column public.messages.sequence is 'Dense, commit-ordered position in its group conversation (chat_assign_sequence). NULL for rows older than 20261007200000.';
comment on column public.direct_messages.sequence is 'Dense, commit-ordered position in the pair conversation (shared with admin_user_messages). NULL for rows older than 20261007200000.';
comment on column public.admin_user_messages.sequence is 'Dense, commit-ordered position in the pair conversation (shared with direct_messages). NULL for rows older than 20261007200000.';

-- ════════════════════════════════════════════════════════════════════════════════════════
-- 4–5. The triggers
-- ════════════════════════════════════════════════════════════════════════════════════════
create or replace function public.chat_assign_sequence()
returns trigger
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_key text;
begin
  if tg_table_name = 'messages' then
    -- `'group:' || NULL` is NULL: a message with neither group nor a known topic gets no key.
    v_key := 'group:' || coalesce(new.group_id, (select gt.group_id from public.group_topics gt where gt.id = new.topic_id))::text;
  elsif tg_table_name in ('direct_messages', 'admin_user_messages') then
    if new.sender_id is not null and new.receiver_id is not null then
      v_key := 'pair:' || least(new.sender_id, new.receiver_id)::text || ':' || greatest(new.sender_id, new.receiver_id)::text;
    end if;
  end if;
  -- Unconditional: whatever the client sent in `sequence` is replaced.
  new.sequence := case when v_key is null then null else public.chat_next_sequence(v_key) end;
  return new;
end;
$function$;

create or replace function public.chat_pin_sequence()
returns trigger
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
begin
  new.sequence := old.sequence;
  return new;
end;
$function$;

revoke all on function public.chat_assign_sequence() from public, anon, authenticated;
revoke all on function public.chat_pin_sequence() from public, anon, authenticated;

comment on function public.chat_assign_sequence() is
  'BEFORE INSERT on the three chat tables (as zz_chat_sequence, after every other BEFORE trigger): computes the conversation key and assigns the next sequence unconditionally; NULL when no key can be formed. Never raises.';
comment on function public.chat_pin_sequence() is
  'BEFORE UPDATE on the three chat tables: a sequence never changes once assigned.';

drop trigger if exists zz_chat_sequence on public.messages;
create trigger zz_chat_sequence before insert on public.messages
  for each row execute function public.chat_assign_sequence();
drop trigger if exists zz_chat_sequence_pin on public.messages;
create trigger zz_chat_sequence_pin before update on public.messages
  for each row execute function public.chat_pin_sequence();

drop trigger if exists zz_chat_sequence on public.direct_messages;
create trigger zz_chat_sequence before insert on public.direct_messages
  for each row execute function public.chat_assign_sequence();
drop trigger if exists zz_chat_sequence_pin on public.direct_messages;
create trigger zz_chat_sequence_pin before update on public.direct_messages
  for each row execute function public.chat_pin_sequence();

drop trigger if exists zz_chat_sequence on public.admin_user_messages;
create trigger zz_chat_sequence before insert on public.admin_user_messages
  for each row execute function public.chat_assign_sequence();
drop trigger if exists zz_chat_sequence_pin on public.admin_user_messages;
create trigger zz_chat_sequence_pin before update on public.admin_user_messages
  for each row execute function public.chat_pin_sequence();

-- ════════════════════════════════════════════════════════════════════════════════════════
-- 6. Indexes (partial: empty today, grow with new rows)
-- ════════════════════════════════════════════════════════════════════════════════════════
create unique index if not exists messages_group_sequence_idx
  on public.messages (group_id, sequence) where sequence is not null;
create index if not exists direct_messages_pair_sequence_idx
  on public.direct_messages (sender_id, receiver_id, sequence) where sequence is not null;
create index if not exists admin_user_messages_pair_sequence_idx
  on public.admin_user_messages (sender_id, receiver_id, sequence) where sequence is not null;

-- ════════════════════════════════════════════════════════════════════════════════════════
-- 7. Catch-up reads (SECURITY INVOKER: RLS applies, and the group read checks membership too)
-- ════════════════════════════════════════════════════════════════════════════════════════
-- Newest first, at most 100, strictly after p_after and (when given) up to p_until — the hub's
-- head — so a page is immutable and cacheable per (group, until). An anonymous group message is
-- returned without the columns that would name its author.
create or replace function public.chat_group_messages_after(
  p_group_id uuid, p_after bigint, p_until bigint default null, p_limit integer default 50)
returns setof jsonb
language sql
stable
set search_path to 'pg_catalog', 'public'
as $function$
  select case when coalesce(m.is_anonymous, false)
              then to_jsonb(m) - 'sender_id' - 'user_id' - 'text_search'
              else to_jsonb(m) - 'text_search' end
    from public.messages m
   where exists (select 1 from public.group_members gm
                  where gm.group_id = p_group_id and gm.user_id = (select auth.uid()))
     and (m.group_id = p_group_id
          or (m.group_id is null and m.topic_id in (select gt.id from public.group_topics gt where gt.group_id = p_group_id)))
     and m.sequence is not null
     and m.sequence > coalesce(p_after, 0)
     and (p_until is null or m.sequence <= p_until)
   order by m.sequence desc
   limit least(greatest(coalesce(p_limit, 50), 1), 100)
$function$;

create or replace function public.chat_pair_messages_after(
  p_other uuid, p_after bigint, p_until bigint default null, p_limit integer default 50)
returns setof jsonb
language sql
stable
set search_path to 'pg_catalog', 'public'
as $function$
  select row_json
    from (
      select to_jsonb(d) || jsonb_build_object('table', 'direct_messages') as row_json, d.sequence
        from public.direct_messages d
       where ((d.sender_id = (select auth.uid()) and d.receiver_id = p_other)
           or (d.sender_id = p_other and d.receiver_id = (select auth.uid())))
         and d.sequence is not null and d.sequence > coalesce(p_after, 0)
         and (p_until is null or d.sequence <= p_until)
      union all
      select to_jsonb(a) || jsonb_build_object('table', 'admin_user_messages'), a.sequence
        from public.admin_user_messages a
       where ((a.sender_id = (select auth.uid()) and a.receiver_id = p_other)
           or (a.sender_id = p_other and a.receiver_id = (select auth.uid())))
         and a.sequence is not null and a.sequence > coalesce(p_after, 0)
         and (p_until is null or a.sequence <= p_until)
    ) t
   order by t.sequence desc
   limit least(greatest(coalesce(p_limit, 50), 1), 100)
$function$;

revoke all on function public.chat_group_messages_after(uuid, bigint, bigint, integer) from public, anon;
grant execute on function public.chat_group_messages_after(uuid, bigint, bigint, integer) to authenticated;
revoke all on function public.chat_pair_messages_after(uuid, bigint, bigint, integer) from public, anon;
grant execute on function public.chat_pair_messages_after(uuid, bigint, bigint, integer) to authenticated;

comment on function public.chat_group_messages_after(uuid, bigint, bigint, integer) is
  'Realtime hub catch-up: a group''s messages with sequence in (p_after, p_until], newest first, at most 100, for members only (explicit check + RLS). Anonymous messages carry no author columns.';
comment on function public.chat_pair_messages_after(uuid, bigint, bigint, integer) is
  'Realtime hub catch-up: the caller''s thread with p_other across direct_messages and admin_user_messages (one shared sequence), newest first, at most 100. RLS applies.';

notify pgrst, 'reload schema';
