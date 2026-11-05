import { isTerminalCheckoutState, type ConfirmResponse } from './paymentContract';

/**
 * How long the browser waits for a card payment to settle after the member comes back from the
 * hosted page: at most six confirms, at these moments after the return (seconds 0, 3, 8, 16, 29, 45).
 * The Worker spends one HandyPay request per checkout every 10 seconds at most and the webhook usually
 * settles the payment first, so this loop is the safety net, not the mechanism: after the last attempt
 * the page says "still confirming" and the sweeper finishes the job without anyone watching.
 */
export const PAYMENT_SETTLE_OFFSETS_MS: readonly number[] = [0, 3000, 8000, 16000, 29000, 45000];

/**
 * A checkout the page found WITHOUT the hosted page's own return link (a stored entry after a sign-in or
 * after the member pressed Back, or a cancel link) is asked once: nothing says he paid, so waiting for a
 * confirmation that may never come would only spend his confirm allowance and the provider's requests.
 */
export const PAYMENT_RESUME_OFFSETS_MS: readonly number[] = [0];

export interface SettleOptions {
  confirm: () => Promise<ConfirmResponse>;
  sleep: (ms: number) => Promise<void>;
  /** True once the screen that started the loop is gone: nothing is awaited or confirmed after that. */
  isCancelled: () => boolean;
  /** The schedule to follow instead of `PAYMENT_SETTLE_OFFSETS_MS`: the pages pass `PAYMENT_RESUME_OFFSETS_MS` for a checkout found without the return link, and the tests pass a schedule with no waiting. */
  offsetsMs?: readonly number[];
}

/**
 * A checkout the server does not know (or not for this member) will never become known: asking again
 * only spends the member's confirm allowance. Matched on the error's own `code`, never on its text, so
 * the Ads client can throw its own error class as long as it carries the same code.
 */
function isUnknownCheckout(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'not_found';
}

/**
 * Confirms a checkout until it reaches a terminal state, and gives the answer that proved it.
 *
 * Plain async code with an injected `sleep`, outside React Query on purpose: a `refetchInterval`
 * under 30 seconds fails scripts/query-audit.mjs, and a loop that lives in a component dies with it.
 *
 * - The answer of the first terminal state (completed, expired, failed, review, closed) ends the loop.
 * - `null` means "still confirming": all attempts were used without a terminal state, the caller was
 *   cancelled, or the server does not know the checkout (the caller sees that failure in its own
 *   `confirm` and forgets the pending entry).
 * - It never throws. A confirm that fails or answers something unreadable counts as "still processing"
 *   and the next attempt tries again.
 */
export async function settleCheckout({ confirm, sleep, isCancelled, offsetsMs = PAYMENT_SETTLE_OFFSETS_MS }: SettleOptions): Promise<ConfirmResponse | null> {
  let elapsedMs = 0;
  for (const offsetMs of offsetsMs) {
    try {
      if (isCancelled()) return null;
      if (offsetMs > elapsedMs) await sleep(offsetMs - elapsedMs);
      elapsedMs = Math.max(elapsedMs, offsetMs);
      if (isCancelled()) return null;
      const answer = await confirm();
      if (isCancelled()) return null;
      if (isTerminalCheckoutState(answer.checkout.state)) return answer;
    } catch (error) {
      if (isUnknownCheckout(error)) return null;
    }
  }
  return null;
}
