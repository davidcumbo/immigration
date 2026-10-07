/**
 * A fake Supabase for load testing the Worker locally — just the surface the Worker touches:
 *
 *   GET  /auth/v1/.well-known/jwks.json   the public key the Worker verifies access tokens with
 *   GET  /auth/v1/user                    the remote confirmation (verifies the JWT, answers {id})
 *   POST /rest/v1/rpc/:fn                 PostgREST RPC → fixtures.mjs
 *   GET  /rest/v1/:table?…                PostgREST table read → fixtures.mjs (+ the query applied)
 *   POST|PATCH|DELETE /rest/v1/:table     writes, acknowledged with no body
 *
 * Every call is counted by name and method, so the generator can read /__stats before and after
 * a step and say exactly how many database calls one user action caused. Chaos controls inject
 * latency, errors and timeouts into every /rest and /auth call to see how the Worker degrades.
 *
 *   GET  /__health   POST /__inject {latencyMs, jitterMs, errorRate, errorStatus, timeoutRate, timeoutHoldMs}
 *   GET  /__stats    POST /__reset  [{counters?: boolean, injection?: boolean}]  (default: both)
 *
 * On start an ES256 key pair is generated. The PRIVATE JWK is written to .fake-supabase-key.json
 * next to this file (gitignored) so gen.mjs can sign tokens the Worker accepts. Never a production
 * credential: the Worker only trusts it because SUPABASE_URL points here.
 *
 * Run:  node scripts/load/fake-supabase.mjs        (FAKE_SUPABASE_PORT, FAKE_SUPABASE_QUIET=1)
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  FixtureResponse,
  applyPostgrestQuery,
  rpc as rpcFixtures,
  tables as tableFixtures,
  unknownFunctionError,
  unknownTableError,
} from './fixtures.mjs';
import { LOAD_KID, decodeJwtPayload, generateEs256KeyPair, looksLikeJwt, publicKeyFromJwk, verifyToken } from './jwt.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_PORT = 54321;
export const DEFAULT_KEY_FILE = path.join(HERE, '.fake-supabase-key.json');
const MAX_BODY_BYTES = 1024 * 1024;
const LATENCY_RESERVOIR = 10_000;

/**
 * @typedef {object} Injection
 * @property {number} latencyMs      added to every /rest and /auth call
 * @property {number} jitterMs       plus a uniform random 0..jitterMs
 * @property {number} errorRate      0..1 share of calls answered with errorStatus
 * @property {number} errorStatus    default 503
 * @property {number} timeoutRate    0..1 share of calls that never answer (socket destroyed after timeoutHoldMs)
 * @property {number} timeoutHoldMs  default 12 000 — longer than the Worker's 10 s RPC/auth timeouts
 */

/** @returns {Injection} */
function defaultInjection() {
  return { latencyMs: 0, jitterMs: 0, errorRate: 0, errorStatus: 503, timeoutRate: 0, timeoutHoldMs: 12_000 };
}

/** The empty counters. */
function emptyCounters() {
  return {
    /** @type {Record<string, number>} */ calls: {},
    /** @type {Record<string, number>} */ byName: {},
    kinds: { rpc: 0, table: 0, auth: 0, jwks: 0, unknown: 0 },
    db: 0,
    auth: 0,
    total: 0,
    /** @type {Record<string, number>} */ byStatus: {},
    /** @type {number[]} */ latencyAdded: [],
    latencySeen: 0,
    startedAt: Date.now(),
  };
}

/**
 * @param {http.IncomingMessage} req
 * @param {number} maxBytes
 * @returns {Promise<string>}
 */
function readBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    /** @type {Buffer[]} */
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new RangeError('body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

/** @param {string} text */
function parseJson(text) {
  if (!text) return {};
  try {
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

/** @param {number} ms */
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * @param {http.ServerResponse} res
 * @param {number} status
 * @param {unknown} body
 * @param {Record<string, string>} [headers]
 */
function sendJson(res, status, body, headers = {}) {
  const payload = body === undefined ? '' : JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
    ...headers,
  });
  res.end(payload);
}

/**
 * @param {string} pathname
 * @param {string} method
 * @returns {{ kind: 'jwks' | 'auth' | 'rpc' | 'table' | 'unknown', name: string, target: string }}
 */
export function classifyPath(pathname, method) {
  if (pathname === '/auth/v1/.well-known/jwks.json') return { kind: 'jwks', name: 'auth/jwks', target: 'jwks' };
  if (pathname === '/auth/v1/user') return { kind: 'auth', name: 'auth/user', target: 'user' };
  const rpcMatch = /^\/rest\/v1\/rpc\/([A-Za-z0-9_]+)\/?$/.exec(pathname);
  if (rpcMatch) return { kind: 'rpc', name: `rpc/${rpcMatch[1]}`, target: rpcMatch[1] };
  const tableMatch = /^\/rest\/v1\/([A-Za-z0-9_]+)\/?$/.exec(pathname);
  if (tableMatch) return { kind: 'table', name: `table/${tableMatch[1]}`, target: tableMatch[1] };
  return { kind: 'unknown', name: `unknown${pathname}`, target: method };
}

/**
 * @param {object} [options]
 * @param {number} [options.port]          0 = ephemeral; default FAKE_SUPABASE_PORT or 54321
 * @param {string} [options.host]
 * @param {string | null} [options.keyFile]  where the private JWK is written; null = do not write
 * @param {boolean} [options.quiet]        no periodic log line
 * @param {number} [options.logIntervalMs]
 * @param {string} [options.kid]
 */
export async function startFakeSupabase(options = {}) {
  const host = options.host ?? '127.0.0.1';
  const requestedPort = options.port ?? Number(process.env.FAKE_SUPABASE_PORT ?? DEFAULT_PORT);
  const keyFile = options.keyFile === undefined ? DEFAULT_KEY_FILE : options.keyFile;
  const quiet = options.quiet ?? process.env.FAKE_SUPABASE_QUIET === '1';
  const kid = options.kid ?? LOAD_KID;

  const { privateJwk, publicJwk } = generateEs256KeyPair(kid);
  const publicKey = publicKeyFromJwk(publicJwk);
  if (keyFile) {
    fs.mkdirSync(path.dirname(keyFile), { recursive: true });
    fs.writeFileSync(keyFile, JSON.stringify(privateJwk, null, 2), { mode: 0o600 });
  }

  let counters = emptyCounters();
  let injection = defaultInjection();

  /**
   * @param {{ kind: string, name: string }} route
   * @param {string} method
   * @param {number} status
   */
  function count(route, method, status) {
    const callKey = `${method} ${route.name}`;
    counters.calls[callKey] = (counters.calls[callKey] ?? 0) + 1;
    counters.byName[route.name] = (counters.byName[route.name] ?? 0) + 1;
    counters.kinds[/** @type {keyof typeof counters.kinds} */ (route.kind)] += 1;
    if (route.kind === 'rpc' || route.kind === 'table') counters.db += 1;
    if (route.kind === 'auth') counters.auth += 1;
    counters.total += 1;
    const statusKey = String(status);
    counters.byStatus[statusKey] = (counters.byStatus[statusKey] ?? 0) + 1;
  }

  /** @param {number} ms */
  function recordLatencyAdded(ms) {
    counters.latencySeen += 1;
    if (counters.latencyAdded.length < LATENCY_RESERVOIR) counters.latencyAdded.push(ms);
    else {
      // Reservoir sampling keeps the median honest without unbounded memory.
      const slot = Math.floor(Math.random() * counters.latencySeen);
      if (slot < LATENCY_RESERVOIR) counters.latencyAdded[slot] = ms;
    }
  }

  function stats() {
    const sorted = [...counters.latencyAdded].sort((a, b) => a - b);
    const p50 = sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length / 2))] : 0;
    return {
      calls: counters.calls,
      byName: counters.byName,
      kinds: counters.kinds,
      db: counters.db,
      auth: counters.auth,
      total: counters.total,
      byStatus: counters.byStatus,
      p50LatencyAdded: p50,
      injection,
      uptimeMs: Date.now() - counters.startedAt,
      kid,
    };
  }

  /**
   * Decides what happens to one upstream call under the current injection.
   * @returns {{ delayMs: number, timeout: boolean, failStatus: number | null }}
   */
  function plan() {
    const delayMs = injection.latencyMs + (injection.jitterMs > 0 ? Math.random() * injection.jitterMs : 0);
    const roll = Math.random();
    if (injection.timeoutRate > 0 && roll < injection.timeoutRate) return { delayMs, timeout: true, failStatus: null };
    if (injection.errorRate > 0 && roll < injection.timeoutRate + injection.errorRate) return { delayMs, timeout: false, failStatus: injection.errorStatus };
    return { delayMs, timeout: false, failStatus: null };
  }

  /**
   * @param {http.IncomingMessage} req
   * @param {http.ServerResponse} res
   * @param {URL} url
   */
  async function handleControl(req, res, url) {
    if (url.pathname === '/__health' && req.method === 'GET') return sendJson(res, 200, { ok: true, kid, port: boundPort(), publicJwk });
    if (url.pathname === '/__stats' && req.method === 'GET') return sendJson(res, 200, stats());
    if (url.pathname === '/__inject') {
      if (req.method === 'POST') {
        const body = parseJson(await readBody(req, MAX_BODY_BYTES));
        injection = sanitizeInjection({ ...injection, ...body });
      }
      return sendJson(res, 200, injection);
    }
    if (url.pathname === '/__reset' && req.method === 'POST') {
      const body = parseJson(await readBody(req, MAX_BODY_BYTES));
      const resetCounters = body.counters !== false;
      const resetInjection = body.injection !== false;
      if (resetCounters) counters = emptyCounters();
      if (resetInjection) injection = defaultInjection();
      return sendJson(res, 200, { ok: true, counters: resetCounters, injection: resetInjection });
    }
    return sendJson(res, 404, { error: 'unknown control route' });
  }

  /**
   * The upstream surface: JWKS, auth confirmation, RPC and table reads.
   * @param {http.IncomingMessage} req
   * @param {URL} url
   * @param {ReturnType<typeof classifyPath>} route
   * @param {string} bodyText
   * @returns {{ status: number, body: unknown, headers?: Record<string, string> }}
   */
  function dispatch(req, url, route, bodyText) {
    const method = req.method ?? 'GET';
    const authorization = req.headers.authorization ?? '';
    const bearer = authorization.startsWith('Bearer ') ? authorization.slice(7) : null;

    if (route.kind === 'jwks') return { status: 200, body: { keys: [publicJwk] }, headers: { 'Cache-Control': 'public, max-age=600' } };

    if (route.kind === 'auth') {
      const verdict = verifyToken(bearer ?? '', publicKey, { kid });
      if (!verdict.ok) return { status: 401, body: { code: 401, error_code: 'bad_jwt', msg: `invalid JWT: ${verdict.reason}` } };
      return {
        status: 200,
        body: {
          id: verdict.sub,
          aud: 'authenticated',
          role: 'authenticated',
          email: null,
          phone: '',
          app_metadata: { provider: 'email', providers: ['email'] },
          user_metadata: {},
          is_anonymous: false,
          created_at: '2026-01-01T00:00:00Z',
          updated_at: '2026-01-01T00:00:00Z',
        },
      };
    }

    // PostgREST rejects a bad user JWT before the function runs; an opaque key string (the anon or
    // service-role key, which locally are placeholders) is accepted as that role.
    if (bearer && looksLikeJwt(bearer)) {
      const verdict = verifyToken(bearer, publicKey);
      if (!verdict.ok) return { status: 401, body: { code: 'PGRST301', details: null, hint: null, message: verdict.reason === 'expired' ? 'JWT expired' : 'JWSError JWSInvalidSignature' } };
    }
    const claims = decodeJwtPayload(bearer);
    /** @type {import('./fixtures.mjs').FixtureContext} */
    const ctx = {
      method,
      path: url.pathname,
      query: url.searchParams,
      bearer,
      sub: typeof claims?.sub === 'string' ? claims.sub : null,
      now: Date.now(),
    };

    if (route.kind === 'rpc') {
      const handler = rpcFixtures[route.target];
      const args = method === 'GET' ? Object.fromEntries(url.searchParams.entries()) : parseJson(bodyText);
      if (!handler) {
        const error = unknownFunctionError(route.target, Object.keys(args));
        return { status: error.status, body: error.body };
      }
      const result = handler(args, ctx);
      if (result instanceof FixtureResponse) return { status: result.status, body: result.body };
      return { status: 200, body: result };
    }

    if (route.kind === 'table') {
      const handler = tableFixtures[route.target];
      if (!handler) {
        const error = unknownTableError(route.target);
        return { status: error.status, body: error.body };
      }
      if (method === 'GET' || method === 'HEAD') {
        const rows = applyPostgrestQuery(handler(url.searchParams, ctx), url.searchParams);
        return { status: 200, body: rows, headers: { 'Content-Range': `0-${Math.max(0, rows.length - 1)}/*` } };
      }
      if (method === 'POST') return { status: 201, body: undefined };
      if (method === 'PATCH' || method === 'DELETE') return { status: 204, body: undefined };
      return { status: 405, body: { message: 'method not allowed' } };
    }

    return { status: 404, body: { message: `No route for ${method} ${url.pathname}` } };
  }

  /**
   * @param {http.IncomingMessage} req
   * @param {http.ServerResponse} res
   */
  async function handle(req, res) {
    const url = new URL(req.url ?? '/', `http://${req.headers.host ?? host}`);
    if (url.pathname.startsWith('/__')) return handleControl(req, res, url);

    const route = classifyPath(url.pathname, req.method ?? 'GET');
    let bodyText = '';
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      try {
        bodyText = await readBody(req, MAX_BODY_BYTES);
      } catch {
        count(route, req.method ?? 'POST', 413);
        return sendJson(res, 413, { message: 'Payload too large' });
      }
    }

    const decision = plan();
    recordLatencyAdded(decision.delayMs);
    if (decision.timeout) {
      // Never answers: the Worker's own AbortSignal.timeout fires first (10 s); the socket is
      // destroyed afterwards so the fake does not accumulate half-open connections forever.
      await sleep(injection.timeoutHoldMs);
      count(route, req.method ?? 'GET', 0);
      req.socket.destroy();
      return;
    }
    if (decision.delayMs > 0) await sleep(decision.delayMs);
    if (decision.failStatus !== null) {
      count(route, req.method ?? 'GET', decision.failStatus);
      const body = route.kind === 'auth' || route.kind === 'jwks'
        ? { code: decision.failStatus, error_code: 'injected_failure', msg: 'injected failure (fake-supabase /__inject)' }
        : { code: 'PGRST000', details: 'injected failure (fake-supabase /__inject)', hint: null, message: 'injected failure' };
      return sendJson(res, decision.failStatus, body);
    }

    const answer = dispatch(req, url, route, bodyText);
    count(route, req.method ?? 'GET', answer.status);
    return sendJson(res, answer.status, answer.body, answer.headers);
  }

  const server = http.createServer((req, res) => {
    handle(req, res).catch((error) => {
      if (!res.headersSent) sendJson(res, 500, { message: 'fake-supabase internal error', detail: String(error?.message ?? error) });
      else res.destroy();
    });
  });
  // The Worker keeps connections open between calls; stay well above its idle expectations.
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 70_000;
  server.requestTimeout = 0; // timeouts are injected on purpose; Node must not cut them first
  server.maxRequestsPerSocket = 0;

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(requestedPort, host, () => {
      server.off('error', reject);
      resolve(undefined);
    });
  });

  function boundPort() {
    const address = server.address();
    return address && typeof address === 'object' ? address.port : requestedPort;
  }

  /** @type {NodeJS.Timeout | null} */
  let logTimer = null;
  if (!quiet) {
    let lastTotal = 0;
    const intervalMs = options.logIntervalMs ?? 10_000;
    logTimer = setInterval(() => {
      const snapshot = stats();
      const delta = snapshot.total - lastTotal;
      lastTotal = snapshot.total;
      const top = Object.entries(snapshot.byName).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([name, n]) => `${name}=${n}`).join(' ');
      console.log(`[fake-supabase] total=${snapshot.total} (+${delta}/${Math.round(intervalMs / 1000)}s) db=${snapshot.db} auth=${snapshot.auth} ${top}`);
    }, intervalMs);
    logTimer.unref();
  }

  return {
    server,
    host,
    port: boundPort(),
    url: `http://${host}:${boundPort()}`,
    kid,
    publicJwk,
    privateJwk,
    keyFile,
    stats,
    /** @param {Partial<Injection>} patch */
    inject(patch) {
      injection = sanitizeInjection({ ...injection, ...patch });
      return injection;
    },
    reset() {
      counters = emptyCounters();
      injection = defaultInjection();
    },
    async close() {
      if (logTimer) clearInterval(logTimer);
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(() => resolve(undefined)));
    },
  };
}

/**
 * @param {Record<string, unknown>} raw
 * @returns {Injection}
 */
function sanitizeInjection(raw) {
  const num = (value, fallback, min, max) => {
    const n = typeof value === 'number' ? value : Number(value);
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
  };
  const base = defaultInjection();
  return {
    latencyMs: num(raw.latencyMs, base.latencyMs, 0, 120_000),
    jitterMs: num(raw.jitterMs, base.jitterMs, 0, 120_000),
    errorRate: num(raw.errorRate, base.errorRate, 0, 1),
    errorStatus: Math.trunc(num(raw.errorStatus, base.errorStatus, 400, 599)),
    timeoutRate: num(raw.timeoutRate, base.timeoutRate, 0, 1),
    timeoutHoldMs: num(raw.timeoutHoldMs, base.timeoutHoldMs, 0, 600_000),
  };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  startFakeSupabase().then((fake) => {
    console.log(`[fake-supabase] listening on ${fake.url}  kid=${fake.kid}`);
    console.log(`[fake-supabase] private key written to ${fake.keyFile} (gitignored; local test material only)`);
    console.log('[fake-supabase] point the Worker at it: wrangler dev --var SUPABASE_URL:' + fake.url);
    const stop = () => fake.close().then(() => process.exit(0));
    process.on('SIGINT', stop);
    process.on('SIGTERM', stop);
  }).catch((error) => {
    console.error(`[fake-supabase] failed to start: ${error?.message ?? error}`);
    process.exit(1);
  });
}
