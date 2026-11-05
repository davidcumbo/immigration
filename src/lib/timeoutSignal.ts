/**
 * An AbortSignal that fires after `ms`, for a fetch that must never hang the caller.
 *
 * `AbortSignal.timeout` is the platform's own way to say this, but it only exists from iOS
 * 15.4 — and the consumer bundle still serves older iPhones, where a bare call would throw
 * before the request was even made and turn every mint into a permanent failure. The
 * Business and Ads apps call it directly because they do not run on those devices; the
 * consumer code goes through here and gets the same signal, built by hand when it has to be.
 */

import { platformUrl } from './platform';

export function timeoutSignal(ms: number): AbortSignal {
  const native = (AbortSignal as unknown as { timeout?: (ms: number) => AbortSignal }).timeout;
  if (typeof native === 'function') return native.call(AbortSignal, ms);
  const controller = new AbortController();
  setTimeout(() => {
    // The reason mirrors what the native signal carries, so a caller inspecting the error
    // sees the same `TimeoutError` either way. Older engines ignore the argument.
    let reason: unknown;
    try {
      reason = new DOMException('The operation timed out.', 'TimeoutError');
    } catch {
      reason = undefined;
    }
    controller.abort(reason);
  }, ms);
  return controller.signal;
}

/**
 * A fetch that gives up after `ms`. Whatever stops it — the clock, or a request that never
 * arrives — rejects with `failure()`: the caller's own words for "not available now", never the
 * engine's ("Load failed", "signal timed out").
 */
export async function fetchWithin(input: string, init: RequestInit, ms: number, failure: () => Error): Promise<Response> {
  try {
    return await fetch(platformUrl(input), { ...init, signal: timeoutSignal(ms) });
  } catch {
    throw failure();
  }
}
