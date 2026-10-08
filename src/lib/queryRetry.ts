/**
 * Centralised retry classification.
 *
 * The previous policy was `retry: 1` for everything, which retried a 401 and a
 * 503 identically. That is wrong in both directions: retrying a 403 doubles
 * load during an outage without any chance of succeeding, and retrying a
 * mutation can duplicate a write the server already accepted.
 *
 * Errors reaching here come from two very different places, so both shapes are
 * handled:
 *   - `fetch` against the Worker, which rejects with a network TypeError or
 *     resolves to a Response the caller turned into an error carrying `status`.
 *   - supabase-js, which rejects with a PostgrestError carrying a string `code`
 *     (a PostgREST `PGRSTxxx` code or a raw Postgres SQLSTATE) and often no
 *     numeric status at all.
 */

import { equalJitter, jitterAbove, type BackoffPolicy, type RandomSource } from './reconnectBackoff';

/** Broad classes the retry decision actually depends on. */
export type QueryErrorKind =
  | 'client'    // 4xx that will never succeed on retry
  | 'auth'      // 401/403 — needs a new session, not another attempt
  | 'notFound'  // 404
  | 'conflict'  // 409 — a second attempt would fight the same conflict
  | 'rateLimit' // 429 — retryable, but only with backoff
  | 'server'    // 5xx
  | 'network'   // offline, DNS, connection reset
  | 'unknown';

/** Queries get at most this many retries, and only for retryable classes. */
export const MAX_QUERY_RETRIES = 2;

/**
 * PostgREST / Postgres codes that map onto an HTTP class.
 *
 * Only the ones whose retry behaviour differs from the default are listed —
 * everything else falls through to 'unknown' and is retried conservatively.
 */
const POSTGRES_ERROR_CLASSES: Record<string, QueryErrorKind> = {
  // Postgres SQLSTATE
  '42501': 'auth',      // insufficient_privilege — an RLS denial
  '42P01': 'client',    // undefined_table
  '42703': 'client',    // undefined_column — e.g. the reply_to_id bug's shape
  '23505': 'conflict',  // unique_violation
  '23503': 'conflict',  // foreign_key_violation
  // PostgREST
  PGRST116: 'notFound', // no rows for a .single()
  PGRST301: 'auth',     // JWT expired
  PGRST204: 'client',   // column not found in schema cache
};

function readNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && /^\d+$/.test(value)) return Number(value);
  return null;
}

/** Pulls an HTTP status off whichever error shape this is, if there is one. */
export function extractStatus(error: unknown): number | null {
  if (!error || typeof error !== 'object') return null;
  const candidate = error as Record<string, unknown>;
  return (
    readNumber(candidate.status)
    ?? readNumber(candidate.statusCode)
    ?? readNumber((candidate.response as Record<string, unknown> | undefined)?.status)
    ?? null
  );
}

/**
 * Classifies an error into the one dimension the retry decision needs.
 *
 * Deliberately returns 'unknown' rather than guessing when nothing is
 * recognisable: 'unknown' is retried, which is the right default for a
 * transient failure and costs at most two extra attempts for anything else.
 */
export function classifyQueryError(error: unknown): QueryErrorKind {
  if (!error) return 'unknown';

  // A rejected fetch is a TypeError with no status — the browser could not
  // reach the server at all.
  if (error instanceof TypeError) return 'network';

  const status = extractStatus(error);
  if (status !== null) {
    if (status === 401 || status === 403) return 'auth';
    if (status === 404) return 'notFound';
    if (status === 409) return 'conflict';
    if (status === 429) return 'rateLimit';
    if (status >= 400 && status < 500) return 'client';
    if (status >= 500) return 'server';
  }

  const code = (error as Record<string, unknown>).code;
  if (typeof code === 'string') {
    const mapped = POSTGRES_ERROR_CLASSES[code];
    if (mapped) return mapped;
    // Node/undici network codes surface as strings too.
    if (code === 'ECONNRESET' || code === 'ETIMEDOUT' || code === 'ENOTFOUND') return 'network';
  }

  const message = (error as Record<string, unknown>).message;
  if (typeof message === 'string' && /failed to fetch|network ?error|load failed/i.test(message)) {
    return 'network';
  }

  return 'unknown';
}

/** Whether a class of failure can succeed on a later attempt. */
export function isRetryableKind(kind: QueryErrorKind): boolean {
  return kind === 'rateLimit' || kind === 'server' || kind === 'network' || kind === 'unknown';
}

/**
 * The global query retry predicate.
 *
 * `failureCount` is 1-based on first call (React Query passes the number of
 * failures so far), so the comparison caps total attempts at
 * 1 + MAX_QUERY_RETRIES.
 */
export function smartQueryRetry(failureCount: number, error: unknown): boolean {
  if (failureCount >= MAX_QUERY_RETRIES) return false;
  return isRetryableKind(classifyQueryError(error));
}

/**
 * Backoff between query attempts.
 *
 * 429 starts further out than a 5xx: a rate limit is a request to slow down, and
 * retrying it at the same cadence as a transient server error is how a client
 * turns throttling into a sustained overload. Retry-After is honoured when the
 * server sent one — capped, so a hostile or mistaken header cannot park a query
 * for minutes.
 *
 * Every delay carries jitter (reconnectBackoff.ts). Without it, every client that
 * failed in the same outage retried at the same instant — 1 s, 2 s, 4 s later — and
 * the recovering server met the whole crowd at once, again and again. The windows
 * keep their old ceilings, so no retry waits longer than it used to; Retry-After is
 * only ever lengthened (the server's number is a minimum), by up to a fifth.
 */
export function queryRetryDelay(attemptIndex: number, error: unknown, random: RandomSource = Math.random): number {
  const kind = classifyQueryError(error);
  // attemptIndex is 0-based for the first retry; the backoff helpers count attempts from 1.
  const attempt = attemptIndex + 1;

  if (kind === 'rateLimit') {
    const retryAfter = readRetryAfterMs(error);
    if (retryAfter !== null) return jitterAbove(Math.min(retryAfter, 30_000), 30_000, 0.2, random);
    return equalJitter(attempt, RATE_LIMITED_RETRY_POLICY, random);
  }

  // Windows of 1 s, 2 s, 4 s … capped at 15 s.
  return equalJitter(attempt, QUERY_RETRY_POLICY, random);
}

const QUERY_RETRY_POLICY: BackoffPolicy = Object.freeze({ baseMs: 1_000, capMs: 15_000 });
const RATE_LIMITED_RETRY_POLICY: BackoffPolicy = Object.freeze({ baseMs: 5_000, capMs: 30_000 });

/** Reads a Retry-After header value off an error, in milliseconds. */
export function readRetryAfterMs(error: unknown): number | null {
  if (!error || typeof error !== 'object') return null;
  const candidate = error as Record<string, unknown>;

  const direct = readNumber(candidate.retryAfter);
  if (direct !== null) return direct * 1000;

  const headers = (candidate.response as Record<string, unknown> | undefined)?.headers;
  if (headers && typeof (headers as Headers).get === 'function') {
    const raw = (headers as Headers).get('Retry-After');
    const seconds = readNumber(raw);
    if (seconds !== null) return seconds * 1000;
  }
  return null;
}

/**
 * Mutations do not retry by default.
 *
 * A retried mutation can duplicate a write the server already accepted but
 * failed to acknowledge — a duplicate message, a double booking, a second
 * payment. Opting in is a per-mutation decision that requires the operation to
 * be genuinely idempotent, and is never appropriate for payments, credits or
 * admin writes.
 */
export const NO_MUTATION_RETRY = 0 as const;
