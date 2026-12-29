-- Relationships ("Namoro & Amizade") privacy — the rules of 20261005311000 (step A) and
-- 20261005312000 (step B), as executable checks, on the state after BOTH are applied.
-- Runs in BEGIN ... ROLLBACK on a DISPOSABLE database (supabase/tests/run_platform_db_tests.sh).
--
--   DISCOVERY   Who can be discovered: taking part, active, and not excluded for this viewer.
--   CONTACTS    The messaging number and the social handle reach another person only after mutual interest —
--               through no function before that, and through no direct read ever.
--   SILENCE     A refusal caused by a block reads exactly like "not in discovery".
--   MUTE        One-way: it hides the muted from the muter and changes nothing for the muted.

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
create function pg_temp.run(p_sql text) returns void language plpgsql as $$ begin execute p_sql; end $$;
create function pg_temp.error_of(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return null;
exception when others then
  return sqlerrm;
end $$;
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
-- The people a discovery or connections answer names, as the letters used below.
create function pg_temp.who(p_answer jsonb) returns text language sql as $$
  select coalesce(string_agg(n.name, ',' order by n.name), '')
    from jsonb_array_elements(p_answer) e
    join (values ('A'), ('B'), ('C'), ('N'), ('X'), ('K'), ('L'), ('M'), ('Q'), ('R')) as n(name)
      on pg_temp.id(n.name) = (e ->> 'user_id')::uuid
$$;
create function pg_temp.like_sql(p_from text, p_to text) returns text language sql as $$
  select format('insert into public.dating_likes (liker_id, liked_id) values (%L, %L) on conflict (liker_id, liked_id) do nothing',
                pg_temp.id(p_from), pg_temp.id(p_to))
$$;
grant execute on all functions in schema pg_temp to anon, authenticated, service_role;

-- A: the viewer.            B, C: take part.          N: has a row, does not take part.
-- X: takes part, banned.    K: has blocked A.         L: blocked by A.
-- M: muted by A.            Q: has muted A.           R: the one who sends too many interests.
do $$
declare
  n text;
  v uuid;
begin
  foreach n in array array['A', 'B', 'C', 'N', 'X', 'K', 'L', 'M', 'Q', 'R'] loop
    v := gen_random_uuid();
    perform set_config('test.' || n, v::text, false);
    insert into auth.users (id, email) values (v, lower(n) || '-' || left(v::text, 8) || '@dating-test.invalid');
    insert into public.profiles (id, full_name, bio, country) values (v, 'User ' || n, 'Bio ' || n, 'Angola');
    insert into public.dating_profiles (user_id, participating, looking_for, interests, whatsapp, instagram, updated_at)
    values (v, n <> 'N', 'both', array['viagens'], '+2449000' || n, 'handle_' || lower(n), now() - (ascii(n) || ' minutes')::interval);
  end loop;
  update public.profiles set status = 'banned', is_banned = true where id = pg_temp.id('X');
  insert into public.user_blocks (blocker_id, blocked_id, kind) values
    (pg_temp.id('K'), pg_temp.id('A'), 'block'),
    (pg_temp.id('A'), pg_temp.id('L'), 'block'),
    (pg_temp.id('A'), pg_temp.id('M'), 'mute'),
    (pg_temp.id('Q'), pg_temp.id('A'), 'mute');
end $$;

-- ── DISCOVERY ──────────────────────────────────────────────────────────────────────────────
select pg_temp.act('A'); set local role authenticated;
-- Not A (self), N (not taking part), X (banned), K (blocked A), L (blocked by A), M (muted
-- by A). Q muted A, which hides nothing from A.
select pg_temp.check(pg_temp.who(public.dating_discover()) = 'B,C,Q,R', 'discovery shows exactly who may be discovered: ' || pg_temp.who(public.dating_discover()));
select pg_temp.check(not exists (
  select 1 from jsonb_array_elements(public.dating_discover()) e
   where e ? 'whatsapp' or e ? 'instagram' or (e -> 'profile') ? 'whatsapp' or (e -> 'profile') ? 'instagram'),
  'discovery carries no contact field');
select pg_temp.check(not exists (
  select 1 from jsonb_array_elements(public.dating_discover()) e
   where e ? 'is_verified' or (e -> 'profile') ? 'is_verified' or e ? 'business_id' or (e -> 'profile') ? 'business_id'),
  'discovery carries no specialist badge');
select pg_temp.check(public.dating_discover()::text !~ '2449000' and public.dating_discover()::text !~ 'handle_',
  'discovery carries no contact value');
select pg_temp.check(jsonb_array_length(public.dating_discover(1, 0)) = 1, 'discovery is paged');
select pg_temp.check(pg_temp.who(public.dating_discover(1, 0)) <> pg_temp.who(public.dating_discover(1, 1)), 'the second page is another person');
select pg_temp.check(public.dating_discover(null, null) is not null and public.dating_discover(-5, -5) is not null, 'bad paging arguments do not fail');

-- ── CONTACTS: no direct read, ever ─────────────────────────────────────────────────────────
select pg_temp.check((select count(*) from public.dating_profiles) = 1, 'the table answers only for its owner');
select pg_temp.check((select count(*) from public.dating_profiles where user_id = pg_temp.id('B')) = 0, 'another participant''s row cannot be read');
select pg_temp.check((select whatsapp from public.dating_profiles where user_id = pg_temp.id('A')) = '+2449000A', 'the owner still reads their own contacts');
select pg_temp.check(public.dating_matches() = '[]'::jsonb, 'no connection before any interest');

-- ── INTERESTS ──────────────────────────────────────────────────────────────────────────────
select pg_temp.run(pg_temp.like_sql('A', 'B'));
select pg_temp.run(pg_temp.like_sql('A', 'B'));  -- sending it twice is not an error
select pg_temp.run(pg_temp.like_sql('A', 'C'));
select pg_temp.check((select count(*) from public.dating_likes where liker_id = pg_temp.id('A')) = 2, 'an interest is recorded once');
select pg_temp.expect_error(pg_temp.like_sql('A', 'N'), 'dating_unavailable');
select pg_temp.expect_error(pg_temp.like_sql('A', 'X'), 'dating_unavailable');
select pg_temp.expect_error(pg_temp.like_sql('A', 'K'), 'dating_unavailable');
select pg_temp.expect_error(pg_temp.like_sql('A', 'L'), 'dating_unavailable');
select pg_temp.expect_error(pg_temp.like_sql('C', 'B'), 'dating_forbidden');
select pg_temp.expect_error(pg_temp.like_sql('A', 'A'), 'dating_likes_no_self');
-- SILENCE: blocked by K reads exactly like N not taking part.
select pg_temp.check(pg_temp.error_of(pg_temp.like_sql('A', 'K')) = pg_temp.error_of(pg_temp.like_sql('A', 'N')),
  'a block gives the same answer as a profile that is not in discovery');
-- One-sided interest shows nothing: not a connection, and still no contacts.
select pg_temp.check(public.dating_matches() = '[]'::jsonb, 'one-sided interest is not a connection');
reset role;

-- B is told nothing about A's interest until B returns it.
select pg_temp.act('B'); set local role authenticated;
select pg_temp.check((select count(*) from public.dating_likes where liked_id = pg_temp.id('B')) = 0, 'an interest received is not readable');
select pg_temp.check(public.dating_matches() = '[]'::jsonb, 'B has no connection yet');
select pg_temp.run(pg_temp.like_sql('B', 'A'));
-- ── CONTACTS: after mutual interest, through the connections answer only ───────────────────
select pg_temp.check(pg_temp.who(public.dating_matches()) = 'A', 'mutual interest is a connection');
select pg_temp.check((public.dating_matches() -> 0 ->> 'whatsapp') = '+2449000A' and (public.dating_matches() -> 0 ->> 'instagram') = 'handle_a',
  'a connection carries the other person''s contacts');
select pg_temp.check((select count(*) from public.dating_profiles where user_id = pg_temp.id('A')) = 0, 'and still not through the table');
reset role;

select pg_temp.act('A'); set local role authenticated;
select pg_temp.check(pg_temp.who(public.dating_matches()) = 'B', 'A is connected to B and only B (C never answered)');
select pg_temp.check((public.dating_matches() -> 0 ->> 'whatsapp') = '+2449000B', 'A reads B''s contacts through the connection');
reset role;

-- Leaving discovery keeps the connection and takes the discovery fields back.
select pg_temp.act('B'); set local role authenticated;
update public.dating_profiles set participating = false where user_id = pg_temp.id('B');
reset role;
select pg_temp.act('A'); set local role authenticated;
select pg_temp.check(pg_temp.who(public.dating_matches()) = 'B', 'a connection survives the other person leaving discovery');
select pg_temp.check((public.dating_matches() -> 0 -> 'whatsapp') = 'null'::jsonb and (public.dating_matches() -> 0 -> 'instagram') = 'null'::jsonb
                 and (public.dating_matches() -> 0 -> 'interests') = '[]'::jsonb,
  'but their contacts and interests are withdrawn with it');
select pg_temp.check(pg_temp.who(public.dating_discover()) = 'C,Q,R', 'and they leave discovery');
reset role;
select pg_temp.act('B'); set local role authenticated;
update public.dating_profiles set participating = true where user_id = pg_temp.id('B');
reset role;

-- ── MUTE: one-way ──────────────────────────────────────────────────────────────────────────
select pg_temp.act('C'); set local role authenticated;
select pg_temp.run(pg_temp.like_sql('C', 'A'));
select pg_temp.check(pg_temp.who(public.dating_matches()) = 'A', 'C and A are connected');
reset role;
insert into public.user_blocks (blocker_id, blocked_id, kind) values (pg_temp.id('A'), pg_temp.id('C'), 'mute');
select pg_temp.act('A'); set local role authenticated;
select pg_temp.check(pg_temp.who(public.dating_matches()) = 'B', 'muting a connection removes it for the muter');
reset role;
select pg_temp.act('C'); set local role authenticated;
select pg_temp.check(pg_temp.who(public.dating_matches()) = 'A', 'and changes nothing for the muted');
reset role;

-- ── A block ends a connection for both ─────────────────────────────────────────────────────
insert into public.user_blocks (blocker_id, blocked_id, kind) values (pg_temp.id('B'), pg_temp.id('A'), 'block');
select pg_temp.act('A'); set local role authenticated;
select pg_temp.check(public.dating_matches() = '[]'::jsonb, 'a block removes the connection for the blocked person');
select pg_temp.check(pg_temp.who(public.dating_discover()) = 'Q,R', 'and the blocker from their discovery');
reset role;
select pg_temp.act('B'); set local role authenticated;
select pg_temp.check(public.dating_matches() = '[]'::jsonb, 'and for the blocker');
reset role;

-- ── How often: the sixty-first interest in an hour is refused ──────────────────────────────
-- (More people than one page of discovery holds, so the page cap can be seen below.)
do $$
declare
  v uuid;
begin
  for i in 1..210 loop
    v := gen_random_uuid();
    perform set_config('test.T' || i, v::text, false);
    insert into auth.users (id, email) values (v, 't' || i || '-' || left(v::text, 8) || '@dating-test.invalid');
    insert into public.profiles (id, full_name) values (v, 'Target ' || i);
    insert into public.dating_profiles (user_id, participating) values (v, true);
  end loop;
end $$;
select pg_temp.act('R'); set local role authenticated;
do $$
begin
  for i in 1..60 loop
    perform pg_temp.run(pg_temp.like_sql('R', 'T' || i));
  end loop;
end $$;
select pg_temp.expect_error(pg_temp.like_sql('R', 'T61'), 'rate_limited');
-- With more than 200 people in discovery, an absurd page size is capped, not obeyed.
select pg_temp.check(jsonb_array_length(public.dating_discover(1000000, 0)) = 200, 'one page of discovery is at most 200 people');
select pg_temp.check(jsonb_array_length(public.dating_discover(200, 200)) > 0, 'and the rest is on the next page');
reset role;

-- ── Privileges ─────────────────────────────────────────────────────────────────────────────
set local role anon;
select pg_temp.expect_error('select public.dating_discover()', 'permission denied');
select pg_temp.expect_error('select public.dating_matches()', 'permission denied');
reset role;
select pg_temp.check(not has_table_privilege('anon', 'public.dating_profiles', 'select, insert, update, delete'), 'anon holds nothing on dating_profiles');
select pg_temp.check(not has_table_privilege('anon', 'public.dating_likes', 'select, insert, update, delete'), 'anon holds nothing on dating_likes');
select pg_temp.check(not has_function_privilege('authenticated', 'public.dating_likes_guard_insert()', 'execute'), 'the interest guard is not callable');
select pg_temp.check(has_function_privilege('authenticated', 'public.dating_discover(integer, integer)', 'execute')
                 and has_function_privilege('authenticated', 'public.dating_matches()', 'execute'), 'signed-in users can discover and read their connections');

do $$ begin raise notice 'ALL RELATIONSHIPS PRIVACY TESTS PASSED'; end $$;
rollback;
