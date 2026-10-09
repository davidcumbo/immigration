/**
 * Which transport a service-role call takes — PostgREST (today's path) or the pooled edge
 * connection in ./hyperdrive.ts — and the circuit that sends every path back to PostgREST when
 * the edge is misconfigured or unreachable.
 *
 * ONE SWITCH, STEPPED. `EDGE_DB` is "off" (default), "shadow" or "on"; `EDGE_DB_PATHS` names the
 * paths it applies to (pools, maintenance, fanout, engagement); `EDGE_DB_PERCENT` is the share of
 * engagement chunks, by the chunk's first message id — deterministic and monotone like every
 * rollout here (worker/platform/rollout.ts), and never an account id. Anything unexpected reads
 * as off / 0: a typo must switch the transport OFF, never on for everyone. Shadow runs only the
 * pools refresh on both transports and compares; a write is never shadowed, because a shadowed
 * write would be a second write.
 *
 * THE CIRCUIT. A `config` answer (wrong password, missing grant or function, wrong database)
 * opens it at once; three consecutive `transient` answers (connect timeout, pool exhausted,
 * connection refused) open it too, so the next two minutes do not each pay a 10 s connect
 * timeout. Open means a health flag in KV for 120 s that every isolate re-reads at most once a
 * minute — the same memo as the engagement pipeline's health flag (worker/events/api.ts). The
 * operator's rollback without a deploy is the kill flag, any value under cacheKeys.edgeDbKill(),
 * honoured by every isolate within one re-read. Both gate the SHADOW call as much as a real one:
 * a shadow read is a login through the tunnel host like any other, and stage 1 must stop on the
 * same flag as every later stage. While the circuit is open nothing is lost: the same SQL
 * functions are still granted to service_role, and PostgREST is what every call site falls back
 * to.
 *
 * Every transition is one payload-free log line, `edge_db_circuit` — state open or closed, the
 * reason (kill, config, transient) and the clock it used — because nothing else shows it: three
 * failure lines look the same whether or not the third opened the circuit, a circuit opened by
 * another isolate leaves no trace here, and an operator who just wrote the kill flag has no
 * confirmation but the absence of edge calls.
 */

import { cacheGet, cacheSet } from '../cache/cache';
import { cacheKeys } from '../cache/keys';
import type { RedisEnv } from '../cache/redis';
import { inRollout, parseRolloutPercent } from '../platform/rollout';
import { edgeDbAvailable, type EdgeAnswer, type EdgeDbEnv, type EdgeFailureKind } from './hyperdrive';

export type EdgeDbMode = 'off' | 'shadow' | 'on';
export type EdgePath = 'pools' | 'maintenance' | 'fanout' | 'engagement';
export type Transport = 'edge' | 'postgrest';

export interface EdgeTransportEnv extends EdgeDbEnv, RedisEnv {
  EDGE_DB?: string;
  EDGE_DB_PATHS?: string;
  EDGE_DB_PERCENT?: string;
}

/** How often one isolate re-reads the two flags from KV. */
export const HEALTH_RECHECK_MS = 60_000;
/** How long the circuit stays open after it trips. */
export const EDGE_CIRCUIT_OPEN_MS = 120_000;
export const EDGE_HEALTH_TTL_SECONDS = EDGE_CIRCUIT_OPEN_MS / 1_000;
/** Consecutive transient failures that trip the circuit. */
export const EDGE_TRANSIENT_STREAK = 3;
const ROLLOUT_FEATURE = 'edge-db-engagement';
const EDGE_PATHS: ReadonlySet<string> = new Set<EdgePath>(['pools', 'maintenance', 'fanout', 'engagement']);

/** Exact and lowercase on purpose: "ON " or "yes" is a mistake, and a mistake means off. */
export function parseEdgeDbMode(raw: unknown): EdgeDbMode {
  return raw === 'on' || raw === 'shadow' ? raw : 'off';
}

/** A comma-separated list; unknown names are ignored rather than guessed at. */
export function parseEdgePaths(raw: unknown): ReadonlySet<EdgePath> {
  const paths = new Set<EdgePath>();
  if (typeof raw !== 'string') return paths;
  for (const part of raw.split(',')) {
    const name = part.trim();
    if (EDGE_PATHS.has(name)) paths.add(name as EdgePath);
  }
  return paths;
}

export interface EdgeHealthFlag {
  unhealthy: true;
  kind: EdgeFailureKind;
  at: number;
}

export function isEdgeHealthFlag(value: unknown): value is EdgeHealthFlag {
  return typeof value === 'object' && value !== null && (value as EdgeHealthFlag).unhealthy === true
    && typeof (value as EdgeHealthFlag).kind === 'string' && typeof (value as EdgeHealthFlag).at === 'number';
}

/** Why the circuit is open: the operator's flag, or the failure kind that tripped it. */
export type EdgeCircuitReason = 'kill' | EdgeFailureKind;

let healthCheckedAt = 0;
let openUntil = 0;
let transientStreak = 0;
/** Why this isolate currently treats the circuit as open; null while it is closed. */
let openReason: EdgeCircuitReason | null = null;

/** Test-only. */
export function resetEdgeTransportForTests(): void {
  healthCheckedAt = 0;
  openUntil = 0;
  transientStreak = 0;
  openReason = null;
}

function noteTransition(state: 'open' | 'closed', reason: EdgeCircuitReason, at: number): void {
  console.log(JSON.stringify({ msg: 'edge_db_circuit', state, reason, at }));
}

/** Opens (or keeps open) the isolate's memo until `until`; logged once per reason, not per re-read. */
function openCircuit(reason: EdgeCircuitReason, until: number, now: number): void {
  openUntil = Math.max(openUntil, until);
  if (openReason !== reason) noteTransition('open', reason, now);
  openReason = reason;
}

/** The memo found nothing open any more: logged once, when there was something to close. */
function closeCircuit(now: number): void {
  if (openReason === null) return;
  noteTransition('closed', openReason, now);
  openReason = null;
}

/**
 * The operator's flag is read RAW, not through cacheGet: it is written by hand with
 * `wrangler kv key put … 1`, which is not the cache envelope, and cacheGet would treat the
 * plain value as a poisoned entry and delete it. Any value other than empty, 0, false or off
 * is a kill; deleting the key (or writing 0) lifts it.
 */
async function killFlagPresent(env: EdgeTransportEnv): Promise<boolean> {
  const kv = env.CACHE_KV;
  if (!kv) return false;
  try {
    const value = await kv.get(cacheKeys.edgeDbKill(), { type: 'text', cacheTtl: 60 });
    return value !== null && value !== undefined && !/^\s*(?:0|false|off)?\s*$/i.test(String(value));
  } catch {
    return false;
  }
}

/** True while the kill flag or a live health flag says every path must use PostgREST. */
export async function edgeCircuitOpen(env: EdgeTransportEnv, now: number = Date.now()): Promise<boolean> {
  if (now < openUntil) return true;
  if (now - healthCheckedAt < HEALTH_RECHECK_MS) {
    // The memo ran out and the flags were read less than a minute ago: closed until the next read.
    closeCircuit(now);
    return false;
  }
  healthCheckedAt = now;
  const [killed, health] = await Promise.all([
    killFlagPresent(env),
    cacheGet(env, cacheKeys.edgeDbHealth(), isEdgeHealthFlag, 'edge_db_health'),
  ]);
  if (killed) {
    openCircuit('kill', now + HEALTH_RECHECK_MS, now);
    return true;
  }
  if (health && health.at + EDGE_CIRCUIT_OPEN_MS > now) {
    // Never longer than one re-read without looking again, so a cleared flag is seen in time.
    openCircuit(health.kind, Math.min(health.at + EDGE_CIRCUIT_OPEN_MS, now + HEALTH_RECHECK_MS), now);
    return true;
  }
  closeCircuit(now);
  return false;
}

/** Opens the circuit platform-wide for EDGE_CIRCUIT_OPEN_MS — and in this isolate at once. */
export async function markEdgeDbUnhealthy(env: EdgeTransportEnv, kind: EdgeFailureKind, now: number = Date.now()): Promise<void> {
  openCircuit(kind, now + EDGE_CIRCUIT_OPEN_MS, now);
  transientStreak = 0;
  await cacheSet(env, cacheKeys.edgeDbHealth(), { unhealthy: true, kind, at: now } satisfies EdgeHealthFlag, EDGE_HEALTH_TTL_SECONDS, 'edge_db_health');
}

/**
 * What every call site reports after an edge call. A success closes the transient streak; a
 * timeout or a statement failure is about one statement, not about the transport, and leaves
 * the circuit as it is.
 */
export async function noteEdgeAnswer(env: EdgeTransportEnv, answer: EdgeAnswer, now: number = Date.now()): Promise<void> {
  if (answer.ok) {
    transientStreak = 0;
    return;
  }
  if (answer.kind === 'config') {
    await markEdgeDbUnhealthy(env, 'config', now);
    return;
  }
  if (answer.kind === 'transient') {
    transientStreak += 1;
    if (transientStreak >= EDGE_TRANSIENT_STREAK) await markEdgeDbUnhealthy(env, 'transient', now);
  }
}

/**
 * The chooser. Edge only when the mode is on, the path is listed, the engagement share includes
 * this chunk, the binding exists and the circuit is closed; `postgrest` otherwise. Pure except
 * for the once-a-minute KV read.
 */
export async function edgeTransportFor(env: EdgeTransportEnv, path: EdgePath, subjectId?: string, now?: number): Promise<Transport> {
  if (parseEdgeDbMode(env.EDGE_DB) !== 'on') return 'postgrest';
  if (!parseEdgePaths(env.EDGE_DB_PATHS).has(path)) return 'postgrest';
  if (path === 'engagement' && !inRollout(ROLLOUT_FEATURE, subjectId ?? '', parseRolloutPercent(env.EDGE_DB_PERCENT, 0))) return 'postgrest';
  if (!edgeDbAvailable(env)) return 'postgrest';
  if (await edgeCircuitOpen(env, now)) return 'postgrest';
  return 'edge';
}

/**
 * Shadow mode: the pools refresh runs both transports and compares. Writes are never shadowed,
 * and a shadow read honours the same kill flag and circuit as a real one — it is a login through
 * the tunnel host like any other, so the operator's rollback, a configuration failure and three
 * transient ones stop it in stage 1 exactly as in every later stage (a mismatched verifier would
 * otherwise keep failing logins from the host's one address until Supabase's fail2ban bans it).
 */
export async function edgeShadowFor(env: EdgeTransportEnv, path: EdgePath, now?: number): Promise<boolean> {
  if (parseEdgeDbMode(env.EDGE_DB) !== 'shadow' || path !== 'pools') return false;
  if (!parseEdgePaths(env.EDGE_DB_PATHS).has(path)) return false;
  if (!edgeDbAvailable(env)) return false;
  return !(await edgeCircuitOpen(env, now));
}
