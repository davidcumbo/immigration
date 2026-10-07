/**
 * Where a socket and a publish go: the shard plan of a room and the pure arithmetic over it.
 *
 * A group room is split into `count` shards (a power of two, 1 … CHAT_HUB_MAX_SHARDS); a member's
 * socket lands on fnv1a32(channel:user) % count. A publish goes to every shard of the room — and,
 * for PLAN_UNION_WINDOW_MS after the count changed, to the shards of the previous count too
 * (make-before-break: a socket told to move has a minute to do so, and KV's eventual consistency
 * never loses a shard). Mailboxes (`user:<id>`) are one object, never sharded.
 */

import { fnv1a32 } from '../platform/rollout';

export interface ShardPlan {
  count: number;
  previousCount: number;
  /** ms since epoch of the last change; 0 for the default plan. */
  changedAt: number;
}

export const DEFAULT_PLAN: Readonly<ShardPlan> = Object.freeze({ count: 1, previousCount: 1, changedAt: 0 });
/** How long publishes also reach the previous shard set after a change. */
export const PLAN_UNION_WINDOW_MS = 120_000;
/** Sockets per shard the coordinator aims for; above it the room doubles its shards. */
export const SHARD_TARGET_DEFAULT = 2_000;
export const MAX_SHARDS_DEFAULT = 256;

export function isPowerOfTwo(value: number): boolean {
  return Number.isInteger(value) && value >= 1 && (value & (value - 1)) === 0;
}

export function isShardPlan(value: unknown): value is ShardPlan {
  if (typeof value !== 'object' || value === null) return false;
  const p = value as Record<string, unknown>;
  return typeof p.count === 'number' && isPowerOfTwo(p.count)
    && typeof p.previousCount === 'number' && isPowerOfTwo(p.previousCount)
    && typeof p.changedAt === 'number' && Number.isFinite(p.changedAt) && p.changedAt >= 0;
}

/** The shard index of one member in a room of `count` shards. Deterministic across isolates. */
export function shardIndexFor(channel: string, userId: string, count: number): number {
  if (!isPowerOfTwo(count) || count === 1) return 0;
  return fnv1a32(`chat-shard:${channel.toLowerCase()}:${userId.toLowerCase()}`) % count;
}

/** Every shard a publish must reach right now. */
export function targetsFor(plan: ShardPlan, now: number): number[] {
  const current = plan.count;
  const union = now - plan.changedAt < PLAN_UNION_WINDOW_MS ? Math.max(current, plan.previousCount) : current;
  return Array.from({ length: union }, (_, index) => index);
}

/** The Durable Object name of one shard: versioned, so a protocol change can orphan old objects. */
export function shardObjectName(channel: string, index: number): string {
  return `v1:${channel.toLowerCase()}:${index}`;
}

export function coordinatorObjectName(channel: string): string {
  return `v1:coord:${channel.toLowerCase()}`;
}

/** The next plan when a shard reports more sockets than the target: double, never past the cap. */
export function grownPlan(plan: ShardPlan, maxShards: number, now: number): ShardPlan | null {
  if (!isPowerOfTwo(maxShards)) return null;
  if (plan.count >= maxShards) return null;
  return { count: plan.count * 2, previousCount: plan.count, changedAt: now };
}
