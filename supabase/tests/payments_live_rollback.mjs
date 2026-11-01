#!/usr/bin/env node
/**
 * Card payments — rehearse the migrations against the REAL database, and leave no trace.
 *
 *   node supabase/tests/payments_live_rollback.mjs             # M1: the core migration (default)
 *   node supabase/tests/payments_live_rollback.mjs --contract  # S3: the contract migration, once M1 is live
 *   node supabase/tests/payments_live_rollback.mjs --acl       # after M1 is applied: the grants, read-only
 *
 * The relocation PGlite runner proves the migration against a shim of production. This proves it against production's
 * own catalog, data and grants (AGENTS.md: rehearse a migration inside a transaction that is rolled back, and run the
 * live suites locally, before it is applied). LOCAL ONLY: it needs the Supabase management token, which is read
 * inside this process from SUPABASE_ACCESS_TOKEN or the gitignored .mcp.json and is never printed or written.
 *
 * How nothing can be kept: the whole rehearsal is ONE `do` block (one statement, so one atomic unit whatever the
 * API does with multi-statement text) that ends by raising an exception, which rolls back the migration, every
 * fixture and everything the probes wrote. The report travels back inside that exception's message, the same way
 * supabase/tests/ai_turn_authorization.mjs does it. If the block fails anywhere else, nothing was kept either.
 *
 * What the default run proves, in this order, inside the transaction:
 *   1. the migration has not been applied yet (it refuses to rehearse an applied one);
 *   2. R1 BEFORE: the manual flows (request, cancel, activate, cancel again, credit pack request, fulfil, reject, and the
 *      refusal for a non-staff caller) are run for one real member and their stable observable results are recorded.
 *      The characterization suite itself cannot run here: it inserts its own plans and packs and takes `limit 1` rows,
 *      all of which collide with production data. So the SAME flows are compared with THEMSELVES, before and after;
 *   3. the migration text is applied (EXECUTE of the file, verbatim);
 *   4. R1 AFTER: the same flows for a second real member give the same results (nothing a member or staff sees changed);
 *   5. nothing opened: card_mode off, no item enabled, provider unknown; a member sees the catalog closed and
 *      payment_begin_checkout refuses with card_unavailable;
 *   6. the grants: supabase/tests/payments_acl.sql, verbatim, against the real catalog (every payment_ function and
 *      table, enumerated, compared with the matrix of 12.4);
 *   7. payment_apply_session on a fixture checkout created in the transaction credits a real member's wallet once and
 *      answers already_completed the second time.
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const PROJECT_REF = process.env.SUPABASE_PROJECT_REF || 'aqntoiismiwfjnknjhyk';
const MIGRATIONS = resolve(REPO, 'supabase', 'migrations');
export const CORE_MIGRATION = resolve(MIGRATIONS, '20261101090000_payments_core.sql');
export const CONTRACT_MIGRATION = resolve(MIGRATIONS, '20261101090200_payments_contract_drop_stripe.sql');
const ACL_SUITE = resolve(REPO, 'supabase', 'tests', 'payments_acl.sql');

/** The `do $acl$ ... $acl$;` statement of the ACL suite: the part that reads the catalog (the rest is psql chrome). */
export function aclStatement(text) {
  const start = text.indexOf('do $acl$');
  const end = text.lastIndexOf('$acl$;');
  if (start < 0 || end < start) throw new Error('payments_acl.sql no longer has the do $acl$ ... $acl$; block this script runs');
  return text.slice(start, end + '$acl$;'.length);
}

/** A file embedded as a dollar-quoted string: refuse a file that contains the tag, which would end the string early. */
function embed(tag, text) {
  if (text.includes(`$${tag}$`)) throw new Error(`the text contains the dollar-quote tag ${tag}`);
  return `$${tag}$${text}$${tag}$`;
}

/**
 * The manual flows as one member and one staff member see them, reduced to what is stable between two members (no
 * ids, no clocks: dates are measured against now(), which is fixed inside a transaction). The block runs it twice and
 * the two answers must be identical: that is requirement R1, "the manual flows are not changed", asked of the real data.
 */
const PROBE_FUNCTIONS = String.raw`
  create function pg_temp.live_as(p_user uuid) returns void language plpgsql as $f$
  begin
    perform set_config('request.jwt.claim.sub', p_user::text, true);
    perform set_config('request.jwt.claims', jsonb_build_object('sub', p_user, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  end $f$;
  -- One call, as the role already set: its stable keys, or the text of the error it raised.
  create function pg_temp.live_step(p_name text, p_sql text, p_keys text[]) returns jsonb language plpgsql as $f$
  declare r jsonb;
  begin
    execute p_sql into r;
    return jsonb_build_object('step', p_name, 'result', (select coalesce(jsonb_object_agg(k, r -> k), '{}'::jsonb) from unnest(p_keys) k));
  exception when others then
    return jsonb_build_object('step', p_name, 'error', sqlerrm);
  end $f$;
  create function pg_temp.live_wallet(p_user uuid) returns integer language sql as $f$
    select coalesce((select w.balance from public.ai_credit_wallets w where w.id = p_user), 0)
  $f$;
  create function pg_temp.live_probe(p_member uuid, p_admin uuid, p_plan uuid, p_pack uuid) returns jsonb language plpgsql as $f$
  declare
    v_steps jsonb := '[]'::jsonb;
    v_req uuid;
    v_wallet integer;
    v_row jsonb;
  begin
    reset role;
    -- the member asks for a plan, once wrongly, cancels, asks again
    perform pg_temp.live_as(p_member); set local role authenticated;
    v_steps := v_steps || pg_temp.live_step('request', format('select public.ai_request_subscription(%L, 2, %L)', p_plan, 'probe'), array['success', 'plan_code', 'cycles', 'billing_interval']);
    v_steps := v_steps || pg_temp.live_step('request_bad_cycles', format('select public.ai_request_subscription(%L, 0)', p_plan), array['success']);
    v_steps := v_steps || pg_temp.live_step('cancel_request', 'select public.ai_cancel_my_request()', array['success']);
    v_steps := v_steps || pg_temp.live_step('request_again', format('select public.ai_request_subscription(%L, 2, %L)', p_plan, 'probe'), array['success', 'cycles']);
    v_steps := v_steps || pg_temp.live_step('staff_call_by_member', format('select public.ai_admin_activate_subscription(%L, %L, 1)', p_member, p_plan), array['success']);
    reset role;
    select r.id into v_req from public.ai_subscription_requests r where r.user_id = p_member and r.status = 'pending';
    -- staff confirm the transfer: the subscription starts, the request is approved, then staff cancel it twice
    perform pg_temp.live_as(p_admin); set local role authenticated;
    v_steps := v_steps || pg_temp.live_step('activate', format('select public.ai_admin_activate_subscription(%L, %L, 2, %L, null, %L)', p_member, p_plan, v_req, 'probe'), array['success']);
    reset role;
    select jsonb_build_object('status', s.status, 'source', s.source, 'cancel_at_period_end', s.cancel_at_period_end, 'ends_in', s.current_period_end - now(), 'note', s.note)
      into v_row from public.ai_subscriptions s where s.user_id = p_member and s.status = 'active';
    v_steps := v_steps || jsonb_build_object('step', 'subscription_row', 'result', v_row);
    v_steps := v_steps || jsonb_build_object('step', 'request_row', 'result', (select to_jsonb(q.status) from public.ai_subscription_requests q where q.id = v_req));
    perform pg_temp.live_as(p_admin); set local role authenticated;
    v_steps := v_steps || pg_temp.live_step('cancel', format('select public.ai_admin_cancel_subscription(%L, %L)', p_member, 'probe'), array['success']);
    v_steps := v_steps || pg_temp.live_step('cancel_again', format('select public.ai_admin_cancel_subscription(%L)', p_member), array['success', 'reason']);
    reset role;
    v_steps := v_steps || jsonb_build_object('step', 'subscription_after_cancel',
      'result', (select jsonb_agg(s.status order by s.status) from public.ai_subscriptions s where s.user_id = p_member));
    -- a credit pack: the member asks, staff fulfil it; asks again, staff reject it
    v_wallet := pg_temp.live_wallet(p_member);
    perform pg_temp.live_as(p_member); set local role authenticated;
    v_steps := v_steps || pg_temp.live_step('pack_request', format('select public.ai_request_credit_purchase(%L, %L)', p_pack, 'probe'), array['success', 'credits_amount', 'price_cents', 'currency']);
    reset role;
    select r.id into v_req from public.ai_credit_purchase_requests r where r.user_id = p_member and r.status = 'pending';
    perform pg_temp.live_as(p_admin); set local role authenticated;
    v_steps := v_steps || pg_temp.live_step('pack_fulfil', format('select public.ai_admin_fulfill_credit_purchase(%L, %L, %L, %L)', p_member, p_pack, v_req, 'probe'), array['success']);
    reset role;
    v_steps := v_steps || jsonb_build_object('step', 'pack_effect', 'result', jsonb_build_object(
      'wallet_delta', pg_temp.live_wallet(p_member) - v_wallet,
      'request', (select q.status from public.ai_credit_purchase_requests q where q.id = v_req)));
    perform pg_temp.live_as(p_member); set local role authenticated;
    v_steps := v_steps || pg_temp.live_step('pack_request_again', format('select public.ai_request_credit_purchase(%L)', p_pack), array['success']);
    reset role;
    select r.id into v_req from public.ai_credit_purchase_requests r where r.user_id = p_member and r.status = 'pending';
    perform pg_temp.live_as(p_admin); set local role authenticated;
    v_steps := v_steps || pg_temp.live_step('pack_reject', format('select public.ai_admin_reject_credit_request(%L, %L)', v_req, 'probe'), array['success']);
    reset role;
    return v_steps;
  end $f$;
  grant execute on all functions in schema pg_temp to authenticated, service_role;
`;

// Pieces of the one `do` block. Each appends PASS/FAIL lines to `msg`; the block ends by raising them as RESULTS.
const DECLARE = String.raw`
declare
  msg text := '';
  v_m1 uuid; v_m2 uuid; v_admin uuid; v_plan uuid; v_pack uuid;
  v_before jsonb; v_after jsonb; msg_diff text;
  r jsonb; v_wallet integer; v_credits integer;
  v_checkout uuid := gen_random_uuid();
  v_session text;
begin
  -- A rehearsal must never queue behind a long transaction and, from the queue, block the site: it gives up first.
  perform set_config('lock_timeout', '5s', true);
  perform set_config('statement_timeout', '120s', true);
`;

// Two ordinary members with nothing pending, one staff member, one plan and one pack: real rows, read, never created.
const ACTORS = String.raw`
  select p.id into v_m1 from public.profiles p
   where coalesce(p.role, 'user') <> 'admin'
     and not exists (select 1 from public.ai_subscriptions s where s.user_id = p.id and s.status = 'active')
     and not exists (select 1 from public.ai_subscription_requests q where q.user_id = p.id and q.status = 'pending')
     and not exists (select 1 from public.ai_credit_purchase_requests q where q.user_id = p.id and q.status = 'pending')
   order by p.created_at, p.id limit 1;
  select p.id into v_m2 from public.profiles p
   where coalesce(p.role, 'user') <> 'admin' and p.id <> v_m1
     and not exists (select 1 from public.ai_subscriptions s where s.user_id = p.id and s.status = 'active')
     and not exists (select 1 from public.ai_subscription_requests q where q.user_id = p.id and q.status = 'pending')
     and not exists (select 1 from public.ai_credit_purchase_requests q where q.user_id = p.id and q.status = 'pending')
   order by p.created_at, p.id limit 1;
  select p.id into v_admin from public.profiles p where p.role = 'admin' order by p.created_at, p.id limit 1;
  select pl.id into v_plan from public.ai_plans pl where pl.is_active and not pl.is_default and pl.price_amount > 0 order by pl.price_amount, pl.id limit 1;
  select pk.id into v_pack from public.ai_credit_packages pk where pk.is_active order by pk.credits_amount, pk.id limit 1;
  if v_m1 is null or v_m2 is null or v_admin is null or v_plan is null or v_pack is null then
    raise exception 'RESULTS%', E'\nFAIL setup_invalid (needs two members with nothing pending, one admin, one active paid plan and one active pack)';
  end if;
`;

/** The grants, by the ACL suite itself, against the catalog this transaction sees. */
const aclStep = (aclDo) => String.raw`
  begin
    execute ${embed('live_acl', aclDo)};
    msg := msg || E'PASS the grants match the matrix of 12.4 (payments_acl.sql, against the real catalog)\n';
  exception when others then
    msg := msg || E'FAIL the grants: ' || replace(sqlerrm, E'\n', ' | ') || E'\n';
  end;
`;

// A card payment on a fixture checkout, through the real money function, for a real member's wallet.
const APPLY_STEP = String.raw`
  update public.payment_settings set card_mode = 'on', card_purposes = array['credit_pack'], card_currencies = array['usd'];
  insert into public.payment_card_items (purpose, item_id, enabled) values ('credit_pack', v_pack, true)
  on conflict (purpose, item_id) do update set enabled = true;
  select pk.credits_amount into v_credits from public.ai_credit_packages pk where pk.id = v_pack;
  v_session := 'cs_' || replace(v_checkout::text, '-', '');
  insert into public.payment_checkouts (id, purpose, livemode, user_id, reference_id, amount_minor, currency, snapshot, status,
                                        provider_session_id, checkout_url, opened_at)
  values (v_checkout, 'credit_pack', true, v_m1, v_pack, 300, 'usd', jsonb_build_object('credits', v_credits), 'open', v_session,
          'https://pay.example/c/' || v_checkout::text, now());
  v_wallet := pg_temp.live_wallet(v_m1);
  begin
    set local role service_role;
    r := public.payment_apply_session(v_session, 'paid', 'complete', 300, 'usd', true, null, null, null, null, null);
  exception when others then
    r := jsonb_build_object('error', sqlerrm);
  end;
  reset role;
  if r ->> 'result' = 'completed' and pg_temp.live_wallet(v_m1) = v_wallet + v_credits then
    msg := msg || E'PASS a paid fixture session credits the member once (' || v_credits || E' credits)\n';
  else
    msg := msg || E'FAIL a paid fixture session did not credit exactly once: ' || r::text || E'\n';
  end if;
  begin
    set local role service_role;
    r := public.payment_apply_session(v_session, 'paid', 'complete', 300, 'usd', true, null, null, null, null, null);
  exception when others then
    r := jsonb_build_object('error', sqlerrm);
  end;
  reset role;
  if r ->> 'result' = 'already_completed' and pg_temp.live_wallet(v_m1) = v_wallet + v_credits then
    msg := msg || E'PASS the same session again credits nothing (already_completed)\n';
  else
    msg := msg || E'FAIL the same session again was not a no-op: ' || r::text || E'\n';
  end if;
`;

const FINISH = String.raw`
  raise exception 'RESULTS%', E'\n' || msg;
end
`;

/** Default mode: M1 rehearsed end to end. */
export function coreRehearsal(migration, aclDo) {
  return String.raw`do $live$${DECLARE}
  if to_regclass('public.payment_settings') is not null then
    raise exception 'RESULTS%', E'\nFAIL not_rehearsable (payment_settings exists: the migration is applied already; use --acl to check its grants)';
  end if;
${ACTORS}
${PROBE_FUNCTIONS}
  v_before := pg_temp.live_probe(v_m1, v_admin, v_plan, v_pack);
  msg := msg || E'PASS manual flows recorded before the migration (' || jsonb_array_length(v_before) || E' steps)\n';

  begin
    execute ${embed('live_migration', migration)};
    msg := msg || E'PASS the migration applies to the real schema\n';
  exception when others then
    raise exception 'RESULTS%', msg || E'FAIL the migration did not apply: ' || replace(sqlerrm, E'\n', ' | ') || E'\n';
  end;

  v_after := pg_temp.live_probe(v_m2, v_admin, v_plan, v_pack);
  if v_after = v_before then
    msg := msg || E'PASS the manual flows answer the same after the migration (R1)\n';
  else
    select 'step ' || (b.value ->> 'step') || ' before=' || b.value::text || ' after=' || a.value::text into msg_diff
      from jsonb_array_elements(v_before) with ordinality b(value, n)
      join jsonb_array_elements(v_after) with ordinality a(value, n) using (n)
     where b.value <> a.value order by n limit 1;
    msg := msg || E'FAIL the manual flows changed: ' || coalesce(msg_diff, 'different number of steps') || E'\n';
  end if;

  if (select s.card_mode = 'off' and s.card_purposes = '{}' and s.card_currencies = array['usd'] from public.payment_settings s)
     and not exists (select 1 from public.payment_card_items i where i.enabled)
     and (select p.status from public.payment_provider_state p) = 'unknown' then
    msg := msg || E'PASS nothing opens by itself: mode off, no purpose, no item enabled, provider unknown\n';
  else
    msg := msg || E'FAIL the card engine is not closed after the migration\n';
  end if;
  perform pg_temp.live_as(v_m1); set local role authenticated;
  r := public.payment_card_catalog('credit_pack');
  if r ->> 'open' = 'false' then
    msg := msg || E'PASS a member sees the card catalog closed\n';
  else
    msg := msg || E'FAIL a member sees the card catalog open: ' || r::text || E'\n';
  end if;
  begin
    perform public.payment_begin_checkout('credit_pack', v_pack);
    msg := msg || E'FAIL a member could begin a card checkout while the engine is off\n';
  exception when others then
    if sqlerrm = 'card_unavailable' then
      msg := msg || E'PASS a member who tries to pay by card is refused with card_unavailable\n';
    else
      msg := msg || E'FAIL begin was refused with ' || sqlerrm || E' instead of card_unavailable\n';
    end if;
  end;
  reset role;
${aclStep(aclDo)}
${APPLY_STEP}
${FINISH}$live$;`;
}

/** --contract: S3 on top of an applied M1. */
export function contractRehearsal(migration) {
  return String.raw`do $live$${DECLARE}
  if to_regclass('public.payment_settings') is null then
    raise exception 'RESULTS%', E'\nFAIL not_rehearsable (payment_settings does not exist: apply the core migration first)';
  end if;
${ACTORS}
${PROBE_FUNCTIONS}
  begin
    execute ${embed('live_migration', migration)};
    msg := msg || E'PASS the contract migration applies (its precondition found no Stripe row)\n';
  exception when others then
    raise exception 'RESULTS%', msg || E'FAIL the contract migration did not apply: ' || replace(sqlerrm, E'\n', ' | ') || E'\n';
  end;
  if (select count(*) from information_schema.columns where table_schema = 'public'
        and column_name in ('stripe_price_id', 'stripe_subscription_id', 'stripe_customer_id', 'last_invoice_id', 'stripe_session_id')) = 0
     and to_regclass('public.ai_stripe_checkouts') is null and to_regclass('public.ai_billing_events') is null then
    msg := msg || E'PASS no Stripe table or column is left\n';
  else
    msg := msg || E'FAIL a Stripe table or column is left\n';
  end if;
  v_before := pg_temp.live_probe(v_m1, v_admin, v_plan, v_pack);
  if (select e -> 'result' ->> 'success' from jsonb_array_elements(v_before) e where e ->> 'step' = 'activate') = 'true' then
    msg := msg || E'PASS the manual flows still run on the contracted schema (staff activation succeeds)\n';
  else
    msg := msg || E'FAIL the manual flows broke on the contracted schema: ' || v_before::text || E'\n';
  end if;
${APPLY_STEP}
${FINISH}$live$;`;
}

/** --acl: read-only, after M1 is applied. */
export function aclOnly(aclDo) {
  return String.raw`do $live$
declare
  msg text := '';
begin
${aclStep(aclDo)}
${FINISH}$live$;`;
}

function accessToken() {
  if (process.env.SUPABASE_ACCESS_TOKEN) return process.env.SUPABASE_ACCESS_TOKEN;
  try {
    return JSON.parse(readFileSync(resolve(REPO, '.mcp.json'), 'utf8')).mcpServers.supabase.env.SUPABASE_ACCESS_TOKEN;
  } catch {
    console.error('No SUPABASE_ACCESS_TOKEN in the environment and no .mcp.json to read it from.');
    process.exit(2);
  }
}

/** The PASS/FAIL lines a rehearsal raised, or null when the answer is not the RESULTS exception the block always ends with. */
export function parseResults(status, text) {
  let message = text;
  try {
    message = JSON.parse(text).message ?? text;
  } catch {
    // Not JSON: keep the raw text for the error report.
  }
  const at = message.indexOf('RESULTS');
  if (status === 200 || status === 201 || at < 0) return null;
  // Postgres appends CONTEXT lines after the message; only the PASS/FAIL lines are results.
  return message.slice(at + 'RESULTS'.length).split('\n').map((line) => line.trim()).filter((line) => /^(PASS|FAIL) /.test(line));
}

// How many PASS lines a complete run prints: a rehearsal that skipped a section must not look like a green one.
const MODES = {
  core: { expected: 9, build: () => coreRehearsal(readFileSync(CORE_MIGRATION, 'utf8'), aclStatement(readFileSync(ACL_SUITE, 'utf8'))) },
  contract: { expected: 5, build: () => contractRehearsal(readFileSync(CONTRACT_MIGRATION, 'utf8')) },
  acl: { expected: 1, build: () => aclOnly(aclStatement(readFileSync(ACL_SUITE, 'utf8'))) },
};

async function main() {
  const flag = process.argv[2] ?? '';
  const mode = MODES[flag.replace(/^--/, '') || 'core'];
  if (!mode || process.argv.length > 3) {
    console.error('usage: node supabase/tests/payments_live_rollback.mjs [--contract | --acl]');
    process.exit(2);
  }
  const token = accessToken();
  const res = await fetch(`https://api.supabase.com/v1/projects/${PROJECT_REF}/database/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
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
