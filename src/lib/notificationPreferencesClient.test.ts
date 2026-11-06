import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NOTIFICATION_CATEGORIES as WORKER_CATEGORIES, NOTIFICATION_PREFERENCES_ROUTE as WORKER_ROUTE } from '../../worker/account/notifications';

const mocks = vi.hoisted(() => ({ getSession: vi.fn() }));
vi.mock('./supabase', () => ({ supabase: { auth: { getSession: mocks.getSession } } }));

import {
  NOTIFICATION_CATEGORIES, NOTIFICATION_PREFERENCES_ROUTE, fetchNotificationPreferences, parsePreferencesAnswer, saveNotificationPreferences,
} from './notificationPreferencesClient';

const signedIn = () => ({ data: { session: { user: { id: 'u1' }, access_token: 'tok' } } });
const answer = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('the notification preferences client', () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    mocks.getSession.mockReset().mockResolvedValue(signedIn());
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('names the same route and categories as the Worker', () => {
    expect(NOTIFICATION_PREFERENCES_ROUTE).toBe(WORKER_ROUTE);
    expect([...NOTIFICATION_CATEGORIES]).toEqual([...WORKER_CATEGORIES]);
  });

  it('reads through the Worker with the live token, never cached', async () => {
    fetchMock.mockResolvedValue(answer(200, { ok: true, preferences: { push: true, email: false, muted: ['journey'] } }));
    expect(await fetchNotificationPreferences()).toEqual({ status: 'ok', preferences: { push: true, email: false, muted: ['journey'] } });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toMatch(/\/api\/account\/notifications$/);
    expect(init.method).toBe('GET');
    expect(init.cache).toBe('no-store');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer tok');
  });

  it('writes the whole preference set and answers what the database kept', async () => {
    fetchMock.mockResolvedValue(answer(200, { ok: true, preferences: { push: false, email: true, muted: [] } }));
    const outcome = await saveNotificationPreferences({ push: false, email: true, muted: [] });
    expect(outcome).toEqual({ status: 'ok', preferences: { push: false, email: true, muted: [] } });
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(init.method).toBe('PUT');
    expect(JSON.parse(init.body as string)).toEqual({ push: false, email: true, muted: [] });
  });

  it('tells the screen when the feature is off, and fails closed otherwise', async () => {
    fetchMock.mockResolvedValue(answer(404, { code: 'NOTIFICATION_PREFERENCES_OFF' }));
    expect(await fetchNotificationPreferences()).toEqual({ status: 'unavailable' });
    fetchMock.mockResolvedValue(answer(503, {}));
    expect(await fetchNotificationPreferences()).toEqual({ status: 'failed' });
    fetchMock.mockResolvedValue(answer(200, { ok: true, preferences: { push: 'yes', email: true, muted: [] } }));
    expect(await fetchNotificationPreferences()).toEqual({ status: 'failed' });
    fetchMock.mockRejectedValue(new TypeError('offline'));
    expect(await fetchNotificationPreferences()).toEqual({ status: 'failed' });
    mocks.getSession.mockResolvedValue({ data: { session: null } });
    expect(await fetchNotificationPreferences()).toEqual({ status: 'failed' });
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it('checks an answer field by field', () => {
    expect(parsePreferencesAnswer({ preferences: { push: true, email: true, muted: ['bookings', 'bookings'] } })).toEqual({ push: true, email: true, muted: ['bookings'] });
    expect(parsePreferencesAnswer({ preferences: { push: true, email: true, muted: ['x'] } })).toBeNull();
    expect(parsePreferencesAnswer({ preferences: [] })).toBeNull();
    expect(parsePreferencesAnswer(null)).toBeNull();
  });
});
