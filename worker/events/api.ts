/**
 * POST /api/events/shorts — accepts a batch of Shorts engagement events and queues it.
 *
 * See worker/events/shortsEngagement.ts for why this path exists. This file is the I/O shell:
 * authentication, the rollout switch, readiness, a coarse flood limit, the enqueue and telemetry.
 *
 * ROLLOUT (no deploy needed to move between steps)
 *   ENGAGEMENT_PIPELINE          "off" (default) | "drain" | "on"
 *   ENGAGEMENT_PIPELINE_PERCENT  0–100, share of accounts routed here while "on" (default 0: a
 *                                blank or mistyped value switches the feature OFF, never on for
 *                                everyone — worker/platform/rollout.ts)
 *
 *   off    this route answers 404 PIPELINE_OFF and the player keeps calling
 *          shorts_record_engagement directly — exactly today's behaviour.
 *   on     accounts inside the percentage are accepted here; everyone else gets 404 and keeps
 *          the direct call. Raising the percentage only adds accounts.
 *   drain  the route is off again for everyone, but the queue consumer and the maintenance
 *          keep running until the queue and the delta table are empty. Rolling back is
 *          "drain", wait for both to reach zero, then "off" — nothing accepted is lost.
 *
 * READINESS. A 202 is a promise that the consumer can apply the message. The route therefore
 * also answers PIPELINE_OFF when the consumer could not: no service-role key configured, or the
 * consumer recently met a 401/404 from PostgREST (key rotated, migration not applied) and left
 * a short-lived flag in KV (worker/events/consumer.ts). Players fall back to the direct call
 * within a minute instead of filling a queue nobody can drain.
 *
 * WHAT A CALLER CAN AND CANNOT DO
 *   - The account id in the queued message comes from the verified access token, never from
 *     the body, so nobody can record engagement as someone else.
 *   - Every bound the database applies is applied here first (shortsEngagement.ts), and the
 *     database applies them again: the edge is defence in depth, not the authority.
 *   - The flood limit here is deliberately coarse (Cloudflare's rate-limit binding counts per
 *     location and settles asynchronously). The exact per-account budget is still the one in
 *     shorts_check_rate_limit_at, enforced by the batch function per Short.
 *   - Telemetry (Analytics Engine) is written only AFTER the queue accepted the batch, and only
 *     for Shorts whose shared playback facts are in the cache — a viewer necessarily minted a
 *     playback token before watching, so a Short nobody could play leaves no point. A retried
 *     batch is never double-written, and a made-up Short id writes nothing.
 */

import {
  ENGAGEMENT_LIMITS,
  buildEngagementMessage,
  engagementDataPoints,
  parseShortEngagementBody,
  type EngagementMessageV1,
  type ShortEngagementItem,
} from './shortsEngagement';
import { isEngagementHealthFlag } from './consumer';
import { inRollout, parseRolloutPercent } from '../platform/rollout';
import { cacheGet } from '../cache/cache';
import { cacheKeys } from '../cache/keys';
import type { RedisEnv } from '../cache/redis';
import { isPlaybackFact } from '../cache/playback';

export type EngagementPipelineMode = 'off' | 'drain' | 'on';

export interface EngagementEnv extends RedisEnv {
  ENGAGEMENT_PIPELINE?: string;
  ENGAGEMENT_PIPELINE_PERCENT?: string;
  /** Producer binding for queue `himmih-engagement`. Absent = the route is off. */
  ENGAGEMENT_QUEUE?: Queue<EngagementMessageV1>;
  /** Analytics Engine dataset `himmih_engagement`. Optional: raw events are telemetry. */
  ENGAGEMENT_EVENTS?: AnalyticsEngineDataset;
  /** Cloudflare rate-limit binding (per location, coarse). Optional. */
  ENGAGEMENT_RATE_LIMIT?: RateLimit;
  /** The consumer's credential. Without it nothing queued can be applied: the route is off. */
  SUPABASE_SERVICE_ROLE_KEY?: string;
}

export interface EngagementDeps {
  getBearerToken(request: Request): string | null;
  getUserId(token: string | null): Promise<string | null>;
  readBoundedJson<T>(request: Request, maxBytes: number): Promise<T>;
  json(data: unknown, status?: number, extra?: Record<string, string>): Response;
  now?: () => Date;
  newId?: () => string;
}

export const ENGAGEMENT_ROUTE = '/api/events/shorts';
const ROLLOUT_FEATURE = 'engagement-pipeline';
/** How often one isolate re-reads the consumer's health flag from KV. */
export const HEALTH_RECHECK_MS = 60_000;

export function parseEngagementMode(raw: string | undefined): EngagementPipelineMode {
  const value = raw?.trim().toLowerCase();
  return value === 'on' || value === 'drain' ? value : 'off';
}

/** Whether this account's events go through the queue right now (configuration and cohort). */
export function engagementPipelineServes(env: EngagementEnv, userId: string): boolean {
  if (parseEngagementMode(env.ENGAGEMENT_PIPELINE) !== 'on' || !env.ENGAGEMENT_QUEUE || !env.SUPABASE_SERVICE_ROLE_KEY) return false;
  return inRollout(ROLLOUT_FEATURE, userId, parseRolloutPercent(env.ENGAGEMENT_PIPELINE_PERCENT, 0));
}

let healthCheckedAt = 0;
let unhealthyUntil = 0;

/** Test-only. */
export function resetEngagementHealthMemo(): void {
  healthCheckedAt = 0;
  unhealthyUntil = 0;
}

/** True while the consumer reports it cannot apply messages (flag in KV, re-read once a minute per isolate). */
export async function engagementPipelineUnhealthy(env: EngagementEnv, now: number = Date.now()): Promise<boolean> {
  if (now < unhealthyUntil) return true;
  if (now - healthCheckedAt < HEALTH_RECHECK_MS) return false;
  healthCheckedAt = now;
  const flag = await cacheGet(env, cacheKeys.engagementHealth(), isEngagementHealthFlag, 'engagement_health');
  if (flag) unhealthyUntil = now + HEALTH_RECHECK_MS;
  return flag !== null;
}

function cloudflareCountry(request: Request): string | null {
  const cf = (request as Request & { cf?: { country?: unknown } }).cf;
  return typeof cf?.country === 'string' ? cf.country : null;
}

/** The items whose Short has a cached, playable fact — the only ones telemetry is written for. */
async function itemsWithPlaybackFacts(env: EngagementEnv, items: readonly ShortEngagementItem[]): Promise<ShortEngagementItem[]> {
  const facts = await Promise.all(items.map((item) => cacheGet(env, cacheKeys.shortPlayback(item.short_id), isPlaybackFact, 'short_playback')));
  return items.filter((_, index) => facts[index]?.playable === true);
}

export async function handleShortsEngagementIngest(
  request: Request,
  env: EngagementEnv,
  deps: EngagementDeps,
): Promise<Response> {
  const token = deps.getBearerToken(request);
  const userId = await deps.getUserId(token);
  if (!userId) return deps.json({ error: 'Invalid or expired session.', code: 'UNAUTHORIZED' }, 401);

  // Off, draining, not ready, or this account is outside the rollout: the player falls back to
  // the direct RPC on this exact code, so 404 here is "use the old path", not an error.
  if (!engagementPipelineServes(env, userId) || (await engagementPipelineUnhealthy(env, (deps.now ?? (() => new Date()))().getTime()))) {
    return deps.json({ error: 'Engagement pipeline is not enabled.', code: 'PIPELINE_OFF' }, 404);
  }

  if (env.ENGAGEMENT_RATE_LIMIT) {
    try {
      const { success } = await env.ENGAGEMENT_RATE_LIMIT.limit({ key: `engagement:${userId}` });
      if (!success) {
        return deps.json(
          { error: 'Too many engagement batches.', code: 'RATE_LIMITED', retryAfterSeconds: 60 },
          429,
          { 'Retry-After': '60' },
        );
      }
    } catch {
      // Telemetry is the first thing to give up under pressure, but a broken limiter must not
      // become an outage either: the database still enforces the exact per-account budget.
    }
  }

  let body: unknown;
  try {
    body = await deps.readBoundedJson<unknown>(request, ENGAGEMENT_LIMITS.maxBodyBytes);
  } catch (error) {
    const tooLarge = error instanceof RangeError;
    return deps.json(
      { error: tooLarge ? 'Request body too large.' : 'Invalid request body.', code: 'INVALID_INPUT' },
      tooLarge ? 413 : 400,
    );
  }

  const parsed = parseShortEngagementBody(body);
  if (!parsed.ok) return deps.json({ error: parsed.error, code: 'INVALID_INPUT' }, 400);

  const message = buildEngagementMessage({
    userId,
    clientId: parsed.clientId,
    items: parsed.items,
    now: (deps.now ?? (() => new Date()))(),
    newId: deps.newId ?? (() => crypto.randomUUID()),
  });

  try {
    await env.ENGAGEMENT_QUEUE!.send(message, { contentType: 'json' });
  } catch (error) {
    // The queue refused (throughput or backlog limit) or is unreachable. Not a reason to send
    // the batch to the database directly — that is the load this path exists to keep away
    // from it at exactly the wrong moment. The player retries once later, then drops it.
    console.error(JSON.stringify({ msg: 'engagement_enqueue_failed', reason: (error as Error)?.name ?? 'unknown' }));
    return deps.json(
      { error: 'Engagement queue unavailable.', code: 'QUEUE_UNAVAILABLE', retryAfterSeconds: 30 },
      503,
      { 'Retry-After': '30' },
    );
  }

  // Telemetry last: only once the batch is queued (a retried 503 is never written twice), and
  // only for Shorts the viewer could actually play (their facts are in the shared cache).
  if (env.ENGAGEMENT_EVENTS) {
    try {
      const telemetry = await itemsWithPlaybackFacts(env, parsed.items);
      for (const point of engagementDataPoints(telemetry, cloudflareCountry(request))) {
        env.ENGAGEMENT_EVENTS.writeDataPoint(point);
      }
    } catch {
      // Raw telemetry is best-effort; the counted facts already travel in the queued message.
    }
  }

  return deps.json({ accepted: true, id: message.id, events: parsed.eventCount }, 202);
}
