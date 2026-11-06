// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, NavigationType, useNavigate, type NavigateFunction } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RouteScrollRestoration, isScrollManagedRoute, routeScrollTarget } from './RouteScrollRestoration';
import { clearRouteState } from '../lib/routeState';

vi.mock('../lib/AuthContext', () => ({ useAuth: () => ({ user: { id: 'member-1' } }) }));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

describe('isScrollManagedRoute', () => {
  it('covers long cache-first routes', () => {
    for (const route of ['/', '/profile', '/profile/user-1', '/notifications', '/search', '/market', '/market/category/tenis_sapatilhas', '/organization/33333333-3333-4333-8333-333333333333']) {
      expect(isScrollManagedRoute(route)).toBe(true);
    }
  });

  it('keeps a HIMMIH BUY product page out: it opens at its top, its category keeps its place', () => {
    for (const route of ['/market/aaaaaaaa-0000-4000-8000-000000000001', '/market/category', '/market/category/x/y']) {
      expect(isScrollManagedRoute(route)).toBe(false);
    }
  });

  it('leaves top-first and internally-scrolled routes out of the position memory', () => {
    for (const route of ['/auth', '/settings', '/admin', '/messages', '/shorts', '/chat-group/1']) {
      expect(isScrollManagedRoute(route)).toBe(false);
    }
  });
});

describe('routeScrollTarget', () => {
  const top = { x: 0, y: 0 };
  const saved = { x: 0, y: 1800 };
  it('opens every page at its top, a list or a profile included', () => {
    for (const navigationType of [NavigationType.Push, NavigationType.Replace]) {
      expect(routeScrollTarget({ managed: false, pageChanged: true, navigationType, saved: null })).toEqual(top);
      expect(routeScrollTarget({ managed: true, pageChanged: true, navigationType, saved })).toEqual(top);
    }
  });

  it('returns to the saved place only when going back or forward to a list or a profile', () => {
    expect(routeScrollTarget({ managed: true, pageChanged: true, navigationType: NavigationType.Pop, saved })).toEqual(saved);
    expect(routeScrollTarget({ managed: true, pageChanged: true, navigationType: NavigationType.Pop, saved: null })).toEqual(top);
    expect(routeScrollTarget({ managed: false, pageChanged: true, navigationType: NavigationType.Pop, saved: null })).toEqual(top);
  });

  it('keeps the place on a query change of the same page, except a list', () => {
    expect(routeScrollTarget({ managed: false, pageChanged: false, navigationType: NavigationType.Replace, saved: null })).toBeNull();
    expect(routeScrollTarget({ managed: false, pageChanged: false, navigationType: NavigationType.Pop, saved: null })).toBeNull();
    expect(routeScrollTarget({ managed: true, pageChanged: false, navigationType: NavigationType.Push, saved })).toEqual(top);
  });
});

// The app's real component in a router, with the window's scroll recorded: what the visitor sees.
describe('RouteScrollRestoration', () => {
  let navigate: NavigateFunction;
  function Capture() {
    navigate = useNavigate();
    return null;
  }
  let root: ReturnType<typeof createRoot>;
  let host: HTMLDivElement;
  const scrolls: Array<[number, number]> = [];
  const setScrollY = (y: number) => Object.defineProperty(window, 'scrollY', { configurable: true, value: y });
  const go = (to: string | number, replace = false) => act(() => {
    if (typeof to === 'number') navigate(to);
    else navigate(to, { replace });
  });
  const last = () => scrolls[scrolls.length - 1];

  beforeEach(() => {
    clearRouteState();
    scrolls.length = 0;
    setScrollY(0);
    window.scrollTo = ((x: number, y: number) => {
      scrolls.push([x, y]);
      setScrollY(y);
    }) as typeof window.scrollTo;
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation(() => 1);
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => undefined);
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    act(() => root.render(React.createElement(MemoryRouter, { initialEntries: ['/'] },
      React.createElement(RouteScrollRestoration), React.createElement(Capture))));
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.restoreAllMocks();
  });

  it('opens a page at its top even when the page before was scrolled halfway down', () => {
    setScrollY(1800);
    go('/settings');
    expect(last()).toEqual([0, 0]);
    go('/my-journey');
    expect(last()).toEqual([0, 0]);
  });

  it('opens a profile at its top when it is opened again from a link', () => {
    go('/profile/user-1');
    setScrollY(900);
    go('/settings');
    go('/profile/user-1');
    expect(last()).toEqual([0, 0]);
  });

  it('brings the visitor back to where they were in the feed when they go back', () => {
    setScrollY(1800);
    go('/settings');
    expect(last()).toEqual([0, 0]);
    go(-1);
    expect(last()).toEqual([0, 1800]);
  });

  it('leaves the place alone when only the view state in the query changes', () => {
    go('/messages');
    setScrollY(300);
    const before = scrolls.length;
    go('/messages?id=conversation-1&type=user', true);
    expect(scrolls.length).toBe(before);
  });

  it('opens a screen of a page at its top: a Settings row near the bottom of the list', () => {
    go('/settings');
    setScrollY(1400);
    go('/settings?section=panfilo');
    expect(window.scrollY).toBe(0);
    setScrollY(500);
    go('/settings?section=account');
    expect(window.scrollY).toBe(0);
  });

  it('opens a journey screen and a document at their top, and Back from a screen too', () => {
    go('/my-journey?tab=documents');
    setScrollY(900);
    go('/my-journey?tab=documents&screen=origin');
    expect(window.scrollY).toBe(0);
    setScrollY(700);
    go('/my-journey?tab=documents&screen=document&doc=d1');
    expect(window.scrollY).toBe(0);
    setScrollY(600);
    go(-1);
    expect(window.scrollY).toBe(0);
  });

  it('takes the feed back to its top when Home is opened from Home', () => {
    setScrollY(1200);
    go('/');
    expect(last()).toEqual([0, 0]);
  });
});
