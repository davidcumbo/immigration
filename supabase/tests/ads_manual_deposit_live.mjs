#!/usr/bin/env node
/**
 * HIMMIH Ads bank-transfer deposits, rehearsed against the LIVE database (release engineer, local only).
 *
 *   node supabase/tests/ads_manual_deposit_live.mjs
 *
 * Runs AFTER 20261101130100_himmih_ads_card_and_manual_deposits.sql is applied and BEFORE the owner turns
 * billing.manual_deposits_enabled on. It uses an account, an owner and a staff member that already exist
 * (no user is created) and runs everything inside one BEGIN ... ROLLBACK: the switch is flipped inside the
 * transaction only, every deposit, ledger entry and audit row it writes disappears with it. Before and
 * after, a read-only count proves nothing was left behind, in particular the staff CREDIT entries that
 * production already holds.
 *
 * It is NOT part of CI (CI has no production credential; the disposable-database suites ads_authorization.sql
 * and ads_ledger_concurrency.mjs cover the same rules there). The management token is read from the
 * environment or from the gitignored .mcp.json, exactly like the other live suites, and never printed.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const PROJECT_REF = process.env.SUPABASE_PROJECT_REF || 'aqntoiismiwfjnknjhyk';

function accessToken() {
  if (process.env.SUPABASE_ACCESS_TOKEN) return process.env.SUPABASE_ACCESS_TOKEN;
  try {
    return JSON.parse(readFileSync(`${REPO}/.mcp.json`, 'utf8')).mcpServers.supabase.env.SUPABASE_ACCESS_TOKEN;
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

async function rows(sql) {
  const res = await query(sql);
  if (!res.ok) {
    console.error(res.text.slice(0, 2500));
    process.exit(2);
  }
  return JSON.parse(res.text);
}

/** What must be identical before and after: nothing of this run may survive the rollback. */
const SNAPSHOT = `
  select (select count(*) from public.ad_ledger_entries) as ledger_entries,
         (select count(*) from public.ad_ledger_entries where entry_type = 'CREDIT') as staff_credits,
         (select coalesce(sum(amount_cents), 0) from public.ad_ledger_entries where entry_type = 'CREDIT') as staff_credit_cents,
         (select count(*) from public.ad_payments) as payments,
         (select count(*) from public.ad_manual_deposits) as manual_deposits,
         (select count(*) from public.ad_audit_logs) as audit_rows,
         (select value::text from public.ads_settings where key = 'billing.manual_deposits_enabled') as switch;`;

const before = (await rows(SNAPSHOT))[0];
if (before.switch !== 'false') {
  console.error(`billing.manual_deposits_enabled is ${before.switch}; this rehearsal is for the closed state. Stop.`);
  process.exit(2);
}

const actors = (await rows(`
  select a.id as account_id, a.currency,
         (select m.user_id from public.ad_account_members m where m.ad_account_id = a.id and m.role = 'OWNER' order by m.created_at limit 1) as owner_id,
         (select ur.user_id from public.user_roles ur where ur.ads_role = 'admin' order by ur.user_id limit 1) as admin_id,
         (select p.id from public.profiles p where p.role = 'admin' order by p.id limit 1) as platform_admin_id
  from public.ad_accounts a
  where a.status = 'active' and a.verification_level not in ('SUSPENDED', 'RESTRICTED')
  order by a.created_at limit 1;`))[0];
const staffId = actors?.admin_id ?? actors?.platform_admin_id;
if (!actors?.account_id || !actors.owner_id || !staffId) {
  console.error('Need one active Ads account with an owner, and one Ads or platform admin, to run this.');
  process.exit(2);
}

const asUser = (id) =>
  `select set_config('request.jwt.claim.sub', '${id}', true), set_config('request.jwt.claims', '{"sub":"${id}","role":"authenticated"}', true); set local role authenticated;`;
const asService = `select set_config('request.jwt.claims', '{"role":"service_role"}', true); set local role service_role;`;

const script = `
begin;
create temp table results(check_name text, outcome text) on commit drop;
grant all on results to public;
create function pg_temp.ok(p_name text, p_ok boolean) returns void language plpgsql as $$
begin insert into results values (p_name, case when p_ok is true then 'PASS' else 'FAIL' end); end $$;
create function pg_temp.refused(p_name text, p_sql text, p_pattern text) returns void language plpgsql as $$
begin
  execute p_sql;
  insert into results values (p_name, 'FAIL: no error');
exception when others then
  insert into results values (p_name, case when sqlerrm ~* p_pattern then 'PASS' else 'FAIL: ' || sqlerrm end);
end $$;
grant execute on all functions in schema pg_temp to public;

-- The switch is closed: a request is refused (the state production ships in).
${asUser(actors.owner_id)}
select pg_temp.refused('closed switch refuses a request', $q$select public.ads_request_manual_deposit('${actors.account_id}', 5000)$q$, 'not available yet');
reset role;

-- Open it INSIDE this transaction only.
update public.ads_settings set value = 'true' where key = 'billing.manual_deposits_enabled';
select set_config('test.available0', coalesce((select available_cents from public.ad_ledger_accounts where ad_account_id = '${actors.account_id}'), 0)::text, false);

${asUser(actors.owner_id)}
select set_config('test.dep', (public.ads_request_manual_deposit('${actors.account_id}', 5000, 'live rehearsal') ->> 'id'), false);
select pg_temp.ok('request is PENDING in the account currency', (select status = 'PENDING' and currency = '${actors.currency}' and reference ~ '^HADS-[0-9A-F]{8}$' from public.ad_manual_deposits where id = current_setting('test.dep')::uuid));
select pg_temp.ok('the advertiser lists it without internal columns', (select not (r ? 'requested_by') and not (r ? 'note') from jsonb_array_elements(public.ads_list_manual_deposits('${actors.account_id}')) r limit 1));
select pg_temp.refused('the advertiser cannot confirm', format($q$select public.ads_admin_confirm_manual_deposit(%L, 'live-rehearsal-key-0001', 5000, '${actors.currency}', 'x')$q$, current_setting('test.dep')), 'staff permission');
reset role;

${asUser(staffId)}
select pg_temp.ok('staff see it pending', (public.ads_admin_list_manual_deposits() ->> 'pending_total')::integer >= 1);
select pg_temp.refused('over the request is refused', format($q$select public.ads_admin_confirm_manual_deposit(%L, 'live-rehearsal-key-0002', 5001, '${actors.currency}', 'x')$q$, current_setting('test.dep')), 'does not match');
select pg_temp.refused('another currency is refused', format($q$select public.ads_admin_confirm_manual_deposit(%L, 'live-rehearsal-key-0003', 4000, 'XXX', 'x')$q$, current_setting('test.dep')), 'does not match');
select public.ads_admin_confirm_manual_deposit(current_setting('test.dep')::uuid, 'live-rehearsal-key-0004', 4000, '${actors.currency}', 'live rehearsal line', null, 'rolled back');
select pg_temp.ok('a replay credits nothing', (public.ads_admin_confirm_manual_deposit(current_setting('test.dep')::uuid, 'live-rehearsal-key-0005', 4000, '${actors.currency}', 'again') ->> 'replayed')::boolean);
reset role;
select pg_temp.ok('the ledger got the RECEIVED 4000, not the requested 5000',
  (select available_cents from public.ad_ledger_accounts where ad_account_id = '${actors.account_id}') = current_setting('test.available0')::bigint + 4000);

${asUser(actors.owner_id)}
select set_config('test.dep2', (public.ads_request_manual_deposit('${actors.account_id}', 3000) ->> 'id'), false);
select public.ads_cancel_manual_deposit(current_setting('test.dep2')::uuid);
select pg_temp.refused('a cancelled request cannot be cancelled again', format($q$select public.ads_cancel_manual_deposit(%L)$q$, current_setting('test.dep2')), 'already handled');
select set_config('test.dep3', (public.ads_request_manual_deposit('${actors.account_id}', 3000) ->> 'id'), false);
reset role;
${asUser(staffId)}
select public.ads_admin_reject_manual_deposit(current_setting('test.dep3')::uuid, 'Nothing arrived with this reference');
select pg_temp.refused('a rejected request cannot be confirmed', format($q$select public.ads_admin_confirm_manual_deposit(%L, 'live-rehearsal-key-0006', 3000, '${actors.currency}', 'x')$q$, current_setting('test.dep3')), 'already handled');
reset role;

-- A large transfer needs a verified bank claim.
${asUser(actors.owner_id)}
select set_config('test.dep4', (public.ads_request_manual_deposit('${actors.account_id}', 150000) ->> 'id'), false);
reset role;
${asUser(staffId)}
select pg_temp.refused('150000 without a bank claim is refused', format($q$select public.ads_admin_confirm_manual_deposit(%L, 'live-rehearsal-key-0007', 150000, '${actors.currency}', 'x')$q$, current_setting('test.dep4')), 'verified bank claim');
select pg_temp.refused('a claim that is not verified for this member is refused', format($q$select public.ads_admin_confirm_manual_deposit(%L, 'live-rehearsal-key-0008', 150000, '${actors.currency}', 'x', gen_random_uuid())$q$, current_setting('test.dep4')), 'verified bank claim');
reset role;

-- The grants: the matrix of Appendix 12.4, read from the catalogue.
select pg_temp.ok('no client privilege on the table', not has_table_privilege('anon', 'public.ad_manual_deposits', 'select') and not has_table_privilege('authenticated', 'public.ad_manual_deposits', 'select') and not has_table_privilege('authenticated', 'public.ad_manual_deposits', 'insert'));
select pg_temp.ok('RLS is on and no policy exists', (select relrowsecurity from pg_class where oid = 'public.ad_manual_deposits'::regclass) and not exists (select 1 from pg_policies where tablename = 'ad_manual_deposits'));
select pg_temp.ok('anon executes none of the new functions', not exists (
  select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace
    and p.proname in ('ads_request_manual_deposit', 'ads_cancel_manual_deposit', 'ads_list_manual_deposits', 'ads_admin_list_manual_deposits', 'ads_admin_confirm_manual_deposit', 'ads_admin_reject_manual_deposit',
                      'ads_attach_payment_session', 'ads_complete_deposit', 'ads_fail_deposit', 'ads_record_payment_reversal', 'ads_hold_account')
    and has_function_privilege('anon', p.oid, 'execute')));
select pg_temp.ok('authenticated executes none of the card functions', not exists (
  select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace
    and p.proname in ('ads_attach_payment_session', 'ads_complete_deposit', 'ads_fail_deposit', 'ads_record_payment_reversal', 'ads_hold_account')
    and has_function_privilege('authenticated', p.oid, 'execute')));
select pg_temp.ok('the provider-reference reversal is gone', to_regprocedure('public.ads_record_payment_reversal(text,bigint,text,text)') is null);
select pg_temp.ok('the seeds are private and closed', (select count(*) from public.ads_settings where key in ('billing.manual_deposits_enabled', 'billing.manual_deposit_claim_required_cents', 'billing.card_refund_hold_days') and not is_public) = 3);
${asService}
select pg_temp.ok('the ledger reconciles', (select count(*) from public.ads_ledger_reconcile()) = 0);
reset role;

select check_name, outcome from results order by check_name;
rollback;`;

const run = await query(script);
if (!run.ok) {
  console.error(run.text.slice(0, 2500));
  process.exit(2);
}
const results = JSON.parse(run.text);
const failed = results.filter((row) => row.outcome !== 'PASS');
for (const row of results) console.log(`${row.outcome === 'PASS' ? 'PASS' : 'FAIL'}  ${row.check_name}${row.outcome === 'PASS' ? '' : `  [${row.outcome}]`}`);

const after = (await rows(SNAPSHOT))[0];
const kept = Object.keys(before).filter((key) => String(before[key]) !== String(after[key]));
console.log(kept.length === 0
  ? `PASS  nothing survived the rollback (${before.staff_credits} staff credits, ${before.staff_credit_cents} cents, unchanged)`
  : `FAIL  the rollback left a trace in: ${kept.join(', ')}`);

if (failed.length > 0 || kept.length > 0) {
  console.error(`\n${failed.length} check(s) failed, ${kept.length} trace(s) left.`);
  process.exit(1);
}
console.log('\nAll live bank-transfer checks passed.');
