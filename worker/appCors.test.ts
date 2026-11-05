import { describe, expect, it } from 'vitest';
import { APP_ORIGINS, appCorsPreflight, appOrigin, isPublicLibraryPath, withAppCors } from './appCors';

const IOS = 'capacitor://app.immitrip.com';
const ANDROID = 'https://app.immitrip.com';

function request(path: string, init: RequestInit & { origin?: string | null } = {}): Request {
  const headers = new Headers(init.headers);
  if (init.origin) headers.set('Origin', init.origin);
  return new Request(`https://immitrip.com${path}`, { ...init, headers });
}

describe('appOrigin', () => {
  it('recognises the two app origins exactly and nothing else', () => {
    expect(APP_ORIGINS).toEqual([IOS, ANDROID]);
    expect(appOrigin(request('/api/x', { origin: IOS }))).toBe(IOS);
    expect(appOrigin(request('/api/x', { origin: ANDROID }))).toBe(ANDROID);
    for (const other of [
      'https://immitrip.com',
      'https://www.immitrip.com',
      'https://app.immitrip.com.evil.example',
      'https://evil.example',
      'capacitor://localhost',
      'http://app.immitrip.com',
      'https://APP.immitrip.com',
      'null',
      '*',
      '',
    ]) {
      expect(appOrigin(request('/api/x', { origin: other })), other).toBeNull();
    }
    expect(appOrigin(request('/api/x'))).toBeNull();
  });
});

describe('appCorsPreflight', () => {
  it('answers the app preflight with no body, the one origin and no credentials', async () => {
    const response = appCorsPreflight(request('/api/ai/turn', {
      method: 'OPTIONS',
      origin: IOS,
      headers: { 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'authorization, content-type' },
    }));
    expect(response?.status).toBe(204);
    expect(await response!.text()).toBe('');
    expect(response!.headers.get('Access-Control-Allow-Origin')).toBe(IOS);
    expect(response!.headers.get('Access-Control-Allow-Methods')).toContain('POST');
    expect(response!.headers.get('Access-Control-Allow-Headers')).toContain('Authorization');
    expect(response!.headers.get('Access-Control-Allow-Credentials')).toBeNull();
    expect(response!.headers.get('Vary')).toBe('Origin');
  });

  it('is nobody else\'s business', () => {
    expect(appCorsPreflight(request('/api/x', { method: 'OPTIONS', origin: 'https://evil.example', headers: { 'Access-Control-Request-Method': 'POST' } }))).toBeNull();
    expect(appCorsPreflight(request('/api/x', { method: 'OPTIONS', headers: { 'Access-Control-Request-Method': 'POST' } }))).toBeNull();
    // Not a preflight: a plain OPTIONS keeps whatever answer the routes give it.
    expect(appCorsPreflight(request('/api/x', { method: 'OPTIONS', origin: IOS }))).toBeNull();
    expect(appCorsPreflight(request('/api/x', { method: 'GET', origin: IOS, headers: { 'Access-Control-Request-Method': 'GET' } }))).toBeNull();
  });

  it('never covers the cookie sessions', () => {
    for (const path of ['/api/ads/sso/start', '/api/ads', '/api/biz/orgs', '/api/biz']) {
      expect(appCorsPreflight(request(path, { method: 'OPTIONS', origin: ANDROID, headers: { 'Access-Control-Request-Method': 'POST' } })), path).toBeNull();
    }
    // A HIMMIH route whose name merely starts the same way is not a cookie session.
    expect(appCorsPreflight(request('/api/business/suggestions', { method: 'OPTIONS', origin: ANDROID, headers: { 'Access-Control-Request-Method': 'GET' } }))).not.toBeNull();
  });
});

describe('withAppCors', () => {
  const answer = (headers: Record<string, string> = {}, status = 200) =>
    new Response('{"ok":true}', { status, headers: { 'Content-Type': 'application/json', ...headers } });

  it('lets the app read the answer, keeps the body and the existing headers', async () => {
    const out = withAppCors(request('/api/feed/page', { origin: ANDROID }), answer({ 'X-Request-Id': 'abc', Vary: 'Accept-Encoding', 'Cache-Control': 'no-store' }));
    expect(out.status).toBe(200);
    expect(await out.json()).toEqual({ ok: true });
    expect(out.headers.get('Access-Control-Allow-Origin')).toBe(ANDROID);
    expect(out.headers.get('Access-Control-Allow-Credentials')).toBeNull();
    expect(out.headers.get('Access-Control-Expose-Headers')).toContain('X-Request-Id');
    expect(out.headers.get('Vary')).toBe('Accept-Encoding, Origin');
    expect(out.headers.get('Cache-Control')).toBe('no-store');
    expect(out.headers.get('X-Request-Id')).toBe('abc');
  });

  it('returns the very same response for every other origin and for no origin', () => {
    const original = answer();
    expect(withAppCors(request('/api/feed/page', { origin: 'https://immitrip.com' }), original)).toBe(original);
    expect(withAppCors(request('/api/feed/page', { origin: 'https://evil.example' }), original)).toBe(original);
    expect(withAppCors(request('/api/feed/page'), original)).toBe(original);
    expect(original.headers.get('Access-Control-Allow-Origin')).toBeNull();
  });

  it('never grants the cookie sessions, a response that sets a cookie, or a socket upgrade', () => {
    const cookieRoute = answer();
    expect(withAppCors(request('/api/ads/campaigns', { origin: IOS }), cookieRoute)).toBe(cookieRoute);
    expect(withAppCors(request('/api/biz/orgs', { origin: IOS }), cookieRoute)).toBe(cookieRoute);
    const setsCookie = answer({ 'Set-Cookie': 'session=abc; HttpOnly' });
    expect(withAppCors(request('/api/anything', { origin: IOS }), setsCookie)).toBe(setsCookie);
    // Node's Response cannot be built with status 101; the Worker's can, and only these two fields are read.
    const upgrade = { status: 101, headers: new Headers() } as unknown as Response;
    expect(withAppCors(request('/api/realtime/connect', { origin: IOS }), upgrade)).toBe(upgrade);
  });

  it('covers error answers too, so the app can read what went wrong', async () => {
    const out = withAppCors(request('/api/ai/turn', { origin: IOS }), answer({ 'Retry-After': '60' }, 429));
    expect(out.status).toBe(429);
    expect(out.headers.get('Access-Control-Allow-Origin')).toBe(IOS);
    expect(out.headers.get('Access-Control-Expose-Headers')).toContain('Retry-After');
  });
});

describe('isPublicLibraryPath', () => {
  it('names the fixed public libraries only', () => {
    for (const path of ['/covers/sea.webp', '/canvas/img/a/b.avif', '/canvas/manifest.json', '/geo/v1/maps/PT.json', '/icons/icon-192.png', '/market-categories/v1/x.webp', '/story-end-emoji/v1/x.webp', '/blog-covers/a.webp', '/people/x.jpg', '/og/himmih.png']) {
      expect(isPublicLibraryPath(path), path).toBe(true);
    }
    for (const path of ['/', '/index.html', '/assets/main-abc.js', '/media/avatars/x.jpg', '/private/docs/x.pdf', '/api/feed/page', '/sw.js', '/manifest.webmanifest']) {
      expect(isPublicLibraryPath(path), path).toBe(false);
    }
  });
});
