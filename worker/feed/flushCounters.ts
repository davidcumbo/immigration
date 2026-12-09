/**
 * Flush Redis display counters into Postgres in bulk — never on every like/view.
 *
 * Dirty keys are collected by bumpCounter (SET counter:dirty). The cron pops a batch,
 * reads values, calls feed_flush_display_counters, and leaves Redis values in place
 * (display cache) while Postgres catches up via GREATEST.
 */

import { cacheKeys } from '../cache/keys';
import { redisCall, type RedisEnv } from '../cache/redis';
import { takeDirtyCounterKeys } from '../cache/redisStructures';

export type CounterFlushRow = {
  kind: 'post_likes' | 'post_views' | 'post_comments';
  id: string;
  value: number;
};

const KIND_RE = /^(post_likes|post_views|post_comments)$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Parse a namespaced counter key (`himmi:v2:counter:{kind}:{uuid}`) into kind + id. */
export function parseCounterKey(key: string): Omit<CounterFlushRow, 'value'> | null {
  const m = /^himmi:v\d+:counter:(post_likes|post_views|post_comments):([0-9a-f-]{36})$/i.exec(key);
  if (!m) return null;
  return { kind: m[1] as CounterFlushRow['kind'], id: m[2] };
}

/**
 * Read current counter values for known ids (pipeline). Used when the job already knows
 * which entities changed (from an in-memory dirty set or queue).
 */
export async function readCountersForFlush(
  env: RedisEnv,
  rows: ReadonlyArray<{ kind: CounterFlushRow['kind']; id: string }>,
): Promise<CounterFlushRow[]> {
  const clean = rows.filter((r) => KIND_RE.test(r.kind) && UUID_RE.test(r.id));
  if (clean.length === 0) return [];
  const result = await redisCall(env, async (redis) => {
    const pipeline = redis.pipeline();
    for (const row of clean) pipeline.get(cacheKeys.counter(row.kind, row.id));
    return (await pipeline.exec()) as Array<string | number | null>;
  });
  if (!result.ok || !Array.isArray(result.value)) return [];
  const out: CounterFlushRow[] = [];
  result.value.forEach((raw, index) => {
    if (raw == null) return;
    const value = typeof raw === 'number' ? raw : Number(raw);
    if (!Number.isFinite(value)) return;
    out.push({ ...clean[index], value });
  });
  return out;
}

/** How many Redis INCRs before a flush should be preferred (soft target). */
export const FLUSH_EVERY_INCRS = 100;

export const FEED_FLUSH_RPC = 'feed_flush_display_counters';

export type FlushCountersDeps = {
  /** PostgREST/service call: returns how many rows the RPC applied. */
  applyRows: (rows: CounterFlushRow[]) => Promise<number>;
  limit?: number;
};

/**
 * Pop dirty keys → read values → apply via RPC. Returns counts for logs.
 */
export async function flushDirtyCounters(
  env: RedisEnv,
  deps: FlushCountersDeps,
): Promise<{ dirty: number; applied: number; rows: number; skippedInvalid: number }> {
  const keys = await takeDirtyCounterKeys(env, deps.limit ?? FLUSH_EVERY_INCRS);
  const parsed: Array<Omit<CounterFlushRow, 'value'>> = [];
  let skippedInvalid = 0;
  for (const key of keys) {
    const row = parseCounterKey(key);
    if (!row) {
      skippedInvalid += 1;
      console.error(JSON.stringify({ msg: 'feed_flush_skip_invalid_key', key }));
      continue;
    }
    parsed.push(row);
  }
  const rows = await readCountersForFlush(env, parsed);
  if (rows.length === 0) {
    return { dirty: keys.length, applied: 0, rows: 0, skippedInvalid };
  }
  const applied = await deps.applyRows(rows);
  return { dirty: keys.length, applied, rows: rows.length, skippedInvalid };
}
