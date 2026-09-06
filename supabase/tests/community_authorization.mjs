#!/usr/bin/env node
/**
 * Community Management — authorization boundary tests.
 *
 *   node supabase/tests/community_authorization.mjs
 *
 * These cannot run under vitest: the boundary being tested is RLS and the
 * SECURITY DEFINER RPCs, which only exist in Postgres. Each case runs against
 * the live database inside a rolled-back transaction, impersonating a real user
 * exactly the way PostgREST does — `set local role authenticated` plus a
 * request.jwt.claims payload, which is what auth.uid() reads. That means these
 * exercise the same path a hand-crafted HTTP request from a browser would take,
 * with the frontend removed entirely.
 *
 * Nothing is written: every case is wrapped in begin/rollback.
 *
 * Credentials: SUPABASE_ACCESS_TOKEN from the environment, or the repo's
 * gitignored .mcp.json. Project ref: SUPABASE_PROJECT_REF or the default below.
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

async function query(sql) {
  const res = await fetch(`https://api.supabase.com/v1/projects/${PROJECT_REF}/database/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: sql }),
  });
  const text = await res.text();
  return { ok: res.ok, text };
}

function asUser(uid, sql) {
  return `begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"${uid}","role":"authenticated"}';
${sql}
rollback;`;
}

// ---------------------------------------------------------------------------
// Discover real actors rather than hardcoding ids, so the suite keeps working
// as the data changes.
// ---------------------------------------------------------------------------
async function discoverActors() {
  const res = await query(`
    select
      (select ur.user_id from public.user_roles ur where ur.role = 'admin' limit 1) as admin,
      (select p.id from public.profiles p
        where p.platform_role = 'leader' and p.leadership_country_id is not null
          and not exists (select 1 from public.user_roles ur where ur.user_id = p.id and ur.role = 'admin')
        limit 1) as country_leader,
      (select p.id from public.profiles p
        where p.platform_role = 'coordinator' and p.leadership_country_id is not null
          and nullif(btrim(coalesce(p.leadership_city, '')), '') is not null
        limit 1) as city_leader,
      (select p.id from public.profiles p
        where p.platform_role = 'user'
          and not exists (select 1 from public.user_roles ur where ur.user_id = p.id and ur.role = 'admin')
          and not exists (select 1 from public.events e where e.organizer_id = p.id)
        order by p.created_at limit 1) as member,
      (select p.id from public.profiles p
        where p.platform_role = 'user'
          and not exists (select 1 from public.events e where e.organizer_id = p.id)
        order by p.created_at desc limit 1) as member2;`);
  if (!res.ok) throw new Error(res.text);
  const a = JSON.parse(res.text)[0];

  const ctx = await query(`
    select
      (select p.leadership_country_id from public.profiles p where p.id = '${a.country_leader}') as leader_country,
      (select p.leadership_country_id from public.profiles p where p.id = '${a.city_leader}') as city_country,
      (select p.leadership_city from public.profiles p where p.id = '${a.city_leader}') as city_name,
      (select c.id from public.countries c
        where c.id <> (select p.leadership_country_id from public.profiles p where p.id = '${a.country_leader}')
        limit 1) as other_country,
      (select e.id from public.events e
        where e.country_id = (select p.leadership_country_id from public.profiles p where p.id = '${a.country_leader}')
          and not (
            e.country_id = (select p.leadership_country_id from public.profiles p where p.id = '${a.city_leader}')
            and public.community_city_key(e.city) is not distinct from
                public.community_city_key((select p.leadership_city from public.profiles p where p.id = '${a.city_leader}'))
          )
        order by e.created_at
        limit 1) as leader_event,
      (select count(*)::int from public.event_participants ep
        where ep.event_id = (select e.id from public.events e
          where e.country_id = (select p.leadership_country_id from public.profiles p where p.id = '${a.country_leader}')
            and not (
              e.country_id = (select p.leadership_country_id from public.profiles p where p.id = '${a.city_leader}')
              and public.community_city_key(e.city) is not distinct from
                  public.community_city_key((select p.leadership_city from public.profiles p where p.id = '${a.city_leader}'))
            )
          order by e.created_at
          limit 1)) as leader_event_participants,
      (select ep.user_id from public.event_participants ep
        join public.events e on e.id = ep.event_id
        where e.country_id = (select p.leadership_country_id from public.profiles p where p.id = '${a.country_leader}')
          and ep.status <> 'cancelou'
          and (select pr.platform_role from public.profiles pr where pr.id = ep.user_id) = 'user'
          -- platform_role and user_roles are TWO different admin sources on this database,
          -- and community_set_member_status checks the second one. Filtering only on the
          -- first picked the platform admin as an "ordinary member", so the two suspension
          -- cases below asserted that a country leader may discipline an admin — the exact
          -- opposite of the rule the function enforces. They failed with 42501 for months
          -- and were read as drift rather than as the test being wrong.
          and not exists (select 1 from public.user_roles ur
                           where ur.user_id = ep.user_id and ur.role = 'admin')
        limit 1) as in_scope_member,
      -- An admin who is genuinely in scope, so the immunity rule gets a positive test
      -- instead of only being an accident of who the fixture picked.
      (select ep.user_id from public.event_participants ep
        join public.events e on e.id = ep.event_id
        where e.country_id = (select p.leadership_country_id from public.profiles p where p.id = '${a.country_leader}')
          and ep.status <> 'cancelou'
          and exists (select 1 from public.user_roles ur
                       where ur.user_id = ep.user_id and ur.role = 'admin')
        limit 1) as in_scope_admin;`);
  if (!ctx.ok) throw new Error(ctx.text);
  return { ...a, ...JSON.parse(ctx.text)[0] };
}

const A = await discoverActors();
for (const required of ['admin', 'country_leader', 'city_leader', 'member']) {
  if (!A[required]) {
    console.error(`Cannot run: no ${required} exists in this database.`);
    process.exit(2);
  }
}

const cases = [];
const T = (name, uid, sql, expect, check) => cases.push({ name, uid, sql, expect, check });

const OWN = A.leader_country;
const OTHER = A.other_country;
const CITY_COUNTRY = A.city_country;
const CITY = A.city_name;
const EVENT = A.leader_event;

// --- role resolution (observed through the only published surface) ----------
const roleOf = `select public.community_context() ->> 'role' as r;`;
T('admin resolves to global_admin', A.admin, roleOf, 'ok', r => r[0].r === 'global_admin');
T('national leader resolves to country_leader', A.country_leader, roleOf, 'ok', r => r[0].r === 'country_leader');
T('coordinator resolves to city_leader', A.city_leader, roleOf, 'ok', r => r[0].r === 'city_leader');
T('plain user resolves to member', A.member, roleOf, 'ok', r => r[0].r === 'member');

// --- least privilege: internal helpers are not RPC endpoints ----------------
T('DENY community_role() from a session', A.country_leader, `select public.community_role();`, 'error');
T('DENY community_scope_country() from a session', A.country_leader, `select public.community_scope_country();`, 'error');
T('DENY community_resolve_scope() from a session', A.country_leader,
  `select * from public.community_resolve_scope('community.members.read', '${OWN}'::uuid);`, 'error');
T('DENY the ledger trigger body as an RPC', A.country_leader, `select public.community_sync_role_ledger();`, 'error');
T('DENY the append-only guard as an RPC', A.member, `select public.community_block_mutation();`, 'error');
T('DENY the internal audit writer', A.member, `select public.community_audit_write('forged');`, 'error');
T('DENY the internal rate limiter', A.member, `select public.community_rate_limit('x', 1, 1);`, 'error');
T('DENY community_member_ids()', A.member, `select * from public.community_member_ids('${OWN}'::uuid, null);`, 'error');
T('ALLOW community_can() — RLS policies evaluate it as the caller', A.country_leader,
  `select public.community_can('community.members.read', '${OWN}'::uuid) as c;`, 'ok', r => r[0].c === true);

// --- cross-country IDOR ----------------------------------------------------
T('DENY country leader reading another country overview', A.country_leader,
  `select public.community_overview('${OTHER}'::uuid);`, 'error');
T('ALLOW country leader reading their own country', A.country_leader,
  `select public.community_overview('${OWN}'::uuid) as o;`, 'ok');
T('DENY country leader listing another country members', A.country_leader,
  `select * from public.community_members('${OTHER}'::uuid);`, 'error');
T('DENY country leader reading another country audit', A.country_leader,
  `select * from public.community_audit_list('${OTHER}'::uuid);`, 'error');
T('DENY country leader reading another country team', A.country_leader,
  `select * from public.community_team('${OTHER}'::uuid);`, 'error');

// --- cross-city IDOR, including case/accent variants ------------------------
T('DENY city leader reading a different city', A.city_leader,
  `select * from public.community_members('${CITY_COUNTRY}'::uuid, 'a-city-that-is-not-theirs');`, 'error');
T('city leader with no city filter is pinned to their own city', A.city_leader,
  `select (public.community_overview('${CITY_COUNTRY}'::uuid) ->> 'city') as c;`, 'ok', r => r[0].c === CITY);
T('city scope matching is case- and whitespace-insensitive', A.city_leader,
  `select (public.community_overview('${CITY_COUNTRY}'::uuid, '  ${CITY.toUpperCase()} ') ->> 'city') as c;`,
  'ok', r => r[0].c === CITY);

// --- members have no management access at all -------------------------------
T('DENY member calling the overview', A.member, `select public.community_overview('${OWN}'::uuid);`, 'error');
T('DENY member listing members', A.member, `select * from public.community_members('${OWN}'::uuid);`, 'error');
T('DENY member reading audit', A.member, `select * from public.community_audit_list();`, 'error');
T('member context carries no permissions', A.member,
  `select (public.community_context() -> 'permissions')::text as p;`, 'ok', r => r[0].p === '[]');
T('DENY member reading community_audit_log directly (RLS)', A.member,
  `select count(*)::int as n from public.community_audit_log;`, 'ok', r => r[0].n === 0);
T('DENY member reading community_incidents directly (RLS)', A.member,
  `select count(*)::int as n from public.community_incidents;`, 'ok', r => r[0].n === 0);

// --- privilege escalation ---------------------------------------------------
T('DENY country leader minting a global_admin', A.country_leader,
  `select public.community_assign_role('${A.member}'::uuid, 'global_admin', '${OWN}'::uuid);`, 'error');
T('DENY assign_role accepting an unknown role string', A.admin,
  `select public.community_assign_role('${A.member}'::uuid, 'admin', '${OWN}'::uuid);`, 'error');
T('DENY country leader appointing another country leader', A.country_leader,
  `select public.community_assign_role('${A.member}'::uuid, 'country_leader', '${OWN}'::uuid);`, 'error');
T('DENY city leader appointing a country leader', A.city_leader,
  `select public.community_assign_role('${A.member}'::uuid, 'country_leader', '${CITY_COUNTRY}'::uuid);`, 'error');
T('DENY city leader appointing a city leader', A.city_leader,
  `select public.community_assign_role('${A.member}'::uuid, 'city_leader', '${CITY_COUNTRY}'::uuid, '${CITY}');`, 'error');
T('DENY member assigning any role', A.member,
  `select public.community_assign_role('${A.member2}'::uuid, 'organizer', null, null, '${EVENT}'::uuid);`, 'error');
T('DENY country leader appointing a city leader in another country', A.country_leader,
  `select public.community_assign_role('${A.member}'::uuid, 'city_leader', '${OTHER}'::uuid, 'Anywhere');`, 'error');
T('DENY country leader promoting themselves', A.country_leader,
  `select public.community_assign_role('${A.country_leader}'::uuid, 'city_leader', '${OWN}'::uuid, 'Anywhere');`, 'error');
T('ALLOW country leader appointing a city leader inside their country', A.country_leader,
  `select public.community_assign_role('${A.member}'::uuid, 'city_leader', '${OWN}'::uuid, 'Testville');
   select platform_role as r, leadership_city as c from public.profiles where id = '${A.member}';`,
  'ok', r => r[0].r === 'coordinator' && r[0].c === 'Testville');

// --- direct table tampering, bypassing every RPC ----------------------------
T('DENY country leader writing profiles.platform_role directly (RLS)', A.country_leader,
  `update public.profiles set platform_role = 'leader', leadership_country_id = '${OTHER}'
    where id = '${A.member}';
   select platform_role as r from public.profiles where id = '${A.member}';`,
  'ok', r => r[0].r === 'user');
T('DENY member self-promoting to leader (trigger)', A.member,
  `update public.profiles set platform_role = 'leader', leadership_country_id = '${OWN}'
    where id = '${A.member}';`, 'error');
T('DENY member granting themselves platform admin', A.member,
  `insert into public.user_roles (user_id, role) values ('${A.member}', 'admin');`, 'error');
T('DENY member inserting a role assignment directly', A.member,
  `insert into public.community_role_assignments (user_id, role, event_id)
   values ('${A.member}', 'organizer', '${EVENT}');`, 'error');
T('DENY country leader inserting a role assignment directly', A.country_leader,
  `insert into public.community_role_assignments (user_id, role, country_id, city)
   values ('${A.member}', 'city_leader', '${OWN}', 'Testville');`, 'error');
T('DENY forging an audit row', A.country_leader,
  `insert into public.community_audit_log (actor_role, action) values ('global_admin', 'forged');`, 'error');
T('DENY an admin forging an audit row', A.admin,
  `insert into public.community_audit_log (actor_role, action) values ('x', 'y');`, 'error');

// --- event / attendance scoping --------------------------------------------
if (EVENT) {
  T('DENY city leader reading a participant list outside their city', A.city_leader,
    `select * from public.community_event_participants('${EVENT}'::uuid);`, 'error');
  T('ALLOW country leader reading a participant list in their country', A.country_leader,
    `select count(*)::int as n from public.community_event_participants('${EVENT}'::uuid);`, 'ok');
  T('DENY member reading a participant list they are not entitled to', A.member,
    `select * from public.community_event_participants('${EVENT}'::uuid);`, 'error');
  T('DENY city leader seeing other out-of-scope participants through the table (RLS)', A.city_leader,
    `select count(*)::int as n from public.event_participants
      where event_id = '${EVENT}' and user_id <> '${A.city_leader}';`,
    'ok', r => r[0].n === 0);
  T('DENY reading the qr_code column at all', A.member,
    `select qr_code from public.event_participants limit 1;`, 'error');
  T('DENY member checking in an arbitrary registration', A.member,
    `select public.checkin_participant((select id from public.event_participants limit 1));`, 'error');

  // Organizer: provisioned as the admin, then impersonated in the same
  // rolled-back transaction.
  const becomeOrganizer = `
set local request.jwt.claims = '{"sub":"${A.admin}","role":"authenticated"}';
select public.community_assign_role('${A.member}'::uuid, 'organizer', null, null, '${EVENT}'::uuid);
set local request.jwt.claims = '{"sub":"${A.member}","role":"authenticated"}';`;

  T('a co-organizer resolves to the organizer role', A.admin,
    `${becomeOrganizer}\nselect public.community_context() ->> 'role' as r;`, 'ok', r => r[0].r === 'organizer');
  T('an organizer sees exactly their assigned events', A.admin,
    `${becomeOrganizer}\nselect count(*)::int as n from public.community_events(null, null, 'all');`,
    'ok', r => r[0].n === 1);
  T('an organizer reads their own event participant list', A.admin,
    `${becomeOrganizer}\nselect count(*)::int as n from public.community_event_participants('${EVENT}'::uuid);`,
    'ok', r => r[0].n === A.leader_event_participants);
  T('DENY organizer reading a country member list', A.admin,
    `${becomeOrganizer}\nselect * from public.community_members('${OWN}'::uuid);`, 'error');
  T('DENY organizer reading a country overview', A.admin,
    `${becomeOrganizer}\nselect public.community_overview('${OWN}'::uuid);`, 'error');
  T('DENY organizer reading the team', A.admin,
    `${becomeOrganizer}\nselect * from public.community_team('${OWN}'::uuid);`, 'error');
  T('DENY organizer reading audit history', A.admin,
    `${becomeOrganizer}\nselect * from public.community_audit_list();`, 'error');
  T('DENY organizer assigning another organizer', A.admin,
    `${becomeOrganizer}\nselect public.community_assign_role('${A.member2}'::uuid, 'organizer', null, null, '${EVENT}'::uuid);`,
    'error');
  T('DENY organizer opening an incident', A.admin,
    `${becomeOrganizer}\nselect public.community_create_incident('conduct','x','y','${OWN}'::uuid);`, 'error');
  T('organizer context carries no country scope', A.admin,
    `${becomeOrganizer}\nselect (public.community_context() -> 'country_id')::text as c;`,
    'ok', r => r[0].c === 'null');
}

// --- injection / enumeration ------------------------------------------------
T('search wildcards are escaped, not interpreted', A.country_leader,
  `select count(*)::int as n from public.community_members('${OWN}'::uuid, null, '%');`, 'ok', r => r[0].n === 0);
T('a quote in the search term cannot inject SQL', A.country_leader,
  `select count(*)::int as n from public.community_members('${OWN}'::uuid, null, ''' or 1=1--');`,
  'ok', r => r[0].n === 0);
T('the member listing caps its page size', A.admin,
  `select count(*)::int as n from public.community_members('${OWN}'::uuid, null, null, null, 'name', 100000);`,
  'ok', r => r[0].n <= 100);

// --- community status is not account status ---------------------------------
if (A.in_scope_member) {
  T('ALLOW suspending an in-scope member from community activity', A.country_leader,
    `select public.community_set_member_status('${A.in_scope_member}'::uuid, 'suspended', 'test', '${OWN}'::uuid);
     select status as s from public.community_member_status where user_id = '${A.in_scope_member}';`,
    'ok', r => r[0].s === 'suspended');
  T('a community suspension never touches the platform account', A.country_leader,
    `select public.community_set_member_status('${A.in_scope_member}'::uuid, 'suspended', 'test', '${OWN}'::uuid);
     set local request.jwt.claims = '{"sub":"${A.admin}","role":"authenticated"}';
     select status as s, is_banned as b from public.profiles_private where id = '${A.in_scope_member}';`,
    'ok', r => r[0].s === 'active' && r[0].b === false);
  T('DENY suspending a member of another country', A.country_leader,
    `select public.community_set_member_status('${A.in_scope_member}'::uuid, 'suspended', 'x', '${OTHER}'::uuid);`,
    'error');
}
// The rule the two cases above accidentally inverted, now asserted deliberately:
// local community discipline does not reach platform administrators.
if (A.in_scope_admin) {
  T('DENY a country leader suspending a platform admin', A.country_leader,
    `select public.community_set_member_status('${A.in_scope_admin}'::uuid, 'suspended', 'x', '${OWN}'::uuid);`,
    'error');
}
T('DENY suspending someone outside the caller scope entirely', A.country_leader,
  `select public.community_set_member_status('${A.member}'::uuid, 'suspended', 'x', '${OWN}'::uuid);`, 'error');
T('DENY city leader suspending a country leader', A.city_leader,
  `select public.community_set_member_status('${A.country_leader}'::uuid, 'suspended', 'x', '${CITY_COUNTRY}'::uuid);`,
  'error');
T('DENY country leader writing profiles.is_banned directly', A.country_leader,
  // RLS silently filters the UPDATE to 0 rows rather than raising — verified by
  // RETURNING, not by re-reading is_banned afterwards: that column is private
  // now (see profile_privacy.mjs) and a country leader has no principal that
  // grants them a read on it.
  `update public.profiles set is_banned = true where id = '${A.member}' returning id;`,
  'ok', r => r.length === 0);

// --- global admin reach -----------------------------------------------------
T('ALLOW admin reading any country', A.admin, `select public.community_overview('${OWN}'::uuid) as o;`, 'ok');
T('ALLOW admin reading the global scope', A.admin,
  `select (public.community_overview() ->> 'total_members') as m;`, 'ok', r => Number(r[0].m) > 0);
T('ALLOW admin reading the full audit history', A.admin,
  `select count(*)::int as n from public.community_audit_list();`, 'ok');
T('admin context lists every country', A.admin,
  `select jsonb_array_length(public.community_context() -> 'countries') as n;`, 'ok', r => r[0].n > 1);

// ---------------------------------------------------------------------------

let failures = 0;
for (const c of cases) {
  const { ok, text } = await query(asUser(c.uid, c.sql));
  let pass, detail = '';
  if (c.expect === 'error') {
    pass = !ok;
    if (!pass) detail = 'expected a refusal, got success';
  } else if (!ok) {
    pass = false;
    detail = (JSON.parse(text).message || text).slice(0, 200);
  } else {
    let rows = [];
    try { rows = JSON.parse(text); } catch { /* no result set */ }
    pass = c.check ? !!c.check(rows) : true;
    if (!pass) detail = 'assertion failed: ' + JSON.stringify(rows).slice(0, 200);
  }
  if (!pass) failures += 1;
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${c.name}${detail ? '  -- ' + detail : ''}`);
}

console.log(`\n${cases.length - failures}/${cases.length} passed`);
process.exit(failures ? 1 : 0);
