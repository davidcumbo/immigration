/**
 * Queued unread badge counters (bump on write, set on read): bump on write, set on read/sync.
 * The HTTP send path enqueues; unreadConsumer.ts applies to Redis/KV. The session pulse
 * only READs the counter — it never COUNTs rows in Postgres for the badge number.
 */

export const UNREAD_CHANNELS = ['messages', 'notifications'] as const;
export type UnreadChannel = (typeof UNREAD_CHANNELS)[number];

export const UNREAD_COUNTER_QUEUE_NAME = 'himmih-unread-counters';
/** Redis/KV counter kinds (must match /^[a-z_]{1,32}$/ for bumpCounter-style keys). */
export const UNREAD_COUNTER_KIND: Record<UnreadChannel, string> = Object.freeze({
  messages: 'unread_messages',
  notifications: 'unread_notifications',
});

export interface UnreadBumpMessageV1 {
  v: 1;
  kind: 'unread.bump';
  id: string;
  userId: string;
  channel: UnreadChannel;
  delta: number;
  enqueuedAt: string;
}

export interface UnreadSetMessageV1 {
  v: 1;
  kind: 'unread.set';
  id: string;
  userId: string;
  channel: UnreadChannel;
  value: number;
  enqueuedAt: string;
}

export type UnreadCounterMessageV1 = UnreadBumpMessageV1 | UnreadSetMessageV1;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_DELTA = 10_000;
const MAX_VALUE = 1_000_000;

export function isUnreadChannel(value: unknown): value is UnreadChannel {
  return typeof value === 'string' && (UNREAD_CHANNELS as readonly string[]).includes(value);
}

export function isUnreadBumpMessageV1(value: unknown): value is UnreadBumpMessageV1 {
  if (!value || typeof value !== 'object') return false;
  const m = value as UnreadBumpMessageV1;
  return (
    m.v === 1
    && m.kind === 'unread.bump'
    && typeof m.id === 'string' && UUID_RE.test(m.id)
    && typeof m.userId === 'string' && UUID_RE.test(m.userId)
    && isUnreadChannel(m.channel)
    && Number.isInteger(m.delta) && m.delta !== 0 && Math.abs(m.delta) <= MAX_DELTA
    && typeof m.enqueuedAt === 'string'
  );
}

export function isUnreadSetMessageV1(value: unknown): value is UnreadSetMessageV1 {
  if (!value || typeof value !== 'object') return false;
  const m = value as UnreadSetMessageV1;
  return (
    m.v === 1
    && m.kind === 'unread.set'
    && typeof m.id === 'string' && UUID_RE.test(m.id)
    && typeof m.userId === 'string' && UUID_RE.test(m.userId)
    && isUnreadChannel(m.channel)
    && Number.isInteger(m.value) && m.value >= 0 && m.value <= MAX_VALUE
    && typeof m.enqueuedAt === 'string'
  );
}

export function isUnreadCounterMessageV1(value: unknown): value is UnreadCounterMessageV1 {
  return isUnreadBumpMessageV1(value) || isUnreadSetMessageV1(value);
}

export function buildUnreadBumpMessage(input: {
  userId: string;
  channel: UnreadChannel;
  delta: number;
  newId?: () => string;
  now?: () => Date;
}): UnreadBumpMessageV1 {
  return {
    v: 1,
    kind: 'unread.bump',
    id: (input.newId ?? (() => crypto.randomUUID()))(),
    userId: input.userId,
    channel: input.channel,
    delta: input.delta,
    enqueuedAt: (input.now ?? (() => new Date()))().toISOString(),
  };
}

export function buildUnreadSetMessage(input: {
  userId: string;
  channel: UnreadChannel;
  value: number;
  newId?: () => string;
  now?: () => Date;
}): UnreadSetMessageV1 {
  return {
    v: 1,
    kind: 'unread.set',
    id: (input.newId ?? (() => crypto.randomUUID()))(),
    userId: input.userId,
    channel: input.channel,
    value: input.value,
    enqueuedAt: (input.now ?? (() => new Date()))().toISOString(),
  };
}
