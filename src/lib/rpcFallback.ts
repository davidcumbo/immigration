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
