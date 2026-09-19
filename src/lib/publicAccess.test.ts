import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readSource } from '../test/readSource';

/**
 * Guards for the platform's anonymous surface, from the client side.
 *
 * Two things are covered here, and they fail for different reasons:
 *
 *   - The legal/informational pages must keep working with no session and no backend at all.
 *     Those assertions read the real source, because the thing that would break them is an
 *     edit elsewhere — someone trimming the public-route allowlist, or adding a database call
 *     to a page whose whole value is that it loads during an outage.
 *
 *   - The shared geography helper must issue exactly one request per page load and filter
 *     locally, because the signup form asks for a country immediately after a continent and
 *     the old code went back to the database on every change.
 */

const APP_SOURCE = readSource('src/App.tsx');

/** Routes that must stay reachable without authentication. Not invented — read off the route
 *  tree in App.tsx, where each already has a <Route> and an allowlist entry. */
const PUBLIC_LEGAL_ROUTES = ['/terms', '/privacy', '/cookies', '/about', '/accessibility'] as const;

const LEGAL_PAGE_FILES: Record<string, string> = {
  '/terms': 'src/pages/TermsPage.tsx',
  '/privacy': 'src/pages/PrivacyPage.tsx',
  '/cookies': 'src/pages/CookiePage.tsx',
  '/about': 'src/pages/AboutPage.tsx',
  '/accessibility': 'src/pages/AccessibilityPage.tsx',
};

describe('legal and informational pages stay public', () => {
  it('keeps every legal route in the unauthenticated allowlist', () => {
    // isPublicRoute is what decides whether AppContent redirects to /auth. A route dropped
    // from this list starts bouncing logged-out visitors to a login screen.
    const allowlist = APP_SOURCE.slice(
      APP_SOURCE.indexOf('const isPublicRoute'),
      APP_SOURCE.indexOf('if (!session && !isPublicRoute)'),
    );
    expect(allowlist.length).toBeGreaterThan(0);
    for (const route of PUBLIC_LEGAL_ROUTES) {
      expect(allowlist).toContain(`'${route}'`);
    }
  });

  it('routes each legal path to a real page component', () => {
    for (const route of PUBLIC_LEGAL_ROUTES) {
      expect(APP_SOURCE).toContain(`path="${route}"`);
    }
  });

  it('renders legal pages with no Supabase, session or network dependency', () => {
    // These must survive a database outage, a Redis outage and a logged-out browser. The only
    // way to guarantee that is for the content to be static.
    for (const [route, file] of Object.entries(LEGAL_PAGE_FILES)) {
      const source = fs.readFileSync(path.join(process.cwd(), file), 'utf8');
      expect(source, `${route} must not query Supabase`).not.toMatch(/supabase\s*\.\s*(from|rpc|auth)\s*\(/);
      expect(source, `${route} must not require a session`).not.toContain('useAuth(');
      expect(source, `${route} must not fetch on load`).not.toMatch(/\bfetch\s*\(/);
    }
  });

  it('does not gate any legal route behind a session check in the route tree', () => {
    // e.g. `element={session ? <X /> : <Navigate to="/auth" ... />}` — used legitimately for
    // /eventos/criar and friends, and it must never appear on a legal route.
    for (const route of PUBLIC_LEGAL_ROUTES) {
      const index = APP_SOURCE.indexOf(`path="${route}"`);
      const line = APP_SOURCE.slice(index, APP_SOURCE.indexOf('\n', index));
      expect(line, `${route} must not be session-gated`).not.toContain('session ?');
      expect(line, `${route} must not redirect`).not.toContain('Navigate');
    }
  });
});

describe('public geography helper', () => {
  const geoPayload = {
    continents: [
      { id: 'c1', name: 'Europa' },
      { id: 'c2', name: 'África' },
    ],
    countries: [
      { id: 'p1', name: 'Portugal', continent_id: 'c1' },
      { id: 'e1', name: 'Espanha', continent_id: 'c1' },
      { id: 'a1', name: 'Angola', continent_id: 'c2' },
    ],
  };

  /** No session anywhere — this is a cold, logged-out browser on the signup form. */
  const supabaseStub = {
    auth: { getSession: vi.fn(async () => ({ data: { session: null } })) },
    from: vi.fn(() => ({
      select: vi.fn(() => ({ order: vi.fn(async () => ({ data: null, error: new Error('permission denied') })) })),
    })),
  };

  beforeEach(() => {
    vi.resetModules();
    vi.doMock('./supabase', () => ({ supabase: supabaseStub }));
  });

  async function load() {
    return import('./referenceGeo');
  }

  it('lets a logged-out visitor read geography', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(geoPayload), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const { fetchContinents } = await load();
    const continents = await fetchContinents();

    expect(continents).toHaveLength(2);
    expect(fetchMock).toHaveBeenCalledWith('/api/public/reference/geo');
    vi.unstubAllGlobals();
  });

  it('sends no Authorization header, so the response stays cacheable for everyone', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(geoPayload), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const { fetchContinents } = await load();
    await fetchContinents();

    // Called with the URL only — no init object, therefore no headers.
    expect(fetchMock.mock.calls[0]).toHaveLength(1);
    vi.unstubAllGlobals();
  });

  it('issues ONE request no matter how many callers ask at once', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(geoPayload), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const { fetchContinents, fetchCountriesByContinent } = await load();
    await Promise.all([
      fetchContinents(),
      fetchContinents(),
      fetchCountriesByContinent('c1'),
      fetchCountriesByContinent('c2'),
    ]);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });

  it('filters countries in memory, so switching continent costs no request', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(geoPayload), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const { fetchCountriesByContinent } = await load();

    const europe = await fetchCountriesByContinent('c1');
    const africa = await fetchCountriesByContinent('c2');
    const none = await fetchCountriesByContinent('c-missing');

    expect(europe.map((c) => c.name).sort()).toEqual(['Espanha', 'Portugal']);
    expect(africa.map((c) => c.name)).toEqual(['Angola']);
    expect(none).toEqual([]);
    // Four calls into the helper, still one network request.
    expect(fetchMock).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });

  it('does not memoize a failure for the rest of the session', async () => {
    // First attempt: the route is down and the logged-out fallback query is refused too.
    vi.stubGlobal('fetch', vi.fn(async () => new Response('nope', { status: 503 })));
    const { fetchContinents } = await load();
    expect(await fetchContinents()).toEqual([]);
    vi.unstubAllGlobals();

    // A retry on the next interaction must be allowed to succeed.
    const recovered = vi.fn(async () => new Response(JSON.stringify(geoPayload), { status: 200 }));
    vi.stubGlobal('fetch', recovered);
    expect(await fetchContinents()).toHaveLength(2);
    expect(recovered).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });

  it('never throws at a call site, even when every path fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline'); }));

    const { fetchContinents, fetchCountriesByContinent } = await load();
    await expect(fetchContinents()).resolves.toEqual([]);
    await expect(fetchCountriesByContinent('c1')).resolves.toEqual([]);
    vi.unstubAllGlobals();
  });
});
