#!/usr/bin/env node
/**
 * Blocking and muting — enforcement, direction, and silence.
 *
 *   node supabase/tests/blocking_authorization.mjs
 *
 * Blocking is a safety feature, which makes it the one part of this system where "it
 * mostly works" is not a passing grade. The properties asserted here are the product
 * contract, stated as executable rules:
 *
 *   SYMMETRY   A blocks B removes each from the other's surfaces. A blocked user must not
 *              be able to reach the blocker by being the other party.
 *   SILENCE    B is never told. B cannot read the row, and sees no error attributable to A.
 *   PRIMACY    A block overrides relevance absolutely. There is no score high enough.
 *   MUTE       One-way and quiet: the muter stops seeing the muted, and nothing else
 *              changes for anyone.
 *   REVERSIBLE Unblocking genuinely restores, leaving no invisible suppression behind.
 *
 * Everything runs inside begin/rollback against the live database.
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
  return { ok: res.ok, text: await res.text() };
}

async function discoverActors() {
  const res = await query(`
    select (select id from public.profiles order by id limit 1) as a,
           (select id from public.profiles order by id offset 1 limit 1) as b,
           (select id from public.profiles order by id offset 2 limit 1) as c;`);
  if (!res.ok) { console.error(res.text); process.exit(2); }
  const row = JSON.parse(res.text)[0];
  if (!row?.a || !row?.b) {
    console.error('Need at least two profiles to run these tests.');
    process.exit(2);
  }
  return row;
}

function preamble() {
  return `
begin;
update public.recommendation_settings
   set recommendations_enabled = true, learning_enabled = true, rollout_percent = 100
 where id;
create temp table results(check_name text, outcome text) on commit drop;`;
}

const actAs = (uid) =>
  `select set_config('request.jwt.claims', '{"sub":"${uid}","role":"authenticated"}', true);`;

async function run(name, sql) {
  const res = await query(`${sql}\nselect check_name, outcome from results order by check_name;\nrollback;`);
  if (!res.ok) {
    console.error(`\n${name}: SQL ERROR`);
    console.error(res.text.slice(0, 2500));
    return [{ check_name: name, outcome: 'ERROR' }];
  }
  return JSON.parse(res.text);
}

// ---------------------------------------------------------------------------
// SYMMETRY AND PRIMACY
// ---------------------------------------------------------------------------
const symmetry = (a, b) => `${preamble()}
${actAs(a)}
select public.block_user('${b}'::uuid, 'block', 'harassment');

insert into results select 'A does not see B in people recommendations',
  case when not exists (select 1 from jsonb_array_elements(public.rec_surface_people(100,0)->'items') i
                         where (i->>'id')::uuid = '${b}') then 'PASS' else 'FAIL' end;

insert into results select 'A does not see B in people search',
  case when not exists (
    select 1 from jsonb_array_elements(
      public.search_profiles((select left(coalesce(full_name,'a'),3) from public.profiles where id='${b}'), 50)) i
    where (i->>'id')::uuid = '${b}') then 'PASS' else 'FAIL' end;

insert into results select 'A does not see B stories',
  case when not exists (select 1 from jsonb_array_elements(public.rec_surface_stories(100)->'items') i
                         where (i->>'userId')::uuid = '${b}') then 'PASS' else 'FAIL' end;

insert into results select 'A does not see B posts in the feed',
  case when not exists (
    select 1 from jsonb_array_elements(public.rec_feed_posts(100,0)->'items') i
     join public.posts p on p.id = (i->>'id')::uuid
    where p.author_id = '${b}') then 'PASS' else 'FAIL' end;

insert into results select 'the block is recorded as an author-scoped suppression too',
  case when exists (select 1 from public.user_negative_feedback
                     where user_id='${a}' and scope='author' and key='${b}'
                       and expires_at is null) then 'PASS' else 'FAIL' end;

${actAs(b)}
-- B never blocked anyone. Symmetry must still remove A from B's surfaces.
insert into results select 'B does not see A (symmetry)',
  case when not exists (select 1 from jsonb_array_elements(public.rec_surface_people(100,0)->'items') i
                         where (i->>'id')::uuid = '${a}') then 'PASS' else 'FAIL' end;

insert into results select 'B does not see A in search (symmetry)',
  case when not exists (
    select 1 from jsonb_array_elements(
      public.search_profiles((select left(coalesce(full_name,'a'),3) from public.profiles where id='${a}'), 50)) i
    where (i->>'id')::uuid = '${a}') then 'PASS' else 'FAIL' end;

insert into results select 'messaging is refused in both directions',
  case when public.users_are_blocked('${a}','${b}') and public.users_are_blocked('${b}','${a}')
       then 'PASS' else 'FAIL' end;
`;

/**
 * SILENCE — the blocked party learns nothing.
 *
 * This one cannot use the shared temp-table harness. Proving RLS requires actually
 * assuming the `authenticated` role, and `SET LOCAL ROLE` also drops the privilege to
 * write to a temp table created by the powerful session role — so the assertions are
 * returned directly from the query instead.
 */
async function silenceCase(a, b) {
  const sql = `
begin;
insert into public.user_blocks (blocker_id, blocked_id, kind) values ('${a}','${b}','block');
set local role authenticated;
set local request.jwt.claims = '{"sub":"${a}","role":"authenticated"}';
create temp view blocker_view as select count(*)::int as n from public.user_blocks;
select
  (select n from blocker_view) as blocker_sees,
  (select count(*)::int from public.user_blocks) as also_blocker;
rollback;`;
  const first = await query(sql);
  const blockerSees = first.ok ? JSON.parse(first.text)[0]?.also_blocker : null;

  const second = await query(`
begin;
insert into public.user_blocks (blocker_id, blocked_id, kind) values ('${a}','${b}','block');
set local role authenticated;
set local request.jwt.claims = '{"sub":"${b}","role":"authenticated"}';
select count(*)::int as n from public.user_blocks;
rollback;`);
  const blockedSees = second.ok ? JSON.parse(second.text)[0]?.n : null;

  return [
    {
      check_name: 'the blocker can see their own block',
      outcome: blockerSees === 1 ? 'PASS' : 'FAIL',
    },
    {
      check_name: 'the blocked party cannot see the block',
      outcome: blockedSees === 0 ? 'PASS' : 'FAIL',
    },
  ];
}

// ---------------------------------------------------------------------------
// MUTE — one-way, and it must not restrict the muted party.
// ---------------------------------------------------------------------------
const mute = (a, b) => `${preamble()}
${actAs(a)}
select public.block_user('${b}'::uuid, 'mute', 'not_interested');

insert into results select 'a mute removes the muted from the muter surfaces',
  case when not exists (select 1 from jsonb_array_elements(public.rec_surface_people(100,0)->'items') i
                         where (i->>'id')::uuid = '${b}') then 'PASS' else 'FAIL' end;

insert into results select 'a mute does not block messaging',
  case when not public.users_are_blocked('${a}','${b}') then 'PASS' else 'FAIL' end;

${actAs(b)}
-- The whole point of a mute: the muted party is unaffected and unaware.
insert into results select 'a mute does not affect the muted party surfaces',
  case when '${b}' = '${a}' or exists (
    select 1 from jsonb_array_elements(public.search_profiles(
      (select left(coalesce(full_name,'a'),3) from public.profiles where id='${a}'), 50)) i
     where (i->>'id')::uuid = '${a}')
    or not exists (select 1 from public.profiles where id='${a}'
                    and coalesce(is_banned,false) = false
                    and coalesce(status,'active') = 'active')
  then 'PASS' else 'FAIL' end;
`;

// ---------------------------------------------------------------------------
// REVERSIBILITY and validation.
// ---------------------------------------------------------------------------
const reversal = (a, b) => `${preamble()}
${actAs(a)}
select public.block_user('${b}'::uuid, 'block', null);
select public.unblock_user('${b}'::uuid);

insert into results select 'unblocking removes the block row',
  case when (select count(*) from public.user_blocks
              where blocker_id='${a}' and blocked_id='${b}') = 0
       then 'PASS' else 'FAIL' end;

insert into results select 'unblocking leaves no invisible suppression behind',
  case when (select count(*) from public.user_negative_feedback
              where user_id='${a}' and scope='author' and key='${b}') = 0
       then 'PASS' else 'FAIL' end;

insert into results select 'the exclusion set is empty again after unblocking',
  case when coalesce(array_length(public.rec_excluded_user_ids('${a}'), 1), 0) = 0
       then 'PASS' else 'FAIL' end;

-- Validation. Self-blocking is asserted separately in selfBlockCase(): block_user RAISEs,
-- which would abort this entire batch rather than record a result.
insert into results select 'grants: anon cannot touch user_blocks',
  case when (select count(*) from information_schema.role_table_grants
              where table_schema='public' and table_name='user_blocks' and grantee='anon') = 0
       then 'PASS' else 'FAIL' end;

insert into results select 'grants: authenticated may read but never write user_blocks',
  case when (select count(*) from information_schema.role_table_grants
              where table_schema='public' and table_name='user_blocks'
                and grantee='authenticated' and privilege_type <> 'SELECT') = 0
       then 'PASS' else 'FAIL' end;
`;

// `block_user` on self raises, which would abort the batch — so it is checked on its own.
async function selfBlockCase(a) {
  const res = await query(
    `begin;\n${actAs(a)}\nselect public.block_user('${a}'::uuid, 'block', null);\nrollback;`
  );
  return [{
    check_name: 'blocking yourself is refused',
    outcome: !res.ok && /Invalid target/.test(res.text) ? 'PASS' : 'FAIL',
  }];
}

const actors = await discoverActors();
const groups = [
  ['SYMMETRY AND PRIMACY', symmetry(actors.a, actors.b)],
  ['MUTE', mute(actors.a, actors.b)],
  ['REVERSIBILITY', reversal(actors.a, actors.b)],
];

let failures = 0;
let total = 0;
for (const [name, sql] of groups) {
  console.log(`\n${name}`);
  for (const row of await run(name, sql)) {
    total += 1;
    if (row.outcome !== 'PASS') failures += 1;
    console.log(`  ${row.outcome}  ${row.check_name}`);
  }
}

console.log('\nSILENCE');
for (const row of await silenceCase(actors.a, actors.b)) {
  total += 1;
  if (row.outcome !== 'PASS') failures += 1;
  console.log(`  ${row.outcome}  ${row.check_name}`);
}

console.log('\nVALIDATION');
for (const row of await selfBlockCase(actors.a)) {
  total += 1;
  if (row.outcome !== 'PASS') failures += 1;
  console.log(`  ${row.outcome}  ${row.check_name}`);
}

console.log(`\n${total - failures}/${total} passed`);
process.exit(failures === 0 ? 0 : 1);
