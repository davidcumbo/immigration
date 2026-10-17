#!/usr/bin/env node
/**
 * Professional Hub — authorization and privacy tests.
 *
 *   node supabase/tests/professional_hub_authorization.mjs
 *
 * These cannot run under vitest: the boundary being tested is RLS, the grants and the
 * SECURITY DEFINER RPCs, which only exist in Postgres. The routing and stage layers ARE
 * unit tested (src/lib/professionalHub.test.ts), but nothing there can prove that one
 * professional cannot read another's pipeline, or that a client cannot read the private
 * notes written about them. That is what this file is for.
 *
 * Three groups:
 *   OWNERSHIP — every Hub RPC derives the business from the session, never from an argument.
 *   ISOLATION — a professional cannot reach another professional's clients, notes or numbers.
 *   PRIVACY   — private notes are invisible to their subject, under RLS, not just in the UI.
 *
 * Nothing is written: every case runs inside begin/rollback against the live database,
 * impersonating real users the way PostgREST does.
 *
 * Credentials: SUPABASE_ACCESS_TOKEN from the environment, or the repo's gitignored
 * .mcp.json. Project ref: SUPABASE_PROJECT_REF or the default below.
 */
import { readFileSync } from 'node:fs';
import { schedulingInjection } from './scheduling_migrations.mjs';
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
    select
      -- Two DIFFERENT business owners, each with at least one booking, plus a client of
      -- the first one. Without two real owners there is no cross-tenant case to test.
      (select bp.owner_id from public.business_profiles bp
         where bp.owner_id is not null
           and exists (select 1 from public.bookings b where b.business_id = bp.id)
         order by bp.id limit 1) as owner_a,
      (select bp.owner_id from public.business_profiles bp
         where bp.owner_id is not null
           and exists (select 1 from public.bookings b where b.business_id = bp.id)
           and bp.owner_id <> (select bp2.owner_id from public.business_profiles bp2
                 where bp2.owner_id is not null
                   and exists (select 1 from public.bookings b2 where b2.business_id = bp2.id)
                 order by bp2.id limit 1)
         order by bp.id limit 1) as owner_b,
      (select bp.id from public.business_profiles bp
         where bp.owner_id is not null
           and exists (select 1 from public.bookings b where b.business_id = bp.id)
         order by bp.id limit 1) as business_a,
      (select b.user_id from public.bookings b
         where b.business_id = (select bp.id from public.business_profiles bp
             where bp.owner_id is not null
               and exists (select 1 from public.bookings bb where bb.business_id = bp.id)
             order by bp.id limit 1)
           and b.user_id is not null
         limit 1) as client_of_a,
      -- Someone who owns no business page at all.
      (select p.id from public.profiles p
         where not exists (select 1 from public.business_profiles bp where bp.owner_id = p.id)
         limit 1) as outsider;`);
  if (!res.ok) {
    console.error('Could not discover test actors:', res.text);
    process.exit(2);
  }
  const row = JSON.parse(res.text)[0];
  for (const key of ['owner_a', 'owner_b', 'business_a', 'client_of_a', 'outsider']) {
    if (!row?.[key]) {
      console.error(`Missing test actor "${key}" — cannot run these tests against this database.`);
      process.exit(2);
    }
  }
  return row;
}

function preamble() {
  // The privacy group switches to the `authenticated` role so RLS is actually
  // enforced on the tables under test. That switch also drops this session's
  // own right to write the scratch table, which would fail the test for a
  // reason that has nothing to do with the property being tested -- so the
  // grant happens here, while we still hold the privileges to make it.
  return `
begin;
${schedulingInjection()}
create temp table results(check_name text, outcome text) on commit drop;
grant insert, select on results to authenticated;`;
}

function actAs(uid) {
  return `select set_config('request.jwt.claims', '{"sub":"${uid}","role":"authenticated"}', true);`;
}

/** Records PASS when the body raises, FAIL when it returns. */
function mustRefuse(name, body) {
  return `
do $t$ begin
  ${body}
  insert into results values ('${name}', 'FAIL - allowed');
exception when others then
  insert into results values ('${name}', 'PASS - refused');
end $t$;`;
}

/** Records PASS when the body succeeds. */
function mustAllow(name, body) {
  return `
do $t$ begin
  ${body}
  insert into results values ('${name}', 'PASS - allowed');
exception when others then
  insert into results values ('${name}', 'FAIL - ' || sqlerrm);
end $t$;`;
}

async function run(name, sql) {
  const res = await query(`${sql}\nselect check_name, outcome from results order by check_name;\nrollback;`);
  if (!res.ok) {
    console.error(`\n${name}: SQL ERROR`);
    console.error(res.text.slice(0, 3000));
    return [{ check_name: name, outcome: 'ERROR' }];
  }
  return JSON.parse(res.text);
}

// ---------------------------------------------------------------------------
// OWNERSHIP — a caller with no business page reaches nothing.
// ---------------------------------------------------------------------------
function ownershipCases(a) {
  return `${preamble()}
${actAs(a.outsider)}
${mustRefuse('outsider_overview', 'perform public.hub_overview();')}
${mustRefuse('outsider_clients', 'perform public.hub_clients(null, null, 10, 0);')}
${mustRefuse('outsider_finance', 'perform public.hub_finance_summary();')}
${mustRefuse('outsider_analytics', 'perform public.hub_analytics();')}
${mustRefuse('outsider_client_detail', `perform public.hub_client_detail('${a.client_of_a}');`)}
${mustRefuse('outsider_add_note', `perform public.hub_add_client_note('${a.client_of_a}', 'probe');`)}
${mustRefuse('outsider_set_stage', `perform public.hub_set_client_stage('${a.client_of_a}', 'archived');`)}

${actAs(a.owner_a)}
${mustAllow('owner_overview', 'perform public.hub_overview();')}
${mustAllow('owner_clients', 'perform public.hub_clients(null, null, 10, 0);')}
${mustAllow('owner_finance', 'perform public.hub_finance_summary();')}
${mustAllow('owner_own_client_detail', `perform public.hub_client_detail('${a.client_of_a}');`)}`;
}

// ---------------------------------------------------------------------------
// ISOLATION — professional B cannot reach professional A's pipeline.
// ---------------------------------------------------------------------------
function isolationCases(a) {
  return `${preamble()}
${actAs(a.owner_b)}
${mustRefuse('cross_tenant_client_detail', `perform public.hub_client_detail('${a.client_of_a}');`)}
${mustRefuse('cross_tenant_add_note', `perform public.hub_add_client_note('${a.client_of_a}', 'probe');`)}
-- Staging an unrelated profile would attach it to B's pipeline and then unlock the
-- detail view and notes for someone who never contacted B.
${mustRefuse('cross_tenant_attach_client', `perform public.hub_set_client_stage('${a.client_of_a}', 'active');`)}

-- B's own overview must describe B's business, never A's.
do $t$
declare v jsonb;
begin
  v := public.hub_overview();
  if (v->>'business_id') = '${a.business_a}' then
    insert into results values ('overview_scoped_to_caller', 'FAIL - returned other business');
  else
    insert into results values ('overview_scoped_to_caller', 'PASS - own business only');
  end if;
exception when others then
  insert into results values ('overview_scoped_to_caller', 'FAIL - ' || sqlerrm);
end $t$;

-- A client list that leaked across tenants would show A's client to B.
do $t$
declare v int;
begin
  select count(*) into v from public.hub_clients(null, null, 100, 0) c
   where c.client_id = '${a.client_of_a}'
     and not exists (select 1 from public.bookings b
       where b.user_id = '${a.client_of_a}'
         and b.business_id = public.hub_owned_business_id());
  if v > 0 then
    insert into results values ('client_list_scoped', 'FAIL - foreign client listed');
  else
    insert into results values ('client_list_scoped', 'PASS - own clients only');
  end if;
exception when others then
  insert into results values ('client_list_scoped', 'FAIL - ' || sqlerrm);
end $t$;`;
}

// ---------------------------------------------------------------------------
// PRIVACY — notes are invisible to their subject, enforced by RLS.
// ---------------------------------------------------------------------------
function privacyCases(a) {
  return `${preamble()}
insert into public.professional_client_notes (business_id, client_id, author_id, body)
values ('${a.business_a}', '${a.client_of_a}', '${a.owner_a}', 'PRIVATE NOTE FIXTURE');

set local role authenticated;

${actAs(a.client_of_a)}
do $t$
declare v int;
begin
  select count(*) into v from public.professional_client_notes
   where body = 'PRIVATE NOTE FIXTURE';
  insert into results values (
    'subject_cannot_read_note',
    case when v = 0 then 'PASS - invisible' else 'FAIL - LEAKED ' || v || ' row(s)' end);
end $t$;

${actAs(a.owner_b)}
do $t$
declare v int;
begin
  select count(*) into v from public.professional_client_notes
   where body = 'PRIVATE NOTE FIXTURE';
  insert into results values (
    'other_professional_cannot_read_note',
    case when v = 0 then 'PASS - invisible' else 'FAIL - LEAKED ' || v || ' row(s)' end);
end $t$;

${actAs(a.owner_a)}
do $t$
declare v int;
begin
  select count(*) into v from public.professional_client_notes
   where body = 'PRIVATE NOTE FIXTURE';
  insert into results values (
    'author_can_read_own_note',
    case when v = 1 then 'PASS - visible to author' else 'FAIL - author sees ' || v end);
end $t$;

-- The pipeline stage is the professional's private classification too.
${actAs(a.client_of_a)}
do $t$
declare v int;
begin
  select count(*) into v from public.professional_client_relationships
   where client_id = '${a.client_of_a}';
  insert into results values (
    'subject_cannot_read_own_stage',
    case when v = 0 then 'PASS - invisible' else 'FAIL - LEAKED ' || v || ' row(s)' end);
end $t$;`;
}

// ---------------------------------------------------------------------------
// GRANTS — anon must not hold EXECUTE on any Hub function.
// ---------------------------------------------------------------------------
async function grantCases() {
  const res = await query(`
    select p.proname,
           has_function_privilege('anon', p.oid, 'EXECUTE') as anon_execute
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname like 'hub\\_%'
     order by p.proname;`);
  if (!res.ok) return [{ check_name: 'anon_execute_grants', outcome: 'ERROR' }];
  const rows = JSON.parse(res.text);
  if (rows.length === 0) return [{ check_name: 'anon_execute_grants', outcome: 'ERROR - no hub functions found' }];
  const leaked = rows.filter((r) => r.anon_execute);
  return [{
    check_name: 'anon_execute_grants',
    outcome: leaked.length === 0
      ? `PASS - anon has EXECUTE on none of ${rows.length}`
      : `FAIL - anon can execute ${leaked.map((r) => r.proname).join(', ')}`,
  }];
}

async function main() {
  const actors = await discoverActors();
  const groups = [
    ['OWNERSHIP', await run('ownership', ownershipCases(actors))],
    ['ISOLATION', await run('isolation', isolationCases(actors))],
    ['PRIVACY', await run('privacy', privacyCases(actors))],
    ['GRANTS', await grantCases()],
  ];

  let failed = 0;
  for (const [title, rows] of groups) {
    console.log(`\n${title}`);
    for (const row of rows) {
      const bad = !String(row.outcome).startsWith('PASS');
      if (bad) failed += 1;
      console.log(`  ${bad ? 'x' : 'v'} ${row.check_name}: ${row.outcome}`);
    }
  }

  console.log(`\n${failed === 0 ? 'All Professional Hub authorization checks passed.' : `${failed} check(s) FAILED.`}`);
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(2);
});
