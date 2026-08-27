import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * `isPublicRoute` in App.tsx is the gate between "the whole social product" and "a small,
 * reviewed SEO/legal/acquisition surface." This file asserts the narrowed shape directly
 * against the route-guard source, because the failure mode that matters here — a list/search
 * page quietly staying reachable by a stale prefix entry — is invisible to a rendering test
 * that only checks the routes someone remembered to exercise.
 */

const APP_SOURCE = fs.readFileSync(path.join(process.cwd(), 'src/App.tsx'), 'utf8');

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

  it('keeps the blog article deep link public via its own slug check, not the bare list path', () => {
    expect(block).toMatch(/pathname === '\/blog'/);
    expect(block).toMatch(/search/);
  });

  it('keeps auth, password recovery and the five legal/institutional pages public', () => {
    for (const route of ['/auth', '/reset-password', '/terms', '/privacy', '/cookies', '/about', '/accessibility']) {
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
    "'/post/'", "'/countries/'", "'/statistics/'", "'/turismo/jornada/'", "'/shorts/'",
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
