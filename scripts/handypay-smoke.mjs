#!/usr/bin/env node
/**
 * HandyPay sandbox smoke (docs/runbooks/handypay.md, "Sandbox contract run"). It settles the
 * undocumented parts of the HandyPay contract with a TEST key, before and after the live go-live
 * steps, without touching the Worker or the database. It is not part of CI.
 *
 *   HANDYPAY_TEST_KEY=hp_test_... npx tsx scripts/handypay-smoke.mjs account
 *   HANDYPAY_TEST_KEY=hp_test_... npx tsx scripts/handypay-smoke.mjs contract [flags]
 *   node scripts/handypay-smoke.mjs --help
 *
 * `npx tsx` rather than `node`: the foundation (worker/billing/handypay/) is TypeScript with
 * extension-less imports, which Node's own type stripping cannot load. --help needs neither.
 *
 * What it will not do:
 *   - It reads the key from HANDYPAY_TEST_KEY (never an argument: shell history keeps those in plain
 *     text) and REFUSES any key that does not start with hp_test_. The check runs before anything
 *     else, so a live key can never reach a request, whatever flag came with it.
 *   - It never prints the key, a response body, an e-mail, a bank field or a URL. What it prints is
 *     a SHAPE REPORT: key paths with value types, hostnames, id prefixes with their lengths and
 *     character classes, and the values seen for status-like fields (a closed list of keys, each
 *     value checked against a plain pattern). The report is what gets committed.
 *   - It sends at most 60 requests per run. The counter sits in front of every request.
 *
 * The one exception is --show-values: the sandbox ids, pay URLs and test-endpoint secret the engineer
 * needs to carry on (pay a session, poll it, start the capture server). They are printed under a
 * banner that says they are not for the report, and only ever for an hp_test_ key.
 */
import { realpathSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createHandyPayApi, describeFailure, httpsUrl, loadCoreFoundation, plainHttpsUrl, requestWebhookEndpoint, requiredEventsOf } from './handypay-register-endpoint.mjs';

export const MAX_REQUESTS = 60;
export const TEST_KEY_PREFIX = 'hp_test_';
export const KEY_VARIABLE = 'HANDYPAY_TEST_KEY';
export const WEBHOOK_SECRET_VARIABLE = 'HANDYPAY_TEST_WEBHOOK_SECRET';
/** Probe P3: how long a hosted session stays payable. Polled every 30 minutes for 25 hours (51 reads, inside the 60). */
export const LIFETIME_POLL_MS = 30 * 60 * 1000;
export const LIFETIME_TOTAL_MS = 25 * 60 * 60 * 1000;

const PROBE_AMOUNT_CENTS = 100;
const PROBE_CURRENCY = 'usd';
const RETURN_URL = 'https://immitrip.com/credits';
const MAX_PATHS = 300;
const MAX_DEPTH = 8;
const MAX_KEY_LENGTH = 40;

// ---------------------------------------------------------------------------------------------
// The key: only a sandbox key goes anywhere
// ---------------------------------------------------------------------------------------------

/**
 * `{ key }` for a sandbox key, `{ error }` otherwise. The error never repeats what was found: a
 * live key pasted by mistake must not be echoed to a terminal log.
 */
export function readTestKey(env) {
  const value = env[KEY_VARIABLE];
  if (typeof value !== 'string' || value.trim() === '') return { error: `${KEY_VARIABLE} is not set.` };
  const key = value.trim();
  if (!key.startsWith(TEST_KEY_PREFIX)) return { error: `Refused: ${KEY_VARIABLE} must be a sandbox key starting with ${TEST_KEY_PREFIX}. This script never uses another kind of key.` };
  return { key };
}

// ---------------------------------------------------------------------------------------------
// The shape report: types, hostnames, prefixes, lengths and enumerations, never a value
// ---------------------------------------------------------------------------------------------

/** Fields whose value is a short vocabulary word. Matched on the snake_case spelling of the last key. */
const ENUM_KEYS = new Set(['status', 'payment_status', 'interval', 'currency', 'mode', 'type', 'object', 'reason', 'billing_reason', 'country']);
const ENUM_VALUE = /^[a-z0-9_.]{1,40}$/;
const COUNTRY_VALUE = /^[A-Z]{2}$/;
/** A prefixed id: a short lower-case prefix, then a long tail that carries a digit. A plain word with an underscore is not one, so its first word never reaches a report. */
const ID_VALUE = /^([a-z]{1,8}_)(?=[A-Za-z0-9_-]*[0-9])[A-Za-z0-9_-]{8,200}$/;
const HOSTNAME = /^[a-z0-9.-]{1,253}$/;

function snake(key) {
  return key.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
}

/** A key as it may appear in a report: plain characters only, bounded (a response could carry any key). */
function safeKey(key) {
  return key.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, MAX_KEY_LENGTH);
}

function characterClasses(text) {
  const classes = [];
  if (/[a-z]/.test(text)) classes.push('lower');
  if (/[A-Z]/.test(text)) classes.push('upper');
  if (/[0-9]/.test(text)) classes.push('digit');
  if (text.includes('-')) classes.push('dash');
  if (text.includes('_')) classes.push('underscore');
  return classes.join('+');
}

/** What one string says about itself, depending on the field it sits in. `seen` collects the vocabulary values. */
function describeString(value, leaf, seen) {
  if (ENUM_KEYS.has(leaf)) {
    const allowed = leaf === 'country' ? COUNTRY_VALUE : ENUM_VALUE;
    if (!allowed.test(value)) return 'string enum=?';
    seen.add(`${leaf}=${value}`);
    return `string enum=${value}`;
  }
  if (leaf === 'url' || leaf.endsWith('_url')) {
    const parsed = httpsUrl(value);
    return parsed !== null && HOSTNAME.test(parsed.hostname) ? `string host=${parsed.hostname}` : 'string url=unreadable';
  }
  const id = ID_VALUE.exec(value);
  if (id !== null) return `string id prefix=${id[1]} length=${value.length} classes=${characterClasses(value.slice(id[1].length))}`;
  return 'string';
}

function describeLeaf(value, leaf, seen) {
  if (value === null) return 'null';
  if (typeof value === 'boolean') return 'boolean';
  if (typeof value === 'number') return Number.isInteger(value) ? `integer digits=${String(Math.abs(value)).length}` : 'number';
  if (typeof value === 'string') return describeString(value, leaf, seen);
  return 'unknown';
}

function walk(value, path, leaf, depth, lines, seen) {
  if (lines.size >= MAX_PATHS) return;
  if (Array.isArray(value)) {
    lines.add(`${path}: array`);
    if (depth < MAX_DEPTH) for (const item of value.slice(0, 20)) walk(item, `${path}[]`, leaf, depth + 1, lines, seen);
    return;
  }
  if (typeof value === 'object' && value !== null) {
    lines.add(`${path}: object`);
    if (depth >= MAX_DEPTH) return;
    for (const key of Object.keys(value).slice(0, MAX_PATHS)) walk(value[key], `${path}.${safeKey(key)}`, snake(safeKey(key)), depth + 1, lines, seen);
    return;
  }
  lines.add(`${path}: ${describeLeaf(value, leaf, seen)}`);
}

/**
 * The shape report of one parsed response: sorted `path: description` lines. `seen` is a Set the
 * caller keeps for the whole run: the `field=value` pairs of the vocabulary fields.
 */
export function describeShape(value, seen = new Set()) {
  const lines = new Set();
  walk(value, '$', '', 0, lines, seen);
  const sorted = [...lines].sort();
  if (lines.size >= MAX_PATHS) sorted.push(`(stopped at ${MAX_PATHS} paths)`);
  return sorted;
}

// ---------------------------------------------------------------------------------------------
// The command line
// ---------------------------------------------------------------------------------------------

const USAGE = [
  'Usage (the sandbox key is read from the environment variable ' + KEY_VARIABLE + ', never from an argument):',
  '  npx tsx scripts/handypay-smoke.mjs account',
  '  npx tsx scripts/handypay-smoke.mjs contract [flags]',
  '  node scripts/handypay-smoke.mjs --help',
  '',
  'account    GET /account and print mode, country, chargesEnabled, payoutsEnabled, detailsSubmitted. Nothing else.',
  'contract   with no flag: create a one-time session (US$1.00) and read it back, create a daily subscription',
  '           session, list the webhook endpoints, and print a shape report of each answer.',
  '',
  'Flags of contract (each follow-up flag replaces the default probes; the others run in this order):',
  '  --register-endpoint <https url>  create a TEST webhook endpoint at a tunnel URL (needs --show-values: the secret is shown once)',
  '  --renewal                        create a daily subscription session to be paid with the renewal-decline card (probes P5 to P7)',
  '  --disputes                       create a one-time session to be paid with the dispute card, then refunded (probes P8 and P9)',
  '  --poll <cs_id>                   read the session again (and its subscription once there is one) and print the same report',
  '  --lifetime                       with --poll: read it every 30 minutes for 25 hours (probe P3); stops when it leaves "open"',
  '  --cancel <sub_id>                POST /subscriptions/{id}/cancel with at_period_end true, then false, and report the codes',
  '  --refund <cs_id>                 POST /refunds by session twice (the second shows the already-refunded answer)',
  '  --show-values                    also print the sandbox ids, pay URLs and test-endpoint secret under a banner:',
  '                                   they are what you need to continue, and they never belong in the committed report',
  '',
  'At most ' + MAX_REQUESTS + ' requests per run. A key that does not start with ' + TEST_KEY_PREFIX + ' is refused.',
].join('\n');

const FLAGS_WITH_VALUE = { '--poll': 'poll', '--cancel': 'cancel', '--refund': 'refund', '--register-endpoint': 'registerEndpoint' };
const SWITCHES = { '--lifetime': 'lifetime', '--renewal': 'renewal', '--disputes': 'disputes', '--show-values': 'showValues' };

export function parseArgs(argv) {
  const options = { help: false, mode: null, poll: null, lifetime: false, cancel: null, refund: null, renewal: false, disputes: false, registerEndpoint: null, showValues: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--help' || arg === '-h') options.help = true;
    else if ((arg === 'account' || arg === 'contract') && options.mode === null) options.mode = arg;
    else if (Object.hasOwn(SWITCHES, arg)) options[SWITCHES[arg]] = true;
    else if (Object.hasOwn(FLAGS_WITH_VALUE, arg)) {
      index += 1;
      if (argv[index] === undefined) return { error: `${arg} needs a value.` };
      options[FLAGS_WITH_VALUE[arg]] = argv[index];
    } else {
      // Not echoed: a key pasted as an argument must not be repeated back.
      return { error: `Unknown argument at position ${index + 1}.` };
    }
  }
  if (options.help) return options;
  if (options.mode === null) return { error: 'Give a mode: account or contract.' };
  const contractOnly = options.poll !== null || options.lifetime || options.cancel !== null || options.refund !== null || options.renewal || options.disputes || options.registerEndpoint !== null;
  if (options.mode === 'account' && (contractOnly || options.showValues)) return { error: 'account takes no flag.' };
  if (options.lifetime && options.poll === null) return { error: '--lifetime needs --poll <cs_id>.' };
  if (options.registerEndpoint !== null && !options.showValues) return { error: '--register-endpoint needs --show-values: the signing secret is shown once and is the only way to start the capture server.' };
  return options;
}

// ---------------------------------------------------------------------------------------------
// The probes
// ---------------------------------------------------------------------------------------------

class RequestLimitError extends Error {}

function requestCounter(max) {
  let used = 0;
  return {
    before() {
      if (used >= max) throw new RequestLimitError(`more than ${max} requests`);
      used += 1;
    },
    get used() {
      return used;
    },
  };
}

function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The vocabulary word of a field (status, payment_status ...), or '?' when it is missing or not a plain word. */
function vocabulary(data, ...names) {
  if (!isRecord(data)) return '?';
  for (const name of names) {
    const value = data[name];
    if (typeof value === 'string' && ENUM_VALUE.test(value)) return value;
  }
  return '?';
}

/** The first of `names` that holds an id accepted by `isId`, else null. */
function findId(data, names, isId) {
  if (!isRecord(data)) return null;
  for (const name of names) if (isId(data[name])) return data[name];
  return null;
}

/** One request with its report: the title (placeholders, never the real id), the status or the failure, the shape lines. */
async function probe(context, title, method, path, body) {
  const result = await context.api(method, path, body);
  context.io.out(`== ${title} ==`);
  if (!result.ok) {
    context.failures += 1;
    context.io.out(`failed: ${describeFailure(result)}`);
    return result;
  }
  context.io.out(`HTTP ${result.status}`);
  for (const line of describeShape(result.data, context.seen)) context.io.out(`  ${line}`);
  return result;
}

function probeSession(name, successMarker) {
  return {
    lineItems: [{ name, amount: PROBE_AMOUNT_CENTS, currency: PROBE_CURRENCY, quantity: 1 }],
    successUrl: `${RETURN_URL}?probe=${successMarker}&session_id={CHECKOUT_SESSION_ID}`,
    cancelUrl: `${RETURN_URL}?probe=cancel`,
    metadata: { order_id: `smoke-${randomUUID()}` },
  };
}

/** A sandbox value for the --show-values block; without that flag it is dropped on the spot, so nothing can print it by mistake. */
function rememberValue(context, line) {
  if (context.options.showValues) context.values.push(line);
}

function rememberSession(context, label, result) {
  if (!result.ok || !isRecord(result.data)) return;
  const id = findId(result.data, ['id'], context.foundation.isCheckoutSessionId);
  if (id !== null) rememberValue(context, `${label} session id: ${id}`);
  if (typeof result.data.url === 'string') rememberValue(context, `${label} pay URL: ${result.data.url}`);
}

const CHECK_ADDRESS_BAR = 'After paying, read the address bar of the page you land on: does session_id= hold a cs_ id, or the literal {CHECKOUT_SESSION_ID}? Write down which.';

async function createOneTime(context, label, { readBack }) {
  const created = await probe(context, 'POST /payment-sessions', 'POST', '/payment-sessions', context.foundation.bodies.paymentSession(probeSession('HIMMIH sandbox probe', 'return')));
  rememberSession(context, label, created);
  const id = created.ok ? findId(created.data, ['id'], context.foundation.isCheckoutSessionId) : null;
  if (readBack && id !== null) await probe(context, 'GET /payment-sessions/{id}', 'GET', `/payment-sessions/${id}`);
  return created;
}

async function createDaily(context, label) {
  const created = await probe(context, 'POST /subscription-sessions', 'POST', '/subscription-sessions', context.foundation.bodies.subscriptionSession({
    name: 'HIMMIH sandbox daily probe',
    amount: PROBE_AMOUNT_CENTS,
    currency: PROBE_CURRENCY,
    interval: 'day',
    successUrl: `${RETURN_URL}?probe=return&session_id={CHECKOUT_SESSION_ID}`,
    cancelUrl: `${RETURN_URL}?probe=cancel`,
    metadata: { order_id: `smoke-${randomUUID()}` },
  }));
  rememberSession(context, label, created);
  return created;
}

async function listEndpoints(context) {
  return probe(context, 'GET /webhook-endpoints', 'GET', '/webhook-endpoints');
}

async function defaultProbes(context) {
  await createOneTime(context, 'one-time', { readBack: true });
  await createDaily(context, 'subscription');
  await listEndpoints(context);
  context.io.out('');
  context.io.out('Next: open each pay URL (run again with --show-values to see them) in a browser and pay with 4242 4242 4242 4242, any future expiry, any CVC.');
  context.io.out(CHECK_ADDRESS_BAR);
  context.io.out('Then: contract --poll <cs_id> reads the sessions again; --lifetime watches how long an unpaid one stays payable.');
}

async function renewalProbe(context) {
  await createDaily(context, 'renewal');
  context.io.out('');
  context.io.out('Pay it with 4000 0000 0000 0341 (the card that is accepted now and declined on the next charge) while scripts/handypay-capture.mjs is receiving.');
  context.io.out('Write down, from the capture output, when each event arrives (invoice.paid, invoice.payment_failed, customer.subscription.updated) and the status words in between (probes P5 to P7).');
}

async function disputesProbe(context) {
  await createOneTime(context, 'dispute', { readBack: true });
  context.io.out('');
  context.io.out('Pay it with 4000 0000 0000 0259 (opens a dispute), and with a second session pay with 4242 4242 4242 4242 and refund it with --refund.');
  context.io.out('In the capture output look for the path that links charge.refunded and charge.dispute.created back to the session: metadata.order_id, a pi_ id, or neither (probes P8 and P9).');
}

async function registerProbe(context, url) {
  const events = requiredEventsOf(context.foundation);
  const created = await requestWebhookEndpoint(context.api, url, events);
  context.io.out('== POST /webhook-endpoints ==');
  if (created.failure !== null) {
    context.failures += 1;
    context.io.out(created.failure);
    return;
  }
  for (const line of describeShape({ id: created.id })) context.io.out(`  ${line}`);
  context.io.out(`  secret length: ${created.secret === null ? '(unusable)' : created.secret.length}`);
  if (created.id !== null) rememberValue(context, `test endpoint id: ${created.id}`);
  if (created.secret !== null) rememberValue(context, `test endpoint signing secret (set it as ${WEBHOOK_SECRET_VARIABLE} for the capture server): ${created.secret}`);
}

function elapsedLabel(milliseconds) {
  const minutes = Math.round(milliseconds / 60000);
  return `t+${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

/** Probe P3: how long an unpaid hosted session stays payable. One read per poll; stops when it leaves "open" or the read fails. */
async function watchLifetime(context, id, sleep) {
  context.io.out('== GET /payment-sessions/{id} every 30 minutes, for up to 25 hours ==');
  for (let elapsed = 0; elapsed <= LIFETIME_TOTAL_MS; elapsed += LIFETIME_POLL_MS) {
    if (elapsed > 0) await sleep(LIFETIME_POLL_MS);
    const result = await context.api('GET', `/payment-sessions/${id}`);
    if (!result.ok) {
      context.failures += 1;
      context.io.out(`${elapsedLabel(elapsed)}  failed: ${describeFailure(result)}`);
      return;
    }
    const status = vocabulary(result.data, 'status');
    const paymentStatus = vocabulary(result.data, 'payment_status', 'paymentStatus');
    context.seen.add(`status=${status}`);
    context.seen.add(`payment_status=${paymentStatus}`);
    context.io.out(`${elapsedLabel(elapsed)}  status=${status} payment_status=${paymentStatus}`);
    if (status !== 'open') {
      context.io.out(`The session left "open" at ${elapsedLabel(elapsed)} (it was still open at the read before).`);
      return;
    }
  }
  context.io.out('Still open after 25 hours.');
}

async function pollProbe(context, id, sleep) {
  if (context.options.lifetime) return watchLifetime(context, id, sleep);
  const session = await probe(context, 'GET /payment-sessions/{id}', 'GET', `/payment-sessions/${id}`);
  const subscriptionId = session.ok ? findId(session.data, ['subscription_id', 'subscriptionId', 'subscription'], context.foundation.isSubscriptionId) : null;
  if (subscriptionId !== null) {
    await probe(context, 'GET /subscriptions/{id}', 'GET', `/subscriptions/${subscriptionId}`);
    rememberValue(context, `subscription id: ${subscriptionId}`);
  }
  return session;
}

async function cancelProbe(context, id) {
  for (const atPeriodEnd of [true, false]) {
    await probe(context, `POST /subscriptions/{id}/cancel (at_period_end=${atPeriodEnd})`, 'POST', `/subscriptions/${id}/cancel`, context.foundation.bodies.cancel({ atPeriodEnd }));
    await probe(context, 'GET /subscriptions/{id}', 'GET', `/subscriptions/${id}`);
  }
}

async function refundProbe(context, id) {
  for (const attempt of ['first', 'second (the already-refunded answer)']) {
    await probe(context, `POST /refunds by session, ${attempt}`, 'POST', '/refunds', context.foundation.bodies.refund({ sessionId: id }));
  }
}

async function accountProbe(context) {
  const result = await context.api('GET', '/account');
  if (!result.ok) {
    context.failures += 1;
    context.io.err(`Reading the account failed: ${describeFailure(result)}.`);
    return 1;
  }
  const data = isRecord(result.data) ? result.data : {};
  const flag = (camel, snakeCase) => {
    const value = data[camel] ?? data[snakeCase];
    return typeof value === 'boolean' ? String(value) : '?';
  };
  let mode = vocabulary(data, 'mode');
  if (mode === '?' && typeof data.livemode === 'boolean') mode = data.livemode ? 'live' : 'test';
  const country = typeof data.country === 'string' && COUNTRY_VALUE.test(data.country) ? data.country : '?';
  context.io.out(`mode=${mode} country=${country} chargesEnabled=${flag('chargesEnabled', 'charges_enabled')} payoutsEnabled=${flag('payoutsEnabled', 'payouts_enabled')} detailsSubmitted=${flag('detailsSubmitted', 'details_submitted')}`);
  if (mode === 'live') {
    context.io.err('This account reports LIVE mode although the key is a sandbox key. Stop and tell the owner.');
    return 1;
  }
  return 0;
}

// ---------------------------------------------------------------------------------------------
// The command
// ---------------------------------------------------------------------------------------------

/** The foundation pieces the smoke needs: the register script's core, the request-body builders (they validate before anything is sent) and the id predicates. */
export async function loadSmokeFoundation() {
  const [core, requests, ids] = await Promise.all([
    loadCoreFoundation(),
    import('../worker/billing/handypay/requests.ts'),
    import('../worker/billing/handypay/ids.ts'),
  ]);
  return {
    ...core,
    bodies: { paymentSession: requests.paymentSessionBody, subscriptionSession: requests.subscriptionSessionBody, refund: requests.refundBody, cancel: requests.cancelBody },
    isCheckoutSessionId: ids.isCheckoutSessionId,
    isSubscriptionId: ids.isSubscriptionId,
  };
}

/** What the arguments name must be what it says, before the first request: an id of the wrong kind never becomes a path. */
function invalidArgument(options, foundation) {
  if (options.poll !== null && !foundation.isCheckoutSessionId(options.poll)) return '--poll needs a checkout session id (cs_...).';
  if (options.refund !== null && !foundation.isCheckoutSessionId(options.refund)) return '--refund needs a checkout session id (cs_...).';
  if (options.cancel !== null && !foundation.isSubscriptionId(options.cancel)) return '--cancel needs a subscription id (sub_...).';
  if (options.registerEndpoint !== null) {
    const parsed = httpsUrl(options.registerEndpoint);
    if (parsed === null || parsed.search !== '' || parsed.hash !== '') return '--register-endpoint needs an https URL without credentials, query or fragment.';
    try {
      requiredEventsOf(foundation);
    } catch (error) {
      return error.message;
    }
  }
  return null;
}

async function contractProbes(context, sleep) {
  const { options } = context;
  const followUp = options.poll !== null || options.cancel !== null || options.refund !== null;
  const chosen = followUp || options.renewal || options.disputes || options.registerEndpoint !== null;
  if (options.registerEndpoint !== null) await registerProbe(context, plainHttpsUrl(options.registerEndpoint));
  if (options.renewal) await renewalProbe(context);
  if (options.disputes) await disputesProbe(context);
  if (options.poll !== null) await pollProbe(context, options.poll, sleep);
  if (options.cancel !== null) await cancelProbe(context, options.cancel);
  if (options.refund !== null) await refundProbe(context, options.refund);
  if (!chosen) await defaultProbes(context);
}

function printSummary(context, counter) {
  const grouped = new Map();
  for (const pair of [...context.seen].sort()) {
    const [field, value] = pair.split('=');
    grouped.set(field, [...(grouped.get(field) ?? []), value]);
  }
  context.io.out('');
  if (grouped.size > 0) context.io.out(`Vocabulary seen: ${[...grouped].map(([field, values]) => `${field}=[${values.join(',')}]`).join(' ')}`);
  context.io.out(`Requests used: ${counter.used} of ${MAX_REQUESTS}. Calls that failed: ${context.failures}.`);
  if (context.values.length > 0) {
    context.io.out('');
    context.io.out('=== SANDBOX VALUES: for your next command, NEVER for the committed report ===');
    for (const line of context.values) context.io.out(line);
  }
}

/**
 * The whole command with every side effect injected (environment, output, foundation, fetch, sleep),
 * so a test can run it against a fake HandyPay (`maxRequests` is the 60 of the contract; a test lowers it). Returns the exit code: 2 for a refused start, 1 when
 * a call failed or the run was stopped, 0 otherwise. A failed call is also a finding: it is reported.
 */
export async function run({ argv, env, io, loadFoundation, fetchImpl = fetch, sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)), maxRequests = MAX_REQUESTS }) {
  const options = parseArgs(argv);
  if (options.error) {
    io.err(options.error);
    io.err(USAGE);
    return 2;
  }
  if (options.help) {
    io.out(USAGE);
    return 0;
  }
  // First of all, before the foundation is even loaded: a key that is not a sandbox key goes nowhere.
  const keyed = readTestKey(env);
  if (keyed.error) {
    io.err(keyed.error);
    return 2;
  }
  let foundation;
  try {
    foundation = await loadFoundation();
  } catch (error) {
    io.err(`Could not load the HandyPay foundation (${error instanceof Error ? error.message : 'unknown error'}). Run this script with "npx tsx".`);
    return 1;
  }
  if (!foundation.isHandyPayApiKey(keyed.key)) {
    io.err(`${KEY_VARIABLE} is not a HandyPay key.`);
    return 2;
  }
  const problem = invalidArgument(options, foundation);
  if (problem !== null) {
    io.err(problem);
    return 2;
  }

  const counter = requestCounter(maxRequests);
  const api = createHandyPayApi({ apiKey: keyed.key, baseUrl: foundation.baseUrl, maxBytes: foundation.maxBytes, parseEnvelope: foundation.parseEnvelope, fetchImpl, beforeRequest: counter.before });
  const context = { api, io, foundation, options, seen: new Set(), values: [], failures: 0 };
  try {
    if (options.mode === 'account') return await accountProbe(context);
    await contractProbes(context, sleep);
  } catch (error) {
    // Nothing the failure carries is printed: an error object may hold a request with the key in it.
    io.err(error instanceof RequestLimitError ? `Stopped: the run reached ${maxRequests} requests.` : 'The smoke failed unexpectedly; nothing more is known.');
    printSummary(context, counter);
    return 1;
  }
  printSummary(context, counter);
  return context.failures > 0 ? 1 : 0;
}

const isEntryPoint = Boolean(process.argv[1]) && (() => {
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
})();

if (isEntryPoint) {
  const io = { out: (line) => process.stdout.write(`${line}\n`), err: (line) => process.stderr.write(`${line}\n`) };
  run({ argv: process.argv.slice(2), env: process.env, io, loadFoundation: loadSmokeFoundation }).then((code) => {
    process.exitCode = code;
  });
}
