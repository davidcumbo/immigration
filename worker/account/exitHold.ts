/**
 * What holds a member's account: the confirmed services a specialist still has to perform.
 *
 * The owner's rule (2026-11-06): a specialist with a confirmed service still to be performed cannot delete or deactivate the account;
 * they wait until the last one ends. The DATABASE enforces it (migration 20261106110000_account_exit_guard.sql: account_delete_self and
 * the staff's worker_manage_user refuse with HTTP 409, hint 'confirmed_services'); this module is the Worker's two ways of speaking
 * about it:
 *   - holdOfRefusal: the hold inside the 409 that account_delete_self raised. worker/account/delete.ts turns it into CONFIRMED_SERVICES
 *     and does NOT touch the member's files;
 *   - GET /api/account/exit-hold: the same question asked in advance, so the Settings screens say why before the member tries.
 *
 * The answer is about the caller alone (the RPC takes no argument and reads the session), carries two facts — how many and until when —
 * and is never cached.
 */

export const ACCOUNT_EXIT_HOLD_ROUTE = '/api/account/exit-hold';
/**
 * Every ask of "what holds my account" — this route's and the delete route's pre-check — spends from ONE generous allowance per
 * account. It is kept apart from the delete route's three attempts a day on purpose: a refusal is not an attempt to delete.
 */
export const EXIT_HOLD_RATE = Object.freeze({ kind: 'account_exit_hold', windowSeconds: 3_600, max: 60 });
/** More confirmed services than a specialist can have at once: a bigger number is not the database's answer. */
const MAX_COUNT = 100_000;

export interface ExitHold {
  /** Confirmed services still to be performed. */
  readonly count: number;
  /** When the LAST of them ends (ISO 8601, UTC); null exactly when count is 0. */
  readonly until: string | null;
}

export interface RpcAnswer {
  ok: boolean;
  status: number;
  data: unknown;
}

export interface AccountExitHoldDeps {
  getBearerToken(request: Request): string | null;
  getUserId(token: string): Promise<string | null>;
  allowRateLimit(key: string, kind: string, windowSeconds: number, max: number): Promise<boolean>;
  callUserRpc(fn: string, args: Record<string, unknown>, token: string): Promise<RpcAnswer>;
  json(data: unknown, status?: number, extra?: Record<string, string>): Response;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The RPC is not there (its migration is not applied): PostgREST answers 404 / PGRST202. */
export function functionMissing(result: RpcAnswer): boolean {
  const code = isRecord(result.data) ? result.data.code : undefined;
  return result.status === 404 || code === 'PGRST202';
}

/** `{count, until}` as the database writes it, or null for any other shape (count 0 goes with no end, a count above 0 with one). */
export function parseHold(value: unknown): ExitHold | null {
  if (!isRecord(value)) return null;
  const { count, until } = value;
  if (typeof count !== 'number' || !Number.isInteger(count) || count < 0 || count > MAX_COUNT) return null;
  if (until === null) return count === 0 ? { count, until: null } : null;
  if (typeof until !== 'string' || count === 0) return null;
  const at = Date.parse(until);
  return Number.isFinite(at) ? { count, until: new Date(at).toISOString() } : null;
}

/**
 * The hold inside account_delete_self's refusal, or null when the answer is not that refusal. A refusal with details this code cannot
 * read is still the refusal ({ hold: null }): the member is held, only the numbers are missing.
 */
export function holdOfRefusal(result: RpcAnswer): { hold: ExitHold | null } | null {
  if (result.status !== 409 || !isRecord(result.data) || result.data.hint !== 'confirmed_services') return null;
  const details = result.data.details;
  let parsed: unknown = null;
  if (typeof details === 'string') {
    try {
      parsed = JSON.parse(details);
    } catch {
      parsed = null;
    }
  }
  return { hold: parseHold(parsed) };
}

export async function handleAccountExitHold(request: Request, deps: AccountExitHoldDeps): Promise<Response> {
  const token = deps.getBearerToken(request);
  const userId = token ? await deps.getUserId(token) : null;
  if (!token || !userId) return deps.json({ error: 'Invalid or expired session.', code: 'UNAUTHORIZED' }, 401);
  if (!(await deps.allowRateLimit(userId, EXIT_HOLD_RATE.kind, EXIT_HOLD_RATE.windowSeconds, EXIT_HOLD_RATE.max))) {
    return deps.json({ error: 'Too many requests.', code: 'RATE_LIMITED' }, 429, { 'Retry-After': '600' });
  }

  const result = await deps.callUserRpc('account_exit_hold_self', {}, token);
  if (functionMissing(result)) return deps.json({ error: 'Not found.', code: 'ACCOUNT_EXIT_HOLD_OFF' }, 404);
  const hold = result.ok ? parseHold(result.data) : null;
  if (hold === null) return deps.json({ error: 'The account state could not be read.', code: 'ACCOUNT_EXIT_HOLD_FAILED' }, 503, { 'Retry-After': '30' });
  return deps.json(hold, 200, { 'Cache-Control': 'no-store' });
}
