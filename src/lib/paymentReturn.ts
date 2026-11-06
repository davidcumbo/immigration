import { isUuid } from './isUuid';
import { isPaymentPurpose, type PaymentPurpose, type PaymentReturn } from './paymentContract';

/**
 * Coming back from the hosted checkout. The Worker builds the return links itself
 * (`<origin>/credits?payment=return&checkout=<our id>`, and `payment=cancelled` for the cancel link),
 * so the only thing read from the address bar is OUR checkout id, and only when it is a uuid: the page
 * then asks the server what happened. Nothing in the query is ever believed as a result.
 *
 * A sign-in redirect can drop the query before the page reads it. To survive that, the id is also kept
 * in `sessionStorage` when the member leaves for the hosted page. It is a per-viewer convenience (the
 * page works without it, and storage can be unavailable or throw), and it expires: an entry with no age
 * would resurrect a "confirming" state for a payment that was abandoned long ago.
 *
 * An entry found WITHOUT the return link proves nothing about the member: it is also what is left when he
 * pressed Back from the hosted page without paying. `fromStorage` says so, and the page asks the server
 * once and promises nothing (`PAYMENT_RESUME_OFFSETS_MS`).
 */

/** How long a stored checkout is still worth resuming. */
export const PENDING_CHECKOUT_MAX_AGE_MS = 30 * 60 * 1000;

export interface PendingCheckout {
  checkoutId: string;
  purpose: PaymentPurpose;
  savedAt: number;
}

/** The sessionStorage key of the pending checkout; exported so the page tests use the key and not a copy of it. */
export const PENDING_CHECKOUT_STORAGE_KEY = 'himmih.pendingCheckout';

function checkoutIdOf(value: unknown): string | null {
  return isUuid(value) ? value.toLowerCase() : null;
}

/** An entry counts while it is younger than the limit; one dated in the future (a clock that moved, a hand-edited value) does not. */
function isFresh(savedAt: number, nowMs: number): boolean {
  const age = nowMs - savedAt;
  return age >= 0 && age < PENDING_CHECKOUT_MAX_AGE_MS;
}

/** What the page should settle, and whether the id came from the return link (false) or only from the stored entry (true). */
export interface ReadPaymentReturn extends PaymentReturn {
  fromStorage: boolean;
}

/**
 * What the page should settle, or null. The query wins and decides alone: with a `payment` parameter in
 * the address, a malformed id is "nothing to settle", never a reason to fall back to a stored entry the
 * link did not name. Without one, a stored entry that is still fresh resumes as a return.
 */
export function readPaymentReturn(search: string, stored: PendingCheckout | null, nowMs: number = Date.now()): ReadPaymentReturn | null {
  const query = new URLSearchParams(search);
  const payment = query.get('payment');
  if (payment !== null) {
    const checkoutId = checkoutIdOf(query.get('checkout'));
    if (checkoutId === null) return null;
    if (payment === 'return') return { kind: 'return', checkoutId, fromStorage: false };
    if (payment === 'cancelled') return { kind: 'cancelled', checkoutId, fromStorage: false };
    return null;
  }
  if (stored === null) return null;
  const checkoutId = checkoutIdOf(stored.checkoutId);
  if (checkoutId === null || !isFresh(stored.savedAt, nowMs)) return null;
  return { kind: 'return', checkoutId, fromStorage: true };
}

/** Called just before leaving for the hosted page. Silent when storage is unavailable. */
export function rememberPendingCheckout(entry: { checkoutId: string; purpose: PaymentPurpose }, nowMs: number = Date.now()): void {
  try {
    sessionStorage.setItem(PENDING_CHECKOUT_STORAGE_KEY, JSON.stringify({ checkout_id: entry.checkoutId, purpose: entry.purpose, savedAt: nowMs }));
  } catch {
    /* private window or blocked storage: the return link still carries the id */
  }
}

/** The entry saved by `rememberPendingCheckout`, or null when there is none, it is stale or unreadable, or storage is unavailable. */
export function readPendingCheckout(nowMs: number = Date.now()): PendingCheckout | null {
  let raw: string | null;
  try {
    raw = sessionStorage.getItem(PENDING_CHECKOUT_STORAGE_KEY);
  } catch {
    return null;
  }
  if (raw === null) return null;
  const entry = parseEntry(raw);
  if (entry !== null && isFresh(entry.savedAt, nowMs)) return entry;
  forgetPendingCheckout();
  return null;
}

/** On a cancel, on any terminal state, when another method is chosen, and when the server does not know the id. */
export function forgetPendingCheckout(): void {
  try {
    sessionStorage.removeItem(PENDING_CHECKOUT_STORAGE_KEY);
  } catch {
    /* nothing to clean if storage is unavailable */
  }
}

function parseEntry(raw: string): PendingCheckout | null {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof value !== 'object' || value === null || !('checkout_id' in value) || !('purpose' in value) || !('savedAt' in value)) return null;
  const checkoutId = checkoutIdOf(value.checkout_id);
  const { purpose, savedAt } = value;
  if (checkoutId === null || !isPaymentPurpose(purpose) || typeof savedAt !== 'number' || !Number.isFinite(savedAt)) return null;
  return { checkoutId, purpose, savedAt };
}
