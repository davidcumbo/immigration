#!/usr/bin/env node
/**
 * The staff console's admin dashboard in one read — who may call it and what it returns
 * (migration 20261025100000).
 *
 *   node supabase/tests/admin_dashboard_authorization.mjs
 *   node supabase/tests/admin_dashboard_authorization.mjs --with-migration <path>   (rehearsal)
 *
 * Same technique as specialist_reviews_authorization.mjs: every case runs against the live database
 * inside a rolled-back transaction, impersonating REAL accounts through `set local role
 * authenticated` + `request.jwt.claims` — the path PostgREST takes. Nothing is ever committed (the
 * worker rows some cases need are created inside that transaction). With --with-migration, the
 * migration runs first inside each transaction, so the cases prove it before it is applied.
 *
 * Actors (discovered, never hard-coded): A, an administrator; M, a member who is neither an
 * administrator nor a worker. Prints case names and counts only — never an id, a token or a secret.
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
  with a as (
    select ur.user_id as a from public.user_roles ur join auth.users u on u.id = ur.user_id
     where ur.role = 'admin' order by ur.user_id limit 1
  ), m as (
    select p.id as m from public.profiles p join auth.users u on u.id = p.id
     where not exists (select 1 from public.user_roles ur where ur.user_id = p.id and ur.role = 'admin')
       and not exists (select 1 from public.workers w where w.id = p.id)
     order by p.created_at limit 1
  )
  select a.a, m.m from a, m;`);
if (!actors.ok) throw new Error(actors.text.slice(0, 300));
const A = JSON.parse(actors.text)[0];
if (!A || !A.a || !A.m) {
  console.error('Cannot run: need an administrator and a member who is neither an administrator nor a worker.');
  process.exit(2);
}

const as = (uid, aal = 'aal2') => `perform set_config('request.jwt.claims', '{"sub":"${uid}","role":"authenticated","aal":"${aal}"}', true); set local role authenticated;`;
const asAnon = `perform set_config('request.jwt.claims', '{"role":"anon"}', true); set local role anon;`;
const back = `reset role; perform set_config('request.jwt.claims', '', true);`;
const worker = (permissions, active = true) =>
  `insert into public.workers (id, permissions, is_active) values ('${A.m}', '${JSON.stringify(permissions)}'::jsonb, ${active});`;
// A statement's outcome: 'ok' or the SQLSTATE it raised.
const attempt = (key, statement) => `
  begin
    ${statement};
    insert into t_out values ('${key}', 'ok');
  exception when others then
    insert into t_out values ('${key}', 'ERROR ' || sqlstate);
  end;`;
const CALL = 'perform public.admin_dashboard_overview()';

const SETUP = `
${MIGRATION}
create temp table t_out (k text primary key, v text) on commit drop;
grant select, insert on t_out to authenticated, anon;
`;

const cases = [];
const T = (name, body, check) => cases.push({ name, sql: `${SETUP}\ndo $$\ndeclare r jsonb;\nbegin\n${body}\nend $$;\nselect k, v from t_out order by k;`, check });
const out = (rows) => Object.fromEntries(rows.map((r) => [r.k, r.v]));

T('privileges: members of authenticated may call it, anon and PUBLIC may not; definer, read-only, pinned search_path', `
  insert into t_out values
    ('authenticated', has_function_privilege('authenticated', 'public.admin_dashboard_overview()', 'EXECUTE')::text),
    ('anon', has_function_privilege('anon', 'public.admin_dashboard_overview()', 'EXECUTE')::text),
    ('public', exists (select 1 from pg_proc p, aclexplode(p.proacl) x
                        where p.oid = 'public.admin_dashboard_overview()'::regprocedure and x.grantee = 0)::text),
    ('shape', (select p.prosecdef::text || ':' || p.provolatile::text || ':' || array_to_string(p.proconfig, ';')
                 from pg_proc p where p.oid = 'public.admin_dashboard_overview()'::regprocedure));`,
  (r) => out(r).authenticated === 'true' && out(r).anon === 'false' && out(r).public === 'false'
    && out(r).shape === 'true:s:search_path=pg_catalog, public');

T('anon is refused', `
  ${asAnon}
  ${attempt('anon', CALL)}
  ${back}`,
  (r) => out(r).anon === 'ERROR 42501');

T('a member who is neither administrator nor worker is refused', `
  ${as(A.m)}
  ${attempt('member', CALL)}
  ${back}`,
  (r) => out(r).member === 'ERROR 42501');

T('the administrator without the second factor (aal1) is refused', `
  ${as(A.a, 'aal1')}
  ${attempt('aal1', CALL)}
  ${back}`,
  (r) => out(r).aal1 === 'ERROR 42501');

T('a worker without geral is refused, even one who moderates', `
  ${worker(['users', 'approvals', 'reports'])}
  ${as(A.m)}
  ${attempt('no_geral', CALL)}
  ${back}`,
  (r) => out(r).no_geral === 'ERROR 42501');

T('an inactive worker with geral is refused', `
  ${worker(['geral'], false)}
  ${as(A.m)}
  ${attempt('inactive', CALL)}
  ${back}`,
  (r) => out(r).inactive === 'ERROR 42501');

T('a worker with geral reads it, with only the work queues they may open', `
  ${worker(['geral', 'reports'])}
  ${as(A.m)}
  r := public.admin_dashboard_overview();
  insert into t_out values
    ('moderates', public.fin_can_moderate()::text),
    ('approvals_null', ((r -> 'attention' -> 'approvals') = 'null'::jsonb)::text),
    ('reports', jsonb_typeof(r -> 'attention' -> 'reports')),
    ('activations', jsonb_typeof(r -> 'attention' -> 'activations')),
    ('verifications', jsonb_typeof(r -> 'attention' -> 'verifications')),
    ('users', jsonb_typeof(r -> 'totals' -> 'users'));
  ${back}`,
  (r) => out(r).reports === 'number' && out(r).activations === 'null' && out(r).verifications === 'null'
    && out(r).users === 'number' && out(r).approvals_null === String(out(r).moderates === 'false'));

T('the administrator gets the exact counts, six months and every work queue — aggregates and names only', `
  ${as(A.a)}
  r := public.admin_dashboard_overview();
  ${back}
  insert into t_out values
    ('users', ((r #>> '{totals,users}')::bigint = (select count(*) from public.profiles))::text),
    ('posts', ((r #>> '{totals,posts}')::bigint = (select count(*) from public.posts))::text),
    ('bookings', ((r #>> '{totals,bookings}')::bigint = (select count(*) from public.bookings))::text),
    ('groups', ((r #>> '{totals,groups}')::bigint = (select count(*) from public.community_groups))::text),
    ('recent_users', ((r #>> '{last_30_days,users}')::bigint
                      = (select count(*) from public.profiles where created_at >= now() - interval '30 days'))::text),
    ('months', jsonb_array_length(r -> 'months')::text),
    ('this_month', ((r -> 'months' -> 5 ->> 'month') = to_char(date_trunc('month', now()), 'YYYY-MM'))::text),
    ('month_posts', ((select sum((m ->> 'posts')::bigint) from jsonb_array_elements(r -> 'months') m)
                     = (select count(*) from public.posts where created_at >= date_trunc('month', now()) - interval '5 months'))::text),
    ('queues', (select string_agg(k || '=' || jsonb_typeof(v), ',' order by k) from jsonb_each(r -> 'attention') e(k, v))),
    ('reports', ((r #>> '{attention,reports}')::bigint = (select count(*) from public.reports where status = 'pending'))::text),
    ('keys', (select string_agg(k, ',' order by k) from jsonb_object_keys(r) k)),
    ('author_keys', coalesce((select string_agg(distinct k, ',' order by k) from jsonb_array_elements(r -> 'top_authors') a, jsonb_object_keys(a) k), 'none')),
    ('lists', (jsonb_array_length(r -> 'top_groups') <= 6 and jsonb_array_length(r -> 'top_authors') <= 5)::text);`,
  (r) => ['users', 'posts', 'bookings', 'groups', 'recent_users', 'this_month', 'month_posts', 'reports', 'lists'].every((k) => out(r)[k] === 'true')
    && out(r).months === '6'
    && out(r).queues === 'activations=number,approvals=number,reports=number,verifications=number'
    && out(r).keys === 'attention,business_status,generated_at,last_30_days,months,previous_30_days,top_authors,top_groups,totals'
    && ['none', 'id,name,posts'].includes(out(r).author_keys));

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
