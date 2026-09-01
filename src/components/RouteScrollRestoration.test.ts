import { describe, expect, it } from 'vitest';
import { isScrollManagedRoute } from './RouteScrollRestoration';

describe('isScrollManagedRoute', () => {
  it('covers long cache-first routes', () => {
    for (const route of ['/', '/profile', '/profile/user-1', '/notifications', '/search', '/market']) {
      expect(isScrollManagedRoute(route)).toBe(true);
    }
  });

  it('leaves top-first and internally-scrolled routes alone', () => {
    for (const route of ['/auth', '/settings', '/admin', '/messages', '/shorts', '/chat-group/1']) {
      expect(isScrollManagedRoute(route)).toBe(false);
    }
  });
});
