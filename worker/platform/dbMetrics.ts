/**
 * Service-call metrics in Workers Analytics Engine — dataset `himmih_db`.
 *
 * The service-role batch paths (engagement ingest, fold/rescore/prune, follower fan-out, feed-pool
 * refresh) can reach Postgres over two transports — PostgREST, and the pooled edge connection in
 * worker/db/hyperdrive.ts — selected per path by a switch. The decision of which one stays is a
 * measurement, not a promise (docs/runbooks/edge-db.md), and a measurement needs the same SQL
 * function recorded the same way on both sides so the transport is the only variable:
 *
 *   SELECT blob1 AS fn, blob2 AS transport,
 *          quantileWeighted(0.5)(double1, double3) AS p50_ms,
 *          quantileWeighted(0.95)(double1, double3) AS p95_ms,
 *          sum(double3) AS calls, sumIf(double3, blob3 != 'ok') AS errors,
 *          sumIf(double3, blob3 = 'config') AS config_errors, sum(double2) AS units
 *   FROM himmih_db WHERE timestamp > NOW() - INTERVAL '1' DAY GROUP BY fn, transport
 *
 * and the fair unit cost, since batch sizes differ per transport: sum(double1) / sum(double2).
 *
 *   index1  function name          blob1 function name     blob2 transport (edge | postgrest)
 *   blob3   outcome                blob4 code class        blob5 colo (IATA)
 *   double1 wall time in ms        double2 units applied   double3 weight (1)
 *
 * The outcome is the call's fate — ok, or the failure kind the transport reported (config,
 * transient, timeout, statement; `http` for a PostgREST status) — and the code class is only the
 * SQLSTATE's first two characters or the HTTP status class: enough to tell "permission" from
 * "connection" on a dashboard, never a message. The same privacy rule as the request log and
 * worker/platform/metrics.ts, applied to batch work: nothing here reads a header, a body, a query
 * string, an account id, a message id or a Short id. Units are a count (messages, rows,
 * followers), not what they were.
 */

import type { Transport } from '../db/transport';

export type DbOutcome = 'ok' | 'config' | 'transient' | 'timeout' | 'statement' | 'http';

export interface DbCallPoint {
  /** The SQL function's name — a compile-time constant at every call site, never built from data. */
  fn: string;
  transport: Transport;
  outcome: DbOutcome;
  /** A SQLSTATE, a driver code or an HTTP status; reduced to its class before it is written. */
  code?: string | null;
  colo?: string | null;
  ms: number;
  /** Messages, rows or followers the call applied — the denominator of the per-unit cost. */
  units?: number;
}

const OUTCOMES: ReadonlySet<string> = new Set(['ok', 'config', 'transient', 'timeout', 'statement', 'http']);
const TRANSPORTS: ReadonlySet<string> = new Set(['edge', 'postgrest']);
/** A Postgres function name; anything else (an id, a path) is written as "other". */
const FUNCTION_NAME = /^[a-z_][a-z0-9_]{0,62}$/;

/** "42501" → "42", "503" → "http5xx", "http5xx" → itself; a driver code or nothing → "". */
export function codeClass(code: string | null | undefined): string {
  if (!code) return '';
  if (/^[0-9A-Z]{5}$/.test(code)) return code.slice(0, 2);
  if (/^[1-5]\d{2}$/.test(code)) return `http${code[0]}xx`;
  if (/^http[1-5]xx$/.test(code)) return code;
  return '';
}

function finite(value: number | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, value) : 0;
}

export function dbDataPoint(point: DbCallPoint): AnalyticsEngineDataPoint {
  const fn = FUNCTION_NAME.test(point.fn) ? point.fn : 'other';
  return {
    indexes: [fn],
    blobs: [
      fn,
      TRANSPORTS.has(point.transport) ? point.transport : 'other',
      OUTCOMES.has(point.outcome) ? point.outcome : 'other',
      codeClass(point.code),
      point.colo && /^[A-Z]{3}$/.test(point.colo) ? point.colo : 'XXX',
    ],
    doubles: [finite(point.ms), finite(point.units), 1],
  };
}

/** Records one point. Never throws and never awaits: observability must not break the call it observes. */
export function recordDbCall(env: { DB_METRICS?: AnalyticsEngineDataset }, point: DbCallPoint): void {
  try {
    env.DB_METRICS?.writeDataPoint(dbDataPoint(point));
  } catch {
    // A metrics outage is invisible to the batch it was measuring.
  }
}
