/**
 * POST /api/push/register and /api/push/forget — a phone telling the platform where to reach the
 * signed-in member (docs/mobile-app.md; src/native/push.ts is the caller).
 *
 * The session is the caller's bearer token, confirmed as every other route confirms it; the
 * database functions run AS THAT MEMBER (push_register_device / push_forget_device, migration
 * 20261105130000), so a token is only ever written or removed under the account that sent it.
 * The body is bounded and checked here first: a device token's own alphabet and length, a
 * platform from the closed set, a short version string. A flood from one account is capped.
 *
 * 404 PUSH_OFF while the database functions are not there yet (the migration unapplied): the
 * app treats it as "no notifications on this build" and asks again at the next sign-in.
 */

export const PUSH_REGISTER_ROUTE = '/api/push/register';
export const PUSH_FORGET_ROUTE = '/api/push/forget';
export const PUSH_BODY_MAX_BYTES = 8 * 1024;
/** Registrations per account per minute: a sign-in, a refresh, a reinstall — never a loop. */
const PER_ACCOUNT_PER_MINUTE = 10;

const DEVICE_TOKEN = /^[A-Za-z0-9_:.-]{32,4096}$/;
const APP_VERSION = /^[0-9A-Za-z.+-]{0,32}$/;
const PLATFORMS = new Set(['ios', 'android']);

export interface PushRegistration {
  token: string;
  platform: 'ios' | 'android';
  app_version: string;
}

export interface PushRouteDeps {
  getBearerToken(request: Request): string | null;
  getUserId(token: string): Promise<string | null>;
  readBoundedJson(request: Request, maxBytes: number): Promise<unknown>;
  callUserRpc(fn: string, args: Record<string, unknown>, token: string): Promise<{ ok: boolean; status: number; data: unknown }>;
  allowRateLimit(key: string, kind: string, windowSeconds: number, max: number): Promise<boolean>;
  json(data: unknown, status?: number, extra?: Record<string, string>): Response;
}

export function parseRegistration(body: unknown): PushRegistration | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const { token, platform, app_version } = body as Record<string, unknown>;
  if (typeof token !== 'string' || !DEVICE_TOKEN.test(token)) return null;
  if (typeof platform !== 'string' || !PLATFORMS.has(platform)) return null;
  const version = app_version === undefined ? '' : app_version;
  if (typeof version !== 'string' || !APP_VERSION.test(version)) return null;
  return { token, platform: platform as 'ios' | 'android', app_version: version };
}

export function parseForget(body: unknown): { token: string } | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const { token } = body as Record<string, unknown>;
  return typeof token === 'string' && DEVICE_TOKEN.test(token) ? { token } : null;
}

/** PostgREST's answer for a function that does not exist: the migration is not applied. */
function functionMissing(result: { status: number; data: unknown }): boolean {
  const code = (result.data as { code?: unknown } | null)?.code;
  return result.status === 404 || code === 'PGRST202';
}

async function authorised(request: Request, deps: PushRouteDeps): Promise<{ token: string; userId: string } | Response> {
  const token = deps.getBearerToken(request);
  if (!token) return deps.json({ error: 'Invalid or expired session.', code: 'UNAUTHORIZED' }, 401);
  const userId = await deps.getUserId(token);
  if (!userId) return deps.json({ error: 'Invalid or expired session.', code: 'UNAUTHORIZED' }, 401);
  if (!(await deps.allowRateLimit(userId, 'push_register', 60, PER_ACCOUNT_PER_MINUTE))) {
    return deps.json({ error: 'Too many requests.', code: 'RATE_LIMITED' }, 429, { 'Retry-After': '60' });
  }
  return { token, userId };
}

async function body(request: Request, deps: PushRouteDeps): Promise<unknown | Response> {
  try {
    return await deps.readBoundedJson(request, PUSH_BODY_MAX_BYTES);
  } catch (error) {
    const tooLarge = error instanceof RangeError;
    return deps.json({ error: tooLarge ? 'Request body too large.' : 'Invalid request body.' }, tooLarge ? 413 : 400);
  }
}

export async function handlePushRegister(request: Request, deps: PushRouteDeps): Promise<Response> {
  const session = await authorised(request, deps);
  if (session instanceof Response) return session;
  const raw = await body(request, deps);
  if (raw instanceof Response) return raw;
  const registration = parseRegistration(raw);
  if (!registration) return deps.json({ error: 'Invalid registration.', code: 'INVALID_REGISTRATION' }, 400);
  const result = await deps.callUserRpc('push_register_device', {
    p_token: registration.token,
    p_platform: registration.platform,
    p_app_version: registration.app_version,
  }, session.token);
  if (functionMissing(result)) return deps.json({ error: 'Not found.', code: 'PUSH_OFF' }, 404);
  if (!result.ok) return deps.json({ error: 'Could not register this device.', code: 'PUSH_UNAVAILABLE' }, 503, { 'Retry-After': '30' });
  return deps.json({ ok: true });
}

export async function handlePushForget(request: Request, deps: PushRouteDeps): Promise<Response> {
  const session = await authorised(request, deps);
  if (session instanceof Response) return session;
  const raw = await body(request, deps);
  if (raw instanceof Response) return raw;
  const forget = parseForget(raw);
  if (!forget) return deps.json({ error: 'Invalid registration.', code: 'INVALID_REGISTRATION' }, 400);
  const result = await deps.callUserRpc('push_forget_device', { p_token: forget.token }, session.token);
  if (functionMissing(result)) return deps.json({ error: 'Not found.', code: 'PUSH_OFF' }, 404);
  if (!result.ok) return deps.json({ error: 'Could not forget this device.', code: 'PUSH_UNAVAILABLE' }, 503, { 'Retry-After': '30' });
  return deps.json({ ok: true });
}
