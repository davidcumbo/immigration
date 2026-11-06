#!/usr/bin/env node
/**
 * Card payments — concurrency and contract tests (CI job `payments-db`).
 *
 *   RELOCATION_TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/relocation_test \
 *     node supabase/tests/payments_concurrency.mjs
 *
 * Run it AFTER supabase/tests/run_relocation_db_tests.sh, which builds the database (shims, platform triggers, the
 * migrations) and leaves it empty. Money correctness under contention cannot be shown from one session, and the PGlite
 * runner has exactly one connection, so these cases open many REAL concurrent connections (one psql process each)
 * against the same rows and then read the invariants back:
 *
 *   1. 100 concurrent payment_apply_session of ONE paid session credit the member exactly once;
 *   2. 50 concurrent payment_event_claim of ONE event id claim it exactly once;
 *   3. concurrent payment_begin_checkout of the same member and item leave exactly one live checkout;
 *   4. two concurrent payment_admin_begin_refund of one checkout reserve exactly one refund (5 independent pairs);
 *   4b. thirty simultaneous WRONG security codes: at most five are told "invalid_code" and the rest "locked" (L3-2);
 *   4c. a card payment and the staff's manual fulfilment of the SAME pending request, raced five times: neither is
 *       aborted by a deadlock and the member ends with the credits of both only when staff really granted twice (L5-1);
 *   5. the contract migration (S3): its precondition raises for every kind of Stripe row, it then applies, applying it
 *      again changes nothing, and the card engine still credits a payment on the contracted schema.
 *
 * Every contender waits on the same wall-clock instant (pg_sleep until a time the parent chose), so they leave the
 * gate together instead of one process-start apart. Unlike the PGlite suites this COMMITS data, so it refuses to run
 * unless the database name ends in "_test"; and because step 5 drops the Stripe objects it must run LAST on a database
 * that is thrown away afterwards (the runner rebuilds it from scratch every time).
 */
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const CONTRACT_MIGRATION = fileURLToPath(new URL('../migrations/20261106120200_payments_contract_drop_stripe.sql', import.meta.url));
const SECURITY_CODE = 'concurrency-4321';
const APPLIES = 100;
const CLAIMS = 50;
const BEGINS = 20;
const REFUND_PAIRS = 5;
const WRONG_CODES = 30;
const FULFIL_PAIRS = 5;
const STRIPE_FUNCTIONS = ['ai_begin_subscription_checkout', 'create_pending_credit_purchase', 'complete_credit_purchase',
  'expire_credit_purchase', 'apply_credit_chargeback'];

/** What a failed check reports; the process exits non-zero when any did. */
const failures = [];
function check(ok, label) {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}`);
  if (!ok) failures.push(label);
}

const sessionOf = (checkoutId) => `cs_${checkoutId.replaceAll('-', '')}`;
const tally = (values) => values.reduce((acc, v) => ({ ...acc, [v]: (acc[v] ?? 0) + 1 }), {});

/** A statement that holds every contender until `at` (epoch milliseconds), so they all start in the same instant. */
const waitUntil = (at) => `select pg_sleep(greatest(0, ${at / 1000} - extract(epoch from clock_timestamp())));`;
const asUser = (id) => `select set_config('request.jwt.claim.sub', '${id}', true), set_config('request.jwt.claims', '{"sub":"${id}","role":"authenticated"}', true); set local role authenticated;`;
const asService = 'set local role service_role;';
const tx = (body) => `begin; ${body} commit;`;

/**
 * The contract phase (step 5) takes its database as a function so the same code that CI runs against psql is run, in
 * development, against any engine that answers `exec(sql) -> { code, out, err }` (a failed statement is code != 0).
 * `ids` names rows that already exist: a member with no subscription, one with a pack, and a plan.
 */
export async function contractPhase(exec, ids, log = check) {
  const migration = readFileSync(CONTRACT_MIGRATION, 'utf8');
  const one = async (sql) => {
    const r = await exec(sql);
    if (r.code !== 0) throw new Error(`${sql}\n${r.err}`);
    return r.out.split('\n').pop().trim();
  };
  const stripeObjects = `select (to_regclass('public.ai_stripe_checkouts') is not null)::int + (to_regclass('public.ai_billing_events') is not null)::int
    + (select count(*) from information_schema.columns where table_schema = 'public' and column_name in ('stripe_price_id', 'stripe_subscription_id', 'stripe_customer_id', 'last_invoice_id', 'stripe_session_id'))
    + (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'
         and (p.proname like 'ai\\_stripe\\_%' or p.proname in (${STRIPE_FUNCTIONS.map((f) => `'${f}'`).join(', ')})))`;
  const before = Number(await one(stripeObjects));
  log(before > 0, `the Stripe objects exist before the contract migration (${before} found)`);

  // Every kind of Stripe row must stop the migration, and a stopped migration must leave everything where it was.
  const rows = [
    ['an ai_stripe_checkouts row', /ai_stripe_checkouts still holds 1 row/,
      `insert into public.ai_stripe_checkouts (session_id, user_id, plan_id) values ('cs_contract_test_0001', '${ids.member}', '${ids.plan}');`],
    ['an ai_billing_events row', /ai_billing_events still holds 1 row/,
      `insert into public.ai_billing_events (event_id, type) values ('evt_contract0001', 'checkout.session.completed');`],
    ['an ai_credit_purchases row with a stripe_session_id', /1 ai_credit_purchases row\(s\) still carry a stripe_session_id/,
      `insert into public.ai_credit_purchases (user_id, credits_amount, amount_cents, currency, status, stripe_session_id, provider_session_id)
       values ('${ids.member}', 20, 300, 'usd', 'completed', 'cs_stripe_contract_0001', 'cs_contract_card_0001');`],
    ['an ai_subscriptions row with source stripe', /1 ai_subscriptions row\(s\) have source stripe/,
      `insert into public.ai_subscriptions (user_id, plan_id, status, current_period_end, source, stripe_subscription_id)
       values ('${ids.subscriber}', '${ids.plan}', 'active', now() + interval '1 day', 'stripe', 'sub_contract0001');`],
    ['an ai_credit_purchases row without a provider_session_id', /1 ai_credit_purchases row\(s\) have no provider_session_id/,
      `insert into public.ai_credit_purchases (user_id, credits_amount, amount_cents, currency, status)
       values ('${ids.member}', 20, 300, 'usd', 'completed');`],
  ];
  for (const [label, message, fixture] of rows) {
    const r = await exec(`begin; ${fixture} ${migration} commit;`);
    log(r.code !== 0 && /payments contract precondition/.test(r.err) && message.test(r.err), `the precondition raises for ${label}`);
  }
  const still = Number(await one(stripeObjects));
  log(still === before, `a raised precondition drops nothing (${still} of ${before} Stripe objects remain)`);
  const leftovers = Number(await one(`select (select count(*) from public.ai_stripe_checkouts) + (select count(*) from public.ai_billing_events)
    + (select count(*) from public.ai_subscriptions where source = 'stripe') + (select count(*) from public.ai_credit_purchases where stripe_session_id is not null)`));
  log(leftovers === 0, 'and the Stripe fixture rows were rolled back with it');

  // With no Stripe row the migration applies, in one transaction, and a second run is a no-op.
  const applied = await exec(`begin; ${migration} commit;`);
  log(applied.code === 0, `the contract migration applies on a database with no Stripe row${applied.code === 0 ? '' : `: ${applied.err}`}`);
  const after = Number(await one(stripeObjects));
  log(after === 0, `no Stripe table, column or function is left (${after} found)`);
  const again = await exec(`begin; ${migration} commit;`);
  log(again.code === 0, `applying it again is a no-op${again.code === 0 ? '' : `: ${again.err}`}`);
  const narrowed = await exec(`begin; insert into public.ai_subscriptions (user_id, plan_id, status, current_period_end, source)
    values ('${ids.subscriber}', '${ids.plan}', 'active', now() + interval '1 day', 'stripe'); commit;`);
  log(narrowed.code !== 0 && /check/i.test(narrowed.err), 'ai_subscriptions.source accepts manual and card only');
  const notNull = await one(`select is_nullable from information_schema.columns where table_schema = 'public' and table_name = 'ai_credit_purchases' and column_name = 'provider_session_id'`);
  log(notNull === 'NO', 'ai_credit_purchases.provider_session_id is NOT NULL');
}

function connect(databaseUrl) {
  /** One psql process, one connection; resolves with what it printed (never rejects). */
  return (sql) => new Promise((resolve) => {
    const child = spawn('psql', [databaseUrl, '-X', '-q', '-t', '-A', '-v', 'ON_ERROR_STOP=1', '-c', sql]);
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('close', (code) => resolve({ code, out: out.trim(), err: err.trim() }));
  });
}

async function main() {
  const databaseUrl = process.env.RELOCATION_TEST_DATABASE_URL;
  if (!databaseUrl) {
    console.error('Set RELOCATION_TEST_DATABASE_URL to a disposable database (name ending in _test).');
    process.exit(2);
  }
  // Handles both postgres://host/db and socket forms like postgresql://user@/db?host=/path.
  const dbName = (databaseUrl.match(/^postgres(?:ql)?:\/\/[^/]*\/([^?]+)/) || [])[1] || '';
  if (!dbName.endsWith('_test')) {
    console.error(`Refusing to run: database "${dbName}" does not end in _test. These tests commit rows and drop the Stripe objects.`);
    process.exit(2);
  }
  const run = connect(databaseUrl);
  const one = async (sql) => {
    const r = await run(sql);
    if (r.code !== 0) throw new Error(`${sql}\n${r.err}`);
    // The impersonation prefix prints its own row; the value we want is the last statement's.
    return r.out.split('\n').pop();
  };

  // The contenders each hold a connection while they wait for the start; refuse early, with the reason, rather than
  // let the server answer "too many clients" to the last few and report a flaky failure.
  const free = Number(await one(`select current_setting('max_connections')::int - count(*) from pg_stat_activity where backend_type = 'client backend' and pid <> pg_backend_pid()`));
  if (free < APPLIES) {
    console.error(`Only ${free} connections are free and ${APPLIES} contenders are needed: raise max_connections of the test server.`);
    process.exit(2);
  }

  /** Starts `count` contenders on the same wall-clock instant; each runs `statementFor(i)` as the given role. */
  async function race(count, statementFor) {
    const at = Date.now() + 4000 + count * 60;
    return Promise.all(Array.from({ length: count }, (_, i) => run(`${waitUntil(at)} ${tx(statementFor(i))}`)));
  }
  const json = (r) => JSON.parse(r.out.split('\n').pop());

  // ── fixtures: five members (one is staff), a pack, the card engine open for that pack, and a security code ──────────────
  const ids = Object.fromEntries(['payer', 'member', 'buyer', 'subscriber', 'admin'].map((k) => [k, randomUUID()]));
  const users = Object.entries(ids).map(([k, id]) => `('${id}', '${k}-${id.slice(0, 8)}@payments.invalid')`).join(', ');
  const profiles = Object.entries(ids)
    .map(([k, id]) => `('${id}', '${k}', '${k === 'admin' ? 'admin' : 'user'}', now() - interval '3 days')`).join(', ');
  const pack = await one(`
    insert into auth.users (id, email) values ${users};
    insert into public.profiles (id, full_name, role, created_at) values ${profiles};
    insert into public.ai_credit_packages (name, credits_amount, price_cents, currency, sort_order)
    values ('Concurrency pack ${randomUUID().slice(0, 8)}', 20, 300, 'usd', 99) returning id;`);
  const plan = await one('select id from public.ai_plans order by created_at limit 1');
  await one(`
    update public.payment_settings set card_mode = 'on', card_purposes = array['credit_pack'], card_currencies = array['usd'],
           min_account_age_hours = 24;
    insert into public.payment_card_items (purpose, item_id, enabled) values ('credit_pack', '${pack}', true)
    on conflict (purpose, item_id) do update set enabled = true;
    update public.payment_provider_state set status = 'ok', code = null, degraded_until = null, webhook_active = true, checked_at = now();
    delete from public.platform_security_codes where key = 'card_payments';
    insert into public.platform_security_codes (key, code_hash) values ('card_payments', extensions.crypt('${SECURITY_CODE}', extensions.gen_salt('bf')));
    select 1;`);

  /** A checkout row as payment_begin_checkout and payment_attach_session leave it, or already completed. */
  const checkout = async (user, status = 'open', amount = 300) => {
    const id = randomUUID();
    await one(`insert into public.payment_checkouts (id, purpose, livemode, user_id, reference_id, amount_minor, currency, snapshot, status,
                                                   provider_session_id, checkout_url, opened_at, completed_at)
               values ('${id}', 'credit_pack', true, '${user}', '${pack}', ${amount}, 'usd', '{"credits":20}', '${status}', '${sessionOf(id)}',
                       ${status === 'open' ? `'https://pay.example/c/${id}'` : 'null'}, now(), ${status === 'completed' ? 'now()' : 'null'}); select 1;`);
    return id;
  };
  const apply = (id, amount = 300) => `${asService} select public.payment_apply_session('${sessionOf(id)}', 'paid', 'complete', ${amount}, 'usd', true, null, null, null, null, null);`;

  // ── 1. 100 simultaneous applies of one paid session: the member is credited once ────────────────────────────────────────
  {
    const id = await checkout(ids.payer);
    const results = await race(APPLIES, () => apply(id));
    const answers = results.map((r) => (r.code === 0 ? json(r) : { error: r.err }));
    const outcomes = tally(answers.map((a) => (a.ok ? a.result : 'error')));
    check(outcomes.completed === 1, `${APPLIES} concurrent applies: exactly one completes (${JSON.stringify(outcomes)})`);
    check(answers.every((a) => a.ok === true), 'and none of the others fails: the rest are answered as already handled');
    const [purchases, ledger, lifetime, status] = (await one(`select
      (select count(*) from public.ai_credit_purchases where checkout_id = '${id}'),
      (select count(*) from public.ai_credit_transactions where user_id = '${ids.payer}' and type = 'purchase'),
      (select lifetime_purchased from public.ai_credit_wallets where id = '${ids.payer}'),
      (select status from public.payment_checkouts where id = '${id}')`.replaceAll(/\s+/g, ' '))).split('|');
    check(purchases === '1' && ledger === '1' && lifetime === '20' && status === 'completed',
      `the payer got 20 credits once: ${purchases} purchase row, ${ledger} ledger row, ${lifetime} lifetime credits, checkout ${status}`);
  }

  // ── 2. 50 simultaneous claims of one webhook event: it is claimed once ─────────────────────────────────────────────────
  {
    const eventId = `evt_concurrent_${randomUUID().slice(0, 8)}`;
    const results = await race(CLAIMS, () => `${asService} select public.payment_event_claim('${eventId}', 'checkout.session.completed', true, 1900000000, repeat('a', 64), null, '{"session_id":"cs_claimed_once"}'::jsonb);`);
    const answers = results.map((r) => (r.code === 0 ? json(r) : { error: r.err }));
    const outcomes = tally(answers.map((a) => (a.error ? 'error' : String(a.claimed))));
    check(outcomes.true === 1 && outcomes.false === CLAIMS - 1, `${CLAIMS} concurrent claims of one event id: one claims it, the rest are told it exists (${JSON.stringify(outcomes)})`);
    check(Number(await one(`select count(*) from public.payment_events where event_id = '${eventId}'`)) === 1, 'and the event store holds one row for it');
  }

  // ── 3. concurrent begins of one member and one item: one live checkout ─────────────────────────────────────────────────
  {
    const results = await race(BEGINS, () => `${asUser(ids.member)} select public.payment_begin_checkout('credit_pack', '${pack}');`);
    const opened = results.filter((r) => r.code === 0);
    const refused = results.filter((r) => r.code !== 0);
    check(opened.length === 1 && json(opened[0]).reused === false, `${BEGINS} concurrent begins: exactly one creates the checkout (${opened.length} did)`);
    check(refused.every((r) => /checkout_in_progress/.test(r.err)), `the others are told checkout_in_progress (${JSON.stringify(tally(refused.map((r) => r.err.split('\n')[0])))})`);
    const live = await one(`select count(*) from public.payment_checkouts where user_id = '${ids.member}' and purpose = 'credit_pack' and reference_id = '${pack}' and status in ('creating', 'open')`);
    check(Number(live) === 1, 'and the member has one live checkout for the pack');
  }

  // ── 4. two simultaneous refund reservations of one checkout: one reserves, the other is told one is in progress ──────────
  for (let pair = 1; pair <= REFUND_PAIRS; pair += 1) {
    const id = await checkout(ids.buyer, 'completed', 600);
    const results = await race(2, () => `${asUser(ids.admin)} select public.payment_admin_begin_refund('${id}', null, 'keep', null, '${SECURITY_CODE}');`);
    const answers = results.map((r) => (r.code === 0 ? json(r) : { error: r.err }));
    const reserved = answers.filter((a) => a.ok === true).length;
    const blocked = answers.filter((a) => a.ok === false && a.reason === 'refund_in_progress').length;
    const rows = Number(await one(`select count(*) from public.payment_refunds where checkout_id = '${id}' and status = 'pending'`));
    check(reserved === 1 && blocked === 1 && rows === 1, `refund pair ${pair}: one reservation (${reserved}), one refusal (${blocked}), ${rows} pending row`);
  }

  // ── 4b. thirty simultaneous wrong codes: the lock holds under contention ────────────────────────────────────────────────
  {
    const id = await checkout(ids.buyer, 'completed', 600);
    await one(`delete from public.platform_security_attempts where key = 'card_payments'; select 1;`);
    const results = await race(WRONG_CODES, () => `${asUser(ids.admin)} select public.payment_admin_begin_refund('${id}', null, 'keep', null, 'wrong-code');`);
    const answers = results.map((r) => (r.code === 0 ? json(r) : { error: r.err }));
    const reasons = tally(answers.map((a) => a.reason ?? 'error'));
    check((reasons.invalid_code ?? 0) <= 5 && (reasons.locked ?? 0) >= WRONG_CODES - 5 && !reasons.error,
      `${WRONG_CODES} parallel wrong codes: at most five get a guess, the rest are locked (${JSON.stringify(reasons)})`);
    check(Number(await one(`select count(*) from public.platform_security_attempts where key = 'card_payments' and not succeeded`)) === 5, 'and exactly five failures were recorded');
    await one(`delete from public.platform_security_attempts where key = 'card_payments'; select 1;`);
  }

  // ── 4c. a card payment against the manual fulfilment of the same request: no deadlock (the lock order is request, wallet) ──
  // A new wallet starts with the signup credits (ai_credit_wallets.balance default: 20 in production and in the shim); the payment and the
  // manual grant come on top of them, so the balance is read against that start, never against zero.
  const welcome = Number(await one(`select column_default from information_schema.columns where table_schema = 'public' and table_name = 'ai_credit_wallets' and column_name = 'balance'`));
  for (let pair = 1; pair <= FULFIL_PAIRS; pair += 1) {
    const user = randomUUID();
    await one(`insert into auth.users (id, email) values ('${user}', 'f${pair}-${user.slice(0, 8)}@payments.invalid');
      insert into public.profiles (id, full_name, role, created_at) values ('${user}', 'fulfil${pair}', 'user', now() - interval '3 days');
      insert into public.ai_credit_purchase_requests (user_id, package_id, credits_amount) values ('${user}', '${pack}', 20); select 1;`);
    const id = await checkout(user);
    const results = await race(2, (i) => (i === 0
      ? apply(id)
      : `${asUser(ids.admin)} select public.ai_admin_fulfill_credit_purchase('${user}', '${pack}', null, 'race');`));
    const deadlocked = results.filter((r) => /deadlock/i.test(r.err ?? '')).length;
    const wallet = Number(await one(`select coalesce((select balance from public.ai_credit_wallets where id = '${user}'), 0)`));
    check(deadlocked === 0 && results.every((r) => r.code === 0), `card against manual, pair ${pair}: no deadlock and both answered (${results.map((r) => r.code).join(',')})`);
    check(wallet === welcome + 20 || wallet === welcome + 40,
      `and the member holds the signup credits (${welcome}), the credits of the payment and, on top, those of the manual grant: ${wallet}`);
  }

  // ── 5. the contract migration, and the engine on the contracted schema ──────────────────────────────────────────────────
  await contractPhase(run, { member: ids.member, subscriber: ids.subscriber, plan });
  {
    const id = await checkout(ids.payer);
    const r = await run(tx(apply(id)));
    check(r.code === 0 && json(r).result === 'completed', `a card payment still credits on the contracted schema${r.code === 0 ? '' : `: ${r.err}`}`);
  }

  if (failures.length > 0) {
    console.error(`\n${failures.length} check(s) failed:\n - ${failures.join('\n - ')}`);
    process.exit(1);
  }
  console.log('\nALL PAYMENTS CONCURRENCY TESTS PASSED');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
