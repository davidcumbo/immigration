/**
 * Companion thresholds for the specialist path (owner, 2026-11-18).
 *
 * Enforcement is database-side (`member_companions_count` + specialist_register /
 * service_save). These helpers only drive UI copy and pre-flight; a forged client
 * count cannot open either gate.
 */

/** Companions (people who Acompanhar you) required before specialist_register accepts. */
export const SPECIALIST_MIN_COMPANIONS = 15;

/** Companions required before creating a new service (service_save with null id). */
export const SERVICE_CREATE_MIN_COMPANIONS = 100;

/** Whether the signed-in member may start specialist registration (identity is a separate check). */
export function hasCompanionsForSpecialist(companions: number | null | undefined): boolean {
  return Number.isFinite(companions) && (companions as number) >= SPECIALIST_MIN_COMPANIONS;
}

/** Whether the specialist may create a new service. */
export function hasCompanionsForServiceCreate(companions: number | null | undefined): boolean {
  return Number.isFinite(companions) && (companions as number) >= SERVICE_CREATE_MIN_COMPANIONS;
}

/** How many more companions are needed to reach `min` (never negative). */
export function companionsStillNeeded(companions: number | null | undefined, min: number): number {
  const have = Number.isFinite(companions) ? Math.max(0, Math.floor(companions as number)) : 0;
  return Math.max(0, min - have);
}

/** Canonical share URL for a member's profile (same path ProfilePage uses). */
export function profileSharePath(userId: string): string {
  return `/profile/${encodeURIComponent(userId)}`;
}
