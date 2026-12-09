// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { __browserNotifTest, cacheNotificationPreferences, clearNotificationPreferencesCache } from './browserNotificationAlerts';

const NOTE = 'cccccccc-0000-4000-8000-00000000000c';

describe('browserNotificationAlerts prefs gate', () => {
  beforeEach(() => {
    __browserNotifTest.reset();
    vi.stubGlobal('Notification', {
      permission: 'granted',
    });
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
  });

  afterEach(() => {
    clearNotificationPreferencesCache();
    vi.unstubAllGlobals();
  });

  it('skips the popup when push is off', async () => {
    const spy = vi.fn();
    vi.stubGlobal('Notification', class {
      static permission = 'granted';
      constructor(...args: unknown[]) { spy(...args); }
      onclick = null;
      close() {}
    });
    cacheNotificationPreferences({ push: false, email: true, muted: [] });
    await __browserNotifTest.onArrival(NOTE, {
      payload: { id: NOTE, type: 'post_like', title: 'Like', content: 'Someone liked', link_path: '/notifications' },
    });
    expect(spy).not.toHaveBeenCalled();
  });

  it('skips muted categories even when push is on', async () => {
    const spy = vi.fn();
    vi.stubGlobal('Notification', class {
      static permission = 'granted';
      constructor(...args: unknown[]) { spy(...args); }
      onclick = null;
      close() {}
    });
    cacheNotificationPreferences({ push: true, email: true, muted: ['community'] });
    await __browserNotifTest.onArrival(NOTE, {
      payload: { id: NOTE, type: 'post_like', title: 'Like', content: 'Someone liked', link_path: '/notifications' },
    });
    expect(spy).not.toHaveBeenCalled();
  });

  it('shows when push is on and category is allowed', async () => {
    const spy = vi.fn();
    vi.stubGlobal('Notification', class {
      static permission = 'granted';
      constructor(...args: unknown[]) { spy(...args); }
      onclick = null;
      close() {}
    });
    cacheNotificationPreferences({ push: true, email: true, muted: [] });
    await __browserNotifTest.onArrival(NOTE, {
      payload: { id: NOTE, type: 'post_like', title: 'Like', content: 'Someone liked', link_path: '/post/1' },
    });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0][0]).toBe('Like');
  });
});
