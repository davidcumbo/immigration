#!/usr/bin/env node
/**
 * HIMMIH Ads — ledger concurrency tests.
 *
 *   ADS_TEST_DATABASE_URL=postgres://.../ads_test node supabase/tests/ads_ledger_concurrency.mjs
 *
 * Money correctness under contention cannot be shown from one session: these cases open many
 * REAL concurrent connections (one psql process each) against the same rows and then check
 * the invariants — no overspend, no double credit, no negative balance from reservations, and
 * projections that reconcile with the append-only ledger.
 *
 * Unlike ads_authorization.sql this COMMITS data (concurrency needs separate transactions), and
 * ledger rows are append-only by design, so it refuses to run unless the database name ends in
 * "_test". Point it at a disposable local database with the shim + Ads migrations applied.
 */
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';

const URL_ = process.env.ADS_TEST_DATABASE_URL;
if (!URL_) {
  console.error('Set ADS_TEST_DATABASE_URL to a disposable database (name ending in _test).');
  process.exit(2);
}
// Handles both postgres://host/db and socket forms like postgresql://user@/db?host=/path.
const dbName = (URL_.match(/^postgres(?:ql)?:\/\/[^/]*\/([^?]+)/) || [])[1] || '';
if (!dbName.endsWith('_test')) {
  console.error(`Refusing to run: database "${dbName}" does not end in _test. These tests commit append-only ledger rows.`);
  process.exit(2);
}

function psql(sql) {
  return new Promise((resolve) => {
    const child = spawn('psql', [URL_, '-X', '-q', '-t', '-A', '-v', 'ON_ERROR_STOP=1', '-c', sql]);
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('close', (code) => resolve({ code, out: out.trim(), err: err.trim() }));
  });
}

async function one(sql) {
  const r = await psql(sql);
  if (r.code !== 0) throw new Error(`${sql}\n${r.err}`);
  // The impersonation prefix prints its own row; the value we want is the last statement's.
  return r.out.split('\n').pop();
}

/** Statement prefix that impersonates a signed-in user the way PostgREST does. */
const asUser = (id) =>
  `select set_config('request.jwt.claim.sub', '${id}', true), set_config('request.jwt.claims', '{"sub":"${id}","role":"authenticated"}', true); set local role authenticated;`;
const asService = 'set local role service_role;';
const tx = (body) => `begin; ${body} commit;`;

let failures = 0;
function check(ok, label) {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}`);
  if (!ok) failures += 1;
}

async function seedAccount(label, creditCents) {
  const user = randomUUID();
  const page = randomUUID();
  const staff = randomUUID();
  await one(`
    insert into auth.users (id, email) values ('${user}', '${label}-${user.slice(0, 8)}@ads-test.invalid'), ('${staff}', 'staff-${staff.slice(0, 8)}@ads-test.invalid');
    insert into public.profiles (id, full_name) values ('${user}', '${label}'), ('${staff}', 'Staff') on conflict do nothing;
    insert into public.business_profiles (id, owner_id, name, status) values ('${page}', '${user}', '${label} page', 'active');
    insert into public.user_roles (user_id, ads_role) values ('${staff}', 'admin') on conflict (user_id) do update set ads_role = 'admin';
    update public.ads_settings set value = 'true' where key = 'ads.enabled';`);
  const account = await one(tx(`${asUser(user)} select public.ads_create_account('${label} Ltd', 'OTHER_BUSINESS', '${page}') ->> 'id';`));
  const media = await one(tx(`${asService} select public.ads_register_media_asset('${account}', '${user}', 'ads/${account}/${randomUUID()}.png', 'image/png', 1080, 1080, 1000, repeat('a', 64)) ->> 'id';`));
  const creative = await one(tx(`${asUser(user)} select public.ads_save_creative('${account}', null, 'c', '${media}', 'Study in Porto', null, 'LEARN_MORE', 'https://porto-school.pt/') ->> 'id';`));
  if (creditCents > 0) {
    await one(tx(`select set_config('request.jwt.claim.sub', '${staff}', true); set local role authenticated;
      select public.ads_admin_money('${account}', 'CREDIT', 1, ${creditCents}, 'Seed credit for tests', '${randomUUID().replaceAll('-', '')}');`));
  }
  return { user, account, creative, staff };
}

async function draftCampaign(ctx, budgetCents) {
  // One clock read: two Date.now() calls can straddle a millisecond, making the flight
  // 2 days + 1 ms, which the database (correctly) counts as 3 days of delivery.
  const now = Date.now();
  const draft = JSON.stringify({
    name: 'Load', objective: 'REACH', budget_type: 'LIFETIME', budget_cents: budgetCents,
    start_at: new Date(now + 86_400_000).toISOString(),
    end_at: new Date(now + 3 * 86_400_000).toISOString(),
    ad_set: { placements: ['FEED'], billing_event: 'CPM', bid_cents: 300 },
    creative_ids: [ctx.creative],
  });
  return one(tx(`${asUser(ctx.user)} select public.ads_save_campaign('${ctx.account}', null, null, '${draft}'::jsonb) ->> 'id';`));
}

async function ledger(account) {
  const [available, reserved, spent] = (await one(
    `select available_cents || '|' || reserved_cents || '|' || spent_cents from public.ad_ledger_accounts where ad_account_id = '${account}'`,
  )).split('|').map(Number);
  return { available, reserved, spent };
}

async function reconciles() {
  return (await one('select count(*) from public.ads_ledger_reconcile()')) === '0';
}

// ── 1. 100 simultaneous spend batches against one reserve: never overspend ───────────────
{
  const ctx = await seedAccount('spend', 3000);
  const campaign = await draftCampaign(ctx, 3000);
  await one(tx(`${asUser(ctx.user)} select public.ads_submit_campaign('${ctx.account}', '${campaign}', null);`));
  const results = await Promise.all(Array.from({ length: 100 }, (_, i) =>
    psql(tx(`${asService} select public.ads_record_spend('${campaign}', 50, 'load-spend-${campaign}-${i}');`))));
  const errors = results.filter((r) => r.code !== 0);
  const budget = (await one(`select spent_cents || '|' || reserved_cents from public.ad_campaign_budgets where campaign_id = '${campaign}'`)).split('|').map(Number);
  check(errors.length === 0, `100 parallel spends completed without errors (${errors[0]?.err ?? 'ok'})`);
  check(budget[0] === 3000 && budget[1] === 0, `spent exactly the 3000 reserved, not more (spent=${budget[0]}, reserved=${budget[1]})`);
  const l = await ledger(ctx.account);
  check(l.spent === 3000 && l.available === 0, `account spent 3000, available 0 (${JSON.stringify(l)})`);
}

// ── 2. The same spend batch submitted 100 times concurrently is charged once ─────────────
{
  const ctx = await seedAccount('replay', 5000);
  const campaign = await draftCampaign(ctx, 5000);
  await one(tx(`${asUser(ctx.user)} select public.ads_submit_campaign('${ctx.account}', '${campaign}', null);`));
  const replays = await Promise.all(Array.from({ length: 100 }, () =>
    psql(tx(`${asService} select public.ads_record_spend('${campaign}', 700, 'same-batch-${campaign}');`))));
  check(replays.every((r) => r.code === 0), 'every replay answered successfully (idempotent, not an error)');
  const n = await one(`select count(*) from public.ad_ledger_entries where campaign_id = '${campaign}' and entry_type = 'SPEND'`);
  const l = await ledger(ctx.account);
  check(n === '1' && l.spent === 700, `replayed batch charged once (entries=${n}, spent=${l.spent})`);
}

// ── 3. 100 duplicate deliveries of one card deposit credit exactly once ──────────────────
{
  const ctx = await seedAccount('webhook', 0);
  const payment = await one(tx(`${asUser(ctx.user)} select public.ads_begin_deposit('${ctx.account}', 25000) ->> 'payment_id';`));
  const session = `cs_test_${payment.replaceAll('-', '')}`;
  await one(tx(`${asService} select public.ads_attach_payment_session('${payment}', '${session}');`));
  const deliveries = await Promise.all(Array.from({ length: 100 }, () =>
    psql(tx(`${asService} select public.ads_complete_deposit('${payment}', '${session}', 25000, 'eur', 'pi_${payment.slice(0, 8)}');`))));
  check(deliveries.every((r) => r.code === 0), 'every duplicate webhook answered successfully');
  const n = await one(`select count(*) from public.ad_ledger_entries where ad_account_id = '${ctx.account}' and entry_type = 'DEPOSIT'`);
  const l = await ledger(ctx.account);
  check(n === '1' && l.available === 25000, `duplicate webhooks credited once (entries=${n}, available=${l.available})`);
}

// ── 4. 50 distinct deposits in parallel all land, none lost ─────────────────────────────
{
  const ctx = await seedAccount('parallel-deposits', 0);
  const payments = [];
  for (let i = 0; i < 5; i += 1) {
    // ads_begin_deposit allows 5 unfinished deposits per hour per account.
    payments.push(await one(tx(`${asUser(ctx.user)} select public.ads_begin_deposit('${ctx.account}', 2000) ->> 'payment_id';`)));
  }
  // A deposit only completes against the session it was attached to.
  for (const p of payments) await one(tx(`${asService} select public.ads_attach_payment_session('${p}', 'cs_test_${p.replaceAll('-', '')}');`));
  await Promise.all(payments.map((p) => psql(tx(`${asService} select public.ads_complete_deposit('${p}', 'cs_test_${p.replaceAll('-', '')}', 2000, 'EUR', 'pi_${p.slice(0, 12)}');`))));
  // Staff credits with 45 distinct keys, concurrently, on the same ledger row.
  await Promise.all(Array.from({ length: 45 }, (_, i) =>
    psql(tx(`select set_config('request.jwt.claim.sub', '${ctx.staff}', true); set local role authenticated;
      select public.ads_admin_money('${ctx.account}', 'CREDIT', 1, 1000, 'Parallel credit test', 'parallel-${ctx.account.slice(0, 8)}-${String(i).padStart(4, '0')}');`))));
  const l = await ledger(ctx.account);
  check(l.available === 5 * 2000 + 45 * 1000, `50 parallel deposits/credits all counted (available=${l.available}, want ${5 * 2000 + 45 * 1000})`);
}

// ── 5. 100 concurrent staff credits with ONE idempotency key move money once ─────────────
{
  const ctx = await seedAccount('double-click', 0);
  const key = `dbl-${randomUUID().replaceAll('-', '')}`.slice(0, 40);
  await Promise.all(Array.from({ length: 100 }, () =>
    psql(tx(`select set_config('request.jwt.claim.sub', '${ctx.staff}', true); set local role authenticated;
      select public.ads_admin_money('${ctx.account}', 'CREDIT', 1, 1500, 'Double click credit', '${key}');`))));
  const l = await ledger(ctx.account);
  check(l.available === 1500, `same-key credits applied once (available=${l.available})`);
}

// ── 6. 20 campaigns racing for a balance that fits 5: no over-reservation ───────────────
{
  const ctx = await seedAccount('race', 5000);
  await one(`update public.ad_accounts set tier = 'enterprise' where id = '${ctx.account}'`);
  const campaigns = [];
  for (let i = 0; i < 20; i += 1) campaigns.push(await draftCampaign(ctx, 1000));
  const results = await Promise.all(campaigns.map((c) =>
    psql(tx(`${asUser(ctx.user)} select public.ads_submit_campaign('${ctx.account}', '${c}', null) ->> 'status';`))));
  const statuses = results.map((r) => r.out.split('\n').pop());
  const inReview = statuses.filter((s) => s === 'PENDING_REVIEW').length;
  const waiting = statuses.filter((s) => s === 'PENDING_PAYMENT').length;
  const l = await ledger(ctx.account);
  check(inReview === 5 && waiting === 15, `exactly 5 reserved, 15 wait for payment (review=${inReview}, payment=${waiting})`);
  check(l.available === 0 && l.reserved === 5000, `balance never negative (${JSON.stringify(l)})`);
}

// ── 7. Duplicate/out-of-order reversals of one payment (keyed by OUR payment id) debit once ──
{
  const ctx = await seedAccount('reversal', 0);
  const payment = await one(tx(`${asUser(ctx.user)} select public.ads_begin_deposit('${ctx.account}', 8000) ->> 'payment_id';`));
  const intent = `pi_${payment.replaceAll('-', '').slice(0, 20)}`;
  const session = `cs_test_${payment.replaceAll('-', '')}`;
  await one(tx(`${asService} select public.ads_attach_payment_session('${payment}', '${session}');`));
  await one(tx(`${asService} select public.ads_complete_deposit('${payment}', '${session}', 8000, 'EUR', '${intent}');`));
  await Promise.all([3000, 3000, 1000, 3000, 8000, 8000, 5000].flatMap((amount) =>
    Array.from({ length: 10 }, () => psql(tx(`${asService} select public.ads_record_payment_reversal('${payment}', ${amount}, 'refund', 'ch_x');`)))));
  const l = await ledger(ctx.account);
  const refunded = await one(`select refunded_cents from public.ad_payments where id = '${payment}'`);
  check(refunded === '8000' && l.available === 0, `cumulative reversals debited 8000 once (refunded=${refunded}, available=${l.available})`);
}

// ── 8. Bank transfers: the cap of 3 pending requests holds under 20 simultaneous requests ──
await one("update public.ads_settings set value = 'true' where key = 'billing.manual_deposits_enabled'");
{
  const ctx = await seedAccount('manual-cap', 0);
  const results = await Promise.all(Array.from({ length: 20 }, (_, i) =>
    psql(tx(`${asUser(ctx.user)} select public.ads_request_manual_deposit('${ctx.account}', ${2000 + i}) ->> 'reference';`))));
  const accepted = results.filter((r) => r.code === 0).length;
  const pending = await one(`select count(*) from public.ad_manual_deposits where ad_account_id = '${ctx.account}' and status = 'PENDING'`);
  check(accepted === 3 && pending === '3', `20 simultaneous requests leave exactly 3 pending (accepted=${accepted}, pending=${pending})`);
  const refused = results.filter((r) => r.code !== 0).every((r) => /too many pending bank transfer requests/.test(r.err));
  check(refused, 'the others were refused with the cap message');
}

// ── 9. One request confirmed 100 times at once (100 different keys) credits the received amount once ──
{
  const ctx = await seedAccount('manual-confirm', 0);
  const id = await one(tx(`${asUser(ctx.user)} select public.ads_request_manual_deposit('${ctx.account}', 9000) ->> 'id';`));
  const results = await Promise.all(Array.from({ length: 100 }, (_, i) =>
    psql(tx(`select set_config('request.jwt.claim.sub', '${ctx.staff}', true); set local role authenticated;
      select public.ads_admin_confirm_manual_deposit('${id}', 'confirm-${String(i).padStart(4, '0')}-${id.slice(0, 8)}', 8500, 'EUR', 'Bank statement line');`))));
  check(results.every((r) => r.code === 0), 'every confirmation answered successfully (the others are replays)');
  const entries = await one(`select count(*) from public.ad_ledger_entries where idempotency_key = 'manual-deposit:${id}'`);
  const l = await ledger(ctx.account);
  check(entries === '1' && l.available === 8500, `credited the RECEIVED 8500 once (entries=${entries}, available=${l.available})`);
}

// ── 10. One bank claim cannot back two deposits, even confirmed at the same instant ─────────
{
  const ctx = await seedAccount('manual-claim', 0);
  const claim = randomUUID();
  const ids = [];
  for (let i = 0; i < 2; i += 1) ids.push(await one(tx(`${asUser(ctx.user)} select public.ads_request_manual_deposit('${ctx.account}', 150000) ->> 'id';`)));
  const results = await Promise.all(ids.flatMap((id, i) => Array.from({ length: 10 }, (_, j) =>
    psql(tx(`select set_config('request.jwt.claim.sub', '${ctx.staff}', true); set local role authenticated;
      select public.ads_admin_confirm_manual_deposit('${id}', 'claim-${i}-${j}-${id.slice(0, 8)}000', 150000, 'EUR', 'Large transfer', '${claim}');`)))));
  const confirmed = await one(`select count(*) from public.ad_manual_deposits where ad_account_id = '${ctx.account}' and status = 'CONFIRMED'`);
  const l = await ledger(ctx.account);
  check(confirmed === '1' && l.available === 150000, `the claim backed ONE deposit (confirmed=${confirmed}, available=${l.available})`);
  check(results.some((r) => r.code !== 0), 'the other deposit was refused');
}

// ── 11. A dispute hold requested 20 times at once suspends once and opens one case ──────────
{
  const ctx = await seedAccount('hold', 0);
  const payment = await one(tx(`${asUser(ctx.user)} select public.ads_begin_deposit('${ctx.account}', 4000) ->> 'payment_id';`));
  const results = await Promise.all(Array.from({ length: 20 }, () =>
    psql(tx(`${asService} select public.ads_hold_account('${payment}', 'dispute');`))));
  check(results.every((r) => r.code === 0), 'every hold answered successfully');
  const cases = await one(`select count(*) from public.ad_moderation_cases where ad_account_id = '${ctx.account}' and kind = 'BILLING_REVIEW'`);
  const level = await one(`select verification_level from public.ad_accounts where id = '${ctx.account}'`);
  const audits = await one(`select count(*) from public.ad_audit_logs where ad_account_id = '${ctx.account}' and action = 'payment.held'`);
  check(cases === '1' && level === 'SUSPENDED' && audits === '1', `one case, one audit row, suspended (cases=${cases}, audits=${audits}, level=${level})`);
}
await one("update public.ads_settings set value = 'false' where key = 'billing.manual_deposits_enabled'");

check(await reconciles(), 'all projections reconcile with the append-only ledger');

if (failures) {
  console.error(`\n${failures} concurrency check(s) failed.`);
  process.exit(1);
}
console.log('\nAll ledger concurrency checks passed.');
