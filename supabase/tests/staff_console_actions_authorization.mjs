#!/usr/bin/env node
/**
 * The staff console's decisions as server functions — who may make which (migration 20261025110000).
 *
 *   node supabase/tests/staff_console_actions_authorization.mjs
 *   node supabase/tests/staff_console_actions_authorization.mjs --with-migration <path>   (rehearsal)
 *
 * Same technique as admin_dashboard_authorization.mjs: every case runs against the live database
 * inside a rolled-back transaction, impersonating REAL accounts through `set local role
 * authenticated` + `request.jwt.claims`. The report, request, worker rows and page states a case
 * needs are created inside that transaction. Nothing is ever committed.
 *
 * Actors (discovered, never hard-coded): A, an administrator; M, a member who is neither an
 * administrator nor a worker; B, a business page M does not own. Prints case names and outcomes only.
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
       and coalesce(p.status, 'active') = 'active' and not coalesce(p.is_banned, false)
     order by p.created_at limit 1
  ), b as (
    select bp.id as b from public.business_profiles bp, m where bp.owner_id is distinct from m.m and bp.status = 'active'
     order by bp.created_at limit 1
  )
  select a.a, m.m, b.b from a, m, b;`);
if (!actors.ok) throw new Error(actors.text.slice(0, 300));
const A = JSON.parse(actors.text)[0];
if (!A || !A.a || !A.m || !A.b) {
  console.error('Cannot run: need an administrator, an active member who is not staff, and an active business page.');
  process.exit(2);
}

const as = (uid, aal = 'aal2') => `perform set_config('request.jwt.claims', '{"sub":"${uid}","role":"authenticated","aal":"${aal}"}', true); set local role authenticated;`;
const asAnon = `perform set_config('request.jwt.claims', '{"role":"anon"}', true); set local role anon;`;
const back = `reset role; perform set_config('request.jwt.claims', '', true);`;
const worker = (permissions) => `insert into public.workers (id, permissions, is_active) values ('${A.m}', '${JSON.stringify(permissions)}'::jsonb, true);`;
// A statement's outcome: 'ok' or the SQLSTATE it raised.
const attempt = (key, statement) => `
  begin
    ${statement};
    insert into t_out values ('${key}', 'ok');
  exception when others then
    insert into t_out values ('${key}', 'ERROR ' || sqlstate);
  end;`;
// Fixtures, written as postgres before anyone is impersonated.
const REPORT = `insert into public.reports (id, reporter_id, reported_user_id, reason, status)
  values ('00000000-0000-4000-8000-0000000000a1', '${A.a}', '${A.m}', 'Teste automatico da consola', 'pending');`;
const REQUEST = (businessId = null) => `insert into public.activation_requests (id, user_id, business_id, full_name, email, reason, status)
  values ('00000000-0000-4000-8000-0000000000b1', '${A.m}', ${businessId ? `'${businessId}'` : 'null'}, 'Teste', 'teste@example.com', 'Teste automatico da consola', 'pending');`;
const RID = `'00000000-0000-4000-8000-0000000000a1'::uuid`;
const QID = `'00000000-0000-4000-8000-0000000000b1'::uuid`;
const deactivateM = `update public.profiles set status = 'deactivated', deactivated_until = now() + interval '1 month' where id = '${A.m}';`;
const deactivateB = `update public.business_profiles set status = 'deactivated', deactivated_until = now() + interval '1 month' where id = '${A.b}';`;

const SETUP = `
${MIGRATION}
create temp table t_out (k text primary key, v text) on commit drop;
grant select, insert on t_out to authenticated, anon;
`;

const cases = [];
const T = (name, body, check) => cases.push({ name, sql: `${SETUP}\ndo $$\ndeclare r jsonb;\nbegin\n${body}\nend $$;\nselect k, v from t_out order by k;`, check });
const out = (rows) => Object.fromEntries(rows.map((r) => [r.k, r.v]));
const FNS = ['public.staff_resolve_report(uuid,text)', 'public.staff_review_activation(uuid,text)', 'public.staff_set_business_status(uuid,text,text,integer)'];

T('privileges: authenticated may call all three, anon and PUBLIC none; definer with a pinned search_path', `
  insert into t_out values
    ('authenticated', (${FNS.map((f) => `has_function_privilege('authenticated', '${f}', 'EXECUTE')`).join(' and ')})::text),
    ('anon', (${FNS.map((f) => `has_function_privilege('anon', '${f}', 'EXECUTE')`).join(' or ')})::text),
    ('public', (select bool_or(x.grantee = 0) from pg_proc p, aclexplode(p.proacl) x
                 where p.oid in (${FNS.map((f) => `'${f}'::regprocedure`).join(', ')}))::text),
    ('shape', (select string_agg(distinct p.prosecdef::text || ':' || array_to_string(p.proconfig, ';'), '|') from pg_proc p
                where p.oid in (${FNS.map((f) => `'${f}'::regprocedure`).join(', ')})));`,
  (r) => out(r).authenticated === 'true' && out(r).anon === 'false' && out(r).public === 'false' && out(r).shape === 'true:search_path=pg_catalog, public');

T('anon, a member, and an administrator without the second factor are refused everywhere', `
  ${REPORT} ${REQUEST()}
  ${asAnon}
  ${attempt('anon_report', `perform public.staff_resolve_report(${RID}, 'dismiss')`)}
  ${back}
  ${as(A.m)}
  ${attempt('member_report', `perform public.staff_resolve_report(${RID}, 'dismiss')`)}
  ${attempt('member_request', `perform public.staff_review_activation(${QID}, 'reject')`)}
  ${attempt('member_business', `perform public.staff_set_business_status('${A.b}'::uuid, 'deactivate', null, null)`)}
  ${back}
  ${as(A.a, 'aal1')}
  ${attempt('aal1_report', `perform public.staff_resolve_report(${RID}, 'dismiss')`)}
  ${attempt('aal1_business', `perform public.staff_set_business_status('${A.b}'::uuid, 'deactivate', null, null)`)}
  ${back}
  insert into t_out select 'untouched', (select status from public.reports where id = ${RID}) || '/' || (select status from public.business_profiles where id = '${A.b}');`,
  (r) => ['anon_report', 'member_report', 'member_request', 'member_business', 'aal1_report', 'aal1_business'].every((k) => out(r)[k] === 'ERROR 42501')
    && out(r).untouched === 'pending/active');

T('reports: a reports worker dismisses once; a second decision is refused; banning needs the users power', `
  ${REPORT} ${worker(['reports'])}
  ${as(A.m)}
  ${attempt('ban_without_users', `perform public.staff_resolve_report(${RID}, 'ban')`)}
  ${back}
  insert into t_out select 'after_refused_ban', (select status from public.reports where id = ${RID}) || '/' || (select coalesce(status, 'active') from public.profiles where id = '${A.m}');
  ${as(A.m)}
  r := public.staff_resolve_report(${RID}, 'dismiss');
  insert into t_out values ('dismissed', r ->> 'status');
  ${attempt('again', `perform public.staff_resolve_report(${RID}, 'resolve')`)}
  ${back}`,
  (r) => out(r).ban_without_users === 'ERROR 42501' && out(r).after_refused_ban === 'pending/active'
    && out(r).dismissed === 'dismissed' && out(r).again === 'ERROR 55000');

T('reports: an administrator\'s ban really bans the reported person and resolves the report', `
  ${REPORT}
  ${as(A.a)}
  r := public.staff_resolve_report(${RID}, 'ban');
  ${back}
  insert into t_out values
    ('report', (select status from public.reports where id = ${RID})),
    ('banned', (select status || ':' || coalesce(is_banned, false)::text from public.profiles where id = '${A.m}'));`,
  (r) => out(r).report === 'resolved' && out(r).banned === 'banned:true');

T('activations: reactivating an account takes the users power too; with it the account is active and the request "approved"', `
  ${deactivateM} ${REQUEST()} ${worker(['activations'])}
  ${as(A.m)}
  ${attempt('activations_only', `perform public.staff_review_activation(${QID}, 'approve')`)}
  ${back}
  insert into t_out select 'still_pending', (select status from public.activation_requests where id = ${QID});
  update public.workers set permissions = '["activations","users"]'::jsonb where id = '${A.m}';
  ${as(A.m)}
  r := public.staff_review_activation(${QID}, 'approve');
  ${back}
  insert into t_out values
    ('request', (select status from public.activation_requests where id = ${QID})),
    ('account', (select status || ':' || (deactivated_until is null)::text from public.profiles where id = '${A.m}'));`,
  (r) => out(r).activations_only === 'ERROR 42501' && out(r).still_pending === 'pending'
    && out(r).request === 'approved' && out(r).account === 'active:true');

T('activations: an activations worker rejects a request on their own, and nobody decides it twice', `
  ${REQUEST()} ${worker(['activations'])}
  ${as(A.m)}
  r := public.staff_review_activation(${QID}, 'reject');
  ${attempt('again', `perform public.staff_review_activation(${QID}, 'approve')`)}
  ${back}
  ${as(A.a)}
  ${attempt('admin_again', `perform public.staff_review_activation(${QID}, 'approve')`)}
  ${back}
  insert into t_out values ('request', (select status from public.activation_requests where id = ${QID}));`,
  (r) => out(r).request === 'rejected' && out(r).again === 'ERROR 55000' && out(r).admin_again === 'ERROR 55000');

T('activations: a ban is never lifted from a request, and a page is reactivated only by an administrator', `
  update public.profiles set status = 'banned', is_banned = true where id = '${A.m}';
  ${REQUEST()}
  ${as(A.a)}
  ${attempt('banned', `perform public.staff_review_activation(${QID}, 'approve')`)}
  ${back}
  delete from public.activation_requests where id = ${QID};
  update public.profiles set status = 'active', is_banned = false where id = '${A.m}';
  ${deactivateB} ${REQUEST(A.b)} ${worker(['activations'])}
  ${as(A.m)}
  ${attempt('worker_business', `perform public.staff_review_activation(${QID}, 'approve')`)}
  ${back}
  ${as(A.a)}
  r := public.staff_review_activation(${QID}, 'approve');
  ${back}
  insert into t_out values ('page', (select status from public.business_profiles where id = '${A.b}')),
    ('request', (select status from public.activation_requests where id = ${QID}));`,
  (r) => out(r).banned === 'ERROR 55000' && out(r).worker_business === 'ERROR 42501' && out(r).page === 'active' && out(r).request === 'approved');

T('businesses: a businesses worker may deactivate a page but not reactivate or delete it', `
  ${worker(['businesses'])}
  ${as(A.m)}
  r := public.staff_set_business_status('${A.b}'::uuid, 'deactivate', 'Teste automatico', 2);
  ${attempt('reactivate', `perform public.staff_set_business_status('${A.b}'::uuid, 'activate', null, null)`)}
  ${attempt('delete', `perform public.staff_set_business_status('${A.b}'::uuid, 'delete', null, null)`)}
  ${attempt('bad_period', `perform public.staff_set_business_status('${A.b}'::uuid, 'deactivate', null, 500)`)}
  ${back}
  insert into t_out values ('page', (select status || ':' || (deactivated_until > now() + interval '55 days')::text || ':' || coalesce(deactivation_reason, '') from public.business_profiles where id = '${A.b}'));`,
  (r) => out(r).page === 'deactivated:true:Teste automatico' && out(r).reactivate === 'ERROR 42501'
    && out(r).delete === 'ERROR 42501' && out(r).bad_period === 'ERROR 22023');

T('businesses: an administrator reactivates only a deactivated page (pending pages go through Aprovações)', `
  ${as(A.a)}
  ${attempt('active_page', `perform public.staff_set_business_status('${A.b}'::uuid, 'activate', null, null)`)}
  ${back}
  ${deactivateB}
  ${as(A.a)}
  r := public.staff_set_business_status('${A.b}'::uuid, 'activate', null, null);
  ${back}
  insert into t_out values ('page', (select status || ':' || (deactivated_until is null)::text from public.business_profiles where id = '${A.b}'));`,
  (r) => out(r).active_page === 'ERROR 55000' && out(r).page === 'active:true');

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
