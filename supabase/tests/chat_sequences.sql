-- Chat sequences (migration 20261007200000): the database half of the realtime hub.
--
-- What this proves:
--   1. Sequences are dense per conversation, start at 1, and a topic message joins its group's
--      counter; a pair shares ONE counter across direct_messages and admin_user_messages, whichever
--      side speaks; no key → no sequence, no error.
--   2. The trigger assigns unconditionally (a client-supplied value is ignored) and the sequence is
--      pinned on update; a refused insert leaves no gap.
--   3. The catch-up reads answer members only, newest first, bounded, with anonymous authors masked;
--      no client role can read the counter table or call the counter function.
--
-- Runs in BEGIN ... ROLLBACK on a DISPOSABLE database (supabase/tests/run_session_chat_db_tests.sh,
-- after session_chat_reads.sql) — the shim has production's chat tables and policies.

\set QUIET on
\pset tuples_only on
\pset format unaligned
begin;

create function pg_temp.act(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(current_setting('test.' || p_user, true), ''), true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', current_setting('test.' || p_user, true), 'role', 'authenticated', 'aal', 'aal1')::text, true);
end $$;
create function pg_temp.id(p_name text) returns uuid language sql as $$ select current_setting('test.' || p_name)::uuid $$;
create function pg_temp.check(p_ok boolean, p_label text) returns void language plpgsql as $$
begin
  if p_ok is not true then raise exception 'ASSERTION FAILED: %', p_label; end if;
end $$;
create function pg_temp.expect_error(p_sql text, p_pattern text) returns void language plpgsql as $$
begin
  execute p_sql;
  raise exception 'EXPECTED_ERROR_MISSING /%/ for: %', p_pattern, p_sql;
exception when others then
  if sqlerrm like 'EXPECTED_ERROR_MISSING%' then raise; end if;
  if sqlerrm !~* p_pattern then raise exception 'WRONG ERROR for: %  got "%" wanted /%/', p_sql, sqlerrm, p_pattern; end if;
end $$;
-- A read as a signed-in member, under the authenticated role as PostgREST runs it.
create function pg_temp.read_group(p_user text, p_group uuid, p_after bigint, p_until bigint, p_limit integer) returns jsonb language plpgsql as $$
declare
  v jsonb;
begin
  perform pg_temp.act(p_user);
  execute 'set local role authenticated';
  select coalesce(jsonb_agg(r), '[]'::jsonb) into v from public.chat_group_messages_after(p_group, p_after, p_until, p_limit) r;
  execute 'reset role';
  return v;
end $$;
create function pg_temp.read_pair(p_user text, p_other uuid, p_after bigint, p_until bigint, p_limit integer) returns jsonb language plpgsql as $$
declare
  v jsonb;
begin
  perform pg_temp.act(p_user);
  execute 'set local role authenticated';
  select coalesce(jsonb_agg(r), '[]'::jsonb) into v from public.chat_pair_messages_after(p_other, p_after, p_until, p_limit) r;
  execute 'reset role';
  return v;
end $$;
grant execute on all functions in schema pg_temp to authenticated, anon, service_role;

-- Fixtures: A and B members of G1, C a stranger, X staff. Two groups, one topic in G1.
do $$
declare
  n text;
  v uuid;
begin
  foreach n in array array['A', 'B', 'C', 'X'] loop
    v := gen_random_uuid();
    perform set_config('test.' || n, v::text, false);
    insert into auth.users (id, email) values (v, lower(n) || '@chat-seq-test.invalid');
    insert into public.profiles (id, full_name) values (v, 'User ' || n);
  end loop;
  update public.profiles set role = 'admin' where id = current_setting('test.X')::uuid;
  foreach n in array array['G1', 'G2', 'T1'] loop
    perform set_config('test.' || n, gen_random_uuid()::text, false);
  end loop;
  insert into public.group_members (group_id, user_id) values
    (current_setting('test.G1')::uuid, current_setting('test.A')::uuid),
    (current_setting('test.G1')::uuid, current_setting('test.B')::uuid),
    (current_setting('test.G2')::uuid, current_setting('test.C')::uuid);
  insert into public.group_topics (id, group_id, name) values (current_setting('test.T1')::uuid, current_setting('test.G1')::uuid, 'Topic 1');
end $$;

-- ════════════════════════════════════════════════════════════════════════════════════════
-- 0. Reach
-- ════════════════════════════════════════════════════════════════════════════════════════
select pg_temp.check((select relrowsecurity from pg_class where oid = 'public.chat_sequences'::regclass), 'chat_sequences has RLS enabled');
select pg_temp.check(not exists (select 1 from information_schema.role_table_grants where table_schema = 'public' and table_name = 'chat_sequences' and grantee in ('anon', 'authenticated', 'PUBLIC')),
  'no client role holds a privilege on chat_sequences');
select pg_temp.check(not has_function_privilege('authenticated', 'public.chat_next_sequence(text)', 'EXECUTE') and not has_function_privilege('anon', 'public.chat_next_sequence(text)', 'EXECUTE'),
  'no client role can advance a counter directly');
select pg_temp.check(has_function_privilege('authenticated', 'public.chat_group_messages_after(uuid, bigint, bigint, integer)', 'EXECUTE')
                 and has_function_privilege('authenticated', 'public.chat_pair_messages_after(uuid, bigint, bigint, integer)', 'EXECUTE'),
  'members can call the catch-up reads');
select pg_temp.check(not has_function_privilege('anon', 'public.chat_group_messages_after(uuid, bigint, bigint, integer)', 'EXECUTE')
                 and not has_function_privilege('anon', 'public.chat_pair_messages_after(uuid, bigint, bigint, integer)', 'EXECUTE'),
  'anon cannot');
select pg_temp.check((select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                       where n.nspname = 'public' and p.proname in ('chat_group_messages_after', 'chat_pair_messages_after') and p.prosecdef = false and p.provolatile = 's') = 2,
  'the reads are SECURITY INVOKER and STABLE');
select pg_temp.check((select count(*) from pg_trigger where tgname in ('zz_chat_sequence', 'zz_chat_sequence_pin') and not tgisinternal) = 6,
  'six triggers: assign + pin on each of the three tables');
select pg_temp.check((select bool_and(column_name = 'sequence') from information_schema.columns
                       where table_schema = 'public' and table_name in ('messages', 'direct_messages', 'admin_user_messages') and column_name = 'sequence'
                     ) and (select count(*) from information_schema.columns where table_schema = 'public' and table_name in ('messages', 'direct_messages', 'admin_user_messages') and column_name = 'sequence') = 3,
  'the three tables gained the column');
-- The assign trigger must be the LAST before-insert trigger (alphabetical firing order).
select pg_temp.check(not exists (
    select 1 from pg_trigger t
     where t.tgrelid in ('public.messages'::regclass, 'public.direct_messages'::regclass, 'public.admin_user_messages'::regclass)
       and not t.tgisinternal and t.tgname > 'zz_chat_sequence' and t.tgname <> 'zz_chat_sequence_pin'),
  'no other trigger sorts after zz_chat_sequence');

-- ════════════════════════════════════════════════════════════════════════════════════════
-- 1. Dense per conversation; a topic joins its group; pairs share one counter
-- ════════════════════════════════════════════════════════════════════════════════════════
do $$
declare
  s1 bigint; s2 bigint; s3 bigint; s4 bigint; s5 bigint; s_none bigint;
begin
  insert into public.messages (group_id, sender_id, user_id, text) values (pg_temp.id('G1'), pg_temp.id('A'), pg_temp.id('A'), 'one') returning sequence into s1;
  insert into public.messages (group_id, sender_id, user_id, text) values (pg_temp.id('G1'), pg_temp.id('B'), pg_temp.id('B'), 'two') returning sequence into s2;
  insert into public.messages (group_id, sender_id, user_id, text) values (pg_temp.id('G2'), pg_temp.id('C'), pg_temp.id('C'), 'other group') returning sequence into s3;
  -- A topic message with no group_id joins the topic's group counter.
  insert into public.messages (group_id, topic_id, sender_id, user_id, text) values (null, pg_temp.id('T1'), pg_temp.id('A'), pg_temp.id('A'), 'in topic') returning sequence into s4;
  insert into public.messages (group_id, sender_id, user_id, text, is_anonymous) values (pg_temp.id('G1'), pg_temp.id('B'), pg_temp.id('B'), 'anon', true) returning sequence into s5;
  -- Neither group nor topic: no key, no sequence, no error.
  insert into public.messages (sender_id, user_id, text) values (pg_temp.id('A'), pg_temp.id('A'), 'orphan') returning sequence into s_none;
  perform pg_temp.check(s1 = 1 and s2 = 2 and s4 = 3 and s5 = 4, format('G1 is dense: %s %s %s %s', s1, s2, s4, s5));
  perform pg_temp.check(s3 = 1, 'G2 has its own counter');
  perform pg_temp.check(s_none is null, 'a message with no conversation has no sequence');
  perform pg_temp.check((select last_seq from public.chat_sequences where conversation_key = 'group:' || pg_temp.id('G1')) = 4, 'the counter row reads 4');
end $$;

do $$
declare
  d1 bigint; d2 bigint; a1 bigint; a2 bigint; o1 bigint;
begin
  insert into public.direct_messages (sender_id, receiver_id, content) values (pg_temp.id('A'), pg_temp.id('B'), 'hi') returning sequence into d1;
  insert into public.direct_messages (sender_id, receiver_id, content) values (pg_temp.id('B'), pg_temp.id('A'), 'hello') returning sequence into d2;
  -- Support between X and B: a different pair, its own counter, shared by both tables.
  insert into public.admin_user_messages (sender_id, receiver_id, message) values (pg_temp.id('X'), pg_temp.id('B'), 'support') returning sequence into a1;
  insert into public.direct_messages (sender_id, receiver_id, content) values (pg_temp.id('B'), pg_temp.id('X'), 'thanks') returning sequence into a2;
  insert into public.admin_user_messages (sender_id, receiver_id, message) values (null, pg_temp.id('B'), 'system notice') returning sequence into o1;
  perform pg_temp.check(d1 = 1 and d2 = 2, format('the A–B pair counts 1, 2 whichever side speaks (%s, %s)', d1, d2));
  perform pg_temp.check(a1 = 1 and a2 = 2, format('the X–B pair is shared across admin_user_messages and direct_messages (%s, %s)', a1, a2));
  perform pg_temp.check(o1 is null, 'a message with no sender forms no pair');
  perform pg_temp.check((select count(*) from public.chat_sequences) = 4, 'four conversations so far: G1, G2, A–B, X–B');
end $$;

-- ════════════════════════════════════════════════════════════════════════════════════════
-- 2. Unconditional, pinned, gapless
-- ════════════════════════════════════════════════════════════════════════════════════════
do $$
declare
  s bigint; after_update bigint;
  v_id uuid;
begin
  insert into public.messages (group_id, sender_id, user_id, text, sequence) values (pg_temp.id('G1'), pg_temp.id('A'), pg_temp.id('A'), 'forged', 999) returning id, sequence into v_id, s;
  perform pg_temp.check(s = 5, format('a client-supplied sequence is ignored (got %s)', s));
  update public.messages set text = 'edited', sequence = 42 where id = v_id;
  select sequence into after_update from public.messages where id = v_id;
  perform pg_temp.check(after_update = 5, 'the sequence is pinned on update');

  -- A refused insert (RLS: the shim grants authenticated no INSERT policy on messages) leaves no
  -- gap: the counter update rolls back with the statement.
  perform pg_temp.act('C');
  perform pg_temp.expect_error(
    format($q$ set local role authenticated; insert into public.messages (group_id, sender_id, user_id, text) values (%L, %L, %L, 'denied') $q$,
           pg_temp.id('G1'), pg_temp.id('C'), pg_temp.id('C')),
    'row-level security|permission denied');
  execute 'reset role';
  insert into public.messages (group_id, sender_id, user_id, text) values (pg_temp.id('G1'), pg_temp.id('A'), pg_temp.id('A'), 'after denial') returning sequence into s;
  perform pg_temp.check(s = 6, format('no gap after a refused insert (got %s)', s));
end $$;

-- ════════════════════════════════════════════════════════════════════════════════════════
-- 3. Catch-up reads
-- ════════════════════════════════════════════════════════════════════════════════════════
do $$
declare
  rows jsonb;
begin
  rows := pg_temp.read_group('A', pg_temp.id('G1'), 0, null, 50);
  perform pg_temp.check(jsonb_array_length(rows) = 6, format('a member reads all six sequenced G1 messages (%s)', jsonb_array_length(rows)));
  perform pg_temp.check((rows->0->>'sequence')::bigint = 6 and (rows->5->>'sequence')::bigint = 1, 'newest first');
  perform pg_temp.check(not exists (select 1 from jsonb_array_elements(rows) r where r ? 'text_search'), 'the tsvector column is not returned');
  -- The anonymous message (sequence 4) carries no author.
  perform pg_temp.check((select r ? 'sender_id' or r ? 'user_id' from jsonb_array_elements(rows) r where (r->>'sequence')::bigint = 4) = false, 'an anonymous message has no sender columns');
  perform pg_temp.check((select r ? 'sender_id' from jsonb_array_elements(rows) r where (r->>'sequence')::bigint = 3), 'a signed message keeps its sender');
  -- The topic message (sequence 3, group_id null) is part of the group's thread.
  perform pg_temp.check((select r->>'text' from jsonb_array_elements(rows) r where (r->>'sequence')::bigint = 3) = 'in topic', 'a topic message is in its group''s catch-up');

  rows := pg_temp.read_group('A', pg_temp.id('G1'), 2, 4, 50);
  perform pg_temp.check((select array_agg((r->>'sequence')::bigint order by (r->>'sequence')::bigint) from jsonb_array_elements(rows) r) = array[3, 4]::bigint[], 'after/until bound the window');
  rows := pg_temp.read_group('A', pg_temp.id('G1'), 0, null, 2);
  perform pg_temp.check(jsonb_array_length(rows) = 2 and (rows->0->>'sequence')::bigint = 6, 'limit keeps the newest');
  rows := pg_temp.read_group('A', pg_temp.id('G1'), 0, null, 5000);
  perform pg_temp.check(jsonb_array_length(rows) = 6, 'an absurd limit is clamped (to 100) and still answers');

  perform pg_temp.check(jsonb_array_length(pg_temp.read_group('C', pg_temp.id('G1'), 0, null, 50)) = 0, 'a stranger reads nothing from G1');
  perform pg_temp.check(jsonb_array_length(pg_temp.read_group('C', pg_temp.id('G2'), 0, null, 50)) = 1, 'and their own group');
end $$;

do $$
declare
  rows jsonb;
begin
  rows := pg_temp.read_pair('A', pg_temp.id('B'), 0, null, 50);
  perform pg_temp.check(jsonb_array_length(rows) = 2 and (rows->0->>'sequence')::bigint = 2 and rows->0->>'table' = 'direct_messages', 'A reads the A–B thread, newest first, tagged by table');
  rows := pg_temp.read_pair('B', pg_temp.id('X'), 0, null, 50);
  perform pg_temp.check(jsonb_array_length(rows) = 2
                    and (select array_agg(r->>'table' order by (r->>'sequence')::bigint) from jsonb_array_elements(rows) r) = array['admin_user_messages', 'direct_messages'],
    'B''s thread with staff merges both tables in one sequence order');
  perform pg_temp.check(jsonb_array_length(pg_temp.read_pair('C', pg_temp.id('B'), 0, null, 50)) = 0, 'a stranger to the pair reads nothing');
  perform pg_temp.check(jsonb_array_length(pg_temp.read_pair('A', pg_temp.id('B'), 1, null, 50)) = 1, 'after narrows the pair thread too');
end $$;

do $$ begin raise notice 'ALL CHAT SEQUENCE TESTS PASSED'; end $$;
rollback;
