/**
 * `kind: "unread_bump"` on the database event channel: a new unread notification row
 * was inserted (migration unread_counter_notification_bump). The Worker enqueues
 * himmih-unread-counters so the Feed/Navbar digit rises without COUNT(*) or session pulse.
 *
 * Ids only — never title/body. Signature already verified by handleDbEvent.
 */

import { buildUnreadBumpMessage, isUnreadChannel, type UnreadChannel } from './unreadCounter';

export const UNREAD_BUMP_EVENT_KIND = 'unread_bump';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface UnreadBumpEvent {
  userId: string;
  channel: UnreadChannel;
  delta: number;
}

export function isUnreadBumpEventBody(body: unknown): boolean {
  return Boolean(body) && typeof body === 'object' && (body as { kind?: unknown }).kind === UNREAD_BUMP_EVENT_KIND;
}

export function parseUnreadBumpEvent(body: unknown): UnreadBumpEvent | null {
  if (!isUnreadBumpEventBody(body)) return null;
  const raw = body as Record<string, unknown>;
  if (raw.v !== 1) return null;
  const userId = typeof raw.user_id === 'string' && UUID_RE.test(raw.user_id) ? raw.user_id.toLowerCase() : null;
  const channel = typeof raw.channel === 'string' && isUnreadChannel(raw.channel) ? raw.channel : null;
  const delta = typeof raw.delta === 'number' && Number.isInteger(raw.delta) && raw.delta !== 0 && Math.abs(raw.delta) <= 100
    ? raw.delta
    : null;
  if (!userId || !channel || delta == null) return null;
  return { userId, channel, delta };
}

export interface UnreadBumpQueueEnv {
  UNREAD_COUNTER_QUEUE?: Queue;
  UNREAD_COUNTER_PIPELINE?: string;
}

export function unreadBumpPipelineOn(env: UnreadBumpQueueEnv): boolean {
  return (env.UNREAD_COUNTER_PIPELINE ?? 'on').trim().toLowerCase() === 'on' && !!env.UNREAD_COUNTER_QUEUE;
}

/** Enqueue the bump. Returns whether a message was sent. */
export async function applyUnreadBumpEvent(
  env: UnreadBumpQueueEnv,
  event: UnreadBumpEvent,
): Promise<{ queued: boolean }> {
  if (!unreadBumpPipelineOn(env)) return { queued: false };
  const message = buildUnreadBumpMessage({
    userId: event.userId,
    channel: event.channel,
    delta: event.delta,
  });
  await env.UNREAD_COUNTER_QUEUE!.send(message, { contentType: 'json' });
  return { queued: true };
}
