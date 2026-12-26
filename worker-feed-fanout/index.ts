/**
 * immigration-feed-fanout — build-only side of the feed (fan-out on write).
 *
 *   POST /api/internal/db-event  → feed part handled here; every other kind is
 *                                   forwarded unchanged to `immigration`
 *   queue himmih-feed-events     → consumeFeedEventBatch (fan-out on write)
 *   crons every 2 and every 5 minutes → feed Redis jobs + pool refresh (GATED — see below)
 *   Durable Object               → FeedPoolRefresher (one global object)
 *
 * Ownership split, Phase 1 (ADR 0001): this Worker OWNS the fan-out. The code
 * lives in worker/events/ and worker/feed/ and is imported here (shared, single
 * source of truth — not copied).
 *
 * WHY THE DB-EVENT ROUTE IS SPLIT BY KIND. Posts are written straight from the
 * browser to PostgREST; the Worker only learns about them via Postgres trigger
 * → pg_net → this route. The same route also carries unread_bump, push,
 * auth_deny and session_pulse events, whose handlers (and push sender) live in
 * `immigration`. This Worker verifies the HMAC signature itself, applies the
 * feed events (tables `posts` / `turismo_posts`), and forwards anything else
 * unchanged to `immigration` over the API service binding — which re-verifies
 * the signature and answers exactly as it does today. No event kind is lost,
 * and no push/unread/auth behaviour moves in this PR.
 *
 * CUTOVER GATES (ADR 0001 §7):
 * - Queue: `himmih-feed-events` has ONE consumer. Deploying this Worker
 *   reassigns the consumer from `immigration` to here — verify in the dashboard
 *   after the first deploy. The DLQ (`himmih-feed-events-dlq`) is untouched.
 * - Crons: gated by FEED_FANOUT_OWNER (default "off"). While off, scheduled()
 *   does nothing and the feed jobs keep running only in `immigration`. Flip it
 *   to "on" ONLY in the same change that removes the feed jobs from
 *   immigration's scheduled() — running them in both Workers would double-run
 *   FYP/flush. Classify is NOT moved here in Phase 1: runFeedRedisJobs runs
 *   without runClassifyPrompt (classify → "noop"), because the glm prompt
 *   builder lives inline in worker/index.ts's scheduled() and has not been
 *   extracted yet; classify keeps running in `immigration` until then.
 * - The FeedPoolRefresher Durable Object is owned by THIS Worker now. Its
 *   identity is per-script, so after cutover the old global object in
 *   `immigration` is orphaned; the 5-minute cron remains the safety net.
 *
 * Secrets in this Worker: SUPABASE_SERVICE_ROLE_KEY (fan-out RPCs + counter
 * flush) and DB_EVENT_SECRET (HMAC). No anon key is needed here — the fan-out
 * never calls PostgREST as a user.
 */

import {
  applyDbEvent,
  DB_EVENT_MAX_BODY_BYTES,
  DB_EVENT_MIN_SECRET_LENGTH,
  DB_EVENT_ROUTE,
  parseDbEvent,
  verifyDbEventSignature,
} from '../worker/events/dbEvents';
import { consumeFeedEventBatch, FEED_QUEUE_NAME } from '../worker/events/feedConsumer';
import { refreshFeedPools, type LeavesEnv } from '../worker/feed/leaves';
import { runFeedRedisJobs } from '../worker/feed/feedJobs';
import { FEED_FLUSH_RPC, type CounterFlushRow } from '../worker/feed/flushCounters';

export { FeedPoolRefresher } from '../worker/feed/refresher';

export interface FeedFanoutEnv extends LeavesEnv {
  /** HMAC secret for POST /api/internal/db-event (min 32 chars, else the route 404s). */
  DB_EVENT_SECRET?: string;
  /** Producer binding for queue `himmih-feed-events`. */
  FEED_QUEUE?: Queue;
  /** The pool refresher Durable Object (this Worker's own global object). */
  FEED_REFRESHER?: DurableObjectNamespace;
  /** Service binding back to `immigration` — non-feed db-event kinds go there. */
  API: Fetcher;
  /** Cutover gate for the cron jobs. "off" until the cutover PR (ADR 0001 §7). */
  FEED_FANOUT_OWNER?: string;
  HOME_AGGREGATOR?: string;
  FEED_FYP_BUILDER?: string;
  FEED_COUNTER_FLUSH?: string;
  FEED_REDIS_BLEND?: string;
}

function json(data: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'Cross-Origin-Resource-Policy': 'same-site',
      ...extra,
    },
  });
}

async function readBoundedBody(request: Request, maxBytes: number): Promise<Uint8Array> {
  const buf = await request.arrayBuffer();
  if (buf.byteLength > maxBytes) throw new RangeError('Request body too large.');
  return new Uint8Array(buf);
}

/**
 * Service-role RPC, copied from worker/index.ts's callServiceRoleRpc (the only
 * caller of the flush RPC). The flush RPC name lives in worker/feed/flushCounters.ts.
 * Failures are logged (status + row count, never a secret) and reported as 0 applied.
 */
async function callServiceRoleRpc(
  fn: string,
  args: Record<string, unknown>,
  env: FeedFanoutEnv,
): Promise<{ ok: boolean; status: number; data: unknown }> {
  const r = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
      apikey: env.SUPABASE_SERVICE_ROLE_KEY as string,
    },
    body: JSON.stringify(args),
    signal: AbortSignal.timeout(10_000),
  });
  const data: unknown = await r.json().catch(() => ({}));
  if (!r.ok) console.error(`${fn} (service_role) failed:`, r.status, data);
  return { ok: r.ok, status: r.status, data };
}

function fanoutOwnerOn(env: FeedFanoutEnv): boolean {
  return (env.FEED_FANOUT_OWNER ?? 'off').trim().toLowerCase() === 'on';
}

/**
 * POST /api/internal/db-event, feed part only.
 *
 * Mirrors handleDbEvent (worker/events/dbEvents.ts) for the feed kinds, and
 * forwards everything else to `immigration`:
 *   - no/short secret → 404 (the route does not exist, as in the monolith);
 *   - body > 16 KB → 413; bad signature / replay → 401;
 *   - a parsed feed event (posts / turismo_posts) → applyDbEvent (invalidate
 *     the card, schedule the pool refresh, enqueue the fan-out) → 200;
 *   - anything else → forward the original request unchanged to `immigration`,
 *     which answers it exactly as it does today (unread_bump, push, auth_deny,
 *     session_pulse, and malformed bodies → 400).
 */
async function handleFeedDbEvent(request: Request, env: FeedFanoutEnv): Promise<Response> {
  const secret = env.DB_EVENT_SECRET;
  if (!secret || secret.length < DB_EVENT_MIN_SECRET_LENGTH) {
    return json({ error: 'Not found.' }, 404);
  }

  let raw: Uint8Array;
  try {
    raw = await readBoundedBody(request, DB_EVENT_MAX_BODY_BYTES);
  } catch (error) {
    const tooLarge = error instanceof RangeError;
    return json({ error: tooLarge ? 'Request body too large.' : 'Invalid request body.' }, tooLarge ? 413 : 400);
  }
  const body = new TextDecoder().decode(raw);
  const nowSeconds = Math.floor(Date.now() / 1000);
  if (!(await verifyDbEventSignature(secret, request.headers.get('X-Himmih-Signature'), body, nowSeconds))) {
    return json({ error: 'Invalid signature.' }, 401);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return json({ error: 'Invalid request body.' }, 400);
  }

  const event = parseDbEvent(parsed);
  if (!event) {
    // Not a feed event — forward unchanged to immigration, which owns the other
    // kinds. The body is rebuilt from the bytes already read, with the same
    // headers (including X-Himmih-Signature), so immigration re-verifies it.
    return env.API.fetch(
      new Request(request.url, {
        method: 'POST',
        headers: request.headers,
        body: raw,
      }),
    );
  }

  // applyDbEvent only touches the feed slice of DbEventsEnv (LeavesEnv +
  // FEED_QUEUE + FEED_REFRESHER); the cast documents that this Worker does not
  // carry the push/unread envs the full DbEventsEnv type requires.
  const outcome = await applyDbEvent(
    env as unknown as Parameters<typeof applyDbEvent>[0],
    event,
    { now: Date.now, newId: () => crypto.randomUUID() },
  );
  console.log(JSON.stringify({
    msg: 'db_event',
    table: event.table,
    op: event.op,
    refresh: outcome.refresh.status,
    queued: outcome.queued,
    invalidated: outcome.invalidated.length,
  }));
  return json({ ok: true, ...outcome }, 200);
}

async function runFeedJobsTick(env: FeedFanoutEnv, ctx: ExecutionContext): Promise<void> {
  if ((env.HOME_AGGREGATOR ?? 'off').trim().toLowerCase() === 'off') return;
  const applyFlushRows = env.SUPABASE_SERVICE_ROLE_KEY
    ? async (rows: CounterFlushRow[]): Promise<number> => {
        const answer = await callServiceRoleRpc(FEED_FLUSH_RPC, { p_rows: rows }, env);
        if (!answer.ok) {
          console.error(JSON.stringify({
            msg: 'feed_flush_rpc_error',
            status: answer.status,
            body: answer.data,
            rows: rows.length,
          }));
          return 0;
        }
        const applied = typeof answer.data === 'number' ? answer.data : 0;
        if (applied === 0 && rows.length > 0) {
          console.error(JSON.stringify({ msg: 'feed_flush_applied_zero', rows: rows.length }));
        }
        return applied;
      }
    : undefined;
  // No runClassifyPrompt in Phase 1 (ADR 0001): classify reports "noop" and
  // keeps running in immigration until the glm prompt is extracted.
  ctx.waitUntil(
    runFeedRedisJobs(env, { applyFlushRows }).then(
      (outcome) => console.log(JSON.stringify({ msg: 'feed_redis_jobs', ...outcome })),
      (error) => console.error('Feed Redis jobs failed:', (error as Error)?.message),
    ),
  );
}

export default {
  async fetch(request: Request, env: FeedFanoutEnv, _ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === DB_EVENT_ROUTE && request.method === 'POST') {
      return handleFeedDbEvent(request, env);
    }
    return json({ error: 'Not found.' }, 404);
  },

  async queue(batch: MessageBatch<unknown>, env: FeedFanoutEnv): Promise<void> {
    if (batch.queue === FEED_QUEUE_NAME) {
      // FeedFanoutEnv extends LeavesEnv, which extends EdgeTransportEnv, so it
      // satisfies FanoutEnv (EdgeTransportEnv + service-role key, optional).
      await consumeFeedEventBatch(batch, env);
      return;
    }
    // Any other queue bound here by mistake: retry, so it lands in the DLQ
    // after max_retries instead of being silently dropped (same as immigration).
    for (const message of batch.messages) message.retry({ delaySeconds: 300 });
  },

  async scheduled(event: ScheduledEvent, env: FeedFanoutEnv, ctx: ExecutionContext): Promise<void> {
    // Gated cutover (ADR 0001 §7): while FEED_FANOUT_OWNER is off, the feed
    // jobs keep running only in immigration. Do not remove this gate without
    // removing the feed jobs from immigration's scheduled() in the same change.
    if (!fanoutOwnerOn(env)) return;
    if ((env.HOME_AGGREGATOR ?? 'off').trim().toLowerCase() === 'off') return;

    if (event.cron === '*/2 * * * *') {
      await runFeedJobsTick(env, ctx);
      return;
    }
    // */5: pool refresh (safety net for the Refresher) + feed Redis jobs.
    ctx.waitUntil(
      refreshFeedPools(env).then(
        (outcome) => console.log(JSON.stringify({ msg: 'feed_pools_refresh', ...outcome })),
        (error) => console.error('Feed pools refresh failed:', (error as Error)?.message),
      ),
    );
    await runFeedJobsTick(env, ctx);
  },
};
