#!/usr/bin/env node
/**
 * The load generator: ramps simulated users against the Worker and counts what the database saw.
 *
 *   node scripts/load/gen.mjs --scenario feed-browse --base http://127.0.0.1:8787 \
 *     --fake http://127.0.0.1:54321 --users 5000000 --concurrency 1,2,4,8,16,32,64 --step-seconds 15
 *
 * HOW IT WORKS
 *   - One worker thread per CPU minus one; each runs its share of the concurrency as independent
 *     async loops ("virtual users"). A loop picks a user id uniformly in [0, users), mints that
 *     user's ES256 token (cached in a 50 000-entry LRU per thread, so five million users really are
 *     five million distinct tokens) and performs the scenario's action with it.
 *   - Every request records status and latency. Per step the main thread aggregates p50/p95/p99,
 *     req/s and the error rate, and reads the fake Supabase's /__stats before and after, so the
 *     report says how many PostgREST calls and Auth confirmations ONE user action caused — the
 *     number the capacity model (model.mjs) consumes.
 *   - SLO abort: a step whose error rate or p95 breaks the thresholds ends the ramp. The report is
 *     written regardless (exit code 3 when aborted).
 *   - Scenarios live in scripts/load/scenarios/; `--scenario anything-unknown` lists them.
 *
 * Plain Node ≥ 22, no dependencies. Talks only to the two local servers given on the command line.
 */
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';
import { randomUUID } from 'node:crypto';
import { parseArgs, usage } from './cli.mjs';
import { assertSafeTarget } from './safeTarget.mjs';
import { LruCache } from './lru.mjs';
import { hash32 } from './ids.mjs';
import { LOAD_KID, mintToken, privateKeyFromJwk, userSub } from './jwt.mjs';
import { listScenarios, loadScenario } from './scenarios/index.mjs';
import { mergeInjection, resolveNetworkProfile } from './networkProfiles.mjs';
import { ERROR_OUTCOMES, buildStep, buildSummary, defaultOutcome, diffCounters, formatMs, formatNumber, formatPercent, formatRatio, parseConcurrency, renderReport, splitEvenly } from './stats.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_KEY_FILE = path.join(HERE, '.fake-supabase-key.json');
const USER_AGENT = 'himmih-load/1.0 (local load generator; scripts/load/gen.mjs)';
const NETWORK_ERROR_BACKOFF_MS = 50;

/**
 * @typedef {object} RequestInitLite
 * @property {string} [method]
 * @property {Record<string, string>} [headers]
 * @property {string} [body]
 * @property {unknown} [json]    serialised as the body with Content-Type: application/json
 */

/**
 * @typedef {object} FetchOptions
 * @property {string} [token]        bearer to use instead of the context's user token
 * @property {boolean} [anonymous]   send no Authorization header
 * @property {(status: number, body: string) => string | null} [classify]  override the outcome ('ok', or any label; null = default rules)
 */

/**
 * @typedef {object} LoadResponse
 * @property {number} status    0 when no response arrived
 * @property {string} text
 * @property {number} ms
 * @property {string} outcome
 * @property {() => unknown} json
 */

/**
 * What a scenario's action receives.
 * @typedef {object} ScenarioContext
 * @property {(path: string, init?: RequestInitLite, opts?: FetchOptions) => Promise<LoadResponse>} fetch  measured, recorded request against the Worker
 * @property {string} base
 * @property {string} token        this user's access token
 * @property {number} userId       0 ≤ userId < users
 * @property {string} sub          the token's account id
 * @property {() => number} random seeded PRNG in [0, 1)
 * @property {() => string} uuid
 * @property {() => string} mintFreshToken   a token the Worker has never seen (random user, unique jti)
 */

const SPEC = {
  scenario: { type: 'string', description: 'scenario name (see list below)', required: true },
  base: { type: 'string', default: 'http://127.0.0.1:8787', description: 'the Worker under test (wrangler dev)' },
  fake: { type: 'string', default: 'http://127.0.0.1:54321', description: 'the fake Supabase (fake-supabase.mjs), read for /__stats' },
  users: { type: 'number', default: 5_000_000, description: 'size of the identity space; user ids are drawn uniformly from it' },
  concurrency: { type: 'string', default: '1,2,4,8,16,32,64', description: 'ramp steps: simulated users in flight, comma-separated' },
  'step-seconds': { type: 'number', default: 15, description: 'duration of each step (ignored by burst scenarios)' },
  'settle-seconds': { type: 'number', default: null, description: 'wait after a step before reading the fake (default: the scenario\'s, e.g. 6.5 s for the queue)' },
  threads: { type: 'number', default: null, description: 'worker threads (default: CPUs − 1)' },
  lru: { type: 'number', default: 50_000, description: 'tokens cached per thread' },
  seed: { type: 'number', default: 1, description: 'PRNG seed for user selection' },
  'max-error-rate': { type: 'number', default: 0.02, description: 'SLO: abort when a step\'s error rate exceeds this fraction' },
  'max-p95-ms': { type: 'number', default: 3000, description: 'SLO: abort when a step\'s p95 latency exceeds this' },
  'request-timeout-ms': { type: 'number', default: 30_000, description: 'per-request timeout (counts as an error)' },
  inject: { type: 'string', default: null, description: 'JSON for POST /__inject applied for the whole run, e.g. {"latencyMs":200,"errorRate":0.05}' },
  network: { type: 'string', default: null, description: 'slow-path profile: 3g | 4g | unmetered (merges into /__inject; explicit --inject keys win)' },
  key: { type: 'string', default: DEFAULT_KEY_FILE, description: 'private JWK written by fake-supabase.mjs' },
  out: { type: 'string', default: null, description: 'report path (default scripts/load/out/<scenario>-<timestamp>.json)' },
  quiet: { type: 'boolean', default: false, description: 'no per-step progress lines' },
  help: { type: 'boolean', default: false, description: 'show this help' },
};

/** @param {number} ms */
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** @param {number} seed */
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** @param {unknown} error */
function describeError(error) {
  const e = /** @type {any} */ (error);
  return String(e?.cause?.code ?? e?.code ?? e?.name ?? e?.message ?? e);
}

// ═══════════════════════════════════════════════════════════════════════════════════════════════
// Worker thread: runs the virtual users
// ═══════════════════════════════════════════════════════════════════════════════════════════════

/** Keep-alive fetch: the repo's undici when resolvable, otherwise Node's global fetch. */
async function pickFetch() {
  try {
    const undici = await import('undici');
    const dispatcher = new undici.Agent({ keepAliveTimeout: 30_000, keepAliveMaxTimeout: 60_000, pipelining: 1 });
    return {
      fetch: (url, init) => undici.fetch(url, { ...init, dispatcher }),
      close: () => dispatcher.close(),
      transport: `undici ${undici.Agent.name ? 'Agent' : ''} (node_modules)`.trim(),
    };
  } catch {
    return { fetch: (url, init) => fetch(url, init), close: async () => undefined, transport: 'global fetch' };
  }
}

class StepState {
  /** @param {number} step */
  constructor(step) {
    this.step = step;
    this.stopped = false;
    /** @type {number[]} */ this.latencies = [];
    /** @type {number[]} */ this.actionLatencies = [];
    /** @type {Record<string, number>} */ this.byStatus = {};
    /** @type {Record<string, number>} */ this.byOutcome = {};
    /** @type {Array<{ status: number, body: string }>} */ this.errorSamples = [];
    /** @type {Set<number>} */ this.users = new Set();
    this.requests = 0;
    this.actions = 0;
    this.tokensMinted = 0;
    this.firstRequestAt = 0;
    this.lastResponseAt = 0;
    /** @type {Promise<unknown> | null} */ this.running = null;
  }

  /**
   * @param {number} status
   * @param {number} ms
   * @param {string} outcome
   * @param {string} text
   */
  record(status, ms, outcome, text) {
    this.requests += 1;
    this.latencies.push(ms);
    this.byStatus[status] = (this.byStatus[status] ?? 0) + 1;
    this.byOutcome[outcome] = (this.byOutcome[outcome] ?? 0) + 1;
    if (ERROR_OUTCOMES.has(outcome) && this.errorSamples.length < 5) this.errorSamples.push({ status, body: text.slice(0, 200) });
  }

  /** @returns {{ result: import('./stats.mjs').ThreadStepResult, transfer: ArrayBuffer[] }} */
  toMessage() {
    const latencies = Float64Array.from(this.latencies);
    const actionLatencies = Float64Array.from(this.actionLatencies);
    const users = Uint32Array.from(this.users);
    return {
      result: {
        requests: this.requests,
        actions: this.actions,
        units: 0, // filled in by buildStep from the scenario's unit
        latencies,
        actionLatencies,
        byStatus: this.byStatus,
        byOutcome: this.byOutcome,
        errorSamples: this.errorSamples,
        users,
        tokensMinted: this.tokensMinted,
        firstRequestAt: this.firstRequestAt,
        lastResponseAt: this.lastResponseAt,
      },
      transfer: [latencies.buffer, actionLatencies.buffer, users.buffer],
    };
  }
}

async function workerMain() {
  const cfg = /** @type {{ threadIndex: number, base: string, users: number, scenario: string, privateJwk: import('./jwt.mjs').EcJwk, kid: string, lruSize: number, seed: number, requestTimeoutMs: number }} */ (workerData);
  const port = /** @type {import('node:worker_threads').MessagePort} */ (parentPort);
  const scenario = loadScenario(cfg.scenario);
  const privateKey = privateKeyFromJwk(cfg.privateJwk);
  /** @type {LruCache<number, string>} */
  const tokens = new LruCache(cfg.lruSize);
  const transport = await pickFetch();
  /** @type {StepState | null} */
  let active = null;

  /**
   * @param {StepState} state
   * @param {number} userId
   */
  function tokenFor(state, userId) {
    let token = tokens.get(userId);
    if (token === undefined) {
      token = mintToken({ sub: userSub(userId), privateKey, kid: cfg.kid });
      tokens.set(userId, token);
      state.tokensMinted += 1;
    }
    return token;
  }

  /**
   * @param {StepState} state
   * @param {string} token
   * @param {string} requestPath
   * @param {RequestInitLite} init
   * @param {FetchOptions} opts
   * @returns {Promise<LoadResponse>}
   */
  async function request(state, token, requestPath, init, opts) {
    /** @type {Record<string, string>} */
    const headers = { 'user-agent': USER_AGENT, accept: 'application/json', ...(init.headers ?? {}) };
    const bearer = opts.token ?? token;
    if (!opts.anonymous && bearer) headers.authorization = `Bearer ${bearer}`;
    let body = init.body;
    if (init.json !== undefined) {
      body = JSON.stringify(init.json);
      headers['content-type'] = 'application/json';
    }
    const startedAt = Date.now();
    if (state.firstRequestAt === 0) state.firstRequestAt = startedAt;
    const t0 = performance.now();
    let status = 0;
    let text = '';
    try {
      const response = await transport.fetch(cfg.base + requestPath, {
        method: init.method ?? 'GET',
        headers,
        body,
        signal: AbortSignal.timeout(cfg.requestTimeoutMs),
      });
      status = response.status;
      text = await response.text();
    } catch (error) {
      text = describeError(error);
    }
    const ms = performance.now() - t0;
    state.lastResponseAt = Date.now();
    const outcome = (status !== 0 && opts.classify ? opts.classify(status, text) : null) ?? defaultOutcome(status);
    state.record(status, ms, outcome, text);
    if (status === 0) await sleep(NETWORK_ERROR_BACKOFF_MS); // a dead Worker must not become a tight loop of failures
    return {
      status,
      text,
      ms,
      outcome,
      json() {
        try {
          return JSON.parse(text);
        } catch {
          return null;
        }
      },
    };
  }

  /**
   * @param {StepState} state
   * @param {number} userId
   * @param {() => number} random
   * @returns {ScenarioContext}
   */
  function makeContext(state, userId, random) {
    const token = tokenFor(state, userId);
    return {
      base: cfg.base,
      token,
      userId,
      sub: userSub(userId),
      random,
      uuid: () => randomUUID(),
      mintFreshToken: () => {
        state.tokensMinted += 1;
        return mintToken({ sub: userSub(Math.floor(random() * cfg.users)), privateKey, kid: cfg.kid, claims: { jti: randomUUID() } });
      },
      fetch: (requestPath, init = {}, opts = {}) => request(state, token, requestPath, init, opts),
    };
  }

  /**
   * @param {StepState} state
   * @param {ScenarioContext} ctx
   */
  async function runAction(state, ctx) {
    const t0 = performance.now();
    try {
      await scenario.action(ctx);
    } catch (error) {
      state.record(0, performance.now() - t0, 'action_error', describeError(error));
    }
    state.actionLatencies.push(performance.now() - t0);
    state.actions += 1;
  }

  /**
   * @param {StepState} state
   * @param {number} vuser
   */
  async function runLoop(state, vuser) {
    const random = mulberry32(hash32(`${cfg.seed}:${cfg.threadIndex}:${vuser}:${state.step}`));
    while (!state.stopped) {
      const userId = Math.floor(random() * cfg.users);
      state.users.add(userId);
      await runAction(state, makeContext(state, userId, random));
    }
  }

  /** @param {StepState} state */
  function finish(state) {
    const { result, transfer } = state.toMessage();
    port.postMessage({ type: 'result', step: state.step, result }, transfer);
  }

  port.on('message', async (message) => {
    try {
      if (message.type === 'start') {
        active = new StepState(message.step);
        const state = active;
        state.running = Promise.all(Array.from({ length: message.vusers }, (_unused, i) => runLoop(state, i)));
      } else if (message.type === 'stop') {
        if (!active) return;
        const state = active;
        state.stopped = true;
        await state.running;
        finish(state);
        active = null;
      } else if (message.type === 'burst') {
        const state = new StepState(message.step);
        const contexts = Array.from({ length: message.vusers }, (_unused, i) => {
          const random = mulberry32(hash32(`${cfg.seed}:${cfg.threadIndex}:${i}:${state.step}:burst`));
          const userId = Math.floor(random() * cfg.users);
          state.users.add(userId);
          return makeContext(state, userId, random);
        });
        port.postMessage({ type: 'armed' });
        Atomics.wait(new Int32Array(message.barrier), 0, 0); // every thread leaves this line together
        await Promise.all(contexts.map((ctx) => runAction(state, ctx)));
        finish(state);
      } else if (message.type === 'close') {
        await transport.close();
        process.exit(0);
      }
    } catch (error) {
      port.postMessage({ type: 'fatal', message: describeError(error) });
    }
  });

  port.postMessage({ type: 'ready', transport: transport.transport });
}

// ═══════════════════════════════════════════════════════════════════════════════════════════════
// Main thread: the ramp
// ═══════════════════════════════════════════════════════════════════════════════════════════════

class ThreadHandle {
  /**
   * @param {Worker} worker
   * @param {number} index
   */
  constructor(worker, index) {
    this.worker = worker;
    this.index = index;
    /** @type {any[]} */ this.inbox = [];
    /** @type {Array<{ type: string, resolve: (m: any) => void, reject: (e: Error) => void }>} */ this.waiters = [];
    this.exited = new Promise((resolve) => worker.once('exit', resolve));
    worker.on('message', (message) => {
      if (message.type === 'fatal') {
        const error = new Error(`thread ${index}: ${message.message}`);
        for (const waiter of this.waiters.splice(0)) waiter.reject(error);
        return;
      }
      const slot = this.waiters.findIndex((w) => w.type === message.type);
      if (slot >= 0) this.waiters.splice(slot, 1)[0].resolve(message);
      else this.inbox.push(message);
    });
    worker.on('error', (error) => {
      for (const waiter of this.waiters.splice(0)) waiter.reject(error);
    });
  }

  /** @param {object} message @param {Transferable[]} [transfer] */
  send(message, transfer) {
    this.worker.postMessage(message, transfer);
  }

  /**
   * @param {string} type
   * @returns {Promise<any>}
   */
  next(type) {
    const queued = this.inbox.findIndex((m) => m.type === type);
    if (queued >= 0) return Promise.resolve(this.inbox.splice(queued, 1)[0]);
    return new Promise((resolve, reject) => this.waiters.push({ type, resolve, reject }));
  }
}

/**
 * @param {string} url
 * @param {RequestInit} [init]
 * @returns {Promise<{ status: number, body: any, text: string }>}
 */
async function httpJson(url, init = {}) {
  const response = await fetch(url, { ...init, headers: { 'user-agent': USER_AGENT, accept: 'application/json', ...(init.headers ?? {}) }, signal: AbortSignal.timeout(10_000) });
  const text = await response.text();
  let body = null;
  try {
    body = JSON.parse(text);
  } catch {
    body = null;
  }
  return { status: response.status, body, text };
}

/**
 * @param {string} fake
 * @returns {Promise<import('./stats.mjs').FakeCounters | null>}
 */
async function readStats(fake) {
  try {
    const { status, body } = await httpJson(`${fake}/__stats`);
    return status === 200 && body ? body : null;
  } catch {
    return null;
  }
}

/**
 * @param {string} file
 * @returns {import('./jwt.mjs').EcJwk}
 */
function readPrivateKey(file) {
  const resolved = path.resolve(file);
  if (!fs.existsSync(resolved)) {
    throw new Error(`Private key not found at ${resolved}. Start the fake first: node scripts/load/fake-supabase.mjs (it writes the key on start).`);
  }
  const jwk = JSON.parse(fs.readFileSync(resolved, 'utf8'));
  if (jwk.kty !== 'EC' || jwk.crv !== 'P-256' || typeof jwk.d !== 'string') throw new Error(`${resolved} is not a P-256 private JWK`);
  return jwk;
}

/**
 * Fails fast, with the fix, on the three ways a run goes wrong before it starts.
 * @param {{ base: string, fake: string }} values
 * @param {import('./jwt.mjs').EcJwk} privateJwk
 */
async function preflight(values, privateJwk) {
  let health;
  try {
    health = await httpJson(`${values.fake}/__health`);
  } catch (error) {
    throw new Error(`Fake Supabase not reachable at ${values.fake} (${describeError(error)}). Start it: node scripts/load/fake-supabase.mjs`);
  }
  if (health.status !== 200 || !health.body?.ok) throw new Error(`${values.fake}/__health answered ${health.status}: is that really fake-supabase.mjs?`);
  const published = health.body.publicJwk ?? {};
  if (published.x !== privateJwk.x || published.y !== privateJwk.y || health.body.kid !== (privateJwk.kid ?? LOAD_KID)) {
    throw new Error('The key file does not match the key the fake is serving (the fake rewrites it on every start). Re-read it: start gen.mjs after the fake, and restart wrangler dev too (it caches the JWKS for 10 minutes).');
  }

  let anonymous;
  try {
    anonymous = await httpJson(`${values.base}/api/feed/page?page=0`);
  } catch (error) {
    throw new Error(`Worker not reachable at ${values.base} (${describeError(error)}). Start it: npx wrangler dev --config wrangler.worker.jsonc --port 8787 --var SUPABASE_URL:${values.fake} --var ENGAGEMENT_PIPELINE:on --var ENGAGEMENT_PIPELINE_PERCENT:100`);
  }
  if (anonymous.status !== 401) throw new Error(`Expected 401 from ${values.base}/api/feed/page without a token, got ${anonymous.status}: ${anonymous.text.slice(0, 160)}`);

  const token = mintToken({ sub: userSub(0), privateJwk, kid: privateJwk.kid ?? LOAD_KID });
  const authed = await httpJson(`${values.base}/api/home/sidebar`, { headers: { authorization: `Bearer ${token}` } });
  if (authed.status === 401) {
    throw new Error(`The Worker rejected a locally signed token (401). wrangler dev must point at the fake: --var SUPABASE_URL:${values.fake} — and if the fake was restarted, restart wrangler dev (JWKS cached 10 min). Body: ${authed.text.slice(0, 160)}`);
  }
  if (authed.status !== 200) throw new Error(`GET /api/home/sidebar with a valid token answered ${authed.status}: ${authed.text.slice(0, 200)}`);
  return { fakeKid: health.body.kid, sidebarStatus: authed.status };
}

async function main() {
  const { values, unknown } = parseArgs(process.argv.slice(2), SPEC);
  if (values.help) {
    console.log(usage('node scripts/load/gen.mjs', SPEC));
    console.log(`\nScenarios:\n${listScenarios()}`);
    return 0;
  }
  if (unknown.length > 0) throw new Error(`Unknown option(s): ${unknown.join(' ')}\n\n${usage('node scripts/load/gen.mjs', SPEC)}`);

  // First thing, before a key is read or a socket opened: never aimed at production.
  assertSafeTarget(values.base, '--base');
  assertSafeTarget(values.fake, '--fake');

  const scenario = loadScenario(values.scenario);
  const concurrency = parseConcurrency(values.concurrency);
  if (!Number.isInteger(values.users) || values.users < 1) throw new Error('--users must be a positive integer');
  const privateJwk = readPrivateKey(values.key);
  const slo = { maxErrorRate: values.maxErrorRate, maxP95Ms: values.maxP95Ms };
  const settleMs = values.settleSeconds !== null ? values.settleSeconds * 1000 : (scenario.settleMs ?? 0);
  const threadCount = values.threads ?? Math.max(1, (os.availableParallelism?.() ?? os.cpus().length) - 1);
  const explicitInject = values.inject ? JSON.parse(values.inject) : null;
  const networkProfile = resolveNetworkProfile(values.network);
  const injection = mergeInjection(explicitInject, networkProfile);
  const startedAt = new Date();
  const outFile = values.out ?? path.join(HERE, 'out', `${scenario.name}-${startedAt.toISOString().replace(/[:.]/g, '-')}.json`);

  const preflightResult = await preflight(values, privateJwk);
  if (!values.quiet) {
    console.log(`[gen] ${scenario.name}: ${scenario.description}`);
    console.log(`[gen] base=${values.base} fake=${values.fake} users=${formatNumber(values.users)} threads=${threadCount} steps=${concurrency.join(',')} × ${scenario.burst ? 'burst' : `${values.stepSeconds} s`}${settleMs ? ` (+${settleMs / 1000} s settle)` : ''}${values.network ? ` network=${values.network}` : ''}`);
  }

  if (injection) {
    const applied = await httpJson(`${values.fake}/__inject`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(injection) });
    if (!values.quiet) console.log(`[gen] injection applied: ${JSON.stringify(applied.body)}`);
  }

  const threads = Array.from({ length: threadCount }, (_unused, index) => new ThreadHandle(new Worker(fileURLToPath(import.meta.url), {
    workerData: {
      threadIndex: index,
      base: values.base,
      users: values.users,
      scenario: scenario.name,
      privateJwk,
      kid: privateJwk.kid ?? LOAD_KID,
      lruSize: values.lru,
      seed: values.seed,
      requestTimeoutMs: values.requestTimeoutMs,
    },
  }), index));
  const ready = await Promise.all(threads.map((t) => t.next('ready')));

  let interrupted = false;
  const onInterrupt = () => {
    if (interrupted) process.exit(130);
    interrupted = true;
    console.error('\n[gen] interrupted — finishing the current step and writing the report (Ctrl+C again to quit now)');
  };
  process.on('SIGINT', onInterrupt);

  const report = {
    version: 1,
    tool: 'scripts/load/gen.mjs',
    scenario: scenario.name,
    description: scenario.description,
    unit: scenario.unit,
    burst: Boolean(scenario.burst),
    startedAt: startedAt.toISOString(),
    finishedAt: '',
    config: {
      base: values.base,
      fake: values.fake,
      users: values.users,
      concurrency,
      stepSeconds: values.stepSeconds,
      settleMs,
      threads: threadCount,
      lruSize: values.lru,
      seed: values.seed,
      requestTimeoutMs: values.requestTimeoutMs,
      slo,
      injection,
      transport: ready[0]?.transport ?? 'unknown',
    },
    environment: { node: process.version, platform: process.platform, arch: process.arch, cpus: os.availableParallelism?.() ?? os.cpus().length },
    preflight: preflightResult,
    /** @type {ReturnType<typeof buildStep>[]} */
    steps: [],
    /** @type {null | { atConcurrency: number, violations: string[] }} */
    aborted: null,
    interrupted: false,
    summary: /** @type {ReturnType<typeof buildSummary> | null} */ (null),
  };

  try {
    for (let stepIndex = 0; stepIndex < concurrency.length; stepIndex += 1) {
      if (interrupted) {
        report.interrupted = true;
        break;
      }
      const c = concurrency[stepIndex];
      const shares = splitEvenly(c, threadCount);
      const before = await readStats(values.fake);
      let results;
      if (scenario.burst) {
        const barrier = new SharedArrayBuffer(4);
        threads.forEach((t, i) => t.send({ type: 'burst', step: stepIndex, vusers: shares[i], barrier }));
        await Promise.all(threads.map((t) => t.next('armed')));
        const flag = new Int32Array(barrier);
        Atomics.store(flag, 0, 1);
        Atomics.notify(flag, 0);
        results = await Promise.all(threads.map((t) => t.next('result')));
      } else {
        threads.forEach((t, i) => t.send({ type: 'start', step: stepIndex, vusers: shares[i] }));
        await sleep(values.stepSeconds * 1000);
        threads.forEach((t) => t.send({ type: 'stop' }));
        results = await Promise.all(threads.map((t) => t.next('result')));
      }
      if (settleMs > 0) await sleep(settleMs);
      const after = await readStats(values.fake);
      const step = buildStep({
        concurrency: c,
        threads: results.map((r) => r.result),
        dbDiff: before && after ? diffCounters(before, after) : null,
        unitsPerAction: scenario.unit.perAction,
        slo,
        nominalDurationMs: values.stepSeconds * 1000,
      });
      report.steps.push(step);
      if (!values.quiet) {
        const db = step.db ? `DB/${scenario.unit.label} ${formatRatio(step.db.perUnit)} auth/${scenario.unit.label} ${formatRatio(step.db.authPerUnit)}` : 'DB stats unavailable';
        console.log(`[gen] c=${String(c).padStart(4)}  ${formatNumber(step.rps, 1).padStart(8)} req/s  p50 ${formatMs(step.latencyMs.p50).padStart(8)}  p95 ${formatMs(step.latencyMs.p95).padStart(8)}  err ${formatPercent(step.errorRate).padStart(6)}  ${db}${step.slo.ok ? '' : `  ← ${step.slo.violations.join('; ')}`}`);
      }
      if (!step.slo.ok) {
        report.aborted = { atConcurrency: c, violations: step.slo.violations };
        break;
      }
    }
  } finally {
    process.off('SIGINT', onInterrupt);
    if (injection) {
      await httpJson(`${values.fake}/__reset`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ counters: false, injection: true }) }).catch(() => null);
    }
    threads.forEach((t) => t.send({ type: 'close' }));
    await Promise.race([Promise.all(threads.map((t) => t.exited)), sleep(5000).then(() => threads.forEach((t) => t.worker.terminate()))]);
  }

  report.finishedAt = new Date().toISOString();
  report.summary = buildSummary(report.steps, scenario.unit);
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, JSON.stringify(report, null, 2));

  console.log('');
  console.log(renderReport(/** @type {any} */ (report)));
  console.log('');
  console.log(`Report written to ${outFile}`);
  return report.aborted ? 3 : 0;
}

if (!isMainThread) {
  workerMain().catch((error) => {
    parentPort?.postMessage({ type: 'fatal', message: describeError(error) });
  });
} else if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then((code) => {
    process.exitCode = code;
  }).catch((error) => {
    console.error(`[gen] ${error?.name === 'ScenarioNotFound' ? error.message : `error: ${error?.message ?? error}`}`);
    process.exitCode = 1;
  });
}
