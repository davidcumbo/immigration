/**
 * POST /api/account/delete — the signed-in member deletes their own account.
 *
 * Required of the native app by both stores and promised by the Privacy page (Settings › Account
 * › Delete account; src/components/settings/DeleteAccount.tsx is the screen). The route:
 *   1. confirms the session WITH Supabase Auth (getUserIdFresh), never from the signature alone —
 *      the most irreversible action on the platform is not taken on a cached verdict;
 *   2. requires an explicit `{ "confirm": true }` body, bounded, and caps a member at a few
 *      requests a day (a stuck button must not hammer the function);
 *   3. runs the database function account_delete_self AS THE MEMBER (migration 20261105140000):
 *      rows deleted or cleared as a hard delete would, the profile anonymised, the auth identity
 *      tombstoned and banned, sessions and provider links gone;
 *   4. then removes the member's files from R2 — their own uploads, public and private, and their
 *      story media — best-effort, after the database has already said the account is gone.
 *
 * 404 ACCOUNT_DELETE_OFF while the function is not there (the migration unapplied); the screen
 * then says deletion is not available yet. 409 CONFIRMED_SERVICES while the member is a specialist
 * with a confirmed service still to be performed (migration 20261106090000; see exitHold.ts): the
 * database refused, nothing changed, and the member's files are NOT touched. The log line carries
 * counts only, never an id.
 */

import { functionMissing, holdOfRefusal } from './exitHold';

export const ACCOUNT_DELETE_ROUTE = '/api/account/delete';
export const ACCOUNT_DELETE_BODY_MAX_BYTES = 1024;
const PER_ACCOUNT_PER_DAY = 3;

export interface AccountDeleteDeps {
  getBearerToken(request: Request): string | null;
  /** The session confirmed with Supabase Auth, not from a cache or the signature alone. */
  getUserIdFresh(token: string): Promise<string | null>;
  readBoundedJson(request: Request, maxBytes: number): Promise<unknown>;
  allowRateLimit(key: string, kind: string, windowSeconds: number, max: number): Promise<boolean>;
  callUserRpc(fn: string, args: Record<string, unknown>, token: string): Promise<{ ok: boolean; status: number; data: unknown }>;
  /** Removes the member's objects from R2; resolves to how many. Errors are the caller's to log. */
  purgeObjects(userId: string): Promise<number>;
  json(data: unknown, status?: number, extra?: Record<string, string>): Response;
}

export function isConfirmed(body: unknown): boolean {
  return Boolean(body) && typeof body === 'object' && !Array.isArray(body) && (body as { confirm?: unknown }).confirm === true;
}

export async function handleAccountDelete(request: Request, deps: AccountDeleteDeps): Promise<Response> {
  const token = deps.getBearerToken(request);
  if (!token) return deps.json({ error: 'Invalid or expired session.', code: 'UNAUTHORIZED' }, 401);
  const userId = await deps.getUserIdFresh(token);
  if (!userId) return deps.json({ error: 'Invalid or expired session.', code: 'UNAUTHORIZED' }, 401);
  if (!(await deps.allowRateLimit(userId, 'account_delete', 86_400, PER_ACCOUNT_PER_DAY))) {
    return deps.json({ error: 'Too many requests.', code: 'RATE_LIMITED' }, 429, { 'Retry-After': '3600' });
  }

  let body: unknown;
  try {
    body = await deps.readBoundedJson(request, ACCOUNT_DELETE_BODY_MAX_BYTES);
  } catch (error) {
    const tooLarge = error instanceof RangeError;
    return deps.json({ error: tooLarge ? 'Request body too large.' : 'Invalid request body.' }, tooLarge ? 413 : 400);
  }
  if (!isConfirmed(body)) return deps.json({ error: 'Confirmation required.', code: 'CONFIRM_REQUIRED' }, 400);

  const result = await deps.callUserRpc('account_delete_self', {}, token);
  if (functionMissing(result)) return deps.json({ error: 'Not found.', code: 'ACCOUNT_DELETE_OFF' }, 404);
  const held = holdOfRefusal(result);
  if (held !== null) {
    return deps.json({ error: 'Confirmed services must finish first.', code: 'CONFIRMED_SERVICES', count: held.hold?.count ?? null, until: held.hold?.until ?? null }, 409);
  }
  if (!result.ok) return deps.json({ error: 'The account could not be deleted.', code: 'ACCOUNT_DELETE_FAILED' }, 503, { 'Retry-After': '60' });

  let objects = -1;
  try {
    objects = await deps.purgeObjects(userId);
  } catch (error) {
    console.error(JSON.stringify({ msg: 'account_delete_purge_failed', reason: (error as Error)?.name ?? 'unknown' }));
  }
  const cleared = (result.data as { cleared?: unknown } | null)?.cleared;
  console.log(JSON.stringify({ msg: 'account_deleted', cleared: typeof cleared === 'number' ? cleared : null, objects }));
  return deps.json({ ok: true });
}

/**
 * Every key of the member's own uploads: "<folder>/<id>/…" and "private/<folder>/<id>/…" for
 * each upload folder (worker/index.ts handleUpload), and the story media under "stories/<id>/".
 */
export function userObjectPrefixes(userId: string, uploadFolders: readonly string[]): string[] {
  const prefixes = new Set<string>();
  for (const folder of uploadFolders) {
    prefixes.add(`${folder}/${userId}/`);
    prefixes.add(`private/${folder}/${userId}/`);
  }
  prefixes.add(`stories/${userId}/`);
  return [...prefixes];
}

/** Lists and deletes everything under the prefixes, a page at a time. Returns how many objects went. */
export async function purgePrefixes(bucket: R2Bucket, prefixes: readonly string[]): Promise<number> {
  let removed = 0;
  for (const prefix of prefixes) {
    let cursor: string | undefined;
    do {
      const page = await bucket.list({ prefix, cursor, limit: 500 });
      const keys = page.objects.map((object) => object.key);
      if (keys.length > 0) {
        await bucket.delete(keys);
        removed += keys.length;
      }
      cursor = page.truncated ? page.cursor : undefined;
    } while (cursor);
  }
  return removed;
}
