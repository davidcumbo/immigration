-- The off-site backup's database role (migration 20261008183000_offsite_backup_reader.sql).
--
-- What this proves, on a disposable database built by run_platform_db_tests.sh (the runner
-- applies the migration TWICE — it is idempotent — and afterwards runs the mutation checks
-- that prove the audit refuses a widened role):
--   1. The role is exactly what the migration says: login, inherit, bypassrls, no superuser /
--      createrole / createdb / replication, connection limit 3, the read-only and timeout
--      settings, member of pg_read_all_data only, no password yet.
--   2. pg_dump's own read: with row_security = off the role reads EVERY row of a table whose
--      policy hides them all, and a role without BYPASSRLS (authenticated) is refused with
--      42501 for the same statement instead of being filtered — so a backup is complete or
--      absent, never partial.
--   3. It can change nothing: insert / update / delete / truncate, nextval, create table,
--      create schema and set role are refused with 42501.
--
-- What only production proves (supabase/tests/offsite_backup_reader.mjs, rehearsed rolled
-- back on 2026-10-08): the real auth / storage / vault / cron tables, the extensions' PUBLIC
-- grants the audit tolerates, and a non-superuser postgres administering the role.
--
-- Runs in BEGIN ... ROLLBACK on a DISPOSABLE database (supabase/tests/run_platform_db_tests.sh).

\set QUIET on
\pset tuples_only on
\pset format unaligned
begin;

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

-- ── 1. The role ─────────────────────────────────────────────────────────────────────────────
select pg_temp.check(
  (select rolcanlogin and rolinherit and rolbypassrls and not rolsuper and not rolcreaterole
          and not rolcreatedb and not rolreplication and rolconnlimit = 3
     from pg_roles where rolname = 'backup_reader'),
  'backup_reader: login inherit bypassrls, nothing else, connection limit 3');
select pg_temp.check(
  (select rolpassword is null from pg_authid where rolname = 'backup_reader'),
  'backup_reader has no password until the verifier is set out of band');
select pg_temp.check(
  (select 'default_transaction_read_only=on' = any (rolconfig)
          and 'statement_timeout=30min' = any (rolconfig)
          and 'lock_timeout=60s' = any (rolconfig)
          and 'idle_in_transaction_session_timeout=30min' = any (rolconfig)
          and 'search_path=pg_catalog' = any (rolconfig)
     from pg_roles where rolname = 'backup_reader'),
  'backup_reader: read-only sessions, timeouts, pg_catalog search_path');
select pg_temp.check(
  (select string_agg(r.rolname, ',' order by r.rolname)
     from pg_auth_members m join pg_roles r on r.oid = m.roleid
    where m.member = 'backup_reader'::regrole) = 'pg_read_all_data',
  'backup_reader is a member of pg_read_all_data and nothing else');
select pg_temp.check(
  has_database_privilege('backup_reader', current_database(), 'CONNECT')
  and not has_database_privilege('backup_reader', current_database(), 'CREATE'),
  'backup_reader may connect, may not create schemas');

-- ── 2. pg_dump's read ───────────────────────────────────────────────────────────────────────
-- A table whose policy hides every row from everyone who is subject to RLS.
create table public.offsite_backup_fixture (id integer primary key, secret text not null);
alter table public.offsite_backup_fixture enable row level security;
create policy offsite_backup_fixture_nobody on public.offsite_backup_fixture using (false);
grant select on public.offsite_backup_fixture to authenticated;
insert into public.offsite_backup_fixture values (1, 'one'), (2, 'two'), (3, 'three');
create sequence public.offsite_backup_fixture_seq;

set local role backup_reader;
set local row_security = off;
select pg_temp.check((select count(*) from public.offsite_backup_fixture) = 3,
  'with row_security off backup_reader reads every row a policy would hide');
select pg_temp.check((select string_agg(secret, ',' order by id) from public.offsite_backup_fixture) = 'one,two,three',
  'and their contents');
select pg_temp.check((select last_value from public.offsite_backup_fixture_seq) = 1,
  'sequences are readable (pg_dump reads last_value)');

-- ── 3. It changes nothing ───────────────────────────────────────────────────────────────────
select pg_temp.expect_sqlstate('insert into public.offsite_backup_fixture values (4, ''four'')', '42501');
select pg_temp.expect_sqlstate('update public.offsite_backup_fixture set secret = secret', '42501');
select pg_temp.expect_sqlstate('delete from public.offsite_backup_fixture', '42501');
select pg_temp.expect_sqlstate('truncate public.offsite_backup_fixture', '42501');
select pg_temp.expect_sqlstate('select nextval(''public.offsite_backup_fixture_seq'')', '42501');
select pg_temp.expect_sqlstate('create table public.offsite_backup_probe (x integer)', '42501');
select pg_temp.expect_sqlstate('create schema offsite_backup_probe', '42501');
reset role;

-- SET ROLE is checked against the SESSION user, which here is the test's superuser; what a
-- backup_reader login could switch to is exactly what pg_has_role(…, 'SET') answers.
select pg_temp.check(
  not pg_has_role('backup_reader', 'authenticated', 'SET')
  and not pg_has_role('backup_reader', 'anon', 'SET')
  and not pg_has_role('backup_reader', 'service_role', 'SET')
  and not pg_has_role('backup_reader', 'postgres', 'SET')
  and pg_has_role('backup_reader', 'pg_read_all_data', 'USAGE'),
  'a backup_reader session can become no other role, and uses pg_read_all_data''s privileges');

-- The same statement as a role WITHOUT bypassrls: refused, not filtered.
set local role authenticated;
set local row_security = off;
select pg_temp.expect_sqlstate('select count(*) from public.offsite_backup_fixture', '42501');
reset role;
set local row_security = on;

do $$ begin raise notice 'ALL OFFSITE BACKUP READER TESTS PASSED'; end $$;
rollback;
