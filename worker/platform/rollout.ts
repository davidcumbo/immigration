/**
 * Gradual rollout: which signed-in people a new path is switched on for.
 *
 * Every architecture change on this platform ships behind a switch that can be moved one step
 * at a time — off, a small share of accounts, everyone — and back again without a deploy
 * (architecture plan, "Entrega de versões"). This module is the one place that decides
 * membership of that share, so every feature using it rolls out the same way:
 *
 *   - Deterministic: the same account is always in or out for a given percentage, on every
 *     request and every isolate, so nobody flips between the old and the new path mid-session.
 *   - Monotone: raising the percentage only ever ADDS accounts. Someone in the 5% cohort is
 *     still in at 20%, so an expansion never moves a person back to the old path.
 *   - Independent per feature: the bucket mixes the feature name in, so the first 5% of the
 *     engagement pipeline are not also the first 5% of every other experiment.
 *
 * Pure: no I/O, no clock, no randomness.
 */

/** 32-bit FNV-1a. Not cryptographic — it only has to spread ids evenly over 100 buckets. */
export function fnv1a32(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** The account's bucket for one feature, in [0, 100). */
export function rolloutBucket(feature: string, subjectId: string): number {
  return fnv1a32(`${feature}:${subjectId}`) % 100;
}

/**
 * Reads a percentage switch from an environment variable. Anything that is not a whole number
 * between 0 and 100 is treated as 0 — a typo must switch a feature OFF, never on for everyone.
 */
export function parseRolloutPercent(raw: string | undefined, fallback = 0): number {
  if (raw === undefined || raw.trim() === '') return fallback;
  if (!/^\d{1,3}$/.test(raw.trim())) return 0;
  const value = Number(raw.trim());
  return value >= 0 && value <= 100 ? value : 0;
}

export function inRollout(feature: string, subjectId: string, percent: number): boolean {
  if (!(percent > 0)) return false;
  if (percent >= 100) return true;
  return rolloutBucket(feature, subjectId) < percent;
}

/**
 * The mode switch most rollouts use: "off" (default), "shadow" (do the new work but do not
 * let anyone depend on it) or "on". Unknown values read as "off", for the same reason as above.
 */
export type RolloutMode = 'off' | 'shadow' | 'on';

export function parseRolloutMode(raw: string | undefined): RolloutMode {
  const value = raw?.trim().toLowerCase();
  return value === 'on' || value === 'shadow' ? value : 'off';
}
