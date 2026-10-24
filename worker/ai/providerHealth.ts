/**
 * Which AI providers this isolate has just seen fail — a circuit breaker per provider, so a turn
 * goes straight to one that answers instead of waiting out the same timeout again.
 *
 * WHY. A provider that does not start answering costs its whole first-byte timeout (12 s for the
 * journey model). On 2026-10-24 a panel turn waited 12 s for GLM-5.3 in its tool round, then the
 * answer chain asked the same GLM-5.3 again, and the browser gave up before the fallback was ever
 * reached. After a failure the provider cools down: every turn in this isolate tries it LAST until
 * the cooldown ends; the first turn after that tries it first again, and a new failure doubles the
 * wait (up to PROVIDER_COOLDOWN_MAX_MS). One answer ends the cooldown at once.
 *
 * WHAT COUNTS. No answer in time, a network error, and the answers that say the provider — not this
 * request — is the problem (isProviderFault). A 429 cools down for the provider's own Retry-After
 * when it is longer. A request the turn itself cancelled (the member left) is nobody's failure.
 *
 * SCOPE. In memory, per isolate: no storage, no extra request, nothing shared to go stale. It only
 * ever REORDERS a chain (providersInOrder) and never drops a provider from it, so a breaker can
 * never turn a provider's blip into a refusal — the turn's own deadline bounds the wait.
 */

export const PROVIDER_COOLDOWN_MS = 15_000;
export const PROVIDER_COOLDOWN_MAX_MS = 120_000;

export interface ProviderHealth {
  /** False while the provider cools down after a failure. */
  isAvailable(provider: string): boolean;
  succeeded(provider: string): void;
  /** `retryAfterMs`: how long the provider itself asked to be left alone (a 429's Retry-After). */
  failed(provider: string, retryAfterMs?: number | null): void;
  /** Forgets every failure (tests). */
  reset(): void;
}

export function createProviderHealth(now: () => number = () => Date.now()): ProviderHealth {
  const cooling = new Map<string, { until: number; streak: number }>();
  return {
    isAvailable: (provider) => (cooling.get(provider)?.until ?? 0) <= now(),
    succeeded: (provider) => {
      cooling.delete(provider);
    },
    failed: (provider, retryAfterMs) => {
      const streak = (cooling.get(provider)?.streak ?? 0) + 1;
      const backoff = Math.min(PROVIDER_COOLDOWN_MAX_MS, PROVIDER_COOLDOWN_MS * 2 ** (streak - 1));
      const asked = typeof retryAfterMs === "number" && retryAfterMs > 0 ? Math.min(PROVIDER_COOLDOWN_MAX_MS, retryAfterMs) : 0;
      cooling.set(provider, { until: now() + Math.max(backoff, asked), streak });
    },
    reset: () => cooling.clear(),
  };
}

/** The isolate's own record, shared by every chain this Worker runs. */
export const providerHealth = createProviderHealth();

/** A chain's providers in the order to try them: the available ones first, then the ones cooling down. */
export function providersInOrder<T extends { provider: string }>(stages: readonly T[], health: ProviderHealth): T[] {
  return [...stages.filter((stage) => health.isAvailable(stage.provider)), ...stages.filter((stage) => !health.isAvailable(stage.provider))];
}

/**
 * An answer that says the provider is unusable right now, whatever was asked: no credentials or
 * access (401/403), the model gone (404), too slow (408/425), overloaded (429), or failing (5xx).
 * A refusal of this request alone (400, 413, 422) says nothing about the next one.
 */
export function isProviderFault(status: number): boolean {
  return status === 401 || status === 403 || status === 404 || status === 408 || status === 425 || status === 429 || status >= 500;
}

/** A Retry-After header (seconds, or an HTTP date) in milliseconds; null when absent or unreadable. */
export function retryAfterMs(value: string | null, now: number = Date.now()): number | null {
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return seconds > 0 ? Math.round(seconds * 1000) : null;
  const date = Date.parse(value);
  return Number.isFinite(date) && date > now ? date - now : null;
}
