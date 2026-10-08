/**
 * Retry and reconnect delays that spread a crowd out instead of marching it in step.
 *
 * WHY THIS EXISTS
 * ----------------
 * A fixed schedule is harmless for one client and dangerous for a million. supabase-js
 * reconnects its Realtime socket after exactly 1 s, 2 s, 5 s and then every 10 s; the query
 * retry policy waited exactly 1 s, 2 s, 4 s. When a whole population loses its connection at
 * the same instant — a Realtime node restarting, a deploy, a mobile network coming back in a
 * stadium — every client then knocks again at the same millisecond, the server that just came
 * back is flattened by the synchronized wave, refuses most of it, and the next wave arrives in
 * step too. That is a reconnect storm, and it is made by the schedule, not by the outage.
 *
 * The fix is jitter: each client picks its delay at random inside a window that still grows
 * exponentially. Arrivals that were one spike become a flat band, and the window doubling keeps
 * the total pressure falling while the server is still unhealthy.
 *
 * TWO SHAPES
 * -----------
 * - `fullJitter`: uniform in [floor, ceiling]. Spreads the most; right for reconnecting a
 *   socket after a mass disconnect, where nobody is waiting on a particular attempt.
 * - `equalJitter`: uniform in [ceiling / 2, ceiling]. Never waits longer than the old fixed
 *   schedule did and still halves the peak; right for retries a person may be waiting on.
 *
 * Pure: `random` is injected so tests own it, and nothing here touches a timer.
 */

export interface BackoffPolicy {
  /** Ceiling of the first attempt's window, in ms. */
  baseMs: number;
  /** No window grows past this, in ms. */
  capMs: number;
  /** No delay is shorter than this, in ms — a reconnect at 0 ms is a reconnect loop. */
  floorMs?: number;
}

/** Uniform in [0, 1). Math.random by default; tests pass their own. */
export type RandomSource = () => number;

/**
 * The exponential ceiling for a 1-based attempt number: base, 2·base, 4·base … capped.
 * Non-finite or sub-1 attempt numbers are treated as the first attempt, so a caller's
 * off-by-one can never produce a zero or negative window.
 */
export function backoffCeiling(attempt: number, policy: BackoffPolicy): number {
  const n = Number.isFinite(attempt) && attempt >= 1 ? Math.floor(attempt) : 1;
  // 2 ** 30 is already far past any cap in ms; clamping the exponent keeps the arithmetic finite.
  const exponent = Math.min(n - 1, 30);
  return Math.min(policy.capMs, policy.baseMs * 2 ** exponent);
}

function clampUnit(value: number): number {
  if (!Number.isFinite(value) || value < 0) return 0;
  return value >= 1 ? 0.999_999 : value;
}

/** Uniform in [floor, ceiling]. */
export function fullJitter(attempt: number, policy: BackoffPolicy, random: RandomSource = Math.random): number {
  const ceiling = backoffCeiling(attempt, policy);
  const floor = Math.min(policy.floorMs ?? 0, ceiling);
  return Math.round(floor + clampUnit(random()) * (ceiling - floor));
}

/** Uniform in [ceiling / 2, ceiling], and never below the floor. */
export function equalJitter(attempt: number, policy: BackoffPolicy, random: RandomSource = Math.random): number {
  const ceiling = backoffCeiling(attempt, policy);
  const half = ceiling / 2;
  return Math.round(Math.max(policy.floorMs ?? 0, half + clampUnit(random()) * half));
}

/**
 * Realtime socket reconnects. The first attempt still comes quickly (within 1–2 s) so a blip
 * heals before anyone notices; after a few failures the window is 30 s wide, which is what
 * turns a mass reconnect into a gentle slope.
 */
export const REALTIME_RECONNECT_POLICY: BackoffPolicy = Object.freeze({ baseMs: 2_000, capMs: 30_000, floorMs: 1_000 });

/** The function shape supabase-js expects for `realtime.reconnectAfterMs`. */
export function realtimeReconnectAfterMs(tries: number, random: RandomSource = Math.random): number {
  return fullJitter(tries, REALTIME_RECONNECT_POLICY, random);
}

/**
 * Adds a small random margin ON TOP of a delay the server asked for (Retry-After). The server's
 * number is a minimum, so the jitter only ever lengthens it — by up to `fraction` of itself —
 * and the result is still capped.
 */
export function jitterAbove(delayMs: number, capMs: number, fraction = 0.2, random: RandomSource = Math.random): number {
  const base = Math.max(0, Number.isFinite(delayMs) ? delayMs : 0);
  return Math.round(Math.min(capMs, base + clampUnit(random()) * base * fraction));
}
