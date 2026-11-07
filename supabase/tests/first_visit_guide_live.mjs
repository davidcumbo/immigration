/**
 * Live rehearsal of 20261107180000_first_visit_guide.sql on the PRODUCTION database, inside one transaction that is always
 * rolled back (AGENTS.md: rehearse before applying). The whole run is a single DO block sent to the Management API; it ends
 * by raising RESULTS, so nothing it did is kept — not the migration, not the progress rows it writes as a real member.
 *
 *   node supabase/tests/first_visit_guide_live.mjs              20261107180000 (the social app's guide)
 *   node supabase/tests/first_visit_guide_live.mjs --products   20261107190000 (HIMMIH Ads and Business)
 *
 * What it proves, on the real schema: the migration applies, and applies twice; a member (a real account, acting through
 * the JWT claims PostgREST would set) reads the guide on and empty, records a step, finishes a chapter that then never
 * reopens, and is refused an unknown chapter; the table is fail-closed (RLS on, no policy, no client grant); the switch
 * turns the guide off; and the rollback runbook removes every object. After the run, the database is as it was.
 *
 * LOCAL ONLY: the Supabase management token is read inside this process from SUPABASE_ACCESS_TOKEN or the gitignored
 * .mcp.json and is never printed. CI does not run this file.
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseResults } from './payments_live_rollback.mjs';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const PROJECT_REF = process.env.SUPABASE_PROJECT_REF || 'aqntoiismiwfjnknjhyk';
export const MIGRATION = resolve(REPO, 'supabase', 'migrations', '20261107180000_first_visit_guide.sql');
export const ROLLBACK = resolve(REPO, 'docs', 'runbooks', 'first-visit-guide-rollback.sql');
export const PRODUCTS_MIGRATION = resolve(REPO, 'supabase', 'migrations', '20261107190000_first_visit_guide_products.sql');
export const PRODUCTS_ROLLBACK = resolve(REPO, 'docs', 'runbooks', 'first-visit-guide-products-rollback.sql');

/** A file embedded as a dollar-quoted string: refuse a file that contains the tag, which would end the string early. */
function embed(tag, text) {
  if (text.includes(`$${tag}$`)) throw new Error(`the text contains the dollar-quote tag ${tag}`);
  return `$${tag}$${text}$${tag}$`;
}

export function guideRehearsal(migration, rollback) {
  return String.raw`do $live$
declare
  msg text := '';
  v_member uuid;
  r jsonb;
  v_state text;
  -- The member acts exactly as through PostgREST: their claims, then the authenticated role.
  member_role constant text := 'authenticated';
begin
  if to_regclass('public.first_visit_guide_progress') is not null then
    raise exception 'RESULTS%', E'\nFAIL not_rehearsable (the guide is applied already)';
  end if;
  if to_regclass('public.platform_settings') is null then
    raise exception 'RESULTS%', E'\nFAIL not_rehearsable (public.platform_settings does not exist)';
  end if;
  select id into v_member from auth.users order by created_at limit 1;
  if v_member is null then
    raise exception 'RESULTS%', E'\nFAIL setup_invalid (needs one real account to act as the member)';
  end if;

  -- 1. The migration, twice: it must be safe to apply again.
  begin
    execute ${embed('live_migration', migration)};
    msg := msg || E'PASS the migration applies to the real schema (inside this transaction, rolled back at the end)\n';
    execute ${embed('live_migration_again', migration)};
    msg := msg || E'PASS applying it a second time changes nothing and fails nothing\n';
  exception when others then
    raise exception 'RESULTS%', msg || E'FAIL the migration did not apply: ' || replace(sqlerrm, E'\n', ' | ') || E'\n';
  end;

  -- 2. As the member, through the two functions only.
  perform set_config('request.jwt.claim.sub', v_member::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_member, 'role', 'authenticated')::text, true);
  execute 'set local role ' || member_role;

  r := public.first_visit_guide_get();
  if (r ->> 'enabled')::boolean and r -> 'chapters' = '{}'::jsonb then
    msg := msg || E'PASS a member reads the guide on, with no chapter started\n';
  else
    msg := msg || 'FAIL the first read was ' || r::text || E'\n';
  end if;

  r := public.first_visit_guide_set('feed', 3, false);
  if r -> 'chapters' -> 'feed' = '{"step": 3, "done": false}'::jsonb then
    msg := msg || E'PASS a step is recorded for the member\n';
  else
    msg := msg || 'FAIL recording a step gave ' || r::text || E'\n';
  end if;

  perform public.first_visit_guide_set('feed', 7, true);
  r := public.first_visit_guide_set('feed', 0, false);
  if r -> 'chapters' -> 'feed' = '{"step": 7, "done": true}'::jsonb then
    msg := msg || E'PASS a finished chapter never reopens\n';
  else
    msg := msg || 'FAIL a finished chapter moved: ' || r::text || E'\n';
  end if;

  begin
    perform public.first_visit_guide_set('nowhere', 0, false);
    msg := msg || E'FAIL an unknown chapter was accepted\n';
  exception when sqlstate '22023' then
    msg := msg || E'PASS an unknown chapter is refused\n';
  end;

  begin
    perform count(*) from public.first_visit_guide_progress;
    msg := msg || E'FAIL the member read the table directly\n';
  exception when insufficient_privilege then
    msg := msg || E'PASS the member cannot read the table directly\n';
  end;
  reset role;

  -- 3. Fail-closed table, the switch.
  if (select relrowsecurity from pg_class where oid = 'public.first_visit_guide_progress'::regclass)
     and not exists (select 1 from pg_policy where polrelid = 'public.first_visit_guide_progress'::regclass)
     and not has_table_privilege('anon', 'public.first_visit_guide_progress', 'select,insert,update,delete')
     and not has_function_privilege('anon', 'public.first_visit_guide_get()', 'execute') then
    msg := msg || E'PASS RLS on, no policy, nothing for anon\n';
  else
    msg := msg || E'FAIL the table or the functions are open wider than the two member functions\n';
  end if;

  update public.platform_settings set bool_value = false where key = 'first_visit_guide_enabled';
  execute 'set local role ' || member_role;
  r := public.first_visit_guide_get();
  reset role;
  if not (r ->> 'enabled')::boolean then
    msg := msg || E'PASS the switch turns the guide off\n';
  else
    msg := msg || E'FAIL the switch did not turn the guide off\n';
  end if;

  -- 4. The way back, rehearsed in this same transaction.
  begin
    execute ${embed('live_rollback', rollback)};
    if to_regclass('public.first_visit_guide_progress') is null
       and to_regprocedure('public.first_visit_guide_get()') is null
       and to_regprocedure('public.first_visit_guide_set(text, integer, boolean)') is null
       and to_regprocedure('public.first_visit_guide_chapters()') is null
       and not exists (select 1 from public.platform_settings where key = 'first_visit_guide_enabled') then
      msg := msg || E'PASS the rollback runbook removes every object\n';
    else
      msg := msg || E'FAIL the rollback runbook left something behind\n';
    end if;
  exception when others then
    msg := msg || 'FAIL the rollback SQL did not run: ' || replace(sqlerrm, E'\n', ' | ') || E'\n';
  end;

  raise exception 'RESULTS%', E'\n' || msg;
end
$live$;`;
}

/** The products migration: each product's door reaches only its own chapters, as the member. */
export function productsRehearsal(migration, rollback) {
  return String.raw`do $live$
declare
  msg text := '';
  v_member uuid;
  r jsonb;
  v_feed jsonb;
  member_role constant text := 'authenticated';
begin
  if to_regprocedure('public.first_visit_guide_get()') is null then
    raise exception 'RESULTS%', E'\nFAIL not_rehearsable (20261107180000 is not applied)';
  end if;
  if to_regprocedure('public.ads_guide_get()') is not null then
    raise exception 'RESULTS%', E'\nFAIL not_rehearsable (the products migration is applied already)';
  end if;
  select id into v_member from auth.users order by created_at limit 1;
  if v_member is null then
    raise exception 'RESULTS%', E'\nFAIL setup_invalid (needs one real account to act as the member)';
  end if;

  begin
    execute ${embed('live_migration', migration)};
    msg := msg || E'PASS the products migration applies to the real schema (inside this transaction, rolled back at the end)\n';
    execute ${embed('live_migration_again', migration)};
    msg := msg || E'PASS applying it a second time changes nothing and fails nothing\n';
  exception when others then
    raise exception 'RESULTS%', msg || E'FAIL the migration did not apply: ' || replace(sqlerrm, E'\n', ' | ') || E'\n';
  end;

  perform set_config('request.jwt.claim.sub', v_member::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_member, 'role', 'authenticated')::text, true);
  execute 'set local role ' || member_role;

  v_feed := public.first_visit_guide_get() -> 'chapters' -> 'feed';
  r := public.ads_guide_set('ads_overview', 1, false);
  if r -> 'chapters' = '{"ads_overview": {"step": 1, "done": false}}'::jsonb then
    msg := msg || E'PASS HIMMIH Ads records its chapter and reads back only its own\n';
  else
    msg := msg || 'FAIL Ads read back ' || r::text || E'\n';
  end if;

  r := public.business_guide_set('biz_jobs', 0, false);
  if r -> 'chapters' = '{"biz_jobs": {"step": 0, "done": false}}'::jsonb then
    msg := msg || E'PASS HIMMIH Business records its chapter and never sees the Ads one\n';
  else
    msg := msg || 'FAIL Business read back ' || r::text || E'\n';
  end if;

  begin
    perform public.ads_guide_set('feed', 0, false);
    msg := msg || E'FAIL the Ads door moved a social chapter\n';
  exception when sqlstate '22023' then
    begin
      perform public.business_guide_set('ads_overview', 0, false);
      msg := msg || E'FAIL the Business door moved an Ads chapter\n';
    exception when sqlstate '22023' then
      msg := msg || E'PASS each door refuses another product''s chapter\n';
    end;
  end;

  if (public.first_visit_guide_get() -> 'chapters' -> 'feed') is not distinct from v_feed then
    msg := msg || E'PASS the member''s social progress is untouched\n';
  else
    msg := msg || E'FAIL the social progress changed\n';
  end if;
  reset role;

  if not has_function_privilege('anon', 'public.ads_guide_get()', 'execute')
     and not has_function_privilege('anon', 'public.business_guide_set(text, integer, boolean)', 'execute')
     and not (select prosecdef from pg_proc where oid = 'public.ads_guide_set(text, integer, boolean)'::regprocedure)
     and not (select prosecdef from pg_proc where oid = 'public.business_guide_get()'::regprocedure) then
    msg := msg || E'PASS the doors are for signed-in members and run as them\n';
  else
    msg := msg || E'FAIL a door is open to anon or runs with raised rights\n';
  end if;

  begin
    execute ${embed('live_rollback', rollback)};
    if to_regprocedure('public.ads_guide_get()') is null
       and to_regprocedure('public.business_guide_set(text, integer, boolean)') is null
       and to_regprocedure('public.first_visit_guide_scoped(jsonb, text)') is null
       and array_length(public.first_visit_guide_chapters(), 1) = 22
       and not exists (select 1 from public.first_visit_guide_progress where left(chapter, 4) in ('ads_', 'biz_')) then
      msg := msg || E'PASS the rollback runbook removes the doors and the products'' rows, and keeps the social guide\n';
    else
      msg := msg || E'FAIL the rollback runbook left something behind\n';
    end if;
  exception when others then
    msg := msg || 'FAIL the rollback SQL did not run: ' || replace(sqlerrm, E'\n', ' | ') || E'\n';
  end;

  raise exception 'RESULTS%', E'\n' || msg;
end
$live$;`;
}

/** How many PASS lines a complete run prints: a rehearsal that skipped a section must not look like a green one. */
const MODES = {
  base: { expected: 10, build: () => guideRehearsal(readFileSync(MIGRATION, 'utf8'), readFileSync(ROLLBACK, 'utf8')) },
  products: { expected: 8, build: () => productsRehearsal(readFileSync(PRODUCTS_MIGRATION, 'utf8'), readFileSync(PRODUCTS_ROLLBACK, 'utf8')) },
};

function accessToken() {
  if (process.env.SUPABASE_ACCESS_TOKEN) return process.env.SUPABASE_ACCESS_TOKEN;
  try {
    return JSON.parse(readFileSync(resolve(REPO, '.mcp.json'), 'utf8')).mcpServers.supabase.env.SUPABASE_ACCESS_TOKEN;
  } catch {
    console.error('No SUPABASE_ACCESS_TOKEN in the environment and no .mcp.json to read it from.');
    process.exit(2);
  }
}

async function main() {
  const flag = process.argv[2] ?? '';
  const mode = MODES[flag.replace(/^--/, '') || 'base'];
  if (!mode || process.argv.length > 3) {
    console.error('usage: node supabase/tests/first_visit_guide_live.mjs [--products]');
    process.exit(2);
  }
  const res = await fetch(`https://api.supabase.com/v1/projects/${PROJECT_REF}/database/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: mode.build() }),
  });
  const text = await res.text();
  const lines = parseResults(res.status, text);
  if (lines === null) {
    // The block must end by raising RESULTS. Anything else means it did not run as written: print the server's words.
    console.error(`Unexpected answer (HTTP ${res.status}); the rehearsal ends by raising RESULTS, so nothing was kept:`);
    console.error(text.slice(0, 4000));
    process.exit(2);
  }
  for (const line of lines) console.log(line);
  const failed = lines.filter((line) => !line.startsWith('PASS'));
  const passed = lines.length - failed.length;
  console.log(`\n${passed} passed, ${failed.length} failed (expected ${mode.expected} passes). The transaction was rolled back.`);
  process.exit(failed.length === 0 && passed === mode.expected ? 0 : 1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
