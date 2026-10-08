/**
 * The database telling the edge a post changed: a signed POST /api/internal/db-event, exactly as
 * the pg_net trigger sends it (worker/events/dbEvents.ts, migration 20261007121000). No session —
 * the HMAC is the caller. The Worker forgets the card, schedules a pool refresh on the
 * FeedPoolRefresher Durable Object (one feed_pool_posts read per 5 s however many events arrive)
 * and queues the fan-out; with Redis unconfigured the consumer logs `skipped`.
 *
 * The secret is a fixed test value: start wrangler dev with --var DB_EVENT_SECRET:<LOAD_DB_EVENT_SECRET>.
 * 404 means the Worker has no secret (the route does not exist): a distinct outcome, not an error.
 * The step settles 6 s so the refresher's alarm has fired before the fake's counters are read.
 */
import { createHmac } from 'node:crypto';

export const name = 'db-event';
export const description = 'A post changed: signed POST /api/internal/db-event, as pg_net sends it (1 event per action)';
export const unit = Object.freeze({ label: 'db event', perAction: 1 });
/** The refresher coalesces for 5 s; let it fire before reading the fake. */
export const settleMs = 6000;
export const LOAD_DB_EVENT_SECRET = 'load-test-db-event-secret-0123456789abcdef';

/**
 * @param {number} status
 * @param {string} body
 * @returns {string | null}
 */
export function classify(status, body) {
  if (status === 404 && body.includes('Not found')) return 'webhook_off';
  return null;
}

/**
 * The header the trigger computes: t=<unix seconds>,v1=<hex HMAC-SHA256(secret, t + "." + body)>.
 * @param {string} secret
 * @param {string} body
 * @param {number} [nowMs]
 */
export function signEvent(secret, body, nowMs = Date.now()) {
  const t = Math.floor(nowMs / 1000);
  const v1 = createHmac('sha256', secret).update(`${t}.${body}`).digest('hex');
  return `t=${t},v1=${v1}`;
}

/**
 * The trigger's payload for a post that just became visible.
 * @param {string} postId
 * @param {string} authorId
 * @param {string} at   ISO time
 */
export function publishedPostEvent(postId, authorId, at) {
  return { v: 1, table: 'posts', op: 'INSERT', record: { id: postId, author_id: authorId, business_id: null, status: 'approved', created_at: at }, old_record: null, at };
}

/** @param {import('../gen.mjs').ScenarioContext} ctx */
export async function action(ctx) {
  const body = JSON.stringify(publishedPostEvent(ctx.uuid(), ctx.sub, new Date().toISOString()));
  await ctx.fetch('/api/internal/db-event', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'user-agent': 'himmih-db-events/1', 'x-himmih-signature': signEvent(LOAD_DB_EVENT_SECRET, body) },
    body,
  }, { anonymous: true, classify });
}
