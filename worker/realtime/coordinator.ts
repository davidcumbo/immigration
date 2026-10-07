/**
 * ChatCoordinator — one Durable Object per group room that owns the room's shard plan.
 *
 * Never on the publish path: the Worker fans out directly to shards 0..count-1 from a plan it
 * reads from KV (mirrored here) and tells the coordinator only when a shard reports more sockets
 * than the target. The coordinator then doubles the count (hysteresis: at most once a minute,
 * never past CHAT_HUB_MAX_SHARDS, never automatically downwards — an operator resets a room
 * with POST /reset) and asks every shard to send `rebalance` to the sockets that move. No alarms.
 */

import { cacheKeys } from '../cache/keys';
import { kvCacheIsEnabled } from '../cache/redis';
import { DEFAULT_PLAN, MAX_SHARDS_DEFAULT, SHARD_TARGET_DEFAULT, grownPlan, isPowerOfTwo, isShardPlan, shardObjectName, targetsFor, type ShardPlan } from './routing';
import { HUB_HEADER } from './shard';
import { readBoundedJson } from './body';

export interface CoordinatorEnv {
  CHAT_SHARD?: DurableObjectNamespace;
  CACHE_KV?: KVNamespace;
  KV_CACHE_ENABLED?: string;
  CHAT_HUB_SHARD_TARGET?: string;
  CHAT_HUB_MAX_SHARDS?: string;
  CHAT_HUB_JURISDICTION?: string;
}

/** Growth happens at most this often per room. */
export const GROW_MIN_INTERVAL_MS = 60_000;

const reply = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });

function positiveInt(raw: string | undefined, fallback: number): number {
  const value = Number(raw);
  return Number.isInteger(value) && value > 0 ? value : fallback;
}

/** The shard namespace, pinned to the configured jurisdiction when the runtime offers it. */
export function shardNamespace(env: { CHAT_SHARD?: DurableObjectNamespace; CHAT_HUB_JURISDICTION?: string }): DurableObjectNamespace | null {
  const ns = env.CHAT_SHARD;
  if (!ns) return null;
  const jurisdiction = (env.CHAT_HUB_JURISDICTION ?? 'eu').trim();
  const withJurisdiction = ns as DurableObjectNamespace & { jurisdiction?: (j: DurableObjectJurisdiction) => DurableObjectNamespace };
  return jurisdiction && typeof withJurisdiction.jurisdiction === 'function' ? withJurisdiction.jurisdiction(jurisdiction as DurableObjectJurisdiction) : ns;
}

export class ChatCoordinator implements DurableObject {
  private schemaReady = false;
  private channel: string | null = null;

  constructor(private readonly state: DurableObjectState, private readonly env: CoordinatorEnv, private readonly now: () => number = Date.now) {}

  private ensureSchema(): void {
    if (this.schemaReady) return;
    this.state.storage.sql.exec(`CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)`);
    const row = this.state.storage.sql.exec<{ value: string }>(`SELECT value FROM meta WHERE key = 'channel'`).toArray()[0];
    this.channel = row?.value ?? null;
    this.schemaReady = true;
  }

  private plan(): ShardPlan {
    const row = this.state.storage.sql.exec<{ value: string }>(`SELECT value FROM meta WHERE key = 'plan'`).toArray()[0];
    if (!row) return { ...DEFAULT_PLAN };
    try {
      const parsed = JSON.parse(row.value);
      return isShardPlan(parsed) ? parsed : { ...DEFAULT_PLAN };
    } catch {
      return { ...DEFAULT_PLAN };
    }
  }

  private async savePlan(plan: ShardPlan, channel: string): Promise<void> {
    this.state.storage.sql.exec(`INSERT INTO meta (key, value) VALUES ('plan', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`, JSON.stringify(plan));
    // Mirrored to KV for the publishers (the truth stays here; KV is a copy with no TTL).
    if (kvCacheIsEnabled(this.env)) {
      try {
        await this.env.CACHE_KV!.put(cacheKeys.chatRoomPlan(channel), JSON.stringify(plan));
      } catch { /* the next /plan read or grow mirrors again */ }
    }
  }

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get(HUB_HEADER) !== 'worker') return reply({ error: 'forbidden' }, 403);
    const channel = (request.headers.get('x-chat-channel') ?? '').toLowerCase();
    if (!/^group:[0-9a-f-]{36}$/.test(channel)) return reply({ error: 'bad_channel' }, 400);
    this.ensureSchema();
    if (this.channel === null) {
      this.state.storage.sql.exec(`INSERT OR IGNORE INTO meta (key, value) VALUES ('channel', ?)`, channel);
      this.channel = channel;
    } else if (this.channel !== channel) {
      console.error(JSON.stringify({ msg: 'chat_coordinator_owner_mismatch' }));
      return reply({ error: 'forbidden' }, 403);
    }

    const url = new URL(request.url);
    const plan = this.plan();
    switch (url.pathname) {
      case '/plan':
        return reply({ plan });
      case '/grow': {
        if (request.method !== 'POST') return reply({ error: 'method_not_allowed' }, 405);
        const body = await readBoundedJson(request, 1_024) as { observedConnections?: unknown } | undefined;
        const observed = typeof body?.observedConnections === 'number' ? body.observedConnections : 0;
        const target = positiveInt(this.env.CHAT_HUB_SHARD_TARGET, SHARD_TARGET_DEFAULT);
        const maxShards = positiveInt(this.env.CHAT_HUB_MAX_SHARDS, MAX_SHARDS_DEFAULT);
        const now = this.now();
        if (observed <= target || now - plan.changedAt < GROW_MIN_INTERVAL_MS) return reply({ plan, grown: false });
        const next = grownPlan(plan, isPowerOfTwo(maxShards) ? maxShards : MAX_SHARDS_DEFAULT, now);
        if (!next) return reply({ plan, grown: false, reason: 'at_max' });
        await this.savePlan(next, channel);
        await this.tellShards(channel, next);
        return reply({ plan: next, grown: true });
      }
      case '/reset': {
        // Operator action (through the Worker's staff route): set the count explicitly.
        if (request.method !== 'POST') return reply({ error: 'method_not_allowed' }, 405);
        const body = await readBoundedJson(request, 1_024) as { count?: unknown } | undefined;
        const count = typeof body?.count === 'number' ? body.count : NaN;
        if (!isPowerOfTwo(count) || count > positiveInt(this.env.CHAT_HUB_MAX_SHARDS, MAX_SHARDS_DEFAULT)) return reply({ error: 'invalid_count' }, 400);
        const next: ShardPlan = { count, previousCount: plan.count, changedAt: this.now() };
        await this.savePlan(next, channel);
        await this.tellShards(channel, next);
        return reply({ plan: next });
      }
      case '/evict': {
        if (request.method !== 'POST') return reply({ error: 'method_not_allowed' }, 405);
        const body = await readBoundedJson(request, 1_024) as { user?: unknown } | undefined;
        if (typeof body?.user !== 'string') return reply({ error: 'invalid_body' }, 400);
        const closed = await this.fanOut(channel, plan, '/evict', { user: body.user });
        return reply({ shards: closed.length });
      }
      default:
        return reply({ error: 'not_found' }, 404);
    }
  }

  /** Every current (and, inside the union window, previous) shard hears the new count. */
  private async tellShards(channel: string, plan: ShardPlan): Promise<void> {
    await this.fanOut(channel, plan, '/rebalance', { count: plan.count });
  }

  private async fanOut(channel: string, plan: ShardPlan, path: string, body: unknown): Promise<number[]> {
    const ns = shardNamespace(this.env);
    if (!ns) return [];
    const targets = targetsFor(plan, this.now());
    const results = await Promise.allSettled(targets.map((index) => ns.get(ns.idFromName(shardObjectName(channel, index))).fetch(`https://chat-shard.internal${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', [HUB_HEADER]: 'worker', 'x-chat-channel': channel, 'x-chat-shard': String(index) },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(2_000),
    })));
    return targets.filter((_, i) => results[i].status === 'fulfilled');
  }
}
