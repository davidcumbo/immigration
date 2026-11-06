#!/usr/bin/env node
/**
 * HIMMIH Ads bank-transfer deposits, rehearsed against the LIVE database (release engineer, local only).
 *
 *   node supabase/tests/ads_manual_deposit_live.mjs --rehearse   # BEFORE the migration is applied: apply it inside the rehearsal
 *   node supabase/tests/ads_manual_deposit_live.mjs              # AFTER 20261106120100_himmih_ads_card_and_manual_deposits.sql is live
 *
 * It must run before the owner turns billing.manual_deposits_enabled on. It uses an account, an owner and a staff
 * member that already exist (no user is created). How nothing can be kept: the whole rehearsal is ONE `do` block
 * (one statement, so one atomic unit whatever the Management API does with multi-statement text; the API returns
 * only the last statement, which is why the report travels in the message of the exception the block ends with,
 * the same way payments_live_rollback.mjs and ai_turn_authorization.mjs do it). The exception rolls back the
 * migration (in --rehearse), the switch flipped inside the transaction, every deposit, ledger entry and audit
 * row. There is no COMMIT anywhere; a connection that dies half way rolls back by itself. Before and after, a
 * read-only count proves nothing was left behind, in particular the staff CREDIT entries production already holds.
 *
 * It is NOT part of CI (CI has no production credential; the disposable-database suites ads_authorization.sql
 * and ads_ledger_concurrency.mjs cover the same rules there). The management token is read from the
 * environment or from the gitignored .mcp.json, exactly like the other live suites, and never printed.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, resolve } from 'node:path';
import { parseResults } from './payments_live_rollback.mjs';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const PROJECT_REF = process.env.SUPABASE_PROJECT_REF || 'aqntoiismiwfjnknjhyk';
export const ADS_MIGRATION = resolve(REPO, 'supabase', 'migrations', '20261106120100_himmih_ads_card_and_manual_deposits.sql');

/** The functions the migration replaces: `create or replace` must keep their grants, so before and after must match. */
const REPLACED = ['ads_attach_payment_session', 'ads_complete_deposit', 'ads_admin_money'];
/** Every function the migration adds or replaces that a client must not be able to call. */
const SERVER_ONLY = ['ads_attach_payment_session', 'ads_complete_deposit', 'ads_fail_deposit', 'ads_record_payment_reversal', 'ads_hold_account'];
const CLIENT_FACING = ['ads_request_manual_deposit', 'ads_cancel_manual_deposit', 'ads_list_manual_deposits', 'ads_admin_list_manual_deposits', 'ads_admin_confirm_manual_deposit', 'ads_admin_reject_manual_deposit'];
const quoted = (names) => names.map((n) => `'${n}'`).join(', ');

/** A file embedded as a dollar-quoted string: refuse a file that contains the tag, which would end the string early. */
function embed(tag, text) {
  if (text.includes(`$${tag}$`)) throw new Error(`the text contains the dollar-quote tag ${tag}`);
  return `$${tag}$${text}$${tag}$`;
}

/** What must be identical before and after: nothing of this run may survive the rollback. */
export const snapshotSql = (applied) => `
  select (select count(*) from public.ad_ledger_entries) as ledger_entries,
         (select count(*) from public.ad_ledger_entries where entry_type = 'CREDIT') as staff_credits,
         (select coalesce(sum(amount_cents), 0) from public.ad_ledger_entries where entry_type = 'CREDIT') as staff_credit_cents,
         (select count(*) from public.ad_payments) as payments,
         (select count(*) from public.ad_audit_logs) as audit_rows,
         ${applied
    ? `(select count(*) from public.ad_manual_deposits) as manual_deposits,
         (select value::text from public.ads_settings where key = 'billing.manual_deposits_enabled') as switch`
    : `to_regclass('public.ad_manual_deposits')::text as manual_deposits_table,
         (select count(*) from public.ads_settings where key like 'billing.manual_deposit%' or key = 'billing.card_refund_hold_days') as seeded_settings,
         (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname = 'ads_request_manual_deposit') as manual_functions,
         (select md5(string_agg(proname || ':' || p.proacl::text, ',' order by proname)) from pg_proc p where pronamespace = 'public'::regnamespace and proname in (${quoted(REPLACED)})) as replaced_acl`}`;

const asUser = (id) =>
  `perform set_config('request.jwt.claim.sub', '${id}', true); perform set_config('request.jwt.claims', '{"sub":"${id}","role":"authenticated"}', true); set local role authenticated;`;
const asService = `perform set_config('request.jwt.claims', '{"role":"service_role"}', true); set local role service_role;`;

/** The one `do` block. `migration` is the file text to apply first (--rehearse), or null when it is live already. */
export function rehearsalBlock(actors, migration) {
  const staffId = actors.admin_id ?? actors.platform_admin_id;
  const { account_id: account, currency, owner_id: owner } = actors;
  const prelude = migration === null
    ? ''
    : `
  if to_regclass('public.ad_manual_deposits') is not null then
    raise exception 'RESULTS%', E'\\nFAIL not_rehearsable (ad_manual_deposits exists: the migration is applied already; run without --rehearse)';
  end if;
  create temp table acl_before on commit drop as
    select p.oid::regprocedure::text as sig, coalesce(p.proacl::text, 'default') as acl from pg_proc p
     where p.pronamespace = 'public'::regnamespace and p.proname in (${quoted(REPLACED)});
  begin
    execute ${embed('live_ads_migration', migration)};
    perform pg_temp.ok('the migration applies to the real schema', true);
  exception when others then
    raise exception 'RESULTS%', E'\\nFAIL the migration did not apply: ' || replace(sqlerrm, E'\\n', ' | ');
  end;
  perform pg_temp.ok('create or replace kept the grants of the replaced functions', not exists (
    select 1 from acl_before b left join pg_proc p on p.oid::regprocedure::text = b.sig
     where coalesce(p.proacl::text, 'default') is distinct from b.acl) and (select count(*) from acl_before) = ${REPLACED.length});
`;
  return `do $live$
declare
  v_dep uuid; v_dep2 uuid; v_dep3 uuid; v_dep4 uuid; v_available0 bigint; v_msg text;
begin
  -- A rehearsal must never queue behind a long transaction and, from the queue, block the site: it gives up first.
  perform set_config('lock_timeout', '5s', true);
  perform set_config('statement_timeout', '120s', true);
  create temp table results(check_name text, outcome text) on commit drop;
  grant all on results to public;
  create function pg_temp.ok(p_name text, p_ok boolean) returns void language plpgsql as $f$
  begin insert into results values (p_name, case when p_ok is true then 'PASS' else 'FAIL' end); end $f$;
  create function pg_temp.refused(p_name text, p_sql text, p_pattern text) returns void language plpgsql as $f$
  begin
    execute p_sql;
    insert into results values (p_name, 'FAIL: no error');
  exception when others then
    insert into results values (p_name, case when sqlerrm ~* p_pattern then 'PASS' else 'FAIL: ' || sqlerrm end);
  end $f$;
  grant execute on all functions in schema pg_temp to public;
${prelude}
  -- The switch is closed: a request is refused (the state production ships in).
  ${asUser(owner)}
  perform pg_temp.refused('closed switch refuses a request', $q$select public.ads_request_manual_deposit('${account}', 5000)$q$, 'not available yet');
  reset role;

  -- Open it INSIDE this transaction only.
  update public.ads_settings set value = 'true' where key = 'billing.manual_deposits_enabled';
  v_available0 := coalesce((select available_cents from public.ad_ledger_accounts where ad_account_id = '${account}'), 0);

  ${asUser(owner)}
  v_dep := (public.ads_request_manual_deposit('${account}', 5000, 'live rehearsal') ->> 'id')::uuid;
  perform pg_temp.ok('the advertiser lists it without internal columns', (select not (r ? 'requested_by') and not (r ? 'note') from jsonb_array_elements(public.ads_list_manual_deposits('${account}')) r limit 1));
  perform pg_temp.refused('the advertiser cannot confirm', format($q$select public.ads_admin_confirm_manual_deposit(%L, 'live-rehearsal-key-0001', 5000, '${currency}', 'x')$q$, v_dep), 'staff permission');
  reset role;
  -- The table has no client privilege, so it is read as the owner of the database.
  perform pg_temp.ok('request is PENDING in the account currency', (select status = 'PENDING' and currency = '${currency}' and reference ~ '^HA(-[A-Z]+)*-[0-9]{14}([NS][0-9]{6}[EW][0-9]{7})?-[0-9A-F]{6,8}$' from public.ad_manual_deposits where id = v_dep));

  ${asUser(staffId)}
  perform pg_temp.ok('staff see it pending', (public.ads_admin_list_manual_deposits() ->> 'pending_total')::integer >= 1);
  perform pg_temp.refused('over the request is refused', format($q$select public.ads_admin_confirm_manual_deposit(%L, 'live-rehearsal-key-0002', 5001, '${currency}', 'x')$q$, v_dep), 'does not match');
  perform pg_temp.refused('another currency is refused', format($q$select public.ads_admin_confirm_manual_deposit(%L, 'live-rehearsal-key-0003', 4000, 'XXX', 'x')$q$, v_dep), 'does not match');
  perform public.ads_admin_confirm_manual_deposit(v_dep, 'live-rehearsal-key-0004', 4000, '${currency}', 'live rehearsal line', null, 'rolled back');
  perform pg_temp.ok('a replay credits nothing', (public.ads_admin_confirm_manual_deposit(v_dep, 'live-rehearsal-key-0005', 4000, '${currency}', 'again') ->> 'replayed')::boolean);
  reset role;
  perform pg_temp.ok('the ledger got the RECEIVED 4000, not the requested 5000',
    (select available_cents from public.ad_ledger_accounts where ad_account_id = '${account}') = v_available0 + 4000);

  ${asUser(owner)}
  v_dep2 := (public.ads_request_manual_deposit('${account}', 3000) ->> 'id')::uuid;
  perform public.ads_cancel_manual_deposit(v_dep2);
  perform pg_temp.refused('a cancelled request cannot be cancelled again', format($q$select public.ads_cancel_manual_deposit(%L)$q$, v_dep2), 'already handled');
  v_dep3 := (public.ads_request_manual_deposit('${account}', 3000) ->> 'id')::uuid;
  reset role;
  ${asUser(staffId)}
  perform public.ads_admin_reject_manual_deposit(v_dep3, 'Nothing arrived with this reference');
  perform pg_temp.refused('a rejected request cannot be confirmed', format($q$select public.ads_admin_confirm_manual_deposit(%L, 'live-rehearsal-key-0006', 3000, '${currency}', 'x')$q$, v_dep3), 'already handled');
  reset role;

  -- A large transfer needs a verified bank claim.
  ${asUser(owner)}
  v_dep4 := (public.ads_request_manual_deposit('${account}', 150000) ->> 'id')::uuid;
  reset role;
  ${asUser(staffId)}
  perform pg_temp.refused('150000 without a bank claim is refused', format($q$select public.ads_admin_confirm_manual_deposit(%L, 'live-rehearsal-key-0007', 150000, '${currency}', 'x')$q$, v_dep4), 'verified bank claim');
  perform pg_temp.refused('a claim that is not verified for this member is refused', format($q$select public.ads_admin_confirm_manual_deposit(%L, 'live-rehearsal-key-0008', 150000, '${currency}', 'x', gen_random_uuid())$q$, v_dep4), 'verified bank claim');
  reset role;

  -- The grants: the matrix of Appendix 12.4, read from the catalogue.
  perform pg_temp.ok('no client privilege on the table', not has_table_privilege('anon', 'public.ad_manual_deposits', 'select') and not has_table_privilege('authenticated', 'public.ad_manual_deposits', 'select') and not has_table_privilege('authenticated', 'public.ad_manual_deposits', 'insert'));
  perform pg_temp.ok('RLS is on and no policy exists', (select relrowsecurity from pg_class where oid = 'public.ad_manual_deposits'::regclass) and not exists (select 1 from pg_policies where tablename = 'ad_manual_deposits'));
  perform pg_temp.ok('anon executes none of the new functions', not exists (
    select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace
      and p.proname in (${quoted([...CLIENT_FACING, ...SERVER_ONLY])})
      and has_function_privilege('anon', p.oid, 'execute')));
  perform pg_temp.ok('authenticated executes none of the card functions', not exists (
    select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace
      and p.proname in (${quoted(SERVER_ONLY)})
      and has_function_privilege('authenticated', p.oid, 'execute')));
  perform pg_temp.ok('the six bank-transfer functions are callable by authenticated and nobody else', (
    select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in (${quoted(CLIENT_FACING)})
      and has_function_privilege('authenticated', p.oid, 'execute') and not has_function_privilege('anon', p.oid, 'execute')) = ${CLIENT_FACING.length});
  perform pg_temp.ok('the provider-reference reversal is gone', to_regprocedure('public.ads_record_payment_reversal(text,bigint,text,text)') is null);
  perform pg_temp.ok('the seeds are private and closed', (select count(*) from public.ads_settings where key in ('billing.manual_deposits_enabled', 'billing.manual_deposit_claim_required_cents', 'billing.card_refund_hold_days') and not is_public) = 3);
  ${asService}
  perform pg_temp.ok('the ledger reconciles', (select count(*) from public.ads_ledger_reconcile()) = 0);
  reset role;

  select string_agg(case when outcome = 'PASS' then 'PASS ' || check_name else 'FAIL ' || check_name || ' [' || outcome || ']' end, E'\\n' order by check_name)
    into v_msg from results;
  raise exception 'RESULTS%', E'\\n' || v_msg;
end
$live$;`;
}

function accessToken() {
  if (process.env.SUPABASE_ACCESS_TOKEN) return process.env.SUPABASE_ACCESS_TOKEN;
  try {
    return JSON.parse(readFileSync(`${REPO}/.mcp.json`, 'utf8')).mcpServers.supabase.env.SUPABASE_ACCESS_TOKEN;
  } catch {
    console.error('No SUPABASE_ACCESS_TOKEN in the environment and no .mcp.json to read it from.');
    process.exit(2);
  }
}

async function main() {
  const flag = process.argv[2] ?? '';
  if (process.argv.length > 3 || (flag !== '' && flag !== '--rehearse')) {
    console.error('usage: node supabase/tests/ads_manual_deposit_live.mjs [--rehearse]');
    process.exit(2);
  }
  const rehearse = flag === '--rehearse';
  const token = accessToken();

  const query = async (sql) => {
    const res = await fetch(`https://api.supabase.com/v1/projects/${PROJECT_REF}/database/query`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: sql }),
    });
    return { status: res.status, ok: res.ok, text: await res.text() };
  };
  const rows = async (sql) => {
    const res = await query(sql);
    if (!res.ok) {
      console.error(res.text.slice(0, 2500));
      process.exit(2);
    }
    return JSON.parse(res.text);
  };

  const before = (await rows(snapshotSql(!rehearse)))[0];
  if (!rehearse && before.switch !== 'false') {
    console.error(`billing.manual_deposits_enabled is ${before.switch}; this rehearsal is for the closed state. Stop.`);
    process.exit(2);
  }

  const actors = (await rows(`
    select a.id as account_id, a.currency, o.user_id as owner_id,
           (select ur.user_id from public.user_roles ur where ur.ads_role = 'admin' order by ur.user_id limit 1) as admin_id,
           (select p.id from public.profiles p where p.role = 'admin' order by p.id limit 1) as platform_admin_id
    from public.ad_accounts a
    cross join lateral (select m.user_id from public.ad_account_members m
                         where m.ad_account_id = a.id and m.role = 'OWNER' order by m.created_at limit 1) o
    where a.status = 'active' and a.verification_level not in ('SUSPENDED', 'RESTRICTED')
      -- "the advertiser cannot confirm" is only a test when the owner holds no staff permission (ads_is_staff()).
      and not exists (select 1 from public.profiles p where p.id = o.user_id and p.role = 'admin')
      and not exists (select 1 from public.user_roles ur where ur.user_id = o.user_id and ur.ads_role is not null)
    order by a.created_at limit 1;`))[0];
  if (!actors?.account_id || !actors.owner_id || !(actors.admin_id ?? actors.platform_admin_id)) {
    console.error('Need one active Ads account whose owner holds no staff role, and one Ads or platform admin, to run this.');
    process.exit(2);
  }

  const run = await query(rehearsalBlock(actors, rehearse ? readFileSync(ADS_MIGRATION, 'utf8') : null));
  const lines = parseResults(run.status, run.text);
  if (lines === null) {
    // The block must end by raising RESULTS. Anything else means it did not run as written: print the server's words.
    console.error(`Unexpected answer (HTTP ${run.status}); the rehearsal ends by raising RESULTS, so nothing was kept:`);
    console.error(run.text.slice(0, 4000));
    process.exit(2);
  }
  for (const line of lines) console.log(line);
  const failed = lines.filter((line) => !line.startsWith('PASS'));

  const after = (await rows(snapshotSql(!rehearse)))[0];
  const kept = Object.keys(before).filter((key) => String(before[key]) !== String(after[key]));
  console.log(kept.length === 0
    ? `PASS nothing survived the rollback (${before.staff_credits} staff credits, ${before.staff_credit_cents} cents, unchanged)`
    : `FAIL the rollback left a trace in: ${kept.join(', ')}`);

  if (failed.length > 0 || kept.length > 0) {
    console.error(`\n${failed.length} check(s) failed, ${kept.length} trace(s) left.`);
    process.exit(1);
  }
  console.log('\nAll live bank-transfer checks passed. The transaction was rolled back.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
