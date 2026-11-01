/**
 * What can go wrong talking to HandyPay (worker/billing/handypay/), as one error class.
 *
 * `kind` is the only thing a caller should branch on. `status` is the HTTP status, or null when no
 * HTTP answer exists (the request was refused locally, the network failed, the call timed out).
 * Everything the vendor contributes — its error code, its request id, its Retry-After — passes
 * through a sanitiser below before it can sit on an error, because errors end up in log lines and
 * database rows.
 *
 * The message is generic by construction: the endpoint's name (ours), the kind and the status.
 * It never carries the API key, the Authorization header, or any part of the response body — the
 * Worker's catch-all handler prints `error.message`, so what is in it is what is in the logs.
 */

export type HandyPayErrorKind =
  | 'unavailable'
  | 'timeout'
  | 'rate_limited'
  | 'unauthorized'
  | 'rejected'
  | 'not_found'
  | 'conflict'
  | 'invalid_response'
  | 'budget_exhausted';

const KIND_TEXT: Record<HandyPayErrorKind, string> = {
  unavailable: 'service unavailable',
  timeout: 'timed out',
  rate_limited: 'rate limited',
  unauthorized: 'credentials refused',
  rejected: 'request rejected',
  not_found: 'not found',
  conflict: 'conflict',
  invalid_response: 'unusable response',
  budget_exhausted: 'request budget exhausted',
};

export interface HandyPayErrorDetails {
  /** HTTP status of the answer; omitted when there was none. */
  status?: number | null;
  /** The vendor's error code (or, for a request refused locally, our own `invalid_*` code). Sanitised on the way in. */
  code?: unknown;
  /** The vendor's request_id, the support handle. Kept only when it is a UUID. */
  requestId?: unknown;
  /** Seconds the vendor asked us to wait, already clamped (see parseRetryAfter). */
  retryAfterSeconds?: number | null;
  /** The host of a checkout URL that was refused (code `untrusted_checkout_host` only). Sanitised on the way in. */
  host?: unknown;
}

export class HandyPayError extends Error {
  readonly kind: HandyPayErrorKind;
  /** Our name for the call ("createPaymentSession"): a bounded label, never a path with ids in it. */
  readonly endpoint: string;
  readonly status: number | null;
  /** Lower-case letters, digits and underscores, at most 64 characters — or null. */
  readonly code: string | null;
  /** A UUID, lower-cased — or null. */
  readonly requestId: string | null;
  readonly retryAfterSeconds: number | null;
  /**
   * Lower-case letters, digits, dots and hyphens, at most 100 characters — or null. Set ONLY for the
   * code `untrusted_checkout_host`: the one fact the owner needs to extend the checkout allowlist
   * from a real observation. The URL itself, its path and its query are never kept.
   */
  readonly host: string | null;

  constructor(kind: HandyPayErrorKind, endpoint: string, details: HandyPayErrorDetails = {}) {
    const status = details.status ?? null;
    super(`HandyPay ${endpoint}: ${KIND_TEXT[kind]}${status === null ? '' : ` (HTTP ${status})`}`);
    this.name = 'HandyPayError';
    this.kind = kind;
    this.endpoint = endpoint;
    this.status = status;
    this.code = sanitizeErrorCode(details.code);
    this.requestId = sanitizeRequestId(details.requestId);
    this.retryAfterSeconds = details.retryAfterSeconds ?? null;
    this.host = this.code === UNTRUSTED_CHECKOUT_HOST_CODE ? sanitizeHost(details.host) : null;
  }
}

/** The `code` of an answer whose checkout URL was outside the allowlist; the only code that carries a `host`. */
export const UNTRUSTED_CHECKOUT_HOST_CODE = 'untrusted_checkout_host';

const HOST = /^[a-z0-9.-]{1,100}$/;

const MAX_CODE_LENGTH = 64;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_RETRY_AFTER_SECONDS = 86_400;
/** The one date format HTTP uses today (RFC 9110 "IMF-fixdate"); the two obsolete ones are not worth a lenient parser. */
const HTTP_DATE = /^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun), \d{2} (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{4} \d{2}:\d{2}:\d{2} GMT$/;

/**
 * A vendor error code reduced to lower-case letters, digits and underscores (anything else
 * becomes an underscore), at most 64 characters; null when nothing alphanumeric is left.
 */
export function sanitizeErrorCode(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const code = value.slice(0, 256).toLowerCase().replace(/[^a-z0-9_]+/g, '_').slice(0, MAX_CODE_LENGTH);
  return /[a-z0-9]/.test(code) ? code : null;
}

/** A host name as the URL parser lower-cases it, or null: an address, an odd character or a very long name is not kept. */
export function sanitizeHost(value: unknown): string | null {
  return typeof value === 'string' && HOST.test(value) ? value : null;
}

/** A request id is a UUID (OpenAPI: format uuid) or it is dropped. */
export function sanitizeRequestId(value: unknown): string | null {
  return typeof value === 'string' && UUID.test(value) ? value.toLowerCase() : null;
}

/**
 * The seconds a Retry-After header asks for: a number of seconds (the documentation does not say
 * which unit HandyPay uses, and RFC 9110 allows both) or an HTTP date, clamped to 0..86 400. Null
 * when the header is absent or is neither — a value that cannot be read is no hint at all.
 */
export function parseRetryAfter(header: string | null, nowMs: number): number | null {
  if (header === null) return null;
  const value = header.trim();
  if (/^\d+(?:\.\d+)?$/.test(value)) return Math.min(Math.ceil(Number(value)), MAX_RETRY_AFTER_SECONDS);
  if (!HTTP_DATE.test(value)) return null;
  const at = Date.parse(value);
  // Date.parse forgives a lot (a day 99, a wrong weekday); the format is exactly what toUTCString writes.
  if (Number.isNaN(at) || new Date(at).toUTCString() !== value) return null;
  return Math.min(Math.max(Math.ceil((at - nowMs) / 1000), 0), MAX_RETRY_AFTER_SECONDS);
}

/**
 * Which kind of failure an HTTP status is. Mapped by status first — the vendor documents no error
 * code for 403 or 409, and a code we have never seen must not change the class of the failure.
 */
export function kindForStatus(status: number): HandyPayErrorKind {
  if (status === 401) return 'unauthorized';
  if (status === 404) return 'not_found';
  if (status === 409) return 'conflict';
  if (status === 429) return 'rate_limited';
  if (status >= 500 && status <= 599) return 'unavailable';
  // 400 and 413 (our request was wrong), 403 (the merchant is restricted) and any other client error.
  if (status >= 400 && status <= 499) return 'rejected';
  // A redirect, or a status the API never documents: not something to act on.
  return 'invalid_response';
}
