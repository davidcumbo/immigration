#!/usr/bin/env node
/**
 * Post moderation privacy — the live database (migration 20261015190000).
 *
 *   node supabase/tests/post_moderation_privacy.mjs [--phase a|b] [--inject <migration.sql>]
 *
 * Same technique as notifications_authorization.mjs: every case runs against the live database
 * inside its own rolled-back transaction, impersonating REAL accounts through `set local role
 * authenticated` + `request.jwt.claims` — the path PostgREST takes. Nothing is ever committed.
 *
 * The rules under test: a moderation decision (note, moderator, time) lives in post_moderation;
 * its note reaches the post's author and the admins only — not an approvals worker nor a finance
 * employee, whom fin_can_moderate() admits; the old columns on posts stay empty (phase a) or are
 * gone (phase b, after the migration that drops them); the three shared projections carry no
 * staff field; only an admin may call moderate_post.
 *
 *   --phase a|b      a (default): the old columns exist and are always null. b: reading or
 *                    writing them fails with 42703.
 *   --inject <file>  a rehearsal: the migration is run inside each case's transaction, right after
 *                    its `begin;`, so the cases test it before it is applied — and roll it back.
 *
 * Actors (discovered, never hard-coded): AD an admin; W a non-admin active worker holding
 * 'approvals'; R an active 'reports' worker with neither 'approvals' nor a financial role (SKIP
 * when none exists); M1 and M2, two members with no role, no active worker row and no pending
 * compliance (M2 is made a finance employee inside the case that needs one, and rolled back).
 * Prints case names and PASS, FAIL or SKIP only — never an id, a note or a token. A
 * note is compared inside SQL: it goes into a transaction-local setting and is never returned.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const PROJECT_REF = process.env.SUPABASE_PROJECT_REF || 'aqntoiismiwfjnknjhyk';

const args = process.argv.slice(2);
const argAfter = (flag) => { const i = args.indexOf(flag); return i >= 0 ? args[i + 1] : null; };
const PHASE = argAfter('--phase') ?? 'a';
if (PHASE !== 'a' && PHASE !== 'b') { console.error('--phase is a or b'); process.exit(2); }
const injectPath = argAfter('--inject');
const INJECT = injectPath ? readFileSync(resolve(injectPath), 'utf8') : '';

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
  with roleless as (
    select p.id, p.created_at from public.profiles p join auth.users u on u.id = p.id
     where not exists (select 1 from public.user_roles ur where ur.user_id = p.id and (ur.role = 'admin' or ur.financial_role is not null))
       and not exists (select 1 from public.workers w where w.id = p.id and w.is_active)
       and not exists (select 1 from public.compliance_demands c where c.user_id = p.id and c.status = 'pending')
       and not coalesce(p.is_banned, false) and coalesce(p.status, 'active') = 'active'
  ), staff as (
    select w.id, w.permissions from public.workers w
     where w.is_active
       and not exists (select 1 from public.user_roles ur where ur.user_id = w.id and (ur.role = 'admin' or ur.financial_role is not null))
  )
  select (select ur.user_id from public.user_roles ur where ur.role = 'admin' order by ur.user_id limit 1) as ad,
         (select s.id from staff s where s.permissions ? 'approvals' order by s.id limit 1) as w,
         (select s.id from staff s where s.permissions ? 'reports' and not s.permissions ? 'approvals' order by s.id limit 1) as r,
         (select r.id from roleless r order by r.created_at limit 1) as m1,
         (select r.id from roleless r order by r.created_at limit 1 offset 1) as m2;`);
if (!actors.ok) { console.error('Cannot read the actors.'); process.exit(2); }
const A = JSON.parse(actors.text)[0];
if (!A || !A.ad || !A.m1 || !A.m2) {
  console.error('Cannot run: need an admin and two members with no role.');
  process.exit(2);
}

// ── SQL building blocks ─────────────────────────────────────────────────────────────────────
// Acting as an account: a literal id, or an expression evaluated inside the case.
const asExpr = (expr) => `perform set_config('request.jwt.claims', json_build_object('sub', ${expr}, 'role', 'authenticated')::text, true); set local role authenticated;`;
const as = (uid) => asExpr(`'${uid}'`);
const back = `reset role; perform set_config('request.jwt.claims', '', true);`;
const put = (key, expr) => `insert into t_out values ('${key}', (${expr})::text);`;
// A statement's outcome: '<n> rows' or the SQLSTATE it raised.
const attempt = (key, statement) => `
  begin
    ${statement};
    get diagnostics v_n = row_count;
    insert into t_out values ('${key}', v_n || ' rows');
  exception when others then
    insert into t_out values ('${key}', 'ERROR ' || sqlstate);
  end;`;
// Whether a projection carries a staff field at any depth, or a note's text (held in a setting).
const carries = (v, setting) => `(jsonb_path_exists(${v}, '$.**.moderation_note') or jsonb_path_exists(${v}, '$.**.moderated_by')
  or jsonb_path_exists(${v}, '$.**.moderated_at') or position(current_setting('${setting}') in ${v}::text) > 0)`;
// A post M1 writes for a case, and a random marker the admin's decision carries as its note.
const fixture = `
  perform set_config('test.marker', 'pmp-' || md5(random()::text), true);
  ${as(A.m1)}
  insert into public.posts (author_id, content) values ('${A.m1}', 'Teste de privacidade da moderação') returning id into v_post;
  ${back}`;
const decide = (status) => `
  ${as(A.ad)}
  perform public.moderate_post(v_post, '${status}', current_setting('test.marker'));
  ${back}`;
const reads = (key, uid) => `
  ${as(uid)}
  ${put(key, `exists (select 1 from public.post_moderation where post_id = v_post and note = current_setting('test.marker'))`)}
  ${back}`;

const SETUP = `
create temp table t_out (k text primary key, v text) on commit drop;
grant select, insert on t_out to authenticated;`;
const cases = [];
// skipIf: decided before the case runs (a missing actor). skippedWhen: decided from its rows.
const T = (name, body, check, { skipIf = false, skippedWhen = () => false } = {}) => cases.push({
  name, check, skipIf, skippedWhen,
  sql: `${SETUP}\ndo $case$\ndeclare v_n int; v_post uuid; v_other uuid; v_author uuid; v_status text; v jsonb;\nbegin\n${body}\nend $case$;\nselect k, v from t_out order by k;`,
});
const out = (rows) => Object.fromEntries(rows.map((r) => [r.k, r.v]));

// ── 1. The catalogue ────────────────────────────────────────────────────────────────────────
T('the record is closed: RLS, one SELECT policy, (post_id, note) to authenticated only, no publication', `
  ${put('rls', `(select relrowsecurity from pg_class where oid = 'public.post_moderation'::regclass)`)}
  ${put('policies', `(select string_agg(polname || ':' || polcmd::text, ',') from pg_policy where polrelid = 'public.post_moderation'::regclass)`)}
  ${put('table_grants', `(select count(*) from pg_class c cross join lateral aclexplode(c.relacl) x
                          where c.oid = 'public.post_moderation'::regclass
                            and (x.grantee = 0 or x.grantee in (select oid from pg_roles where rolname in ('anon', 'authenticated', 'service_role'))))`)}
  ${put('column_grants', `(select string_agg(a.attname || ':' || coalesce(r.rolname, 'PUBLIC') || ':' || x.privilege_type, ',' order by a.attname, x.privilege_type)
                           from pg_attribute a cross join lateral aclexplode(a.attacl) x left join pg_roles r on r.oid = x.grantee
                          where a.attrelid = 'public.post_moderation'::regclass and a.attnum > 0)`)}
  ${put('published', `exists (select 1 from pg_publication_tables where schemaname = 'public' and tablename = 'post_moderation')`)}`,
  (r) => out(r).rls === 'true' && out(r).policies === 'post_moderation_select_audience:r' && out(r).table_grants === '0'
    && out(r).column_grants === 'note:authenticated:SELECT,post_id:authenticated:SELECT' && out(r).published === 'false');

T('the writer and the guard are pinned; the projections are SECURITY INVOKER, authenticated only; search reads the record', `
  ${put('definers', `(select count(*) from pg_proc p
                     where p.oid in ('public.moderate_post(uuid, text, text)'::regprocedure, 'public.enforce_post_moderation()'::regprocedure)
                       and p.prosecdef and exists (select 1 from unnest(p.proconfig) c where c like 'search_path=%'))`)}
  ${put('guard_callable', `has_function_privilege('public', 'public.enforce_post_moderation()', 'execute')
                           or has_function_privilege('anon', 'public.enforce_post_moderation()', 'execute')
                           or has_function_privilege('authenticated', 'public.enforce_post_moderation()', 'execute')`)}
  ${put('writer', `has_function_privilege('authenticated', 'public.moderate_post(uuid, text, text)', 'execute')
                   and not has_function_privilege('anon', 'public.moderate_post(uuid, text, text)', 'execute')`)}
  ${put('projections', `(select count(*) from pg_proc p
                        where p.oid in ('public.get_cached_feed_page(integer, timestamptz)'::regprocedure,
                                        'public.feed_hydrate_posts(uuid[])'::regprocedure,
                                        'public.get_cached_profile_view(uuid)'::regprocedure)
                          and not p.prosecdef and has_function_privilege('authenticated', p.oid, 'execute')
                          and not has_function_privilege('anon', p.oid, 'execute'))`)}
  ${put('search', `position('from public.post_moderation pm where pm.post_id = p.id' in pg_get_functiondef('public.search_project_entity(text, uuid)'::regprocedure)) > 0
                   and position('coalesce(p.moderated_at, p.created_at)' in pg_get_functiondef('public.search_project_entity(text, uuid)'::regprocedure)) = 0`)}`,
  (r) => out(r).definers === '2' && out(r).guard_callable === 'false' && out(r).writer === 'true'
    && out(r).projections === '3' && out(r).search === 'true');

T(PHASE === 'a' ? 'no post row carries a moderation value; the records hold the decisions' : 'the old columns are gone; the records hold the decisions', `
  ${PHASE === 'a'
    ? put('old', `(select count(*) from public.posts where moderation_note is not null or moderated_by is not null or moderated_at is not null)`)
    : put('old', `(select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'posts'
                    and column_name in ('moderation_note', 'moderated_by', 'moderated_at'))`)}
  ${put('records', `(select count(*) >= 7 from public.post_moderation)`)}
  ${put('notes', `(select count(*) >= 1 from public.post_moderation where note is not null)`)}`,
  (r) => out(r).old === '0' && out(r).records === 'true' && out(r).notes === 'true');

// ── 2. The real post with a note ─────────────────────────────────────────────────────────────
T('the approved post with a note: a member who is not its author gets neither a staff field nor the note through any shared projection', `
  select pm.post_id, p.author_id into v_post, v_author
    from public.post_moderation pm join public.posts p on p.id = pm.post_id
   where pm.note is not null and p.status = 'approved' and p.youtube_url is null and p.business_id is null
   order by pm.moderated_at desc limit 1;
  if v_post is null then
    insert into t_out values ('skip', 'true');
    return;
  end if;
  perform set_config('test.note', (select note from public.post_moderation where post_id = v_post), true);
  ${asExpr(`case when v_author = '${A.m1}' then '${A.m2}' else '${A.m1}' end`)}
  v := public.get_cached_feed_page(0, null);
  ${put('feed', `not ${carries('v', 'test.note')}`)}
  v := public.feed_hydrate_posts(array[v_post]);
  ${put('hydrate', `jsonb_array_length(v) = 1 and not ${carries('v', 'test.note')}`)}
  v := public.get_cached_profile_view(v_author);
  ${put('profile', `position(v_post::text in v::text) > 0 and not ${carries('v', 'test.note')}`)}
  ${put('record', `(select count(*) from public.post_moderation where post_id = v_post)`)}
  ${back}`,
  (r) => out(r).feed === 'true' && out(r).hydrate === 'true' && out(r).profile === 'true' && out(r).record === '0',
  { skippedWhen: (r) => out(r).skip === 'true' });

// ── 3. Who reads a note ──────────────────────────────────────────────────────────────────────
T('a rejection\'s note: the author and the admin read it; another member, an approvals worker, a reports worker read nothing', `
  ${fixture}
  ${decide('rejected')}
  ${reads('author', A.m1)}
  ${as(A.m2)}
  ${put('member_records', `(select count(*) from public.post_moderation where post_id = v_post)`)}
  ${put('member_sees_post', `(select count(*) from public.posts where id = v_post)`)}
  ${back}
  ${A.w ? reads('approvals_worker', A.w) : put('approvals_worker', `'skip'`)}
  ${A.r ? `${as(A.r)} ${put('reports_worker_records', `(select count(*) from public.post_moderation where post_id = v_post)`)} ${back}` : put('reports_worker_records', `'skip'`)}
  ${reads('admin', A.ad)}`,
  (r) => out(r).author === 'true' && out(r).member_records === '0' && out(r).member_sees_post === '0' && out(r).admin === 'true'
    && ['false', 'skip'].includes(out(r).approvals_worker) && ['0', 'skip'].includes(out(r).reports_worker_records));

T('a finance employee — admitted by the real fin_can_moderate() — reads no record and cannot moderate', `
  ${fixture}
  ${decide('rejected')}
  insert into public.user_roles (user_id, role, financial_role) values ('${A.m2}', 'user', 'employee')
  on conflict (user_id) do update set financial_role = 'employee';
  ${as(A.m2)}
  ${put('gate', `(select public.fin_can_moderate())`)}
  ${put('records', `(select count(*) from public.post_moderation where post_id = v_post)`)}
  ${attempt('decision', `perform public.moderate_post(v_post, 'rejected', 'pmp-f')`)}
  ${back}`,
  (r) => out(r).gate === 'true' && out(r).records === '0' && out(r).decision === 'ERROR 42501');

// ── 4. An approved post ─────────────────────────────────────────────────────────────────────
T('an approval with a note: another member reads no record, and no shared projection — the author\'s profile included — carries it', `
  ${fixture}
  ${decide('approved')}
  ${as(A.m2)}
  ${PHASE === 'a'
    ? put('old_columns', `(select moderation_note is null and moderated_by is null and moderated_at is null from public.posts where id = v_post)`)
    : attempt('old_columns', `execute format('select moderation_note from public.posts where id = %L', v_post)`)}
  ${put('records', `(select count(*) from public.post_moderation where post_id = v_post)`)}
  v := public.get_cached_feed_page(0, null);
  ${put('feed', `position(v_post::text in v::text) > 0 and not ${carries('v', 'test.marker')}`)}
  v := public.feed_hydrate_posts(array[v_post]);
  ${put('hydrate', `jsonb_array_length(v) = 1 and not ${carries('v', 'test.marker')}`)}
  v := public.get_cached_profile_view('${A.m1}');
  ${put('profile', `position(v_post::text in v::text) > 0 and not ${carries('v', 'test.marker')}`)}
  ${back}`,
  (r) => out(r).old_columns === (PHASE === 'a' ? 'true' : 'ERROR 42703') && out(r).records === '0'
    && out(r).feed === 'true' && out(r).hydrate === 'true' && out(r).profile === 'true');

// ── 5. Only an admin moderates ──────────────────────────────────────────────────────────────
T('an approvals worker can neither change a status nor rewrite a decision (42501), and nothing of it is written, logged or sent', `
  ${fixture}
  select status into v_status from public.posts where id = v_post;
  ${as(A.w)}
  ${attempt('decision', `perform public.moderate_post(v_post, case when v_status = 'rejected' then 'approved' else 'rejected' end, 'pmp-w')`)}
  ${attempt('same_status', `perform public.moderate_post(v_post, v_status, 'pmp-w')`)}
  ${back}
  ${put('record', `exists (select 1 from public.post_moderation where post_id = v_post)`)}
  ${put('status_kept', `(select status from public.posts where id = v_post) = v_status`)}
  ${put('notified', `(select count(*) from public.notifications where link_path = '/post/' || v_post::text)`)}
  ${put('logged', `(select count(*) from public.worker_action_log where entity_id = v_post)`)}`,
  (r) => out(r).decision === 'ERROR 42501' && out(r).same_status === 'ERROR 42501' && out(r).record === 'false' && out(r).status_kept === 'true'
    && out(r).notified === '0' && out(r).logged === '0',
  { skipIf: !A.w });

// ── 6. What an author can write ─────────────────────────────────────────────────────────────
T(PHASE === 'a' ? 'an author cannot change her post\'s status, and the old columns stay null whatever she sends' : 'an author cannot change her post\'s status, and the old columns cannot be written', `
  ${fixture}
  select status into v_status from public.posts where id = v_post;
  ${as(A.m1)}
  update public.posts set status = case when status = 'approved' then 'rejected' else 'approved' end where id = v_post;
  ${PHASE === 'a'
    ? `insert into public.posts (author_id, content, moderation_note, moderated_by, moderated_at)
         values ('${A.m1}', 'Teste de privacidade da moderação', 'pmp-forjada', '${A.m1}', now()) returning id into v_other;`
    : attempt('insert_old', `execute format('insert into public.posts (author_id, content, moderation_note) values (%L, %L, %L)', '${A.m1}', 'Teste', 'pmp-forjada')`)}
  ${back}
  ${PHASE === 'a'
    ? put('stored_null', `(select moderation_note is null and moderated_by is null and moderated_at is null from public.posts where id = v_other)`)
    : ''}
  ${put('status_kept', `(select status from public.posts where id = v_post) = v_status`)}`,
  (r) => out(r).status_kept === 'true' && (PHASE === 'a' ? out(r).stored_null === 'true' : out(r).insert_old === 'ERROR 42703'));

// ── 7. The record goes with its post ────────────────────────────────────────────────────────
T('an author deleting her post deletes its record', `
  ${fixture}
  ${decide('rejected')}
  ${as(A.m1)}
  delete from public.posts where id = v_post;
  ${back}
  ${put('record_gone', `not exists (select 1 from public.post_moderation where post_id = v_post)`)}`,
  (r) => out(r).record_gone === 'true');

// ── Run ─────────────────────────────────────────────────────────────────────────────────────
let failures = 0;
let skipped = 0;
for (const c of cases) {
  if (c.skipIf) { skipped += 1; console.log(`SKIP  ${c.name}`); continue; }
  const { ok, text } = await query(`begin;\n${INJECT}\n${c.sql}\nrollback;`);
  if (!ok) {
    failures += 1;
    // The SQLSTATE only: an error text may quote a value.
    const code = (text.match(/ERROR:\s+([0-9A-Z]{5}):/) || [])[1] ?? 'request failed';
    console.log(`FAIL  ${c.name}  -- ${code}`);
    continue;
  }
  let rows = [];
  try { rows = JSON.parse(text); } catch { /* no result set */ }
  if (c.skippedWhen(rows)) { skipped += 1; console.log(`SKIP  ${c.name}`); continue; }
  const pass = !!c.check(rows);
  if (!pass) failures += 1;
  // On a failure, the names of the checks that did not hold — never their values beyond the
  // booleans, counts and SQLSTATEs the cases record.
  const detail = pass ? '' : `  -- ${JSON.stringify(out(rows))}`;
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${c.name}${detail}`);
}

console.log(`\n${cases.length - failures - skipped}/${cases.length} passed, ${skipped} skipped${INJECT ? ` (with ${injectPath} injected)` : ''}, phase ${PHASE}`);
process.exit(failures ? 1 : 0);
