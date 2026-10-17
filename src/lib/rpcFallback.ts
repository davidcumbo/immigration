/**
 * Telling "this RPC is not deployed" apart from "this RPC failed".
 *
 * A read that moves from several table queries onto one RPC ships in two parts: a migration
 * (the function) and a frontend (the call). They are applied by different commands, on
 * different days if need be, and each needs its own approval. The call sites that make that
 * move keep their previous table reads as a fallback and use this to decide when to take
 * it — so the frontend is correct before the migration, after it, and if it is rolled back.
 *
 * Only "the function does not exist" selects the fallback. A timeout, a 5xx or a refused
 * token must NOT: re-asking the same struggling database through three requests instead of
 * one is how a slow minute becomes an outage.
 */

export interface RpcErrorLike {
  code?: string | null;
  message?: string | null;
}

/**
 * PGRST202 — PostgREST could not find the function in its schema cache.
 * 42883    — Postgres itself reports the function as undefined (the cache is ahead of a drop).
 */
const MISSING_FUNCTION_CODES = new Set(['PGRST202', '42883']);

export function isMissingRpc(error: RpcErrorLike | null | undefined): boolean {
  return Boolean(error?.code && MISSING_FUNCTION_CODES.has(error.code));
}

/**
 * A refusal the database chose on purpose: an HTTP status and a stable hint (booking_refuse, and
 * the booking insert's rate limit). The status and the hint decide the message; the text of the
 * error is never shown, because it is written for logs.
 */
export interface RpcRefusal {
  status: number;
  hint: string;
  details: string | null;
}

/** PostgREST echoes the HTTP status as text in `code`: '409', never a SQLSTATE such as '53400'. */
const HTTP_STATUS_CODE = /^[1-5]\d{2}$/;

export function rpcRefusal(error: unknown): RpcRefusal | null {
  if (typeof error !== 'object' || error === null || !('code' in error) || !('hint' in error)) return null;
  const details = 'details' in error ? error.details : null;
  if (typeof error.code !== 'string' || !HTTP_STATUS_CODE.test(error.code)) return null;
  if (typeof error.hint !== 'string' || error.hint.length === 0) return null;
  return { status: Number(error.code), hint: error.hint, details: typeof details === 'string' ? details : null };
}
