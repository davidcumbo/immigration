-- Session bootstrap/pulse, the inbox summary, group topic counts, and the chat-only
-- Realtime publication.
-- Runs in BEGIN ... ROLLBACK on a DISPOSABLE database (supabase/tests/run_session_chat_db_tests.sh).

\set QUIET on
\pset tuples_only on
\pset format unaligned
begin;

create function pg_temp.act(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(current_setting('test.' || p_user, true), ''), true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', current_setting('test.' || p_user, true), 'role', 'authenticated', 'aal', 'aal1')::text, true);
end $$;
create function pg_temp.nobody() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '{}', true);
end $$;
create function pg_temp.id(p_name text) returns uuid language sql as $$ select current_setting('test.' || p_name)::uuid $$;
create function pg_temp.expect_error(p_sql text, p_pattern text) returns void language plpgsql as $$
begin
  execute p_sql;
  raise exception 'EXPECTED_ERROR_MISSING /%/ for: %', p_pattern, p_sql;
exception when others then
  if sqlerrm like 'EXPECTED_ERROR_MISSING%' then raise; end if;
  if sqlerrm !~* p_pattern then raise exception 'WRONG ERROR for: %  got "%" wanted /%/', p_sql, sqlerrm, p_pattern; end if;
end $$;
create function pg_temp.check(p_ok boolean, p_label text) returns void language plpgsql as $$
begin
  if p_ok is not true then raise exception 'ASSERTION FAILED: %', p_label; end if;
end $$;
grant execute on all functions in schema pg_temp to authenticated, anon, service_role;

-- A, B, C: ordinary members. W: active staff. I: staff, deactivated. X: platform admin.
do $$
declare
  n text;
  v uuid;
begin
  foreach n in array array['A', 'B', 'C', 'W', 'I', 'X'] loop
    v := gen_random_uuid();
    perform set_config('test.' || n, v::text, false);
    insert into auth.users (id, email) values (v, lower(n) || '@session-test.invalid');
    insert into public.profiles (id, full_name, email, theme, preferred_language)
    values (v, 'User ' || n, lower(n) || '@session-test.invalid', 'light', 'fr');
  end loop;
  update public.profiles set role = 'admin' where id = current_setting('test.X')::uuid;
  insert into public.workers (id, permissions, is_active) values
    (current_setting('test.W')::uuid, '["messages", "users"]'::jsonb, true),
    (current_setting('test.I')::uuid, '["messages"]'::jsonb, false);
  foreach n in array array['G1', 'G2', 'T1', 'T2', 'BZ1', 'BZ2'] loop
    perform set_config('test.' || n, gen_random_uuid()::text, false);
  end loop;
end $$;

-- ════════════════════════════════════════════════════════════════════════════════════════
-- 0. Shape and reach of the functions
-- ════════════════════════════════════════════════════════════════════════════════════════
select pg_temp.check(
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in ('session_pulse', 'session_bootstrap', 'messages_inbox', 'group_topic_message_counts')
      and p.prosecdef = false and p.provolatile = 's') = 4,
  'all four functions are SECURITY INVOKER and STABLE');
-- STABLE is what lets PostgREST serve them over GET, in a read-only transaction.

select pg_temp.check(not has_function_privilege('anon', 'public.session_pulse()', 'EXECUTE'), 'anon cannot call session_pulse');
select pg_temp.check(not has_function_privilege('anon', 'public.session_bootstrap()', 'EXECUTE'), 'anon cannot call session_bootstrap');
select pg_temp.check(not has_function_privilege('anon', 'public.messages_inbox()', 'EXECUTE'), 'anon cannot call messages_inbox');
select pg_temp.check(not has_function_privilege('anon', 'public.group_topic_message_counts(uuid)', 'EXECUTE'), 'anon cannot call group_topic_message_counts');
-- The PUBLIC pseudo-role is how anon usually keeps EXECUTE after a per-role revoke.
select pg_temp.check(
  not exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace,
         lateral aclexplode(p.proacl) acl
    where n.nspname = 'public'
      and p.proname in ('session_pulse', 'session_bootstrap', 'messages_inbox', 'group_topic_message_counts')
      and acl.grantee = 0 and acl.privilege_type = 'EXECUTE'),
  'PUBLIC holds no EXECUTE on any of them');
select pg_temp.check(has_function_privilege('authenticated', 'public.session_pulse()', 'EXECUTE'), 'authenticated can call session_pulse');
select pg_temp.check(has_function_privilege('authenticated', 'public.session_bootstrap()', 'EXECUTE'), 'authenticated can call session_bootstrap');
select pg_temp.check(has_function_privilege('authenticated', 'public.messages_inbox()', 'EXECUTE'), 'authenticated can call messages_inbox');
select pg_temp.check(has_function_privilege('authenticated', 'public.group_topic_message_counts(uuid)', 'EXECUTE'), 'authenticated can call group_topic_message_counts');

set local role anon;
select pg_temp.expect_error($q$select public.session_pulse()$q$, 'permission denied');
select pg_temp.expect_error($q$select public.session_bootstrap()$q$, 'permission denied');
select pg_temp.expect_error($q$select * from public.messages_inbox()$q$, 'permission denied');
reset role;

select pg_temp.check(
  (select count(*) from pg_indexes where schemaname = 'public'
    and indexname in ('admin_user_messages_unread_idx', 'notifications_unread_idx')
    and indexdef ilike '%where (is_read = false)%') = 2,
  'both unread indexes exist and are partial');

-- ════════════════════════════════════════════════════════════════════════════════════════
-- 1. session_pulse
-- ════════════════════════════════════════════════════════════════════════════════════════
select pg_temp.act('A'); set local role authenticated;
select pg_temp.check(public.session_pulse() = '{"unread_messages": false, "unread_notifications": false, "pending_compliance": false}'::jsonb,
  'a quiet account reports three falses');
reset role;

-- A signed-in role with no account in the token gets nothing back, not somebody's flags.
select pg_temp.nobody(); set local role authenticated;
select pg_temp.check(public.session_pulse() is null, 'no account in the token -> null');
select pg_temp.check(public.session_bootstrap() is null, 'no account in the token -> null bootstrap');
reset role;

-- ── messages ───────────────────────────────────────────────────────────────────────────
-- What A SENT, still unread by B, is B's unread — never A's.
insert into public.direct_messages (sender_id, receiver_id, content, is_read) values (pg_temp.id('A'), pg_temp.id('B'), 'A to B', false);
select pg_temp.act('A'); set local role authenticated;
select pg_temp.check((public.session_pulse() ->> 'unread_messages')::boolean = false, 'a message A sent does not light A''s badge');
reset role;
select pg_temp.act('B'); set local role authenticated;
select pg_temp.check((public.session_pulse() ->> 'unread_messages')::boolean, 'an unread direct message lights the receiver''s badge');
reset role;
-- C is not part of that conversation at all.
select pg_temp.act('C'); set local role authenticated;
select pg_temp.check((public.session_pulse() ->> 'unread_messages')::boolean = false, 'a third account sees nothing of it');
reset role;
-- Read it: the badge goes out.
update public.direct_messages set is_read = true;
select pg_temp.act('B'); set local role authenticated;
select pg_temp.check((public.session_pulse() ->> 'unread_messages')::boolean = false, 'a read message does not light the badge');
reset role;
-- The support table counts too.
insert into public.admin_user_messages (sender_id, receiver_id, message, is_read) values (pg_temp.id('X'), pg_temp.id('B'), 'support to B', false);
select pg_temp.act('B'); set local role authenticated;
select pg_temp.check((public.session_pulse() ->> 'unread_messages')::boolean, 'an unread support message lights the badge');
reset role;
-- Staff with the messages permission can READ every support row (the table's policy says
-- so), but the pulse is about what is addressed to the caller.
select pg_temp.act('W'); set local role authenticated;
select pg_temp.check((select count(*) from public.admin_user_messages) = 1, 'staff can read the support row (precondition)');
select pg_temp.check((public.session_pulse() ->> 'unread_messages')::boolean = false, 'someone else''s support message does not light staff''s own badge');
reset role;
select pg_temp.act('X'); set local role authenticated;
select pg_temp.check((public.session_pulse() ->> 'unread_messages')::boolean = false, 'nor the admin''s');
reset role;

-- ── notifications ──────────────────────────────────────────────────────────────────────
insert into public.notifications (user_id, title, is_read, scheduled_for) values (pg_temp.id('A'), 'due later', false, now() + interval '2 days');
select pg_temp.act('A'); set local role authenticated;
-- This is the rule SECURITY INVOKER exists to inherit: the row is A's and unread, and A
-- still must not be told about it until it is due.
select pg_temp.check((public.session_pulse() ->> 'unread_notifications')::boolean = false, 'a notification scheduled for the future is not announced');
reset role;
insert into public.notifications (user_id, title, is_read, scheduled_for) values (pg_temp.id('A'), 'due already', false, now() - interval '1 minute');
select pg_temp.act('A'); set local role authenticated;
select pg_temp.check((public.session_pulse() ->> 'unread_notifications')::boolean, 'a due unread notification is announced');
reset role;
select pg_temp.act('B'); set local role authenticated;
select pg_temp.check((public.session_pulse() ->> 'unread_notifications')::boolean = false, 'A''s notification is not B''s');
reset role;
update public.notifications set is_read = true;
select pg_temp.act('A'); set local role authenticated;
select pg_temp.check((public.session_pulse() ->> 'unread_notifications')::boolean = false, 'read notifications do not announce');
reset role;
-- A notification for a business page A owns (no user_id) is visible to A under the
-- business-owner policy, but it is not what the bell counts.
insert into public.business_profiles (id, owner_id, name) values (pg_temp.id('BZ1'), pg_temp.id('A'), 'A''s page');
insert into public.notifications (business_id, title, is_read) values (pg_temp.id('BZ1'), 'for the page', false);
select pg_temp.act('A'); set local role authenticated;
select pg_temp.check((select count(*) from public.notifications where business_id = pg_temp.id('BZ1')) = 1, 'the owner can read the page''s notification (precondition)');
select pg_temp.check((public.session_pulse() ->> 'unread_notifications')::boolean = false, 'a business-page notification does not light the personal bell');
reset role;

-- ── compliance ─────────────────────────────────────────────────────────────────────────
insert into public.compliance_demands (user_id, demand_type, status) values (pg_temp.id('B'), 'photo', 'pending');
select pg_temp.act('B'); set local role authenticated;
select pg_temp.check((public.session_pulse() ->> 'pending_compliance')::boolean, 'a pending demand is reported to its subject');
reset role;
select pg_temp.act('A'); set local role authenticated;
select pg_temp.check((public.session_pulse() ->> 'pending_compliance')::boolean = false, 'and to nobody else');
reset role;
-- The admin can READ every demand; the pulse still answers for the admin's own account.
select pg_temp.act('X'); set local role authenticated;
select pg_temp.check((select count(*) from public.compliance_demands) = 1, 'the admin can read the demand (precondition)');
select pg_temp.check((public.session_pulse() ->> 'pending_compliance')::boolean = false, 'someone else''s demand does not lock the admin');
reset role;
update public.compliance_demands set status = 'fulfilled';
select pg_temp.act('B'); set local role authenticated;
select pg_temp.check((public.session_pulse() ->> 'pending_compliance')::boolean = false, 'a fulfilled demand no longer reports');
reset role;

-- ════════════════════════════════════════════════════════════════════════════════════════
-- 2. session_bootstrap
-- ════════════════════════════════════════════════════════════════════════════════════════
select pg_temp.act('A'); set local role authenticated;
select pg_temp.check((public.session_bootstrap() -> 'profile' ->> 'id')::uuid = pg_temp.id('A'), 'bootstrap returns the caller''s own profile');
-- The private columns are the reason the profile comes from profiles_private.
select pg_temp.check(public.session_bootstrap() -> 'profile' ->> 'email' = 'a@session-test.invalid', 'with its private columns');
select pg_temp.expect_error($q$select email from public.profiles limit 1$q$, 'permission denied');
select pg_temp.check(public.session_bootstrap() -> 'profile' ->> 'theme' = 'light', 'theme rides along');
select pg_temp.check(public.session_bootstrap() -> 'profile' ->> 'preferred_language' = 'fr', 'language rides along');
select pg_temp.check(public.session_bootstrap() -> 'worker' = 'null'::jsonb, 'a member is not staff');
select pg_temp.check(public.session_bootstrap() -> 'pulse' = public.session_pulse(), 'the pulse inside is the pulse');
select pg_temp.check((select array_agg(k order by k) from jsonb_object_keys(public.session_bootstrap()) k) = array['profile', 'pulse', 'worker'], 'exactly three keys');
reset role;

select pg_temp.act('W'); set local role authenticated;
select pg_temp.check(public.session_bootstrap() -> 'worker' = '{"permissions": ["messages", "users"]}'::jsonb, 'active staff get their permissions');
-- An active worker can read EVERY row of profiles_private. Without the function's own
-- "this account only" predicate that subquery would return many rows and fail outright.
select pg_temp.check((select count(*) from public.profiles_private) = 6, 'staff can read all private profiles (precondition)');
select pg_temp.check((public.session_bootstrap() -> 'profile' ->> 'id')::uuid = pg_temp.id('W'), 'staff still get their own profile, and only it');
reset role;

select pg_temp.act('I'); set local role authenticated;
select pg_temp.check(public.session_bootstrap() -> 'worker' = 'null'::jsonb, 'deactivated staff are not staff');
reset role;

select pg_temp.act('X'); set local role authenticated;
select pg_temp.check((select count(*) from public.profiles_private) = 6, 'the admin can read all private profiles (precondition)');
select pg_temp.check((public.session_bootstrap() -> 'profile' ->> 'id')::uuid = pg_temp.id('X'), 'the admin gets the admin''s own profile');
select pg_temp.check((select count(*) from public.workers) = 2, 'the admin can read every worker row (precondition)');
select pg_temp.check(public.session_bootstrap() -> 'worker' = 'null'::jsonb, 'and is not reported as a worker');
reset role;

-- ════════════════════════════════════════════════════════════════════════════════════════
-- 3. messages_inbox
--    The same fixture, with the same expected answers, is asserted against the browser's
--    fallback derivation in src/lib/inboxSummary.test.ts. Change one, change both.
-- ════════════════════════════════════════════════════════════════════════════════════════
delete from public.direct_messages;
delete from public.admin_user_messages;

insert into public.direct_messages (sender_id, receiver_id, content, created_at, business_id, is_read) values
  -- A <-> B: three messages. The OLDEST names BZ1, a later one names BZ2: BZ1 wins.
  (pg_temp.id('A'), pg_temp.id('B'), 'first, about BZ1',  '2026-01-01T10:00:00Z', pg_temp.id('BZ1'), true),
  (pg_temp.id('B'), pg_temp.id('A'), 'second, about BZ2', '2026-01-02T10:00:00Z', pg_temp.id('BZ2'), false),
  (pg_temp.id('B'), pg_temp.id('A'), 'third',             '2026-01-03T10:00:00Z', null,              false),
  -- A <-> C: A wrote last; C has not read it. That is C's unread, not A's.
  (pg_temp.id('C'), pg_temp.id('A'), 'from C, read',      '2026-01-04T10:00:00Z', null,              true),
  (pg_temp.id('A'), pg_temp.id('C'), 'A replies to C',    '2026-01-05T10:00:00Z', null,              false),
  -- B <-> C: nothing to do with A.
  (pg_temp.id('B'), pg_temp.id('C'), 'private B to C',    '2026-01-06T10:00:00Z', null,              false);
insert into public.direct_messages (sender_id, receiver_id, content, created_at, is_read) values
  -- A row with no timestamp must never be picked as "the latest".
  (pg_temp.id('B'), pg_temp.id('A'), 'no timestamp', null, true);
insert into public.admin_user_messages (sender_id, receiver_id, message, created_at, is_read) values
  -- A <-> X (support): spans BOTH tables; the support-table row is the newest overall.
  (pg_temp.id('A'), pg_temp.id('X'), 'help please',       '2026-01-07T10:00:00Z', true),
  (pg_temp.id('X'), pg_temp.id('A'), 'support answers',   '2026-01-08T10:00:00Z', false);
insert into public.direct_messages (sender_id, receiver_id, content, created_at, is_read) values
  (pg_temp.id('X'), pg_temp.id('A'), 'older, direct table', '2026-01-06T12:00:00Z', false);

select pg_temp.act('A'); set local role authenticated;
select pg_temp.check((select count(*) from public.messages_inbox()) = 3, 'A has three conversations');
select pg_temp.check(
  (select array_agg(other_id) from public.messages_inbox()) = array[pg_temp.id('X'), pg_temp.id('C'), pg_temp.id('B')],
  'newest conversation first');
select pg_temp.check(
  (select last_message = 'support answers' and last_message_at = '2026-01-08T10:00:00Z' and unread_count = 2 and business_id is null
     from public.messages_inbox() where other_id = pg_temp.id('X')),
  'support: latest across both tables, unread counted across both');
select pg_temp.check(
  (select last_message = 'A replies to C' and unread_count = 0 and business_id is null
     from public.messages_inbox() where other_id = pg_temp.id('C')),
  'C: what A sent and C has not read is not A''s unread');
select pg_temp.check(
  (select last_message = 'third' and last_message_at = '2026-01-03T10:00:00Z' and unread_count = 2 and business_id = pg_temp.id('BZ1')
     from public.messages_inbox() where other_id = pg_temp.id('B')),
  'B: the untimed row is not the latest; the business page is the OLDEST one named');
reset role;

select pg_temp.act('C'); set local role authenticated;
select pg_temp.check(
  (select array_agg(other_id) from public.messages_inbox()) = array[pg_temp.id('B'), pg_temp.id('A')],
  'C sees C''s own two conversations');
select pg_temp.check(
  (select unread_count = 1 from public.messages_inbox() where other_id = pg_temp.id('A')),
  'C''s unread from A');
reset role;

-- An admin can READ every support message. The inbox is still the admin's own.
select pg_temp.act('X'); set local role authenticated;
select pg_temp.check(
  (select array_agg(other_id) from public.messages_inbox()) = array[pg_temp.id('A')],
  'the admin''s inbox lists only the admin''s own conversations');
reset role;
-- Staff with the messages permission can read A's support thread, and are in none.
select pg_temp.act('W'); set local role authenticated;
select pg_temp.check((select count(*) from public.admin_user_messages) = 2, 'staff can read the support thread (precondition)');
select pg_temp.check((select count(*) from public.messages_inbox()) = 0, 'and it is not in staff''s inbox');
reset role;

-- ════════════════════════════════════════════════════════════════════════════════════════
-- 4. group_topic_message_counts
-- ════════════════════════════════════════════════════════════════════════════════════════
insert into public.group_members (group_id, user_id) values (pg_temp.id('G1'), pg_temp.id('A')), (pg_temp.id('G2'), pg_temp.id('B'));
insert into public.messages (group_id, sender_id, user_id, text, topic_id) values
  (pg_temp.id('G1'), pg_temp.id('A'), pg_temp.id('A'), 'general 1', null),
  (pg_temp.id('G1'), pg_temp.id('A'), pg_temp.id('A'), 'general 2', null),
  (pg_temp.id('G1'), pg_temp.id('A'), pg_temp.id('A'), 'topic 1 a', pg_temp.id('T1')),
  (pg_temp.id('G1'), pg_temp.id('A'), pg_temp.id('A'), 'topic 1 b', pg_temp.id('T1')),
  (pg_temp.id('G1'), pg_temp.id('A'), pg_temp.id('A'), 'topic 1 c', pg_temp.id('T1')),
  (pg_temp.id('G1'), pg_temp.id('A'), pg_temp.id('A'), 'topic 2 a', pg_temp.id('T2')),
  (pg_temp.id('G2'), pg_temp.id('B'), pg_temp.id('B'), 'other group', null);

select pg_temp.act('A'); set local role authenticated;
select pg_temp.check((select count(*) from public.group_topic_message_counts(pg_temp.id('G1'))) = 3, 'one row per topic, general included');
select pg_temp.check((select message_count from public.group_topic_message_counts(pg_temp.id('G1')) where topic_id is null) = 2, 'general channel counted under a null topic');
select pg_temp.check((select message_count from public.group_topic_message_counts(pg_temp.id('G1')) where topic_id = pg_temp.id('T1')) = 3, 'topic 1');
select pg_temp.check((select message_count from public.group_topic_message_counts(pg_temp.id('G1')) where topic_id = pg_temp.id('T2')) = 1, 'topic 2');
-- A is not a member of G2: its messages are not A's to count.
select pg_temp.check((select count(*) from public.group_topic_message_counts(pg_temp.id('G2'))) = 0, 'a non-member counts nothing');
reset role;
select pg_temp.act('C'); set local role authenticated;
select pg_temp.check((select count(*) from public.group_topic_message_counts(pg_temp.id('G1'))) = 0, 'nor does an account in no group');
reset role;

-- ════════════════════════════════════════════════════════════════════════════════════════
-- 5. The Realtime publication carries chat tables only
-- ════════════════════════════════════════════════════════════════════════════════════════
select pg_temp.check(
  (select array_agg(tablename::text order by tablename) from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public')
  = array['admin_user_messages', 'direct_messages', 'group_topics', 'messages'],
  'supabase_realtime publishes the four chat tables and nothing else');

do $$ begin raise notice 'ALL SESSION AND CHAT READ TESTS PASSED'; end $$;
rollback;
