import { describe, expect, it } from 'vitest';
import {
  NOTIFICATION_CATEGORIES, NOTIFICATION_PREFERENCES_ROUTE, handleNotificationPreferences, parsePreferences,
  type NotificationPreferencesDeps,
} from './notifications';

function deps(overrides: Partial<NotificationPreferencesDeps> = {}): NotificationPreferencesDeps & { calls: Array<{ fn: string; args: Record<string, unknown>; token: string }> } {
  const calls: Array<{ fn: string; args: Record<string, unknown>; token: string }> = [];
  return {
    calls,
    getBearerToken: (request) => request.headers.get('Authorization')?.replace('Bearer ', '') ?? null,
    getUserId: async (token) => (token === 'good' ? 'user-1' : null),
    readBoundedJson: async (request) => request.json(),
    allowRateLimit: async () => true,
    callUserRpc: async (fn, args, token) => {
      calls.push({ fn, args, token });
      return { ok: true, status: 200, data: { push: args.p_push ?? true, email: args.p_email ?? true, muted: args.p_muted ?? [] } };
    },
    json: (data, status = 200, extra = {}) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', ...extra } }),
    ...overrides,
  };
}

const request = (method: string, body?: unknown, token: string | null = 'good') => new Request(`https://immitrip.com${NOTIFICATION_PREFERENCES_ROUTE}`, {
  method,
  headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  body: body === undefined ? undefined : JSON.stringify(body),
});

describe('parsePreferences', () => {
  it('takes the exact shape, drops repeats and orders the muted categories', () => {
    expect(parsePreferences({ push: true, email: false, muted: ['journey', 'bookings', 'journey'] })).toEqual({ push: true, email: false, muted: ['bookings', 'journey'] });
    expect(parsePreferences({ push: true, email: true, muted: [] })).toEqual({ push: true, email: true, muted: [] });
  });

  it('refuses anything else', () => {
    expect(parsePreferences(null)).toBeNull();
    expect(parsePreferences([])).toBeNull();
    expect(parsePreferences({ push: 'true', email: true, muted: [] })).toBeNull();
    expect(parsePreferences({ push: true, email: true })).toBeNull();
    expect(parsePreferences({ push: true, email: true, muted: ['bogus'] })).toBeNull();
    expect(parsePreferences({ push: true, email: true, muted: [...NOTIFICATION_CATEGORIES, 'other'] })).toBeNull();
  });
});

describe('handleNotificationPreferences', () => {
  it('reads as the member, never cached', async () => {
    const d = deps();
    const response = await handleNotificationPreferences(request('GET'), d);
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(await response.json()).toEqual({ ok: true, preferences: { push: true, email: true, muted: [] } });
    expect(d.calls).toEqual([{ fn: 'notification_preferences_get', args: {}, token: 'good' }]);
  });

  it('writes as the member and answers what the database kept', async () => {
    const d = deps();
    const response = await handleNotificationPreferences(request('PUT', { push: false, email: true, muted: ['community', 'bookings'] }), d);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, preferences: { push: false, email: true, muted: ['bookings', 'community'] } });
    expect(d.calls).toEqual([{ fn: 'notification_preferences_set', args: { p_push: false, p_email: true, p_muted: ['bookings', 'community'] }, token: 'good' }]);
  });

  it('needs a session, a quiet account and, on PUT, a valid body', async () => {
    expect((await handleNotificationPreferences(request('GET', undefined, null), deps())).status).toBe(401);
    expect((await handleNotificationPreferences(request('GET', undefined, 'stale'), deps())).status).toBe(401);
    const limited = deps({ allowRateLimit: async () => false });
    expect((await handleNotificationPreferences(request('GET'), limited)).status).toBe(429);
    expect(limited.calls).toEqual([]);
    const d = deps();
    expect((await handleNotificationPreferences(request('PUT', { push: 1, email: true, muted: [] }), d)).status).toBe(400);
    expect((await handleNotificationPreferences(request('PUT', { push: true, email: true, muted: ['x'] }), d)).status).toBe(400);
    expect(d.calls).toEqual([]);
    const large = deps({ readBoundedJson: async () => { throw new RangeError('too large'); } });
    expect((await handleNotificationPreferences(request('PUT', {}), large)).status).toBe(413);
    expect((await handleNotificationPreferences(request('POST', {}), deps())).status).toBe(405);
  });

  it('says the feature is off while the functions are missing, and fails closed on a bad answer', async () => {
    const missing = deps({ callUserRpc: async () => ({ ok: false, status: 404, data: { code: 'PGRST202' } }) });
    const off = await handleNotificationPreferences(request('GET'), missing);
    expect(off.status).toBe(404);
    expect(await off.json()).toMatchObject({ code: 'NOTIFICATION_PREFERENCES_OFF' });
    const broken = deps({ callUserRpc: async () => ({ ok: false, status: 500, data: {} }) });
    expect((await handleNotificationPreferences(request('GET'), broken)).status).toBe(503);
    const odd = deps({ callUserRpc: async () => ({ ok: true, status: 200, data: { push: 'yes' } }) });
    expect((await handleNotificationPreferences(request('GET'), odd)).status).toBe(503);
  });
});
