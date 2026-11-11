/**
 * Network profiles for capacity-100k slow-path soaks.
 *
 * These inject FAKE Supabase latency (scripts/load/fake-supabase.mjs /__inject) so a local
 * load run can approximate African mobile RTT without rewriting scenarios. They are not a
 * substitute for real Chrome DevTools throttling on the browser — they stress Worker→DB
 * under high origin latency.
 *
 * Profiles (approximate one-way DB lag + jitter):
 *   3g         ~300 ms + 100 ms jitter, 2% flaky 503
 *   4g         ~120 ms + 40 ms jitter, 0.5% flaky 503
 *   unmetered  no injection (baseline)
 */

/** @typedef {{ latencyMs: number, jitterMs: number, errorRate: number, errorStatus: number }} NetworkInjection */

/** @type {Record<string, NetworkInjection | null>} */
export const NETWORK_PROFILES = Object.freeze({
  '3g': { latencyMs: 300, jitterMs: 100, errorRate: 0.02, errorStatus: 503 },
  '4g': { latencyMs: 120, jitterMs: 40, errorRate: 0.005, errorStatus: 503 },
  unmetered: null,
});

/**
 * @param {string | null | undefined} name
 * @returns {NetworkInjection | null}
 */
export function resolveNetworkProfile(name) {
  if (!name) return null;
  const key = String(name).trim().toLowerCase();
  if (!(key in NETWORK_PROFILES)) {
    const known = Object.keys(NETWORK_PROFILES).join(', ');
    throw new Error(`Unknown --network "${name}". Available: ${known}`);
  }
  return NETWORK_PROFILES[key];
}

/**
 * Merge an explicit --inject JSON object with a network profile. Explicit keys win.
 * @param {Record<string, unknown> | null} inject
 * @param {NetworkInjection | null} profile
 */
export function mergeInjection(inject, profile) {
  if (!profile && !inject) return null;
  return { ...(profile ?? {}), ...(inject ?? {}) };
}
