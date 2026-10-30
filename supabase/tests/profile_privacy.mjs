#!/usr/bin/env node
/**
 * Profile PII privacy — boundary tests.
 *
 *   node supabase/tests/profile_privacy.mjs
 *
 * Asserts that email and the moderation fields on public.profiles are reachable
 * only by the row's own owner, a platform admin, or a worker holding the 'users'
 * permission — and that the ordinary public columns still are not.
 *
 * Runs against the live database inside rolled-back transactions, impersonating
 * users the way PostgREST does (`set local role authenticated` + a
 * request.jwt.claims payload), so it tests the grants and the view rather than
 * the frontend's opinion of them.
 *
 * Credentials: SUPABASE_ACCESS_TOKEN, or the repo's gitignored .mcp.json.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const PROJECT_REF = process.env.SUPABASE_PROJECT_REF || 'aqntoiismiwfjnknjhyk';

const token = process.env.SUPABASE_ACCESS_TOKEN || (() => {
  try {
    return JSON.parse(readFileSync(`${REPO}/.mcp.json`, 'utf8'))
      .mcpServers.supabase.env.SUPABASE_ACCESS_TOKEN;
  } catch {
    console.error('No SUPABASE_ACCESS_TOKEN and no readable .mcp.json.');
    process.exit(2);
  }
})();

async function query(sql) {
  const res = await fetch(`https://api.supabase.com/v1/projects/${PROJECT_REF}/database/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: sql }),
  });
  return { ok: res.ok, text: await res.text() };
}

const asUser = (uid, sql) => `begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"${uid}","role":"authenticated"}';
${sql}
rollback;`;

// The "member" must hold none of the four privileged positions, or the whole
// suite would be asserting against the wrong baseline.
const actorsRes = await query(`
  select
    (select ur.user_id from public.user_roles ur where ur.role = 'admin' limit 1) as admin,
    (select w.id from public.workers w
      where w.is_active
        and not exists (select 1 from public.user_roles ur where ur.user_id = w.id and ur.role = 'admin')
      limit 1) as worker,
    (select p.id from public.profiles p
      where not exists (select 1 from public.user_roles ur
                         where ur.user_id = p.id
                           and (ur.role = 'admin' or ur.financial_role is not null))
        and not exists (select 1 from public.workers w where w.id = p.id and w.is_active)
      order by p.created_at limit 1) as member,
    (select p.id from public.profiles p
      where not exists (select 1 from public.user_roles ur where ur.user_id = p.id and ur.role = 'admin')
      order by p.created_at desc limit 1) as other;`);
if (!actorsRes.ok) { console.error(actorsRes.text); process.exit(2); }
const A = JSON.parse(actorsRes.text)[0];
if (!A.admin || !A.member) { console.error('Cannot run: need an admin and an unprivileged member.'); process.exit(2); }

const cases = [];
const T = (name, uid, sql, expect, check) => cases.push({ name, uid, sql, expect, check });

// --- the private columns are gone from the base table --------------------
T('DENY member selecting profiles.email', A.member,
  `select email from public.profiles limit 1;`, 'error');
T('DENY member selecting profiles.is_banned', A.member,
  `select is_banned from public.profiles limit 1;`, 'error');
T('DENY member selecting profiles.status', A.member,
  `select status from public.profiles limit 1;`, 'error');
T('DENY member selecting profiles.deactivation_reason', A.member,
  `select deactivation_reason from public.profiles limit 1;`, 'error');
T('DENY member doing select * on profiles', A.member,
  `select * from public.profiles limit 1;`, 'error');
T('DENY member filtering by email', A.member,
  `select id from public.profiles where email = 'x@y.z';`, 'error');
T('DENY member reading their OWN email off the base table', A.member,
  `select email from public.profiles where id = '${A.member}';`, 'error');

// --- the public columns still work ---------------------------------------
T('ALLOW member reading the public profile columns', A.member,
  `select count(*)::int as n from (
     select id, username, full_name, avatar_url, bio, country, current_city,
            profession, interests, platform_role, community_visas
       from public.profiles limit 5) t;`, 'ok', r => r[0].n > 0);

// --- the view: own row, admin, or a 'users' worker ------------------------
T('ALLOW member reading their own row through the view, email included', A.member,
  `select (email is not null) as has_email from public.profiles_private where id = '${A.member}';`,
  'ok', r => r.length === 1);
T('the view returns ONLY the member own row', A.member,
  `select count(*)::int as n from public.profiles_private;`, 'ok', r => r[0].n === 1);
T('DENY member reading someone else through the view', A.member,
  `select count(*)::int as n from public.profiles_private where id = '${A.other}';`,
  'ok', r => r[0].n === 0);
T('ALLOW admin reading every row through the view', A.admin,
  `select count(*)::int as n from public.profiles_private;`, 'ok', r => r[0].n > 1);
T('ALLOW admin reading another user email', A.admin,
  `select count(email)::int as n from public.profiles_private where id = '${A.member}';`,
  'ok', r => r[0].n === 1);
T('ALLOW admin doing select * through the view', A.admin,
  `select * from public.profiles_private limit 1;`, 'ok');
// The view reads the private columns with its OWNER's rights; its WHERE is the gate. Switched to the
// caller's rights (the Security Advisor's "Security Definer View" fix), every member's own-account read
// failed with 42501 and their own profile page showed an error — production, 2026-10-30. The flag is
// expected for this view and must never be "fixed".
T('the view runs with its owner\'s rights, security_barrier on', A.member,
  `select coalesce('security_invoker=true' = any (c.reloptions), false) as invoker, 'security_barrier=true' = any (c.reloptions) as barrier
     from pg_class c where c.oid = 'public.profiles_private'::regclass;`,
  'ok', r => r[0].invoker === false && r[0].barrier === true);
T('ALLOW member loading their own account in one read (session_bootstrap), their own row only', A.member,
  `select (b -> 'profile' ->> 'id') = '${A.member}' as own, (b -> 'profile' ->> 'email') is not null as has_email
     from (select public.session_bootstrap() as b) s;`,
  'ok', r => r[0].own === true && r[0].has_email === true);

// --- staff: any active worker, not only the 'users' permission -----------
// The approvals/activations/credit queues all render the owner's email, so a
// worker granted only 'approvals' must still see it.
if (A.worker) {
  T('ALLOW an active worker reading other users through the view', A.worker,
    `select count(*)::int as n from public.profiles_private;`, 'ok', r => r[0].n > 1);
  T('ALLOW an active worker reading another user email', A.worker,
    `select count(email)::int as n from public.profiles_private where id = '${A.member}';`,
    'ok', r => r[0].n === 1);
  T('DENY that same worker reading email off the base table', A.worker,
    `select email from public.profiles limit 1;`, 'error');
}

// --- anon is untouched and still locked out ------------------------------
T('DENY anon touching the view', A.member,
  `set local role anon;
   select count(*)::int as n from public.profiles_private;`, 'error');
T('DENY anon selecting profiles.email', A.member,
  `set local role anon;
   select email from public.profiles limit 1;`, 'error');

// --- the paths the frontend depends on -----------------------------------
T('support_contact_id() resolves without reading email from a session', A.member,
  `select public.support_contact_id() is not null as ok;`, 'ok', r => r[0].ok === true);

let failures = 0;
for (const c of cases) {
  const { ok, text } = await query(asUser(c.uid, c.sql));
  let pass, detail = '';
  if (c.expect === 'error') {
    pass = !ok;
    if (!pass) detail = 'expected a refusal, got success';
  } else if (!ok) {
    pass = false;
    detail = (JSON.parse(text).message || text).slice(0, 160);
  } else {
    let rows = [];
    try { rows = JSON.parse(text); } catch { /* no result set */ }
    pass = c.check ? !!c.check(rows) : true;
    if (!pass) detail = 'assertion failed: ' + JSON.stringify(rows).slice(0, 160);
  }
  if (!pass) failures += 1;
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${c.name}${detail ? '  -- ' + detail : ''}`);
}

console.log(`\n${cases.length - failures}/${cases.length} passed`);
process.exit(failures ? 1 : 0);
