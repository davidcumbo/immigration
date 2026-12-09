/**
 * GET/POST /api/session/unread-count — precomputed badge totals (Redis/KV via himmih-unread-counters).
 *
 * GET  → read the counters (no Postgres). Missing keys answer 0.
 * POST → enqueue absolute sets after mark-read / inbox sync.
 *
 * Unread badges do not use session_pulse. Compliance and next_session have their own client paths.
 */

import { readUnreadCounterPair } from '../cache/unreadCounters';
import type { RedisEnv } from '../cache/redis';
import {
  buildUnreadSetMessage,
  isUnreadChannel,
  type UnreadChannel,
} from '../events/unreadCounter';

export const SESSION_UNREAD_COUNT_ROUTE = '/api/session/unread-count';
const MAX_VALUE = 1_000_000;
const BODY_CAP = 512;

export interface UnreadCountEnv extends RedisEnv {
  UNREAD_COUNTER_QUEUE?: Queue;
  UNREAD_COUNTER_PIPELINE?: string;
}

export interface UnreadCountDeps {
  getBearerToken(request: Request): string | null;
  getUserId(token: string): Promise<string | null>;
  readBoundedJson<T>(request: Request, maxBytes: number): Promise<T>;
  json(data: unknown, status?: number, headers?: Record<string, string>): Response;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function unreadCounterPipelineOn(env: UnreadCountEnv): boolean {
  return (env.UNREAD_COUNTER_PIPELINE ?? 'on').trim().toLowerCase() === 'on' && !!env.UNREAD_COUNTER_QUEUE;
}

function parseCount(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > MAX_VALUE) return null;
  return value;
}

async function verifiedUser(
  request: Request,
  env: UnreadCountEnv,
  deps: UnreadCountDeps,
): Promise<{ userId: string } | Response> {
  if (!unreadCounterPipelineOn(env)) {
    return deps.json({ error: 'Not found.', code: 'UNREAD_COUNTER_OFF' }, 404);
  }
  const token = deps.getBearerToken(request);
  if (!token) return deps.json({ error: 'Invalid or expired session.', code: 'UNAUTHORIZED' }, 401);
  const userId = await deps.getUserId(token);
  if (!userId || !UUID_RE.test(userId)) {
    return deps.json({ error: 'Invalid or expired session.', code: 'UNAUTHORIZED' }, 401);
  }
  return { userId };
}

/** GET: badge totals from the edge store only. */
export async function handleSessionUnreadCountGet(
  request: Request,
  env: UnreadCountEnv,
  deps: UnreadCountDeps,
): Promise<Response> {
  const auth = await verifiedUser(request, env, deps);
  if (auth instanceof Response) return auth;
  const pair = await readUnreadCounterPair(env, auth.userId);
  return deps.json({
    messages: pair.unread_messages_count ?? 0,
    notifications: pair.unread_notifications_count ?? 0,
  });
}

/** POST: enqueue absolute sets. */
export async function handleSessionUnreadCountPost(
  request: Request,
  env: UnreadCountEnv,
  deps: UnreadCountDeps,
): Promise<Response> {
  const auth = await verifiedUser(request, env, deps);
  if (auth instanceof Response) return auth;
  const { userId } = auth;

  let body: Record<string, unknown>;
  try {
    body = await deps.readBoundedJson<Record<string, unknown>>(request, BODY_CAP);
  } catch (error) {
    return deps.json(
      { error: error instanceof RangeError ? 'Request body too large.' : 'Invalid request body.', code: 'INVALID_INPUT' },
      error instanceof RangeError ? 413 : 400,
    );
  }

  const jobs: { channel: UnreadChannel; value: number }[] = [];
  if ('messages' in body) {
    const value = parseCount(body.messages);
    if (value == null) return deps.json({ error: 'Invalid messages count.', code: 'INVALID_INPUT' }, 400);
    jobs.push({ channel: 'messages', value });
  }
  if ('notifications' in body) {
    const value = parseCount(body.notifications);
    if (value == null) return deps.json({ error: 'Invalid notifications count.', code: 'INVALID_INPUT' }, 400);
    jobs.push({ channel: 'notifications', value });
  }
  if (jobs.length === 0) {
    return deps.json({ error: 'Provide messages and/or notifications.', code: 'INVALID_INPUT' }, 400);
  }

  try {
    await Promise.all(
      jobs.map((job) => {
        const message = buildUnreadSetMessage({ userId, channel: job.channel, value: job.value });
        if (!isUnreadChannel(message.channel)) throw new Error('invalid_channel');
        return env.UNREAD_COUNTER_QUEUE!.send(message, { contentType: 'json' });
      }),
    );
  } catch (error) {
    console.error(JSON.stringify({
      msg: 'unread_counter_enqueue_failed',
      err: String((error as Error)?.message || error).slice(0, 200),
    }));
    return deps.json({ error: 'Could not queue unread update.', code: 'SERVER_ERROR' }, 503);
  }

  return deps.json({ ok: true, queued: jobs.map((j) => j.channel) });
}

/** @deprecated use handleSessionUnreadCountPost — kept name for existing imports. */
export const handleSessionUnreadCount = handleSessionUnreadCountPost;
