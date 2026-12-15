/**
 * Trust-aware DM caps (Phase 1 / audit C1).
 *
 * Database trigger enforce_dm_trust_rate_limit() is the hard backstop on every insert.
 * The Worker applies the same caps before PostgREST so the client gets a clear code
 * (TRUST_DM_CAP / TRUST_RESTRICTED) without a round trip that would still burn the counter.
 *
 * Caps mirror 20261215190000_trust_levels_and_dm_caps.sql:
 *   L0: 3 / day
 *   L1: 20 / hour
 *   L2: 60 / hour
 *   L3–L4: 90 / hour
 * Burst: 10 / 10s for every level.
 */

export type TrustLevel = 0 | 1 | 2 | 3 | 4;

export interface TrustDmCaps {
  level: TrustLevel;
  windowSeconds: number;
  max: number;
  burstMax: number;
  burstWindowSeconds: number;
}

export function normalizeTrustLevel(value: unknown): TrustLevel {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isInteger(n) || n < 0) return 0;
  if (n > 4) return 4;
  return n as TrustLevel;
}

export function trustDmCaps(level: TrustLevel): TrustDmCaps {
  const burstMax = 10;
  const burstWindowSeconds = 10;
  if (level <= 0) {
    return { level: 0, windowSeconds: 86_400, max: 3, burstMax, burstWindowSeconds };
  }
  if (level === 1) {
    return { level: 1, windowSeconds: 3_600, max: 20, burstMax, burstWindowSeconds };
  }
  if (level === 2) {
    return { level: 2, windowSeconds: 3_600, max: 60, burstMax, burstWindowSeconds };
  }
  return { level, windowSeconds: 3_600, max: 90, burstMax, burstWindowSeconds };
}

export function parseTrustSnapshot(data: unknown): { level: TrustLevel; restrictedDm: boolean } {
  const row = data && typeof data === 'object' ? (data as Record<string, unknown>) : null;
  return {
    level: normalizeTrustLevel(row?.level),
    restrictedDm: row?.restricted_dm === true,
  };
}
