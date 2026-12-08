// @vitest-environment jsdom
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RouteShell, hasStoredSession, routeShellKind } from './RouteShell';
import { AUTH_STORAGE_KEY } from '../../lib/supabase';
import { readSource } from '../../test/readSource';

// Home's shell labels its mode bar and side rail in the reader's language; in the app it always
// sits inside LanguageProvider (App.tsx's AppContent).
vi.mock('../../lib/LanguageContext', () => ({
  useLanguage: () => ({ t: (key: string) => key, language: 'pt' }),
}));

const draw = (path: string, signedIn: boolean) => renderToStaticMarkup(
  React.createElement(MemoryRouter, { initialEntries: [path] }, React.createElement(RouteShell, { signedIn })),
);

afterEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe('RouteShell', () => {
  it('gives each page its own shape, the same for the session check and the code download', () => {
    expect(routeShellKind('/', true)).toBe('home');
    expect(routeShellKind('/', false)).toBe('blank');
    expect(routeShellKind('/my-journey', true)).toBe('journey');
    expect(routeShellKind('/profile', true)).toBe('member');
    expect(routeShellKind('/profile/0b8c3a52-1111-4c4c-9a9a-123456789abc', false)).toBe('member');
    // A specialist's old address only redirects to their profile, so it waits as a profile does.
    expect(routeShellKind('/specialists/0b8c3a52-1111-4c4c-9a9a-123456789abc', false)).toBe('member');
    // Pages under /profile/ that are not a profile: the editor and the community page.
    expect(routeShellKind('/profile/edit', true)).toBe('page');
    expect(routeShellKind('/profile/community', true)).toBe('page');
    expect(routeShellKind('/jobs', true)).toBe('page');
    // The video session: a black full-screen wait, never the page shell's bar and cards.
    expect(routeShellKind('/session/0b8c3a52-1111-4c4c-9a9a-123456789abc', true)).toBe('call');
    // Ad detail never flashes StaticRouteShell — the unit is already on the card/slide.
    expect(routeShellKind('/publicidade/0b8c3a52-1111-4c4c-9a9a-123456789abc', true)).toBe('blank');
  });

  it('draws the video session as a black screen with a muted ring', () => {
    const call = draw('/session/0b8c3a52-1111-4c4c-9a9a-123456789abc', true);
    expect(call).toContain('data-static-shell="call"');
    expect(call).toContain('bg-black');
    expect(call).toContain('animate-spin');
    expect(call).not.toContain('ui-bar');
  });

  it('draws Home as the whole feed only for a session; the landing view has none of it', () => {
    const home = draw('/', true);
    expect(home).toContain('data-static-shell="home-feed"');
    // The Home Feed's full shape (HomeFeedShell): the stories band, the mode bar, the side rail.
    expect(home).toContain('h-[calc(140px+env(safe-area-inset-top))] sm:h-[172px]');
    expect(home).toContain('pt-[env(safe-area-inset-top)] sm:pt-0');
    expect(home).toContain('home-feed-sheet-top');
    expect(home).toContain('home-feed-mode-bar');
    expect(home).toContain('home-feed-sheet');
    expect(home).toContain('feedTabText');
    expect(home).toContain('recommendedSpecialists');
    const landing = draw('/', false);
    expect(landing).toContain('data-static-shell="route"');
    expect(landing).not.toContain('animate-pulse');
  });

  it('draws the Journey and other pages with their own shells, never the old dashboard', () => {
    expect(draw('/my-journey', true)).toContain('data-static-shell="journey"');
    const page = draw('/jobs', true);
    expect(page).toContain('data-static-shell="route"');
    expect(page).not.toContain('h-12 w-full rounded-lg');
  });

  it('reads a stored session before the auth client answers, and survives a blocked storage', () => {
    expect(hasStoredSession()).toBe(false);
    window.localStorage.setItem(AUTH_STORAGE_KEY, '{"access_token":"x"}');
    expect(hasStoredSession()).toBe(true);
    // Storage blocked (Safari private mode, cookies off): reaching localStorage itself throws.
    const own = Object.getOwnPropertyDescriptor(window, 'localStorage');
    Object.defineProperty(window, 'localStorage', { configurable: true, get() { throw new Error('SecurityError'); } });
    try {
      expect(hasStoredSession()).toBe(false);
    } finally {
      if (own) Object.defineProperty(window, 'localStorage', own);
      else delete (window as unknown as Record<string, unknown>).localStorage;
    }
  });

  // The session check used to draw a pre-redesign dashboard: on a phone, six sidebar rows and two
  // side cards stacked above the posts — shapes no page has.
  it('is what App draws while the session is checked and while a route downloads', () => {
    const app = readSource('src/App.tsx');
    const sessionBranch = app.slice(app.indexOf('if (sessionLoading) {'), app.indexOf('if (sessionLoading) {') + 400);
    expect(sessionBranch).toContain('<Layout chrome={false}>');
    expect(sessionBranch).toContain('<RouteShell signedIn={hasStoredSession()} />');
    expect(app).toContain('<Suspense fallback={<RouteShell signedIn={!!session} />}>');
    expect(app).not.toMatch(/Array\.from\(\{ length: 6 \}\)[\s\S]{0,120}h-12 w-full rounded-lg/);
  });
});
