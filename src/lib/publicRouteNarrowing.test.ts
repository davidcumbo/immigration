import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';

/**
 * `isPublicRoute` in App.tsx is the gate between "the whole social product" and "a small,
 * reviewed SEO/legal/acquisition surface." This file asserts the narrowed shape directly
 * against the route-guard source, because the failure mode that matters here — a list/search
 * page quietly staying reachable by a stale prefix entry — is invisible to a rendering test
 * that only checks the routes someone remembered to exercise.
 */

const APP_SOURCE = readSource('src/App.tsx');

function isPublicRouteBlock(): string {
  // Starts at isBlogArticleDeepLink rather than isPublicRoute itself: the deep-link check is
  // computed just above and referenced inside the isPublicRoute expression, so both need to be
  // in view for the blog-specific assertions below.
  const start = APP_SOURCE.indexOf('const isBlogArticleDeepLink');
  const end = APP_SOURCE.indexOf('if (!session && !isPublicRoute)');
  expect(start, 'isBlogArticleDeepLink declaration not found').toBeGreaterThan(-1);
  expect(end, 'isPublicRoute guard not found').toBeGreaterThan(start);
  return APP_SOURCE.slice(start, end);
}

describe('strategic SEO surface stays public', () => {
  const block = isPublicRouteBlock();

  it('keeps the home landing route public', () => {
    expect(block).toMatch(/'\/'/);
  });

  it('keeps individual specialist/business detail public via prefix, not the whole directory', () => {
    expect(block).toContain("'/specialists/'");
    // The bare list path must not appear as an exact-match entry.
    expect(block).not.toMatch(/\[\s*'\/specialists'[\s,]/);
  });

  // One person, one profile (2026-10-22): a specialist's profile IS their public page, so the
  // profile prefix is public. The bare profile route, the editor and the community page under it
  // carry their own session check in the route tree; only /profile/:id is left to ProfilePage,
  // which sends a visitor with no session to the Join screen for anything but a listed specialist.
  it('keeps a profile reachable via prefix (the specialist profile), never the bare profile route', () => {
    expect(block).toContain("'/profile/'");
    expect(block).not.toMatch(/\[\s*'\/profile'[\s,]/);
    for (const route of ['/profile', '/profile/community', '/profile/edit']) {
      const index = APP_SOURCE.indexOf(`path="${route}"`);
      const line = APP_SOURCE.slice(index, APP_SOURCE.indexOf('\n', index));
      expect(line, route).toContain('session ?');
    }
    expect(APP_SOURCE).toContain('<Route path="/profile/:id" element={<ProfilePage />} />');
  });

  it('keeps individual job detail public, not the jobs board', () => {
    expect(block).toContain("'/jobs/'");
    expect(block).not.toMatch(/\[\s*'\/jobs'[\s,]/);
  });

  it('keeps individual accommodation detail public, not the listings index', () => {
    expect(block).toContain("'/accommodations/'");
    expect(block).not.toMatch(/\[\s*'\/accommodations'[\s,]/);
  });

  it('keeps individual event detail public, not the events index', () => {
    expect(block).toContain("'/eventos/'");
    expect(block).not.toMatch(/\[\s*'\/eventos'[\s,]/);
  });

  // The owner, 2026-10-30: "indexe todos países". A country's page is FULLY STATIC (the ISO list, the facts
  // and the guides ship with the app), so unlike the list pages above it opens no database read — except
  // the Comunidade tab, which CountryDetailPage draws only with a session. The bare list stays behind the
  // login (the "removed" list below). Both halves are pinned: the prefix, and the session gate on the tab.
  it('keeps a country\'s own page public via prefix, never the bare list — and the groups need a session', () => {
    expect(block).toContain("'/countries/'");
    expect(block).not.toMatch(/\[\s*'\/countries'[\s,]/);
    const page = readSource('src/pages/CountryDetailPage.tsx');
    // Drawn only with a session; without one the tab and a shared ?tab=comunidade address ask for the login.
    expect(page).toContain('const communityTab = Boolean(session) && communityRequested;');
    expect(page).toContain('if (!session && communityRequested) return <Navigate to="/auth" replace state={{ from: location }} />;');
    expect(page).toContain("navigate('/auth', { state: { from: location } })");
    // Back on the capa: signed-in members return to Destinos; visitors to home.
    expect(page).toContain("const backTo = session ? '/countries' : '/'");
  });

  it('keeps the blog article deep link public via its own slug check, not the bare list path', () => {
    expect(block).toMatch(/pathname === '\/blog'/);
    expect(block).toMatch(/search/);
  });

  it('keeps auth, password recovery, institutional pages and creator education public', () => {
    for (const route of ['/auth', '/reset-password', '/terms', '/privacy', '/cookies', '/about', '/accessibility', '/creator-education', '/business-education', '/ads-education']) {
      expect(block).toContain(`'${route}'`);
    }
  });
});

describe('non-public social surfaces were removed from the allowlist', () => {
  const block = isPublicRouteBlock();

  // Every one of these used to be reachable anonymously (list/search pages, or a generic
  // feed-post prefix) and must not be any more — an entry surviving here would silently
  // reopen exactly the surface this narrowing exists to close.
  const removed = [
    "'/specialists'", "'/services'", "'/jobs'", "'/accommodations'", "'/education'",
    "'/countries'", "'/market'", "'/turismo'", "'/eventos'", "'/statistics'", "'/process'",
    "'/community'", "'/community-groups'", "'/register-business'", "'/shorts'",
    "'/post/'", "'/statistics/'", "'/turismo/jornada/'", "'/shorts/'",
  ];

  it.each(removed)('does not list %s as public', (token) => {
    expect(block).not.toContain(token);
  });
});

describe('route tree: non-public pages still require a session', () => {
  // Cross-checked against the actual <Route> declarations rather than hardcoded paths, so a
  // renamed route can't silently drop out of this check.
  const nonPublicRoutePaths = ['/specialists', '/jobs', '/accommodations', '/eventos', '/market', '/community'];

  it.each(nonPublicRoutePaths)('%s has a <Route> but is not in the public allowlist', (route) => {
    expect(APP_SOURCE).toContain(`path="${route}"`);
    const block = isPublicRouteBlock();
    expect(block).not.toMatch(new RegExp(`'${route}'(?!/)`));
  });
});
