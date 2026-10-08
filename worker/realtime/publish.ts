/**
 * Fan-out from the main Worker to the hub's shards — the "publish" half of the chat hub.
 *
 *   route inserts the row (JWT, RLS, rate limits, compliance) ─▶ 2xx with the row ─▶ response
 *                                                                        └─▶ ctx.waitUntil(publishChatEvent)
 *
 * Always AFTER the database accepted the message and after the HTTP response: a publish never
 * delays a send and never fabricates a message that does not exist. A group goes to every shard
 * of its room (the plan from KV, mirrored by the coordinator; the previous shard set too while a
 * change is fresh — worker/realtime/routing.ts); a pair goes to both participants' mailboxes. A
 * shard that could not be reached is retried through the `himmih-chat-hub` queue, which the
 * realtime Worker consumes; a client that missed the frame sees the gap on its next event or on
 * reconnect (durable heads) and reads it from the history route.
 *
 * Nothing here reads Postgres per message. The one read a publish may cause — the sender's
 * display name, so a room of a thousand tabs does not look it up a thousand times — is a
 * profiles row as the sender, cached in KV for ten minutes.
 */

import { cacheGet, cacheSet } from '../cache/cache';
import { cacheKeys } from '../cache/keys';
import type { RedisEnv } from '../cache/redis';
import { TTL } from '../cache/ttl';
import { parseRolloutMode, type RolloutMode } from '../platform/rollout';
import { callUserSelect, type SupabaseRpcEnv } from '../supabaseRpc';
import {
  EVENT_BODY_MAX_CHARS, groupConversation, isChatMessageEvent, pairConversation, type ChatMessageEvent, type ChatTable,
} from '../../src/lib/chatHub/protocol';
import { shardNamespace } from './coordinator';
import { coordinatorObjectName, DEFAULT_PLAN, isShardPlan, SHARD_TARGET_DEFAULT, shardObjectName, targetsFor, type ShardPlan } from './routing';
import { HUB_HEADER } from './shard';

export interface ChatRetryMessageV1 {
  v: 1;
  kind: 'chat.publish_retry';
  event: ChatMessageEvent;
  targets: ShardTarget[];
}

export interface ShardTarget { channel: string; index: number }

export interface PublishEnv extends RedisEnv, SupabaseRpcEnv {
  CHAT_SHARD?: DurableObjectNamespace;
  CHAT_COORDINATOR?: DurableObjectNamespace;
  CHAT_HUB_RETRY?: Queue<ChatRetryMessageV1>;
  CHAT_METRICS?: AnalyticsEngineDataset;
  /** "off" | "shadow" (publish, issue no tickets) | "on". */
  CHAT_HUB?: string;
  CHAT_HUB_JURISDICTION?: string;
  CHAT_HUB_SHARD_TARGET?: string;
}

export const PUBLISH_TIMEOUT_MS = 2_000;
/** How long one isolate trusts a room's plan before re-reading KV. */
const PLAN_MEMO_MS = 30_000;
/** How often one isolate may ask a room's coordinator to grow. */
const GROW_MEMO_MS = 10_000;
const CHANNEL_RE = /^(group|user):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function chatHubMode(env: Pick<PublishEnv, 'CHAT_HUB'>): RolloutMode {
  return parseRolloutMode(env.CHAT_HUB);
}

export function isChatRetryMessageV1(value: unknown): value is ChatRetryMessageV1 {
  if (typeof value !== 'object' || value === null) return false;
  const m = value as Record<string, unknown>;
  return m.v === 1 && m.kind === 'chat.publish_retry' && isChatMessageEvent(m.event)
    && Array.isArray(m.targets) && m.targets.length > 0 && m.targets.length <= 512
    && m.targets.every((t) => typeof t === 'object' && t !== null
      && typeof (t as ShardTarget).channel === 'string' && CHANNEL_RE.test((t as ShardTarget).channel)
      && Number.isInteger((t as ShardTarget).index) && (t as ShardTarget).index >= 0);
}

// ── Row → event ─────────────────────────────────────────────────────────────────────────────

const str = (value: unknown): string | null => (typeof value === 'string' ? value : null);
const uuid = (value: unknown): string | null => (typeof value === 'string' && /^[0-9a-f-]{36}$/i.test(value) ? value.toLowerCase() : null);

/**
 * The event for one inserted row. Null when the row carries no sequence (a key could not be
 * formed; nothing to order by, nothing to publish). The group id may come from the route when
 * the row only names a topic.
 */
export function chatEventFromRow(table: ChatTable, row: Record<string, unknown>, options: { senderName?: string | null; groupId?: string | null } = {}): ChatMessageEvent | null {
  const seq = row.sequence;
  const id = uuid(row.id);
  const at = str(row.created_at);
  if (typeof seq !== 'number' || !Number.isInteger(seq) || seq < 1 || !id || !at) return null;
  const sender = uuid(row.sender_id);
  const cut = (text: string | null): { body: string | null; trunc?: true } => {
    if (text === null) return { body: null };
    return text.length > EVENT_BODY_MAX_CHARS ? { body: text.slice(0, EVENT_BODY_MAX_CHARS), trunc: true } : { body: text };
  };

  if (table === 'messages') {
    const groupId = uuid(row.group_id) ?? uuid(options.groupId);
    if (!groupId) return null;
    const anonymous = row.is_anonymous === true;
    if (!anonymous && !sender) return null;
    const type = str(row.type);
    return {
      t: 'msg', v: 1, conv: groupConversation(groupId), table, seq, id, at,
      from: anonymous ? { anon: true } : { id: sender!, name: options.senderName ?? null },
      to: null,
      topic: uuid(row.topic_id),
      kind: type === 'image' || type === 'audio' ? type : 'text',
      ...cut(str(row.text)),
      media: str(row.media_url),
      reply: uuid(row.reply_to),
    };
  }

  const receiver = uuid(row.receiver_id);
  if (!sender || !receiver) return null;
  const base = { t: 'msg' as const, v: 1 as const, conv: pairConversation(sender, receiver), table, seq, id, at, from: { id: sender, name: options.senderName ?? null }, to: receiver, topic: null };
  if (table === 'direct_messages') {
    return {
      ...base, kind: 'text', ...cut(str(row.content)), media: null, reply: null,
      biz: uuid(row.business_id), acc: uuid(row.accommodation_id), story: uuid(row.story_id), storyPreview: str(row.story_preview_url),
    };
  }
  const image = str(row.image_url);
  return { ...base, kind: image ? 'image' : 'text', ...cut(str(row.message)), media: image, reply: uuid(row.reply_to_id) };
}

/** The channels an event is delivered on: the room, or both mailboxes of a pair. */
export function channelsFor(event: ChatMessageEvent): string[] {
  if (event.conv.startsWith('group:')) return [event.conv];
  const [, a, b] = event.conv.split(':');
  return [`user:${a}`, `user:${b}`];
}

// ── Plans ───────────────────────────────────────────────────────────────────────────────────

const planMemo = new Map<string, { plan: ShardPlan; at: number }>();
const growMemo = new Map<string, number>();

/** Test-only. */
export function resetPublishMemo(): void {
  planMemo.clear();
  growMemo.clear();
}

/** A room's shard plan: isolate memory (30 s) → KV (mirrored by the coordinator) → the default. */
export async function roomPlan(env: PublishEnv, channel: string, now: number = Date.now()): Promise<ShardPlan> {
  if (!channel.startsWith('group:')) return { ...DEFAULT_PLAN };
  const memo = planMemo.get(channel);
  if (memo && now - memo.at < PLAN_MEMO_MS) return memo.plan;
  const groupId = channel.slice('group:'.length);
  const plan = (await cacheGet(env, cacheKeys.chatRoomPlan(groupId), isShardPlan, 'chat_room_plan')) ?? { ...DEFAULT_PLAN };
  planMemo.set(channel, { plan, at: now });
  return plan;
}

// ── The fan-out ─────────────────────────────────────────────────────────────────────────────

export interface FanoutResult {
  delivered: ShardTarget[];
  failed: ShardTarget[];
  /** Sockets each reached shard reported, so a crowded room can be grown. */
  connections: Map<string, number>;
}

export async function publishToTargets(env: PublishEnv, event: ChatMessageEvent, targets: readonly ShardTarget[]): Promise<FanoutResult> {
  const result: FanoutResult = { delivered: [], failed: [], connections: new Map() };
  const ns = shardNamespace(env);
  if (!ns) { result.failed.push(...targets); return result; }
  const body = JSON.stringify({ events: [event] });
  const outcomes = await Promise.allSettled(targets.map((target) =>
    ns.get(ns.idFromName(shardObjectName(target.channel, target.index))).fetch('https://chat-shard.internal/publish', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', [HUB_HEADER]: 'worker', 'x-chat-channel': target.channel, 'x-chat-shard': String(target.index) },
      body,
      signal: AbortSignal.timeout(PUBLISH_TIMEOUT_MS),
    })));
  await Promise.all(outcomes.map(async (outcome, i) => {
    const target = targets[i];
    if (outcome.status !== 'fulfilled' || !outcome.value.ok) {
      if (outcome.status === 'fulfilled') await outcome.value.body?.cancel().catch(() => undefined);
      result.failed.push(target);
      return;
    }
    result.delivered.push(target);
    const reply = await outcome.value.json().catch(() => null) as { connections?: unknown } | null;
    if (typeof reply?.connections === 'number') result.connections.set(`${target.channel}:${target.index}`, reply.connections);
  }));
  return result;
}

export interface PublishOutcome {
  status: 'off' | 'published' | 'unavailable';
  targets: number;
  failed: number;
  queued: boolean;
}

/** Publishes one event to every shard it belongs on; failures go to the retry queue. */
export async function publishChatEvent(env: PublishEnv, event: ChatMessageEvent, now: number = Date.now()): Promise<PublishOutcome> {
  if (chatHubMode(env) === 'off') return { status: 'off', targets: 0, failed: 0, queued: false };
  const startedAt = now;
  const targets: ShardTarget[] = [];
  for (const channel of channelsFor(event)) {
    const plan = await roomPlan(env, channel, now);
    for (const index of targetsFor(plan, now)) targets.push({ channel, index });
  }
  const result = await publishToTargets(env, event, targets);
  let queued = false;
  if (result.failed.length > 0 && env.CHAT_HUB_RETRY) {
    try {
      await env.CHAT_HUB_RETRY.send({ v: 1, kind: 'chat.publish_retry', event, targets: result.failed }, { contentType: 'json' });
      queued = true;
    } catch (error) {
      console.error(JSON.stringify({ msg: 'chat_publish_retry_enqueue_failed', reason: (error as Error)?.name ?? 'unknown' }));
    }
  }
  await considerGrowth(env, result, now);
  recordPublish(env, event.table, targets.length, result.failed.length, Date.now() - startedAt);
  return { status: result.delivered.length > 0 || targets.length === 0 ? 'published' : 'unavailable', targets: targets.length, failed: result.failed.length, queued };
}

/** A shard over the target asks its room's coordinator to grow — once per ten seconds per isolate. */
async function considerGrowth(env: PublishEnv, result: FanoutResult, now: number): Promise<void> {
  const target = Number(env.CHAT_HUB_SHARD_TARGET) || SHARD_TARGET_DEFAULT;
  if (!env.CHAT_COORDINATOR) return;
  for (const [key, connections] of result.connections) {
    if (connections <= target) continue;
    const channel = key.slice(0, key.lastIndexOf(':'));
    if (!channel.startsWith('group:')) continue;
    const last = growMemo.get(channel);
    if (last !== undefined && now - last < GROW_MEMO_MS) continue;
    growMemo.set(channel, now);
    try {
      const ns = env.CHAT_COORDINATOR;
      await ns.get(ns.idFromName(coordinatorObjectName(channel))).fetch('https://chat-coordinator.internal/grow', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', [HUB_HEADER]: 'worker', 'x-chat-channel': channel },
        body: JSON.stringify({ observedConnections: connections }),
        signal: AbortSignal.timeout(PUBLISH_TIMEOUT_MS),
      });
      planMemo.delete(channel); // re-read the plan next time
    } catch { /* the next crowded publish asks again */ }
  }
}

/** One payload-free data point per publish: table, how many shards, how many failed, how long. */
function recordPublish(env: PublishEnv, table: ChatTable, targets: number, failed: number, ms: number): void {
  try {
    env.CHAT_METRICS?.writeDataPoint({ indexes: ['publish'], blobs: ['publish', table], doubles: [targets, failed, Math.max(0, ms)] });
  } catch { /* telemetry is best-effort */ }
}

// ── Sender names ────────────────────────────────────────────────────────────────────────────

interface SenderName { name: string | null }
const isSenderName = (value: unknown): value is SenderName => typeof value === 'object' && value !== null && ((value as SenderName).name === null || typeof (value as SenderName).name === 'string');

/** The display name a group event carries, so no member's browser has to look it up. */
export async function senderDisplayName(env: PublishEnv, token: string, userId: string): Promise<string | null> {
  const key = cacheKeys.chatSenderName(userId);
  const cached = await cacheGet(env, key, isSenderName, 'chat_sender_name');
  if (cached) return cached.name;
  const result = await callUserSelect(`profiles?id=eq.${encodeURIComponent(userId)}&select=full_name&limit=1`, token, env).catch(() => null);
  const row = Array.isArray(result?.data) ? (result!.data[0] as { full_name?: unknown } | undefined) : undefined;
  const name = typeof row?.full_name === 'string' ? row.full_name.slice(0, 120) : null;
  if (result?.ok) await cacheSet(env, key, { name } satisfies SenderName, TTL.CHAT_SENDER_NAME, 'chat_sender_name');
  return name;
}
