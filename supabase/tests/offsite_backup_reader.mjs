#!/usr/bin/env node
/**
 * The off-site backup's database role (migration 20261008183000_offsite_backup_reader.sql) —
 * behaviour against the LIVE database, rolled back.
 *
 *   node supabase/tests/offsite_backup_reader.mjs                    after the migration is applied
 *   OFFSITE_BACKUP_PRELUDE=supabase/migrations/20261008183000_offsite_backup_reader.sql \
 *     node supabase/tests/offsite_backup_reader.mjs                  rehearsal: the migration runs
 *                                                                    first in the same transaction
 *
 * What is proved, AS backup_reader, against production's real catalog and rows:
 *   ROLE      — login, no superuser / createrole / createdb / replication, inherit, bypassrls,
 *               connection limit 3, read-only sessions and the three timeouts, member of
 *               pg_read_all_data and of nothing else.
 *   READS     — with row_security = off (what pg_dump sets) the role reads every row of
 *               RLS-protected tables in public, auth, storage, vault, cron and
 *               supabase_migrations: the counts equal the counts postgres sees. Without
 *               BYPASSRLS this statement fails instead of filtering — which is the point.
 *   WRITES    — insert / update / delete / truncate / nextval / create table / create schema
 *               are refused with 42501 (permission), in public, auth and storage.
 *   REACH     — informational: the SECURITY DEFINER functions outside public the role can
 *               execute through PUBLIC grants (they are every role's; listed for review).
 *
 * Everything runs inside ONE request whose last statement raises the report, so the prelude,
 * the membership grant used to switch role and every probe are rolled back (the Management
 * API returns only the last statement's result).
 *
 * Credentials: SUPABASE_ACCESS_TOKEN from the environment, or the repo's gitignored .mcp.json.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const PROJECT_REF = process.env.SUPABASE_PROJECT_REF || 'aqntoiismiwfjnknjhyk';

function accessToken() {
  if (process.env.SUPABASE_ACCESS_TOKEN) return process.env.SUPABASE_ACCESS_TOKEN;
  try {
    return JSON.parse(readFileSync(`${REPO}/.mcp.json`, 'utf8')).mcpServers.supabase.env.SUPABASE_ACCESS_TOKEN;
  } catch {
    console.error('No SUPABASE_ACCESS_TOKEN in the environment and no .mcp.json to read it from.');
    process.exit(2);
  }
}

const token = accessToken();

async function query(sql) {
  const res = await fetch(`https://api.supabase.com/v1/projects/${PROJECT_REF}/database/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: sql }),
  });
  return { ok: res.ok, text: await res.text() };
}

const prelude = process.env.OFFSITE_BACKUP_PRELUDE
  ? readFileSync(resolve(REPO, process.env.OFFSITE_BACKUP_PRELUDE), 'utf8')
  : '';

const SQL = String.raw`
${prelude}
do $t$
declare
  report jsonb := '{}'::jsonb;
  v_role pg_roles%rowtype;
  v_memberships text;
  v_tables constant text[] := array[
    'public.profiles', 'public.messages', 'public.posts', 'auth.users', 'auth.identities',
    'storage.objects', 'storage.buckets', 'vault.secrets', 'cron.job',
    'supabase_migrations.schema_migrations'];
  v_table text;
  v_as_postgres jsonb := '{}'::jsonb;
  v_n bigint;
  v_state text;
  v_reach text;
  v_reach_count integer;
begin
  -- ROLE
  select * into v_role from pg_roles where rolname = 'backup_reader';
  if v_role.rolname is null then raise exception 'REPORT %', '{"backup_reader exists": "FAIL"}'; end if;
  select string_agg(r.rolname, ',' order by r.rolname) into v_memberships
    from pg_auth_members m join pg_roles r on r.oid = m.roleid where m.member = v_role.oid;
  report := report || jsonb_build_object(
    'role: login, inherit, bypassrls, limit 3', case when v_role.rolcanlogin and v_role.rolinherit and v_role.rolbypassrls
        and v_role.rolconnlimit = 3 then 'PASS' else 'FAIL' end,
    'role: no superuser/createrole/createdb/replication', case when not (v_role.rolsuper or v_role.rolcreaterole
        or v_role.rolcreatedb or v_role.rolreplication) then 'PASS' else 'FAIL' end,
    'role: read-only sessions + timeouts', case when 'default_transaction_read_only=on' = any (v_role.rolconfig)
        and 'statement_timeout=30min' = any (v_role.rolconfig) and 'lock_timeout=60s' = any (v_role.rolconfig)
        and 'idle_in_transaction_session_timeout=30min' = any (v_role.rolconfig) then 'PASS' else 'FAIL' end,
    'role: member of pg_read_all_data only', case when v_memberships = 'pg_read_all_data' then 'PASS'
        else 'FAIL (' || coalesce(v_memberships, 'none') || ')' end);

  -- The counts postgres sees (BYPASSRLS too), to compare with.
  foreach v_table in array v_tables loop
    if to_regclass(v_table) is not null then
      execute format('select count(*) from %s', v_table) into v_n;
      v_as_postgres := v_as_postgres || jsonb_build_object(v_table, v_n);
    end if;
  end loop;

  -- REACH (informational, as postgres: has_function_privilege reads the catalog).
  select count(*), string_agg(x, ', ') filter (where rn <= 12)
    into v_reach_count, v_reach
    from (select p.oid::regprocedure::text as x, row_number() over (order by n.nspname, p.proname) as rn
            from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where p.prosecdef
             and n.nspname not in ('pg_catalog', 'information_schema', 'public')
             and has_function_privilege('backup_reader', p.oid, 'EXECUTE')) s;
  report := report || jsonb_build_object('info: security-definer functions outside public it can execute',
    'PASS ' || v_reach_count || coalesce(' — ' || v_reach, ''));

  -- Writes it can make only through an extension's own PUBLIC grant (the audit's exception).
  select count(*), string_agg(x, ', ')
    into v_reach_count, v_reach
    from (select format('%I.%I', n.nspname, c.relname) as x
            from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where c.relkind in ('r', 'p', 'S')
             and exists (select 1 from pg_depend d where d.classid = 'pg_class'::regclass and d.objid = c.oid and d.deptype = 'e')
             and case when c.relkind = 'S' then has_sequence_privilege('backup_reader', c.oid, 'UPDATE')
                      else has_table_privilege('backup_reader', c.oid, 'INSERT, UPDATE, DELETE, TRUNCATE') end
           order by 1) s;
  report := report || jsonb_build_object('info: extension tables writable through their PUBLIC grant',
    'PASS ' || v_reach_count || coalesce(' — ' || v_reach, ''));

  -- Become the role for the rest (postgres administers it; SET needs the SET option).
  execute 'grant backup_reader to postgres with inherit false, set true';
  perform set_config('role', 'backup_reader', true);
  perform set_config('row_security', 'off', true);
  report := report || jsonb_build_object('switched to backup_reader',
    case when current_user = 'backup_reader' then 'PASS' else 'FAIL (' || current_user || ')' end);

  -- READS with row_security = off: exactly the rows postgres sees.
  foreach v_table in array v_tables loop
    if v_as_postgres ? v_table then
      begin
        execute format('select count(*) from %s', v_table) into v_n;
        report := report || jsonb_build_object('reads all rows: ' || v_table,
          case when v_n = (v_as_postgres->>v_table)::bigint then 'PASS (' || v_n || ')'
               else 'FAIL (' || v_n || ' of ' || (v_as_postgres->>v_table) || ')' end);
      exception when others then
        report := report || jsonb_build_object('reads all rows: ' || v_table, 'FAIL ' || sqlstate || ' ' || sqlerrm);
      end;
    end if;
  end loop;

  -- WRITES: each refused with 42501 (insufficient privilege). Every probe matches nothing,
  -- so even a wrongly permitted statement would change no row — and all is rolled back.
  foreach v_state in array array[
    'insert into public.profiles (id) select id from public.profiles where false',
    'update public.profiles set id = id where false',
    'delete from public.messages where false',
    'truncate public.posts',
    'update auth.users set email = email where false',
    'delete from storage.objects where false',
    'insert into vault.secrets (secret) select secret from vault.secrets where false',
    'update cron.job set active = active where false',
    'create table public.offsite_backup_probe (x integer)',
    'create schema offsite_backup_probe',
    'create function public.offsite_backup_probe() returns integer language sql as $p$ select 1 $p$'] loop
    begin
      execute v_state;
      report := report || jsonb_build_object('refused: ' || v_state, 'FAIL (it ran)');
    exception when others then
      report := report || jsonb_build_object('refused: ' || v_state,
        case when sqlstate = '42501' then 'PASS' else 'FAIL ' || sqlstate || ' ' || sqlerrm end);
    end;
  end loop;

  -- A sequence cannot be advanced (pg_read_all_data gives SELECT on sequences, not USAGE/UPDATE).
  select format('%I.%I', n.nspname, c.relname) into v_table
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where c.relkind = 'S' and n.nspname = 'public' order by c.relname limit 1;
  if v_table is not null then
    begin
      execute format('select nextval(%L)', v_table);
      report := report || jsonb_build_object('refused: nextval on ' || v_table, 'FAIL (it ran)');
    exception when others then
      report := report || jsonb_build_object('refused: nextval on ' || v_table,
        case when sqlstate = '42501' then 'PASS' else 'FAIL ' || sqlstate || ' ' || sqlerrm end);
    end;
  end if;

  perform set_config('role', 'none', true);
  raise exception 'REPORT %', report::text;
end
$t$;`;

const { text } = await query(SQL);
let message = text;
try { message = JSON.parse(text).message ?? text; } catch { /* not JSON */ }
const match = message.match(/REPORT (\{[^\n]*\})/);
if (!match) {
  console.error('offsite_backup_reader: SQL ERROR\n' + message.slice(0, 3000));
  process.exit(1);
}
const report = JSON.parse(match[1]);
let failed = 0;
for (const [name, outcome] of Object.entries(report).sort()) {
  if (!String(outcome).startsWith('PASS')) failed += 1;
  console.log(`${String(outcome).padEnd(24)} ${name}`);
}
console.log(failed === 0 ? '\nALL OFFSITE BACKUP READER TESTS PASSED' : `\n${failed} FAILED`);
process.exit(failed === 0 ? 0 : 1);
