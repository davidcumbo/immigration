/**
 * himmih-soak — multi-colo load generator.
 *
 * Jobs arrive on Cloudflare Queue `himmih-soak-jobs`. Consumers run across the edge,
 * so concurrent VUs fan out across colos without a single laptop being the bottleneck.
 *
 * Each message: run `vus` virtual users for `durationSec` against `targetBase`, with
 * think-time, rotating bearer tokens from the message (or from SOAK_TOKENS_JSON secret).
 *
 * HTTP:
 *   POST /start  — enqueue a ramp (orchestrator; requires SOAK_ORCHESTRATOR_SECRET)
 *   GET  /health — liveness
 */
import { mintSoakHeader, SOAK_USER_AGENT, SOAK_HEADER_NAME } from '../worker/soakGate';

export interface Env {
  SOAK_JOBS: Queue;
  SOAK_METRICS?: AnalyticsEngineDataset;
  /** Direct call into the immigration Worker (avoids CF 1042 on *.workers.dev). */
  TARGET?: Fetcher;
  /** Wide JWT pools uploaded by /start — jobs reference offset+count, not inline JWTs. */
  SOAK_POOL?: R2Bucket;
  /** Shared with immigration Worker SIGNING_SECRET — mints X-Himmih-Soak. */
  SIGNING_SECRET: string;
  /** Bearer for POST /start. */
  SOAK_ORCHESTRATOR_SECRET: string;
  /** Optional JSON array of access tokens when messages omit tokens. */
  SOAK_TOKENS_JSON?: string;
  /** Default API base when TARGET binding is absent (custom host only — not workers.dev). */
  SOAK_TARGET_BASE?: string;
}

export interface SoakJobV1 {
  v: 1;
  kind: 'soak.batch';
  runId: string;
  step: number;
  targetConcurrent: number;
  /** VUs this consumer invocation holds. */
  vus: number;
  durationSec: number;
  thinkMs: number;
  targetBase: string;
  /**
   * Inline JWTs (legacy / small pools). Prefer tokenPoolKey+offset for wide pools —
   * Queue messages cap at 128 KiB (~100 JWTs).
   */
  tokens?: string[];
  /** R2 object key written by /start (JSON string[]). */
  tokenPoolKey?: string;
  tokenOffset?: number;
  tokenCount?: number;
  routes?: Array<'feed' | 'home'>;
}

/** Isolate-local cache so 250 concurrent jobs on one colo do not each re-download 25–100 MB. */
const poolCache = new Map<string, string[]>();

const ROUTES = [
  { name: 'feed' as const, method: 'GET', path: (i: number) => `/api/feed/page?page=${i % 20}` },
  {
    name: 'home' as const,
    method: 'GET',
    // Cursor reused per VU so we measure scroll (session+overlay reuse), not only cold page-0.
    path: (_i: number, homeCursor?: string | null) => (
      homeCursor
        ? `/api/home/page?cursor=${encodeURIComponent(homeCursor)}`
        : '/api/home/page'
    ),
  },
];

function isSoakJob(value: unknown): value is SoakJobV1 {
  if (!value || typeof value !== 'object') return false;
  const j = value as SoakJobV1;
  if (!(j.v === 1 && j.kind === 'soak.batch' && typeof j.runId === 'string'
    && typeof j.vus === 'number' && j.vus > 0)) return false;
  if (Array.isArray(j.tokens) && j.tokens.length > 0) return true;
  return typeof j.tokenPoolKey === 'string' && j.tokenPoolKey.length > 0
    && typeof j.tokenOffset === 'number' && typeof j.tokenCount === 'number' && j.tokenCount > 0;
}

async function resolveJobTokens(env: Env, job: SoakJobV1): Promise<string[]> {
  if (Array.isArray(job.tokens) && job.tokens.length > 0) return job.tokens;
  const key = job.tokenPoolKey;
  if (!key || !env.SOAK_POOL) throw new Error('token pool missing (need tokens[] or SOAK_POOL+tokenPoolKey)');
  let all = poolCache.get(key);
  if (!all) {
    const obj = await env.SOAK_POOL.get(key);
    if (!obj) throw new Error(`SOAK_POOL miss ${key}`);
    const parsed = JSON.parse(await obj.text()) as unknown;
    if (!Array.isArray(parsed) || parsed.length === 0) throw new Error(`SOAK_POOL empty ${key}`);
    all = parsed.map((t) => (typeof t === 'string' ? t : String((t as { access_token?: string }).access_token || ''))).filter(Boolean);
    poolCache.set(key, all);
  }
  const offset = Math.max(0, job.tokenOffset ?? 0);
  const count = Math.max(1, job.tokenCount ?? all.length);
  const slice: string[] = [];
  for (let i = 0; i < count; i += 1) slice.push(all[(offset + i) % all.length]);
  return slice;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function targetFetch(env: Env, base: string, path: string, init: RequestInit): Promise<Response> {
  if (env.TARGET) {
    // Service binding — hostname is ignored; path/method/headers/body are forwarded.
    return env.TARGET.fetch(new Request(`https://immigration.internal${path}`, init));
  }
  if (base.includes('workers.dev')) {
    throw new Error('CF 1042: Worker cannot fetch *.workers.dev; bind services.TARGET to immigration');
  }
  return fetch(`${base.replace(/\/$/, '')}${path}`, init);
}

async function oneRequest(
  env: Env,
  base: string,
  token: string,
  route: (typeof ROUTES)[number],
  seq: number,
  sampleFail: boolean,
  homeCursor: string | null,
): Promise<{ ok: boolean; status: number; ms: number; route: string; homeCursor: string | null }> {
  const started = Date.now();
  try {
    const headers = new Headers({
      Authorization: `Bearer ${token}`,
      'User-Agent': SOAK_USER_AGENT,
      'Cache-Control': 'no-store',
      ...(route.body ? { 'Content-Type': 'application/json' } : {}),
    });
    if (env.SIGNING_SECRET) {
      headers.set(SOAK_HEADER_NAME, await mintSoakHeader(env.SIGNING_SECRET));
    }
    const init: RequestInit = {
      method: route.method,
      headers,
      ...(route.body ? { body: route.body() } : {}),
      signal: AbortSignal.timeout(30_000),
    };
    const path = route.name === 'home'
      ? route.path(seq, homeCursor)
      : route.path(seq);
    const response = await targetFetch(env, base, path, init);
    const bodyText = await response.text().catch(() => '');
    let nextCursor = homeCursor;
    if (route.name === 'home' && response.ok) {
      try {
        const parsed = JSON.parse(bodyText) as { cursor?: unknown };
        if (typeof parsed.cursor === 'string' && parsed.cursor.length > 0) nextCursor = parsed.cursor;
      } catch { /* keep prior cursor */ }
    }
    if (sampleFail && !response.ok) {
      console.log(JSON.stringify({
        msg: 'soak_sample_fail',
        route: route.name,
        status: response.status,
        snip: bodyText.slice(0, 120),
      }));
    }
    return { ok: response.ok, status: response.status, ms: Date.now() - started, route: route.name, homeCursor: nextCursor };
  } catch (error) {
    if (sampleFail) {
      console.log(JSON.stringify({ msg: 'soak_sample_net', route: route.name, err: String((error as Error).message || error).slice(0, 120) }));
    }
    return { ok: false, status: 0, ms: Date.now() - started, route: route.name, homeCursor };
  }
}

async function runBatch(env: Env, job: SoakJobV1): Promise<{
  completed: number;
  failures: number;
  rps: number;
  p50: number;
  p95: number;
  colo: string;
  failFeed: number;
  failHome: number;
  failNet: number;
  failOther: number;
  status2xx: number;
  status4xx: number;
  status5xx: number;
  status401: number;
  status403: number;
  status429: number;
}> {
  const endAt = Date.now() + job.durationSec * 1000;
  const timings: number[] = [];
  let completed = 0;
  let failures = 0;
  let failFeed = 0;
  let failHome = 0;
  let failNet = 0;
  let failOther = 0;
  let status2xx = 0;
  let status4xx = 0;
  let status5xx = 0;
  let status401 = 0;
  let status403 = 0;
  let status429 = 0;
  let seq = 0;
  const allowed = job.routes?.length
    ? ROUTES.filter((r) => job.routes!.includes(r.name))
    : ROUTES;
  const colo = (globalThis as { Cloudflare?: { colo?: string } }).Cloudflare?.colo
    || 'unknown';

  // Stagger VU starts so we do not burst every fetch on t=0 (and stay nearer
  // the Workers subrequest budget: ~1000 outbound fetches per invocation).
  const maxFetches = Math.max(job.vus, Math.min(900, job.vus * Math.max(1, Math.floor(job.durationSec * 1000 / Math.max(job.thinkMs, 1)))));
  let fetchesLeft = maxFetches;

  // One cursor per identity: VUs that share a token must not each cold-start page-0
  // (that stamps a new session and invalidates siblings' cursors).
  const homeCursorByToken = new Map<string, string | null>();
  const homeColdLock = new Map<string, Promise<void>>();

  async function withHomeColdLock(token: string, homeCursor: string | null, run: () => Promise<void>): Promise<void> {
    if (homeCursor) {
      await run();
      return;
    }
    const prev = homeColdLock.get(token) ?? Promise.resolve();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    homeColdLock.set(token, prev.then(() => gate));
    await prev;
    try {
      await run();
    } finally {
      release();
    }
  }

  const tokens = await resolveJobTokens(env, job);
  if (!tokens.length) throw new Error('resolveJobTokens returned empty');

  async function vu(index: number) {
    const token = tokens[index % tokens.length];
    await sleep(Math.floor((index % 50) * (job.thinkMs / 50)));
    while (Date.now() < endAt) {
      if (fetchesLeft <= 0) break;
      fetchesLeft -= 1;
      const route = allowed[seq % allowed.length];
      const s = seq++;
      const existingCursor = homeCursorByToken.get(token) ?? null;
      const needHomeColdLock = route.name === 'home' && !existingCursor;
      const runOnce = async () => {
        const homeCursor = homeCursorByToken.get(token) ?? null;
        const result = await oneRequest(env, job.targetBase.replace(/\/$/, ''), token, route, s, s < 3, homeCursor);
        if (route.name === 'home') homeCursorByToken.set(token, result.homeCursor);
        timings.push(result.ms);
        completed += 1;
        if (result.status >= 200 && result.status < 300) status2xx += 1;
        else if (result.status >= 400 && result.status < 500) {
          status4xx += 1;
          if (result.status === 401) status401 += 1;
          else if (result.status === 403) status403 += 1;
          else if (result.status === 429) status429 += 1;
        } else if (result.status >= 500) status5xx += 1;
        if (!result.ok) {
          failures += 1;
          if (result.status === 0) failNet += 1;
          else if (result.route === 'feed') failFeed += 1;
          else if (result.route === 'home') failHome += 1;
          else failOther += 1;
        }
      };
      if (needHomeColdLock) await withHomeColdLock(token, null, runOnce);
      else await runOnce();
      if (job.thinkMs > 0) await sleep(job.thinkMs);
    }
  }

  await Promise.all(Array.from({ length: job.vus }, (_, i) => vu(i)));
  timings.sort((a, b) => a - b);
  const pct = (p: number) => timings.length
    ? timings[Math.min(timings.length - 1, Math.floor(timings.length * p))]
    : 0;
  return {
    completed,
    failures,
    rps: completed / Math.max(1, job.durationSec),
    p50: pct(0.5),
    p95: pct(0.95),
    colo,
    failFeed,
    failHome,
    failNet,
    failOther,
    status2xx,
    status4xx,
    status5xx,
    status401,
    status403,
    status429,
  };
}

function writeMetrics(env: Env, job: SoakJobV1, summary: Awaited<ReturnType<typeof runBatch>>) {
  if (!env.SOAK_METRICS) return;
  env.SOAK_METRICS.writeDataPoint({
    blobs: [
      job.runId,
      summary.colo,
      job.targetBase,
      `2xx=${summary.status2xx};4xx=${summary.status4xx};5xx=${summary.status5xx};net=${summary.failNet};401=${summary.status401};403=${summary.status403};429=${summary.status429}`,
    ],
    doubles: [
      job.targetConcurrent,
      job.vus,
      summary.completed,
      summary.failures,
      summary.rps,
      summary.p50,
      summary.p95,
      job.step,
      summary.failFeed,
      summary.failHome,
      summary.failNet,
      summary.failOther,
      summary.status2xx,
      summary.status4xx,
      summary.status5xx,
      summary.status401,
      summary.status403,
      summary.status429,
    ],
    indexes: [job.runId],
  });
}

async function enqueueRamp(
  env: Env,
  body: {
    runId?: string;
    targetBase: string;
    tokens: string[];
    steps: number[];
    durationSec?: number;
    thinkMs?: number;
    vusPerJob?: number;
    routes?: Array<'feed' | 'home'>;
  },
): Promise<{ runId: string; enqueued: number; tokenPoolKey: string | null; tokensUploaded: number; stepGapSec: number }> {
  const runId = body.runId || crypto.randomUUID();
  const durationSec = body.durationSec ?? 20;
  const thinkMs = body.thinkMs ?? 3000;
  // Cap 2000: with queue max_concurrency 250 → theoretical 500k concurrent VUs.
  const vusPerJob = Math.max(1, Math.min(2000, body.vusPerJob ?? 400));
  const tokens = body.tokens;
  if (!tokens.length) throw new Error('tokens required');
  if (!body.targetBase) throw new Error('targetBase required');

  // Wide pool → R2. Queue messages stay tiny (offset+count). Aim for ≈1 token per VU
  // when the pool is large enough so HOME_RATE_LIMIT (60/min/user) is not the soak artifact.
  const tokenPoolKey = `pools/${runId}.json`;
  const useR2 = Boolean(env.SOAK_POOL) && tokens.length > 40;
  if (useR2 && env.SOAK_POOL) {
    await env.SOAK_POOL.put(tokenPoolKey, JSON.stringify(tokens), {
      httpMetadata: { contentType: 'application/json' },
      customMetadata: { runId, count: String(tokens.length) },
    });
  }

  let enqueued = 0;
  const pending: { body: SoakJobV1; contentType: 'json'; delaySeconds?: number }[] = [];
  const stepGapSec = durationSec + 15;
  for (let stepIdx = 0; stepIdx < body.steps.length; stepIdx += 1) {
    const targetConcurrent = body.steps[stepIdx];
    const jobsNeeded = Math.max(1, Math.ceil(targetConcurrent / vusPerJob));
    const delaySeconds = stepIdx * stepGapSec;
    // Disjoint slices across jobs in this step (no wrap overlap) so HOME_RATE_LIMIT
    // is keyed to distinct users. When pool ≥ concurrent VUs, each VU gets its own token.
    const vus = Math.min(vusPerJob, Math.max(1, Math.ceil(targetConcurrent / jobsNeeded)));
    const sliceSize = Math.max(1, Math.min(vus, Math.floor(tokens.length / jobsNeeded) || 1));
    for (let j = 0; j < jobsNeeded; j += 1) {
      const offset = j * sliceSize;
      const job: SoakJobV1 = {
        v: 1,
        kind: 'soak.batch',
        runId,
        step: stepIdx,
        targetConcurrent,
        vus,
        durationSec,
        thinkMs,
        targetBase: body.targetBase,
        ...(body.routes?.length ? { routes: body.routes } : {}),
        ...(useR2
          ? { tokenPoolKey, tokenOffset: offset, tokenCount: sliceSize }
          : {
              // Legacy inline path — keep under ~100 JWTs for the 128 KiB queue cap.
              tokens: Array.from({ length: Math.min(sliceSize, 100) }, (_, k) => (
                tokens[(offset + k) % tokens.length]
              )),
            }),
      };
      pending.push({ body: job, contentType: 'json', delaySeconds });
      enqueued += 1;
    }
  }
  // Index-only messages are tiny; larger batches are fine.
  const chunk = useR2 ? 25 : 4;
  for (let i = 0; i < pending.length; i += chunk) {
    await env.SOAK_JOBS.sendBatch(pending.slice(i, i + chunk));
  }
  return {
    runId,
    enqueued,
    stepGapSec,
    tokenPoolKey: useR2 ? tokenPoolKey : null,
    tokensUploaded: useR2 ? tokens.length : 0,
  };
}

const handlers = {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/health') {
      return Response.json({ ok: true, service: 'himmih-soak' });
    }
    if (url.pathname === '/start' && request.method === 'POST') {
      const auth = request.headers.get('authorization') || '';
      const expected = `Bearer ${env.SOAK_ORCHESTRATOR_SECRET}`;
      if (!env.SOAK_ORCHESTRATOR_SECRET || auth !== expected) {
        return Response.json({ error: 'unauthorized' }, { status: 401 });
      }
      let body: {
        runId?: string;
        targetBase?: string;
        tokens?: string[];
        steps?: number[];
        durationSec?: number;
        thinkMs?: number;
        vusPerJob?: number;
        routes?: Array<'feed' | 'home'>;
      };
      try {
        body = await request.json();
      } catch {
        return Response.json({ error: 'invalid json' }, { status: 400 });
      }
      const tokens = body.tokens?.length
        ? body.tokens
        : (env.SOAK_TOKENS_JSON ? JSON.parse(env.SOAK_TOKENS_JSON) as string[] : []);
      const targetBase = body.targetBase || env.SOAK_TARGET_BASE;
      if (!targetBase) return Response.json({ error: 'targetBase required' }, { status: 400 });
      if (!body.steps?.length) return Response.json({ error: 'steps required' }, { status: 400 });
      const normalized = tokens
        .map((t) => (typeof t === 'string' ? t : (t as { access_token: string }).access_token))
        .filter(Boolean);
      // Same-isolate probe via service binding: proves Worker→immigration before enqueueing.
      let selfProbe: { status: number; snip: string; tokenLen: number; via: string } | null = null;
      if (normalized[0]) {
        try {
          const headers: Record<string, string> = {
            Authorization: `Bearer ${normalized[0]}`,
            'User-Agent': SOAK_USER_AGENT,
            'Cache-Control': 'no-store',
          };
          if (env.SIGNING_SECRET) headers[SOAK_HEADER_NAME] = await mintSoakHeader(env.SIGNING_SECRET);
          const probe = await targetFetch(env, String(targetBase), '/api/home/page', {
            headers,
            signal: AbortSignal.timeout(15_000),
          });
          const text = await probe.text();
          selfProbe = {
            status: probe.status,
            snip: text.slice(0, 100),
            tokenLen: normalized[0].length,
            via: env.TARGET ? 'service-binding' : 'https',
          };
        } catch (error) {
          selfProbe = {
            status: 0,
            snip: String((error as Error).message || error).slice(0, 100),
            tokenLen: normalized[0].length,
            via: env.TARGET ? 'service-binding' : 'https',
          };
        }
      }
      if (!selfProbe || selfProbe.status !== 200) {
        return Response.json({ error: 'selfProbe failed', selfProbe }, { status: 502 });
      }
      try {
        const result = await enqueueRamp(env, {
          runId: body.runId,
          targetBase,
          tokens: normalized,
          steps: body.steps,
          durationSec: body.durationSec,
          thinkMs: body.thinkMs,
          vusPerJob: body.vusPerJob,
          routes: body.routes,
        });
        return Response.json({ ok: true, ...result, steps: body.steps, selfProbe });
      } catch (error) {
        return Response.json({ error: (error as Error).message, selfProbe }, { status: 400 });
      }
    }
    return Response.json({ error: 'not found' }, { status: 404 });
  },

  async queue(batch: MessageBatch<unknown>, env: Env): Promise<void> {
    for (const msg of batch.messages) {
      if (!isSoakJob(msg.body)) {
        msg.ack();
        continue;
      }
      try {
        const summary = await runBatch(env, msg.body);
        writeMetrics(env, msg.body, summary);
        console.log(JSON.stringify({
          msg: 'soak_batch',
          runId: msg.body.runId,
          step: msg.body.step,
          target: msg.body.targetConcurrent,
          ...summary,
        }));
        msg.ack();
      } catch (error) {
        console.error(JSON.stringify({
          msg: 'soak_batch_failed',
          reason: (error as Error).message,
        }));
        msg.retry({ delaySeconds: 15 });
      }
    }
  },
};

export default handlers;
