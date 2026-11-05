import { describe, expect, it } from 'vitest';
import { APP_VERSION_ROUTE, appVersionAnswer, handleAppVersion, isAppVersionRequest } from './appVersion';

const json = (data: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...extra } });

describe('appVersionAnswer', () => {
  it('serves every app when nothing is configured', () => {
    expect(appVersionAnswer({})).toEqual({ v: 1, minVersion: '1.0.0', store: { ios: null, android: null } });
  });

  it('names the configured minimum and the store pages', () => {
    expect(appVersionAnswer({
      APP_MIN_VERSION: ' 1.4.0 ',
      APP_STORE_URL_IOS: 'https://apps.apple.com/app/id123',
      APP_STORE_URL_ANDROID: 'https://play.google.com/store/apps/details?id=com.immitrip.himmih',
    })).toEqual({
      v: 1,
      minVersion: '1.4.0',
      store: { ios: 'https://apps.apple.com/app/id123', android: 'https://play.google.com/store/apps/details?id=com.immitrip.himmih' },
    });
  });

  it('treats a malformed variable as unset, never as a lock-out', () => {
    expect(appVersionAnswer({ APP_MIN_VERSION: 'latest', APP_STORE_URL_IOS: 'http://insecure', APP_STORE_URL_ANDROID: 'play' }).minVersion).toBe('1.0.0');
    expect(appVersionAnswer({ APP_STORE_URL_IOS: 'http://insecure' }).store.ios).toBeNull();
  });
});

describe('handleAppVersion', () => {
  it('answers a public, briefly cacheable JSON', async () => {
    const response = handleAppVersion({ APP_MIN_VERSION: '1.1.0' }, json);
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('public, max-age=300');
    expect(await response.json()).toEqual({ v: 1, minVersion: '1.1.0', store: { ios: null, android: null } });
  });
});

describe('isAppVersionRequest', () => {
  it('answers GET and HEAD on the route, and nothing else', () => {
    expect(isAppVersionRequest(APP_VERSION_ROUTE, 'GET')).toBe(true);
    expect(isAppVersionRequest(APP_VERSION_ROUTE, 'HEAD')).toBe(true);
    for (const method of ['POST', 'PUT', 'DELETE', 'OPTIONS', 'PATCH']) expect(isAppVersionRequest(APP_VERSION_ROUTE, method)).toBe(false);
    expect(isAppVersionRequest(`${APP_VERSION_ROUTE}/x`, 'GET')).toBe(false);
    expect(isAppVersionRequest('/api/public/app-versions', 'GET')).toBe(false);
  });
});
