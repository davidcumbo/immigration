/**
 * Request metrics in Workers Analytics Engine — dataset `himmih_api`.
 *
 * The request log (worker/requestLog.ts) answers "what happened to request X". It cannot answer
 * "what is the 95th percentile of /api/feed/page this hour" or "how many 5xx per route today"
 * without someone exporting and counting log lines — and the architecture audit (2026-10-05)
 * found nothing on this platform could. It also hid, for three weeks, that every
 * GET /api/feed/page was failing (see supabase/migrations/20261007101000): a per-route error
 * rate on a dashboard would have shown 100% the first day.
 *
 * One data point per /api request (and per 5xx anywhere), queryable with SQL:
 *
 *   SELECT blob1 AS route, quantileWeighted(0.95)(double1, double3) AS p95_ms,
 *          sum(double3) AS requests, sumIf(double3, blob3 = '5xx') AS errors
 *   FROM himmih_api WHERE timestamp > NOW() - INTERVAL '1' HOUR GROUP BY route
 *
 *   index1  route label            blob1 route label     blob2 method
 *   blob3   status class (2xx…)    blob4 colo (IATA)     blob5 country (two letters)
 *   double1 wall time in ms        double2 status code   double3 weight (1 / sample rate)
 *
 * Privacy is the request log's rule, unchanged: the route is the bounded label from
 * routeLabel() — never the path, never a query string — and nothing here reads a header, a
 * body, an account id or an IP. Colo and country say where Cloudflare served the request,
 * not who sent it.
 *
 * Cost control: API_METRICS_SAMPLE_RATE (0–1) keeps a share of requests and records the weight,
 * so totals stay correct (`sum(double3)`) while writes scale down with traffic.
 */

import { routeLabel, shouldLogRequest } from '../requestLog';

export interface ApiMetricsEnv {
  API_METRICS?: AnalyticsEngineDataset;
  API_METRICS_SAMPLE_RATE?: string;
}

const METHODS = new Set(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']);

/** Unset means everything; nonsense means everything too — losing visibility is the worse failure. */
export function parseSampleRate(raw: string | undefined): number {
  if (raw === undefined || raw.trim() === '') return 1;
  const value = Number(raw);
  if (!Number.isFinite(value)) return 1;
  return Math.min(1, Math.max(0, value));
}

export function statusClass(status: number): string {
  if (status >= 200 && status < 600) return `${Math.floor(status / 100)}xx`;
  return 'other';
}

export function apiDataPoint(input: {
  route: string;
  method: string;
  status: number;
  ms: number;
  colo: string | null;
  country: string | null;
  weight: number;
}): AnalyticsEngineDataPoint {
  return {
    indexes: [input.route],
    blobs: [
      input.route,
      METHODS.has(input.method) ? input.method : 'OTHER',
      statusClass(input.status),
      input.colo && /^[A-Z]{3}$/.test(input.colo) ? input.colo : 'XXX',
      input.country && /^[A-Z]{2}$/.test(input.country) ? input.country : 'XX',
    ],
    doubles: [Math.max(0, input.ms), input.status, input.weight],
  };
}

function cloudflareFacts(request: Request): { colo: string | null; country: string | null } {
  const cf = (request as Request & { cf?: { colo?: unknown; country?: unknown } }).cf;
  return {
    colo: typeof cf?.colo === 'string' ? cf.colo : null,
    country: typeof cf?.country === 'string' ? cf.country : null,
  };
}

/**
 * Runs the request and records one data point for it. A failure to record never becomes a
 * failure to answer, and the response is returned untouched (a WebSocket upgrade included).
 */
export async function withRequestMetrics(
  env: ApiMetricsEnv,
  request: Request,
  run: () => Promise<Response>,
  now: () => number = Date.now,
  random: () => number = Math.random,
): Promise<Response> {
  const startedAt = now();
  let status = 500;
  try {
    const response = await run();
    status = response.status;
    return response;
  } finally {
    try {
      const dataset = env.API_METRICS;
      if (dataset) {
        let pathname = '';
        try { pathname = new URL(request.url).pathname; } catch { /* labelled "static" */ }
        const route = routeLabel(pathname);
        const rate = parseSampleRate(env.API_METRICS_SAMPLE_RATE);
        if (shouldLogRequest(route, status) && rate > 0 && random() < rate) {
          const { colo, country } = cloudflareFacts(request);
          dataset.writeDataPoint(apiDataPoint({
            route, method: request.method, status, ms: now() - startedAt, colo, country, weight: 1 / rate,
          }));
        }
      }
    } catch {
      // Observability must never break the request it observes.
    }
  }
}
