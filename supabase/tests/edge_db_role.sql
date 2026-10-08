-- The Worker's edge database role (migration 20261008160000_edge_db_role.sql).
--
-- What this proves, on a disposable database built by run_engagement_db_tests.sh — the
-- engagement shims, the real engagement functions, and a prelude that mirrors the production
-- catalog facts the shims lack (user_follows; the feed leaves and the per-viewer feed functions
-- as signature-only stubs with production's ACLs; the five functions that carry PUBLIC EXECUTE
-- in production, and no other) — with the migration applied TWICE:
--   1. The role is exactly what the migration says: login, no superuser / bypassrls / createrole
--      / createdb / replication / inherit, connection limit 12, the three timeouts, pg_catalog
--      search_path, no memberships, no password yet.
--   2. It can execute exactly the ten allowlisted functions — catalog-wide, not only the ten
--      named — and none of the five per-viewer functions; it holds no privilege on any table or
--      sequence in public, no CREATE on public, no USAGE on the platform schemas; a direct read
--      as the role is refused with 42501.
--   3. The two new fan-out functions: ascending keyset pages without overlap, the page size
--      clamped at 1 000, the count capped at p_cap, 22023 on an unknown source; callable by
--      service_role and the edge role only.
--   4. The queued engagement path works end to end AS THE EDGE ROLE on a direct session (no
--      PostgREST, no JWT claims): a two-message batch is applied, receipts and deltas written,
--      the budget charged to the message's viewer (auth.uid() resolved inside the batch), the
--      replay answers duplicate, the caller identity is restored, and fold / rescore / prune
--      run as the role too; the direct path and the per-viewer budget are refused with 42501.
--   5. The PUBLIC-EXECUTE sweep: the five functions lost PUBLIC, anon / authenticated /
--      service_role kept EXECUTE, the edge role has none; the global default function ACL the
--      migration adds keeps PUBLIC off a function created afterwards (the PostgREST roles keep
--      their per-schema defaults), so the edge role cannot execute it; and the per-schema row
--      that pairs with it in extensions (the prelude creates the schema as production has it)
--      keeps a function created THERE executable by the PostgREST roles — as PUBLIC let them
--      before — and never by the edge role.
--   6. Extension-owned functions the role can reach belong to pg_trgm or pg_net and to nothing
--      else (vacuous here, where neither is installed; real in the production rehearsal).
--
-- What only production proves (the live begin … rollback rehearsal): the bodies of the stubbed
-- feed functions, the 31 pg_trgm functions and pg_net's objects (extension-owned, reachable by
-- every role through PUBLIC grants postgres cannot revoke), the 49 postgres-owned extension
-- functions (pgcrypto, uuid-ossp, pg_stat_statements) the pairing exists for, and
-- `set role himmih_edge` from a non-superuser postgres (see the membership grant below).
--
-- Runs in BEGIN ... ROLLBACK on a DISPOSABLE database (supabase/tests/run_engagement_db_tests.sh).

\set QUIET on
\pset tuples_only on
\pset format unaligned
begin;
-- Production sessions run in UTC; the day a counter lands on depends on it.
set local timezone = 'UTC';

create function pg_temp.check(p_ok boolean, p_label text) returns void language plpgsql as $$
begin
  if p_ok is not true then raise exception 'ASSERTION FAILED: %', p_label; end if;
end $$;
create function pg_temp.expect_sqlstate(p_sql text, p_state text) returns void language plpgsql as $$
begin
  execute p_sql;
  raise exception 'EXPECTED_ERROR_MISSING % for: %', p_state, p_sql;
exception when others then
  if sqlerrm like 'EXPECTED_ERROR_MISSING%' then raise; end if;
  if sqlstate <> p_state then
    raise exception 'WRONG SQLSTATE for: %  got % (%) wanted %', p_sql, sqlstate, sqlerrm, p_state;
  end if;
end $$;
create function pg_temp.id(p_name text) returns uuid language sql as $$ select current_setting('test.' || p_name)::uuid $$;
-- A fixture person = an auth.users row (production's on_auth_user_created trigger creates the
-- profile from it with `on conflict do nothing`; the disposable shim has no trigger but its
-- profiles.id references auth.users) + a profile upsert that names it. Works in both worlds.
create function pg_temp.people(p_ids uuid[], p_label text) returns uuid[] language plpgsql as $$
begin
  insert into auth.users (id, email)
  select x, 'edge-' || replace(x::text, '-', '') || '@edge-test.invalid' from unnest(p_ids) x;
  insert into public.profiles (id, full_name)
  select x, p_label || ' ' || ord from unnest(p_ids) with ordinality as t(x, ord)
  on conflict (id) do update set full_name = excluded.full_name;
  return p_ids;
end $$;
create function pg_temp.people(p_count integer, p_label text) returns uuid[] language plpgsql as $$
declare
  ids uuid[];
begin
  select array_agg(gen_random_uuid()) into ids from generate_series(1, p_count);
  return pg_temp.people(ids, p_label);
end $$;
-- Runs one statement the way Hyperdrive's session runs it: as the edge role, with the
-- role's search_path (pg_catalog only — every reference must be schema-qualified, as the
-- Worker's SQL is), and returns its single value as jsonb. On an error the subtransaction of
-- the caller's exception block restores the role.
create function pg_temp.as_edge(p_sql text) returns jsonb language plpgsql as $$
declare
  v jsonb;
begin
  execute 'set local role himmih_edge';
  execute 'set local search_path = pg_catalog';
  execute p_sql into v;
  execute 'reset role';
  execute 'reset search_path';
  return v;
end $$;
grant execute on all functions in schema pg_temp to himmih_edge, authenticated, anon, service_role;

-- `set role` needs membership unless the session user is a superuser (the disposable database).
-- Production's postgres is CREATEROLE, not superuser; as the role's creator it holds ADMIN on
-- it (PG 16+ gives the creator ADMIN with SET false), so it can grant itself membership for this
-- rolled-back transaction. Nothing of this reaches the role's own privileges.
do $$
begin
  if not (select rolsuper from pg_roles where rolname = current_user) then
    execute format('grant himmih_edge to %I', current_user);
  end if;
end $$;

-- ════════════════════════════════════════════════════════════════════════════════════════
-- 1. The role
-- ════════════════════════════════════════════════════════════════════════════════════════
do $$
declare
  r pg_roles%rowtype;
begin
  select * into r from pg_roles where rolname = 'himmih_edge';
  perform pg_temp.check(found, 'the role exists');
  perform pg_temp.check(r.rolcanlogin, 'it can log in');
  perform pg_temp.check(not r.rolsuper and not r.rolbypassrls and not r.rolcreaterole and not r.rolcreatedb and not r.rolreplication,
    'nosuperuser, nobypassrls, nocreaterole, nocreatedb, noreplication');
  perform pg_temp.check(not r.rolinherit, 'noinherit');
  perform pg_temp.check(r.rolconnlimit = 12, format('connection limit 12 (got %s)', r.rolconnlimit));
  perform pg_temp.check('statement_timeout=30s' = any (r.rolconfig), format('statement_timeout 30s (%s)', r.rolconfig));
  perform pg_temp.check('lock_timeout=5s' = any (r.rolconfig), 'lock_timeout 5s');
  perform pg_temp.check('idle_in_transaction_session_timeout=10s' = any (r.rolconfig), 'idle_in_transaction_session_timeout 10s');
  perform pg_temp.check('search_path=pg_catalog' = any (r.rolconfig), format('search_path pg_catalog (%s)', r.rolconfig));
  perform pg_temp.check('application_name=himmih-edge' = any (r.rolconfig), 'application_name himmih-edge');
  perform pg_temp.check(not exists (select 1 from pg_auth_members where member = r.oid), 'member of no role');
  if (select rolsuper from pg_roles where rolname = current_user) then
    perform pg_temp.check((select rolpassword is null from pg_authid where rolname = 'himmih_edge'),
      'no password until the verifier is set out of band (fail-closed)');
  end if;
end $$;

-- ════════════════════════════════════════════════════════════════════════════════════════
-- 2. Exactly the ten functions, nothing else
-- ════════════════════════════════════════════════════════════════════════════════════════
do $$
declare
  allowed text[] := array[
    'public.shorts_ingest_engagement_batch(jsonb, integer)',
    'public.shorts_fold_counter_deltas(integer)',
    'public.shorts_rescore_pending_apply(integer)',
    'public.engagement_prune(integer)',
    'public.feed_ranker_settings()',
    'public.feed_pool_posts(integer)',
    'public.feed_pool_stories(integer)',
    'public.feed_pool_shorts_viral(integer)',
    'public.feed_follower_count(text, uuid, integer)',
    'public.feed_follower_page(text, uuid, uuid, integer)'];
  denied text[] := array[
    'public.feed_viewer_vector()',
    'public.feed_page_overlay(uuid[], uuid[])',
    'public.feed_hydrate_posts(uuid[])',
    'public.shorts_record_engagement(uuid, jsonb, text)',
    'public.shorts_check_rate_limit_at(text, integer, integer, timestamptz)'];
  s text;
  leaks text;
  executable integer;
begin
  foreach s in array allowed loop
    perform pg_temp.check(to_regprocedure(s) is not null, format('%s exists', s));
    perform pg_temp.check(has_function_privilege('himmih_edge', s, 'EXECUTE'), format('himmih_edge may execute %s', s));
  end loop;
  foreach s in array denied loop
    perform pg_temp.check(to_regprocedure(s) is not null, format('%s exists (the prelude mirrors production)', s));
    perform pg_temp.check(not has_function_privilege('himmih_edge', s, 'EXECUTE'), format('himmih_edge may NOT execute %s', s));
  end loop;
  -- Catalog-wide: no other non-extension function in public is executable by the role, so a
  -- grant that leaked through PUBLIC or a stray `grant … to himmih_edge` is caught by name.
  select string_agg(p.oid::regprocedure::text, ', '), count(*) into leaks, executable
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and not exists (select 1 from pg_depend d where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e')
     and has_function_privilege('himmih_edge', p.oid, 'EXECUTE')
     and not exists (select 1 from unnest(allowed) a where to_regprocedure(a)::oid = p.oid);
  perform pg_temp.check(leaks is null, format('no other public function is executable by himmih_edge (%s)', leaks));
  select count(*) into executable
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and not exists (select 1 from pg_depend d where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e')
     and has_function_privilege('himmih_edge', p.oid, 'EXECUTE');
  perform pg_temp.check(executable = 10, format('exactly ten functions in public are executable (got %s)', executable));
  -- The ten are what the Worker expects them to be: SECURITY DEFINER with a pinned search_path.
  perform pg_temp.check(
    (select bool_and(p.prosecdef and p.proconfig::text like '%search_path=%') from pg_proc p where p.oid = any (array(select to_regprocedure(a)::oid from unnest(allowed) a))),
    'every allowlisted function is SECURITY DEFINER with a pinned search_path');
end $$;

-- No relation, no CREATE, no other schema.
select pg_temp.check((select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind in ('r', 'p')) >= 15,
  'the catalog holds the real tables, so the next checks cover something');
-- (The relations are selected first — offset 0 — so the planner cannot push the privilege
-- calls into the pg_class scan, where has_sequence_privilege would meet a toast table.)
select pg_temp.check(not exists (
    select 1 from (select c.oid from pg_class c join pg_namespace n on n.oid = c.relnamespace
                    where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm', 'f') offset 0) r
     where has_table_privilege('himmih_edge', r.oid, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')),
  'no privilege on any table or view in public');
select pg_temp.check((select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'S') >= 1,
  'public holds at least one sequence, so the next check covers something');
select pg_temp.check(not exists (
    select 1 from (select c.oid from pg_class c join pg_namespace n on n.oid = c.relnamespace
                    where n.nspname = 'public' and c.relkind = 'S' offset 0) r
     where has_sequence_privilege('himmih_edge', r.oid, 'USAGE, SELECT, UPDATE')),
  'no privilege on any sequence in public');
select pg_temp.check(has_schema_privilege('himmih_edge', 'public', 'USAGE') and not has_schema_privilege('himmih_edge', 'public', 'CREATE'),
  'USAGE but no CREATE on public');
do $$
declare
  s text;
begin
  foreach s in array array['auth', 'storage', 'extensions', 'vault', 'graphql_public'] loop
    if exists (select 1 from pg_namespace where nspname = s) then
      perform pg_temp.check(not has_schema_privilege('himmih_edge', s, 'USAGE'), format('no USAGE on schema %s', s));
    end if;
  end loop;
  perform pg_temp.check(exists (select 1 from pg_namespace where nspname = 'auth'), 'the auth schema exists here, so that check was real');
end $$;

-- A direct read as the role: refused, not empty.
select pg_temp.expect_sqlstate($$select pg_temp.as_edge('select to_jsonb(count(*)) from public.user_follows')$$, '42501');
select pg_temp.expect_sqlstate($$select pg_temp.as_edge('select to_jsonb(count(*)) from public.business_followers')$$, '42501');
select pg_temp.expect_sqlstate($$select pg_temp.as_edge('select to_jsonb(count(*)) from public.shorts')$$, '42501');
select pg_temp.expect_sqlstate($$select pg_temp.as_edge('select to_jsonb(count(*)) from public.engagement_ingest_receipts')$$, '42501');
select pg_temp.expect_sqlstate($$select pg_temp.as_edge('select to_jsonb(count(*)) from auth.users')$$, '42501');
select pg_temp.expect_sqlstate($$select pg_temp.as_edge($e$with w as (insert into public.user_follows (follower_id, followed_id) values (gen_random_uuid(), gen_random_uuid()) returning 1) select to_jsonb(count(*)) from w$e$)$$, '42501');
select pg_temp.expect_sqlstate($$select pg_temp.as_edge($e$with w as (delete from public.engagement_ingest_receipts returning 1) select to_jsonb(count(*)) from w$e$)$$, '42501');
select pg_temp.check(current_user <> 'himmih_edge', 'the session is back to its own role after the refusals');

-- ════════════════════════════════════════════════════════════════════════════════════════
-- 3. The fan-out's follower functions, as the edge role
-- ════════════════════════════════════════════════════════════════════════════════════════
do $$
declare
  celeb uuid := gen_random_uuid();
  nobody uuid := gen_random_uuid();
  page uuid := gen_random_uuid();
begin
  perform set_config('test.CELEB', celeb::text, false);
  perform set_config('test.NOBODY', nobody::text, false);
  perform set_config('test.PAGE', page::text, false);
  -- Every follower is a real person: production's user_follows and business_followers carry
  -- foreign keys to profiles (found in the live begin … rollback rehearsal of 2026-10-08; the
  -- disposable shim mirrors them), and the shim's profiles.id references auth.users. So each
  -- fixture person is an auth.users row (production's trigger creates the profile from it, with
  -- `on conflict do nothing`; the shim has no trigger) plus a profile upsert that names it.
  perform pg_temp.people(array[celeb, nobody], 'Edge person');
  -- 1 200 followers: more than one page, fewer than the default count cap.
  insert into public.user_follows (follower_id, followed_id)
  select id, celeb from unnest(pg_temp.people(1200, 'Edge follower')) id;
  -- Other people's follows must never leak into the page.
  insert into public.user_follows (follower_id, followed_id)
  select a[i], b[i] from (select pg_temp.people(5, 'Edge bystander a') as a, pg_temp.people(5, 'Edge bystander b') as b) t, generate_series(1, 5) i;
  insert into public.business_profiles (id, name) values (page, 'Page');
  insert into public.business_followers (business_id, user_id)
  select page, id from unnest(pg_temp.people(3, 'Edge page follower')) id;
end $$;

create function pg_temp.page(p_source text, p_id uuid, p_after uuid, p_limit text) returns jsonb language plpgsql as $$
begin
  -- The exact shape worker/db/hyperdrive.ts sends: one row, one column, the page as an array.
  return pg_temp.as_edge(format('select to_jsonb(array_agg(r)) from public.feed_follower_page(%L, %L::uuid, %L::uuid, %s) r',
    p_source, p_id, p_after, p_limit));
end $$;
create function pg_temp.count_of(p_source text, p_id uuid, p_cap text) returns jsonb language plpgsql as $$
begin
  return pg_temp.as_edge(format('select to_jsonb(public.feed_follower_count(%L, %L::uuid, %s))', p_source, p_id, p_cap));
end $$;

do $$
declare
  p1 jsonb;
  p2 jsonb;
  ids uuid[];
  last_id uuid;
begin
  p1 := pg_temp.page('user', pg_temp.id('CELEB'), null, '1000');
  perform pg_temp.check(jsonb_array_length(p1) = 1000, format('the first page holds 1 000 (got %s)', jsonb_array_length(p1)));
  select array_agg(x::uuid order by ord) into ids from jsonb_array_elements_text(p1) with ordinality as t(x, ord);
  perform pg_temp.check(ids = (select array_agg(x order by x) from unnest(ids) x), 'followers come in ascending uuid order');
  perform pg_temp.check((select count(distinct x) from unnest(ids) x) = 1000, 'no duplicate inside a page');
  perform pg_temp.check((select bool_and(exists (select 1 from public.user_follows f where f.followed_id = pg_temp.id('CELEB') and f.follower_id = x)) from unnest(ids) x),
    'every id on the page follows the subject (nobody else''s follows leak in)');
  last_id := ids[1000];

  p2 := pg_temp.page('user', pg_temp.id('CELEB'), last_id, '1000');
  perform pg_temp.check(jsonb_array_length(p2) = 200, format('the second page holds the remaining 200 (got %s)', jsonb_array_length(p2)));
  perform pg_temp.check(not exists (select 1 from jsonb_array_elements_text(p2) x where x::uuid = any (ids)), 'no overlap between the pages');
  -- (uuid has no min/max aggregate: order and take the ends.)
  perform pg_temp.check((select x::uuid from jsonb_array_elements_text(p2) x order by x::uuid limit 1) > last_id, 'the second page starts after the first page''s last id');
  perform pg_temp.check(pg_temp.page('user', pg_temp.id('CELEB'), (select x::uuid from jsonb_array_elements_text(p2) x order by x::uuid desc limit 1), '1000') is null,
    'after the last follower there is no page (array_agg of nothing is null)');

  perform pg_temp.check(jsonb_array_length(pg_temp.page('user', pg_temp.id('CELEB'), null, '5000')) = 1000, 'p_limit above 1 000 is clamped to 1 000');
  perform pg_temp.check(jsonb_array_length(pg_temp.page('user', pg_temp.id('CELEB'), null, '0')) = 1, 'p_limit below 1 is raised to 1');
  perform pg_temp.check(jsonb_array_length(pg_temp.page('user', pg_temp.id('CELEB'), null, 'null::integer')) = 1000, 'a null p_limit means 1 000');
  perform pg_temp.check(jsonb_array_length(pg_temp.page('user', pg_temp.id('CELEB'), null, '7')) = 7, 'a small page is honoured');
  perform pg_temp.check(pg_temp.page('user', pg_temp.id('NOBODY'), null, '1000') is null, 'a subject nobody follows has no page');

  p1 := pg_temp.page('business', pg_temp.id('PAGE'), null, '1000');
  perform pg_temp.check(jsonb_array_length(p1) = 3, 'business followers are paged the same way');
  perform pg_temp.check(jsonb_array_length(pg_temp.page('business', pg_temp.id('PAGE'), (p1->>0)::uuid, '1000')) = 2, 'keyset paging works for businesses too');

  perform pg_temp.check(pg_temp.count_of('user', pg_temp.id('CELEB'), 'null::integer') = '1200'::jsonb, 'the default cap (10 001) counts all 1 200');
  perform pg_temp.check(pg_temp.count_of('user', pg_temp.id('CELEB'), '100') = '100'::jsonb, 'the count stops at p_cap');
  perform pg_temp.check(pg_temp.count_of('user', pg_temp.id('CELEB'), '1200') = '1200'::jsonb, 'a cap equal to the size counts everything');
  perform pg_temp.check(pg_temp.count_of('user', pg_temp.id('CELEB'), '0') = '1'::jsonb, 'p_cap below 1 is raised to 1');
  perform pg_temp.check(pg_temp.count_of('user', pg_temp.id('NOBODY'), '10001') = '0'::jsonb, 'zero for a subject nobody follows');
  perform pg_temp.check(pg_temp.count_of('business', pg_temp.id('PAGE'), '10001') = '3'::jsonb, 'business count');
  perform pg_temp.check(pg_temp.count_of('business', pg_temp.id('PAGE'), '2') = '2'::jsonb, 'business count capped');
end $$;

select pg_temp.expect_sqlstate($$select pg_temp.page('nope', pg_temp.id('CELEB'), null, '10')$$, '22023');
select pg_temp.expect_sqlstate($$select pg_temp.count_of('nope', pg_temp.id('CELEB'), '10')$$, '22023');
select pg_temp.expect_sqlstate($$select pg_temp.page(null, pg_temp.id('CELEB'), null, '10')$$, '22023');

-- Reach: the PostgREST transport (service_role) and the edge role only.
select pg_temp.check(
  has_function_privilege('service_role', 'public.feed_follower_page(text, uuid, uuid, integer)', 'EXECUTE')
  and has_function_privilege('service_role', 'public.feed_follower_count(text, uuid, integer)', 'EXECUTE'),
  'service_role can call both fan-out functions');
select pg_temp.check(
  not has_function_privilege('authenticated', 'public.feed_follower_page(text, uuid, uuid, integer)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.feed_follower_page(text, uuid, uuid, integer)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.feed_follower_count(text, uuid, integer)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.feed_follower_count(text, uuid, integer)', 'EXECUTE'),
  'client roles cannot page anyone''s followers');
select pg_temp.check(
  not exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace, lateral aclexplode(p.proacl) acl
     where n.nspname = 'public' and p.proname in ('feed_follower_page', 'feed_follower_count')
       and acl.grantee = 0 and acl.privilege_type = 'EXECUTE'),
  'PUBLIC holds no EXECUTE on the fan-out functions');
select pg_temp.check(
  (select bool_and(p.prosecdef and p.provolatile = 's' and p.proconfig::text like '%search_path=%')
     from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('feed_follower_page', 'feed_follower_count')),
  'both are SECURITY DEFINER, STABLE, with a pinned search_path');

-- ════════════════════════════════════════════════════════════════════════════════════════
-- 4. The queued engagement path, end to end, as the edge role on a direct session
-- ════════════════════════════════════════════════════════════════════════════════════════
do $$
declare
  n text;
  v uuid;
  v_page uuid := gen_random_uuid();
begin
  foreach n in array array['OWNER', 'V1', 'V2'] loop
    v := gen_random_uuid();
    perform set_config('test.' || n, v::text, false);
    insert into auth.users (id, email) values (v, lower(n) || '@edge-test.invalid');
    -- Production's on_auth_user_created trigger has already created the profile (with
    -- `on conflict (id) do nothing`); the disposable shim has no such trigger. Both ways end
    -- with the name we want.
    insert into public.profiles (id, full_name) values (v, 'User ' || n)
      on conflict (id) do update set full_name = excluded.full_name;
  end loop;
  perform set_config('test.BIZ', v_page::text, false);
  insert into public.business_profiles (id, owner_id, name) values (v_page, pg_temp.id('OWNER'), 'Owner page');
  v := gen_random_uuid();
  perform set_config('test.E', v::text, false);
  -- video_path: production's shorts_published_requires_media CHECK wants media on a published
  -- Short (video_path + approved + published_at); found by the live rehearsal of 2026-10-08.
  insert into public.shorts (id, business_page_id, author_user_id, status, moderation_status, visibility, duration_seconds, published_at, video_path)
  values (v, v_page, pg_temp.id('OWNER'), 'published', 'approved', 'public', 20, now(), 'shorts/edge-test/' || v::text || '/video.mp4');
end $$;

-- One queue message, as worker/events/shortsEngagement.ts builds it.
create function pg_temp.msg(p_id uuid, p_viewer text, p_events jsonb) returns jsonb language sql as $$
  select jsonb_build_object('v', 1, 'kind', 'shorts.engagement', 'id', p_id, 'uid', pg_temp.id(p_viewer),
    'at', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'items', jsonb_build_array(jsonb_build_object('short_id', pg_temp.id('E'), 'surface', 'for_you', 'events', p_events)))
$$;
create function pg_temp.statuses(p_out jsonb) returns jsonb language sql as $$
  select coalesce(jsonb_object_agg(status, cnt), '{}'::jsonb)
    from (select r->>'status' as status, count(*) as cnt from jsonb_array_elements(p_out->'results') r group by 1) t;
$$;

do $$
declare
  m1 uuid := gen_random_uuid();
  m2 uuid := gen_random_uuid();
  batch jsonb;
  out1 jsonb;
begin
  batch := jsonb_build_array(
    pg_temp.msg(m1, 'V1', '[{"type":"impression"},{"type":"view","watch_ms":3000}]'),
    pg_temp.msg(m2, 'V2', '[{"type":"impression"}]'));
  perform pg_temp.check(current_setting('request.jwt.claim.sub', true) is null or current_setting('request.jwt.claim.sub', true) = '',
    'a direct session carries no JWT claim');

  -- The edge chunk: p_budget_ms 7 000 (the function caps there; the role allows 30 s).
  out1 := pg_temp.as_edge(format('select public.shorts_ingest_engagement_batch(%L::jsonb, 7000)', batch));
  perform pg_temp.check(pg_temp.statuses(out1) = '{"applied": 2}'::jsonb, format('both messages applied as himmih_edge (%s)', pg_temp.statuses(out1)));
  perform pg_temp.check((out1->>'processed')::integer = 2 and (out1->>'total')::integer = 2, 'processed = total = 2');
  perform pg_temp.check((select count(*) from public.engagement_ingest_receipts where event_id in (m1, m2)) = 2, 'two receipts written');
  perform pg_temp.check((select count(*) from public.short_counter_deltas where short_id = pg_temp.id('E')) = 1, 'one delta row for the Short and the day');
  perform pg_temp.check((select impressions = 2 and views = 1 and unique_viewers = 1 from public.short_counter_deltas where short_id = pg_temp.id('E')),
    'the delta holds 2 impressions, 1 view, 1 unique viewer');
  perform pg_temp.check((select count(*) from public.short_user_signals where short_id = pg_temp.id('E')) = 2, 'one signal row per viewer');
  perform pg_temp.check((select hits from public.shorts_rate_limits where user_id = pg_temp.id('V1') and bucket = 'short_events') = 1
                    and (select hits from public.shorts_rate_limits where user_id = pg_temp.id('V2') and bucket = 'short_events') = 1,
    'the budget was charged to each message''s viewer: auth.uid() resolved inside the batch through set_config');
  perform pg_temp.check((select impressions_count from public.shorts where id = pg_temp.id('E')) = 0, 'the shared counters are untouched until the fold');
  perform pg_temp.check(coalesce(current_setting('request.jwt.claim.sub', true), '') = '' and auth.uid() is null,
    'the caller identity was restored to what a direct session has: none');

  -- Replay (what the consumer does after a network error on an edge call it cannot read).
  out1 := pg_temp.as_edge(format('select public.shorts_ingest_engagement_batch(%L::jsonb, 7000)', batch));
  perform pg_temp.check(pg_temp.statuses(out1) = '{"duplicate": 2}'::jsonb, format('replaying the batch answers duplicate for each (%s)', pg_temp.statuses(out1)));
  perform pg_temp.check((select count(*) from public.short_counter_deltas where short_id = pg_temp.id('E')) = 1, 'and adds no delta row');

  -- The maintenance tick, as the edge role.
  out1 := pg_temp.as_edge('select public.shorts_fold_counter_deltas(20000)');
  perform pg_temp.check((out1->>'rows')::integer = 1 and (out1->>'remaining_at_least')::integer = 0, format('the fold ran as himmih_edge (%s)', out1));
  perform pg_temp.check((select impressions_count = 2 and views_count = 1 from public.shorts where id = pg_temp.id('E')), 'the Short counts 2 impressions and 1 view');
  perform pg_temp.check((select impressions = 2 from public.short_daily_metrics where short_id = pg_temp.id('E') and day = current_date), 'today''s day row holds them');
  out1 := pg_temp.as_edge('select public.shorts_rescore_pending_apply(1000)');
  perform pg_temp.check(out1 ? 'rescored', format('the rescore ran as himmih_edge (%s)', out1));
  out1 := pg_temp.as_edge('select public.engagement_prune(50000)');
  perform pg_temp.check(out1 ? 'receipts_pruned', format('the prune ran as himmih_edge (%s)', out1));
  perform pg_temp.check(current_user <> 'himmih_edge', 'back to the session role');
end $$;

-- What the role must NOT be able to do, even though the batch calls it internally.
select pg_temp.expect_sqlstate(format('select pg_temp.as_edge(%L)',
  format('select public.shorts_record_engagement(%L::uuid, %L::jsonb, %L)', pg_temp.id('E'), '[{"type":"impression"}]', 'for_you')), '42501');
select pg_temp.expect_sqlstate(format('select pg_temp.as_edge(%L)', $e$select to_jsonb(public.shorts_check_rate_limit_at('probe', 1, 60, now()))$e$), '42501');
select pg_temp.expect_sqlstate(format('select pg_temp.as_edge(%L)', 'select public.feed_viewer_vector()'), '42501');
select pg_temp.expect_sqlstate(format('select pg_temp.as_edge(%L)', 'select public.feed_hydrate_posts(array[]::uuid[])'), '42501');
select pg_temp.expect_sqlstate(format('select pg_temp.as_edge(%L)', 'select public.feed_page_overlay(array[]::uuid[], array[]::uuid[])'), '42501');
select pg_temp.expect_sqlstate(format('select pg_temp.as_edge(%L)', 'select to_jsonb(public.is_admin())'), '42501');

-- ════════════════════════════════════════════════════════════════════════════════════════
-- 5. The PUBLIC-EXECUTE sweep and the default privileges
-- ════════════════════════════════════════════════════════════════════════════════════════
do $$
declare
  s text;
begin
  foreach s in array array[
    'public.ads_campaign_total_cents(text, bigint, timestamptz, timestamptz)',
    'public.ads_objective_allowed(text, text)',
    'public.enforce_post_referenced_article()',
    'public.sync_poll_option_votes_count()',
    'public.sync_story_comments_count()'] loop
    perform pg_temp.check(to_regprocedure(s) is not null, format('%s exists (the prelude mirrors production)', s));
    perform pg_temp.check((select proacl is not null from pg_proc where oid = to_regprocedure(s)::oid),
      format('%s has an explicit ACL (a NULL ACL would mean PUBLIC again)', s));
    perform pg_temp.check(not exists (
        select 1 from pg_proc p, lateral aclexplode(p.proacl) a
         where p.oid = to_regprocedure(s)::oid and a.grantee = 0 and a.privilege_type = 'EXECUTE'),
      format('PUBLIC lost EXECUTE on %s', s));
    perform pg_temp.check(has_function_privilege('anon', s, 'EXECUTE')
                      and has_function_privilege('authenticated', s, 'EXECUTE')
                      and has_function_privilege('service_role', s, 'EXECUTE'),
      format('every PostgREST role kept EXECUTE on %s', s));
    perform pg_temp.check(not has_function_privilege('himmih_edge', s, 'EXECUTE'), format('himmih_edge cannot execute %s', s));
  end loop;
end $$;

-- A per-schema default ACL is added on top of Postgres' hard-wired default (PUBLIC EXECUTE);
-- only a GLOBAL one replaces it. The migration adds the global one for postgres.
select pg_temp.check(exists (
    select 1 from pg_default_acl
     where defaclrole = 'postgres'::regrole and defaclnamespace = 0 and defaclobjtype = 'f'),
  'a GLOBAL default function ACL for postgres exists');
select pg_temp.check(not exists (
    select 1 from pg_default_acl d, lateral aclexplode(d.defaclacl) a
     where d.defaclrole = 'postgres'::regrole and d.defaclnamespace = 0 and d.defaclobjtype = 'f' and a.grantee = 0),
  'and it carries no PUBLIC');

-- The behaviour, not the catalog row: a function created from now on (inside this rolled-back
-- transaction) is not reachable by the edge role, while the PostgREST roles keep their
-- per-schema defaults.
create function public.edge_probe_fn() returns integer language sql as $$ select 1 $$;
select pg_temp.check(not exists (
    select 1 from pg_proc p, lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
     where p.oid = 'public.edge_probe_fn()'::regprocedure and a.grantee = 0),
  'a new function in public carries no PUBLIC EXECUTE');
select pg_temp.check(not has_function_privilege('himmih_edge', 'public.edge_probe_fn()', 'EXECUTE'),
  'a new function in public is not executable by himmih_edge by default');
select pg_temp.check(has_function_privilege('authenticated', 'public.edge_probe_fn()', 'EXECUTE')
                 and has_function_privilege('service_role', 'public.edge_probe_fn()', 'EXECUTE'),
  'the PostgREST roles still get EXECUTE on new functions through the per-schema defaults');
select pg_temp.expect_sqlstate($$select pg_temp.as_edge('select to_jsonb(public.edge_probe_fn())')$$, '42501');
drop function public.edge_probe_fn();

-- The pairing for extensions. In production postgres owns 49 functions there (pgcrypto,
-- uuid-ossp, pg_stat_statements) that every app role reaches only through PUBLIC, and the
-- dashboard installs or updates extensions as postgres: a function created there from now on
-- must stay executable by the PostgREST roles and never become executable by the edge role.
select pg_temp.check(exists (select 1 from pg_namespace where nspname = 'extensions'),
  'the extensions schema exists here (the prelude mirrors production), so the next checks are real');
select pg_temp.check(exists (
    select 1 from pg_default_acl d, lateral aclexplode(d.defaclacl) a
     where d.defaclrole = 'postgres'::regrole and d.defaclnamespace = 'extensions'::regnamespace and d.defaclobjtype = 'f'
       and a.grantee = 'anon'::regrole and a.privilege_type = 'EXECUTE'),
  'a per-schema default function ACL for postgres in extensions grants the PostgREST roles');
create function extensions.edge_probe_fn() returns integer language sql as $$ select 1 $$;
select pg_temp.check(not exists (
    select 1 from pg_proc p, lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
     where p.oid = 'extensions.edge_probe_fn()'::regprocedure and a.grantee = 0),
  'a new function in extensions carries no PUBLIC EXECUTE');
select pg_temp.check(has_function_privilege('anon', 'extensions.edge_probe_fn()', 'EXECUTE')
                 and has_function_privilege('authenticated', 'extensions.edge_probe_fn()', 'EXECUTE')
                 and has_function_privilege('service_role', 'extensions.edge_probe_fn()', 'EXECUTE'),
  'the PostgREST roles can execute a new function in extensions, as PUBLIC let them before');
select pg_temp.check(not has_function_privilege('himmih_edge', 'extensions.edge_probe_fn()', 'EXECUTE'),
  'a new function in extensions is not executable by himmih_edge');
select pg_temp.expect_sqlstate($$select pg_temp.as_edge('select to_jsonb(extensions.edge_probe_fn())')$$, '42501');
drop function extensions.edge_probe_fn();

-- ════════════════════════════════════════════════════════════════════════════════════════
-- 6. Nothing reachable beyond what is named
-- ════════════════════════════════════════════════════════════════════════════════════════
select pg_temp.check(not exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    join pg_depend d on d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e'
    join pg_extension e on e.oid = d.refobjid
   where n.nspname not in ('pg_catalog', 'information_schema')
     and has_schema_privilege('himmih_edge', n.oid, 'USAGE')
     and has_function_privilege('himmih_edge', p.oid, 'EXECUTE')
     and e.extname not in ('pg_trgm', 'pg_net')),
  'no extension beyond pg_trgm / pg_net is reachable by the edge role');
select pg_temp.check(not exists (
    select 1 from (select c.oid, c.relkind, n.nspname
                     from pg_class c join pg_namespace n on n.oid = c.relnamespace
                    where n.nspname not in ('pg_catalog', 'information_schema', 'public', 'net')
                      and n.nspname not like 'pg_toast%' and n.nspname not like 'pg_temp%'
                      and c.relkind in ('r', 'p', 'v', 'm', 'f', 'S')
                      and has_schema_privilege('himmih_edge', n.oid, 'USAGE') offset 0) r
     where case when r.relkind = 'S' then has_sequence_privilege('himmih_edge', r.oid, 'USAGE, SELECT, UPDATE')
                else has_table_privilege('himmih_edge', r.oid, 'SELECT, INSERT, UPDATE, DELETE') end),
  'no relation outside public and net is reachable by the edge role');

do $$ begin raise notice 'ALL EDGE DB ROLE TESTS PASSED'; end $$;
rollback;
