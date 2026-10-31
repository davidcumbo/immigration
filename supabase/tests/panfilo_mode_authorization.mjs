#!/usr/bin/env node
/**
 * Modo PANFILO.ai, phase 1 — who may read and change what (migration 20261029100000).
 *
 *   node supabase/tests/panfilo_mode_authorization.mjs
 *   node supabase/tests/panfilo_mode_authorization.mjs --with-migration <path>   (rehearsal)
 *
 * Same technique as staff_console_actions_authorization.mjs: every case runs against the live
 * database inside a rolled-back transaction, impersonating REAL accounts through `set local role
 * authenticated` + `request.jwt.claims`. Nothing is ever committed. professional_hub_authorization.mjs
 * checks only the hub_* functions, so these are checked here.
 *
 * Actors (discovered, never hard-coded): O, the owner of an active page who is not blocked and has
 * no compliance request pending; N, an active member who owns no page. Prints case names and
 * outcomes only.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const PROJECT_REF = process.env.SUPABASE_PROJECT_REF || 'aqntoiismiwfjnknjhyk';

function accessToken() {
  if (process.env.SUPABASE_ACCESS_TOKEN) return process.env.SUPABASE_ACCESS_TOKEN;
  try {
    return JSON.parse(readFileSync(`${REPO}/.mcp.json`, 'utf8'))
      .mcpServers.supabase.env.SUPABASE_ACCESS_TOKEN;
  } catch {
    console.error('No SUPABASE_ACCESS_TOKEN in the environment and no .mcp.json to read it from.');
    process.exit(2);
  }
}

const token = accessToken();
const migrationArg = process.argv.indexOf('--with-migration');
const MIGRATION = migrationArg > 0 ? readFileSync(process.argv[migrationArg + 1], 'utf8') : '';

async function query(sql) {
  const res = await fetch(`https://api.supabase.com/v1/projects/${PROJECT_REF}/database/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: sql }),
  });
  const text = await res.text();
  return { ok: res.ok, text };
}

const actors = await query(`
  with o as (
    select bp.owner_id as o, bp.id as p from public.business_profiles bp
      join public.profiles pr on pr.id = bp.owner_id
     where bp.status = 'active' and bp.id = (select b2.id from public.business_profiles b2 where b2.owner_id = bp.owner_id order by b2.created_at asc nulls last limit 1)
       and not coalesce(pr.is_banned, false) and coalesce(pr.status, 'active') = 'active'
       and not exists (select 1 from public.compliance_demands c where c.user_id = bp.owner_id and c.status = 'pending')
     order by bp.created_at limit 1
  ), n as (
    select p.id as n from public.profiles p join auth.users u on u.id = p.id
     where not exists (select 1 from public.business_profiles bp where bp.owner_id = p.id)
       and coalesce(p.status, 'active') = 'active' and not coalesce(p.is_banned, false)
     order by p.created_at limit 1
  )
  select o.o, o.p, n.n from o, n;`);
if (!actors.ok) throw new Error(actors.text.slice(0, 300));
const A = JSON.parse(actors.text)[0];
if (!A || !A.o || !A.p || !A.n) {
  console.error('Cannot run: need the owner of an active page and an active member with no page.');
  process.exit(2);
}

const as = (uid) => `perform set_config('request.jwt.claims', '{"sub":"${uid}","role":"authenticated","aal":"aal1"}', true); set local role authenticated;`;
const asAnon = `perform set_config('request.jwt.claims', '{"role":"anon"}', true); set local role anon;`;
const back = `reset role; perform set_config('request.jwt.claims', '', true);`;
// A statement's outcome: 'ok' or the SQLSTATE it raised (a booking_refuse() refusal adds its hint).
const attempt = (key, statement) => `
  begin
    ${statement};
    insert into t_out values ('${key}', 'ok');
  exception when others then
    insert into t_out values ('${key}', 'ERROR ' || sqlstate || case when sqlstate = 'PGRST' then ' ' || coalesce(sqlerrm::jsonb ->> 'hint', '') else '' end);
  end;`;

const SETUP = `
${MIGRATION}
create temp table t_out (k text primary key, v text) on commit drop;
grant select, insert on t_out to authenticated, anon;
`;

const cases = [];
const T = (name, body, check) => cases.push({ name, sql: `${SETUP}\ndo $$\ndeclare r jsonb;\nbegin\n${body}\nend $$;\nselect k, v from t_out order by k;`, check });
const out = (rows) => Object.fromEntries(rows.map((r) => [r.k, r.v]));
const CLIENT = ['public.panfilo_mode_state()', 'public.panfilo_mode_set(jsonb)'];
const SERVER = ['public.panfilo_mode_state_of(uuid)', 'public.panfilo_negotiation_open(uuid)'];
const TABLES = ['public.panfilo_mode_settings', 'public.panfilo_mode_events', 'public.panfilo_pilot'];

T('privileges: members call the two client functions, nobody else anything; definer with a pinned search_path', `
  insert into t_out values
    ('client_authenticated', (${CLIENT.map((f) => `has_function_privilege('authenticated', '${f}', 'EXECUTE')`).join(' and ')})::text),
    ('client_anon', (${CLIENT.map((f) => `has_function_privilege('anon', '${f}', 'EXECUTE')`).join(' or ')})::text),
    ('server_clients', (${SERVER.map((f) => `has_function_privilege('authenticated', '${f}', 'EXECUTE') or has_function_privilege('anon', '${f}', 'EXECUTE')`).join(' or ')})::text),
    ('public', (select bool_or(x.grantee = 0) from pg_proc p, aclexplode(p.proacl) x
                 where p.oid in (${[...CLIENT, ...SERVER].map((f) => `'${f}'::regprocedure`).join(', ')}))::text),
    ('shape', (select string_agg(distinct p.prosecdef::text || ':' || array_to_string(p.proconfig, ';'), '|') from pg_proc p
                where p.oid in (${[...CLIENT, ...SERVER].map((f) => `'${f}'::regprocedure`).join(', ')})));`,
  (r) => out(r).client_authenticated === 'true' && out(r).client_anon === 'false' && out(r).server_clients === 'false'
    && out(r).public === 'false' && out(r).shape === 'true:search_path=pg_catalog, public');

T('tables: row security on, no policy, no privilege for members or anon', `
  insert into t_out values
    ('rls', (select bool_and(c.relrowsecurity) from pg_class c where c.oid in (${TABLES.map((t) => `'${t}'::regclass`).join(', ')}))::text),
    ('policies', (select count(*) from pg_policies where schemaname = 'public' and tablename in ('panfilo_mode_settings', 'panfilo_mode_events', 'panfilo_pilot'))::text),
    ('client_privileges', (${TABLES.map((t) => `has_table_privilege('authenticated', '${t}', 'select,insert,update,delete,truncate,references,trigger') or has_table_privilege('anon', '${t}', 'select,insert,update,delete,truncate,references,trigger')`).join(' or ')})::text);
  ${as(A.o)}
  ${attempt('read_settings', 'perform count(*) from public.panfilo_mode_settings')}
  ${attempt('write_settings', `insert into public.panfilo_mode_settings (business_id) values ('${A.p}')`)}
  ${attempt('read_events', 'perform count(*) from public.panfilo_mode_events')}
  ${attempt('write_pilot', `insert into public.panfilo_pilot (business_id) values ('${A.p}')`)}
  ${back}`,
  (r) => out(r).rls === 'true' && out(r).policies === '0' && out(r).client_privileges === 'false'
    && ['read_settings', 'write_settings', 'read_events', 'write_pilot'].every((k) => out(r)[k] === 'ERROR 42501'));

T('platform settings: members no longer read the Panfilo switch, and still read the public switches', `
  ${as(A.n)}
  insert into t_out values
    ('panfilo', (select count(*) from public.platform_settings where key = 'panfilo_negotiation')::text),
    ('public_switches', (select count(*) > 0 from public.platform_settings)::text);
  ${back}
  insert into t_out values ('switch', (select bool_value::text || ':' || coalesce(jsonb_value ->> 'audience', '') from public.platform_settings where key = 'panfilo_negotiation'));`,
  // The switch is whatever the owner set (closed with a pilot until 2026-10-31, open to all since): members never read it.
  (r) => out(r).panfilo === '0' && out(r).public_switches === 'true' && /^(true|false):(pilot|all)$/.test(out(r).switch));

T('the owner reads and changes only their own page; one event per change; switching off always works', `
  ${as(A.o)}
  r := public.panfilo_mode_state();
  insert into t_out values ('read', (r ->> 'enabled') || ':' || (r ->> 'requests_open'));
  r := public.panfilo_mode_set('{"weekly_capacity": 7}');
  insert into t_out values ('capacity', r ->> 'weekly_capacity');
  ${attempt('unknown_key', `perform public.panfilo_mode_set('{"business_id": "${A.p}"}')`)}
  r := public.panfilo_mode_set('{"enabled": false}');
  insert into t_out values ('off', r ->> 'readiness');
  ${back}
  insert into t_out values
    ('row', (select business_id::text || ':' || weekly_capacity || ':' || enabled::text || ':' || (updated_by = '${A.o}')::text from public.panfilo_mode_settings where business_id = '${A.p}')),
    ('events', (select count(*) from public.panfilo_mode_events where business_id = '${A.p}' and actor_id = '${A.o}')::text),
    ('verified', (select coalesce(is_verified, false)::text from public.business_profiles where id = '${A.p}')),
    -- Whether requests can reach this page at all, as the platform's switch says now (the state reads it back).
    ('open', coalesce(public.panfilo_negotiation_open('${A.p}'), false)::text);`,
  // The whole mode is for verified specialists: switched off, an unverified page still reads 'unverified' first.
  (r) => out(r).read === `true:${out(r).open}` && out(r).capacity === '7' && out(r).unknown_key === 'ERROR PGRST panfilo_settings_invalid'
    && out(r).off === (out(r).verified === 'true' ? 'off' : 'unverified') && out(r).row === `${A.p}:7:false:true` && out(r).events === '2');

T('a member with no page, a session with no subject, and anon are refused', `
  ${as(A.n)}
  ${attempt('no_page_read', 'perform public.panfilo_mode_state()')}
  ${attempt('no_page_set', `perform public.panfilo_mode_set('{"enabled": false}')`)}
  ${back}
  perform set_config('request.jwt.claims', '{"role":"authenticated"}', true); set local role authenticated;
  ${attempt('no_subject', 'perform public.panfilo_mode_state()')}
  ${back}
  ${asAnon}
  ${attempt('anon_read', 'perform public.panfilo_mode_state()')}
  ${attempt('anon_set', `perform public.panfilo_mode_set('{"enabled": false}')`)}
  ${back}`,
  (r) => out(r).no_page_read === 'ERROR PGRST business_required' && out(r).no_page_set === 'ERROR PGRST business_required'
    && out(r).no_subject === 'ERROR PGRST auth_required' && out(r).anon_read === 'ERROR 42501' && out(r).anon_set === 'ERROR 42501');

// True before and after the notice really went out (2026-10-29): the run tells exactly the eligible pages
// not told yet, so every eligible page ends with one notice and one ledger row, and a second run adds nothing.
const ELIGIBLE = `from public.business_profiles bp join public.profiles pr on pr.id = bp.owner_id
                   where bp.status = 'active' and not public.business_account_blocked(bp.owner_id)`;
const TOLD = `exists (select 1 from public.notifications n where n.dedupe_key = 'panfilo_mode_intro:' || bp.id::text)`;
T('the notice: postgres alone queues it, once per active page whose owner is not blocked, never e-mailed, read by its owner; a page already told is never told again', `
  insert into t_out values
    ('callers', (select string_agg(coalesce(r.rolname::text, 'public'), ',' order by coalesce(r.rolname::text, 'public'))
                   from pg_proc p cross join lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                   left join pg_roles r on r.oid = a.grantee
                  where p.oid = 'public.panfilo_mode_intro_queue(timestamptz)'::regprocedure and a.privilege_type = 'EXECUTE')),
    ('expected', (select count(*) ${ELIGIBLE})::text),
    ('already', (select count(*) ${ELIGIBLE} and ${TOLD})::text);
  insert into t_out values ('queued', public.panfilo_mode_intro_queue(now())::text);
  insert into t_out values
    ('told', (select count(*) ${ELIGIBLE} and ${TOLD})::text),
    ('shape', (select bool_and(email_status = 'skip' and scheduled_for <= now() and link_path = '/dashboard?section=panfilo' and title <> '' and content <> '')
                 from public.notifications where type = 'panfilo_mode_intro')::text),
    ('logged', (select count(*) ${ELIGIBLE} and exists (select 1 from public.panfilo_mode_events e where e.business_id = bp.id and e.action = 'intro_notice_queued'))::text),
    ('again', public.panfilo_mode_intro_queue(now())::text);
  ${as(A.o)}
  insert into t_out values ('owner_reads', (select count(*) from public.notifications where type = 'panfilo_mode_intro')::text);
  ${attempt('owner_queues', 'perform public.panfilo_mode_intro_queue(now())')}
  ${back}`,
  (r) => out(r).callers === 'postgres' && Number(out(r).expected) > 0
    && Number(out(r).queued) + Number(out(r).already) === Number(out(r).expected)
    && out(r).told === out(r).expected && out(r).logged === out(r).expected && out(r).shape === 'true'
    && out(r).again === '0' && out(r).owner_reads === '1' && out(r).owner_queues === 'ERROR 42501');

let failures = 0;
for (const c of cases) {
  const { ok, text } = await query(`begin;\n${c.sql}\nrollback;`);
  let pass = false;
  let detail = '';
  if (!ok) {
    detail = (() => { try { return JSON.parse(text).message; } catch { return text; } })()
      .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, '<uuid>').slice(0, 300);
  } else {
    let rows = [];
    try { rows = JSON.parse(text); } catch { /* no result set */ }
    pass = !!c.check(rows);
    if (!pass) detail = 'got ' + JSON.stringify(out(rows)).replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, '<uuid>').slice(0, 300);
  }
  if (!pass) failures += 1;
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${c.name}${detail ? '  -- ' + detail : ''}`);
}

console.log(`\n${cases.length - failures}/${cases.length} passed`);
process.exit(failures ? 1 : 0);
