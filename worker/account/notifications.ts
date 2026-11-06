/**
 * GET and PUT /api/account/notifications — the signed-in member's notification preferences
 * (Settings › Notificações; src/components/settings/NotificationSettings.tsx is the screen).
 *
 * What a member wants pushed to their phone and sent by e-mail, and the categories they muted on
 * both channels (migration 20261106100000): the database functions run AS THE MEMBER, so the row
 * read and written is always the caller's. The list inside the app is never filtered by any of this.
 *
 * 404 NOTIFICATION_PREFERENCES_OFF while the functions are not there (the migration unapplied);
 * the screen then keeps its switches disabled and says so. Answers are never cached.
 */

export const NOTIFICATION_PREFERENCES_ROUTE = '/api/account/notifications';
export const NOTIFICATION_PREFERENCES_BODY_MAX_BYTES = 2048;
/** Keep in step with public.notification_categories() (migration 20261106100000) and the client. */
export const NOTIFICATION_CATEGORIES = ['bookings', 'journey', 'community', 'business', 'other'] as const;
export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];
const PER_ACCOUNT_PER_MINUTE = 30;

export interface NotificationPreferences {
  push: boolean;
  email: boolean;
  muted: NotificationCategory[];
}

export interface NotificationPreferencesDeps {
  getBearerToken(request: Request): string | null;
  getUserId(token: string): Promise<string | null>;
  readBoundedJson(request: Request, maxBytes: number): Promise<unknown>;
  allowRateLimit(key: string, kind: string, windowSeconds: number, max: number): Promise<boolean>;
  callUserRpc(fn: string, args: Record<string, unknown>, token: string): Promise<{ ok: boolean; status: number; data: unknown }>;
  json(data: unknown, status?: number, extra?: Record<string, string>): Response;
}

function isCategory(value: unknown): value is NotificationCategory {
  return typeof value === 'string' && (NOTIFICATION_CATEGORIES as readonly string[]).includes(value);
}

/** The preferences a body or a database answer names, exactly; null for anything else. */
export function parsePreferences(value: unknown): NotificationPreferences | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const { push, email, muted } = value as { push?: unknown; email?: unknown; muted?: unknown };
  if (typeof push !== 'boolean' || typeof email !== 'boolean' || !Array.isArray(muted)) return null;
  if (muted.length > NOTIFICATION_CATEGORIES.length || !muted.every(isCategory)) return null;
  const once = [...new Set(muted)].sort();
  return { push, email, muted: once };
}

function functionMissing(result: { status: number; data: unknown }): boolean {
  const code = (result.data as { code?: unknown } | null)?.code;
  return result.status === 404 || code === 'PGRST202';
}

const NO_STORE = { 'Cache-Control': 'no-store' };

export async function handleNotificationPreferences(request: Request, deps: NotificationPreferencesDeps): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'PUT') {
    return deps.json({ error: 'Method not allowed.' }, 405, { Allow: 'GET, PUT' });
  }
  const token = deps.getBearerToken(request);
  if (!token) return deps.json({ error: 'Invalid or expired session.', code: 'UNAUTHORIZED' }, 401);
  const userId = await deps.getUserId(token);
  if (!userId) return deps.json({ error: 'Invalid or expired session.', code: 'UNAUTHORIZED' }, 401);
  if (!(await deps.allowRateLimit(userId, 'notification_prefs', 60, PER_ACCOUNT_PER_MINUTE))) {
    return deps.json({ error: 'Too many requests.', code: 'RATE_LIMITED' }, 429, { 'Retry-After': '60' });
  }

  let result: { ok: boolean; status: number; data: unknown };
  if (request.method === 'PUT') {
    let body: unknown;
    try {
      body = await deps.readBoundedJson(request, NOTIFICATION_PREFERENCES_BODY_MAX_BYTES);
    } catch (error) {
      const tooLarge = error instanceof RangeError;
      return deps.json({ error: tooLarge ? 'Request body too large.' : 'Invalid request body.' }, tooLarge ? 413 : 400);
    }
    const wanted = parsePreferences(body);
    if (!wanted) return deps.json({ error: 'Invalid preferences.', code: 'INVALID_PREFERENCES' }, 400);
    result = await deps.callUserRpc('notification_preferences_set', { p_push: wanted.push, p_email: wanted.email, p_muted: wanted.muted }, token);
  } else {
    result = await deps.callUserRpc('notification_preferences_get', {}, token);
  }

  if (functionMissing(result)) return deps.json({ error: 'Not found.', code: 'NOTIFICATION_PREFERENCES_OFF' }, 404, NO_STORE);
  const preferences = result.ok ? parsePreferences(result.data) : null;
  if (!preferences) return deps.json({ error: 'Preferences unavailable.', code: 'NOTIFICATION_PREFERENCES_UNAVAILABLE' }, 503, { 'Retry-After': '60' });
  return deps.json({ ok: true, preferences }, 200, NO_STORE);
}
