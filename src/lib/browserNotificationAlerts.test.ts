// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { __browserNotifTest, clearNotificationPreferencesCache } from './browserNotificationAlerts';

const NOTE = 'cccccccc-0000-4000-8000-00000000000c';

function stubNotification(spy: { (...args: unknown[]): unknown }) {
  vi.stubGlobal('Notification', class {
    static permission = 'granted';
    constructor(...args: unknown[]) { spy(...args); }
    onclick = null;
    close() {}
  });
}

describe('browserNotificationAlerts — notification_wanted gate only', () => {
  beforeEach(() => {
    __browserNotifTest.reset();
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
  });

  afterEach(() => {
    clearNotificationPreferencesCache();
    vi.unstubAllGlobals();
  });

  it('skips the popup when push_wanted is false (notification_wanted said no)', () => {
    const spy = vi.fn();
    stubNotification(spy);
    __browserNotifTest.onArrival(NOTE, {
      payload: {
        id: NOTE,
        type: 'post_like',
        title: 'Like',
        content: 'Someone liked',
        link_path: '/notifications',
        push_wanted: false,
      },
    });
    expect(spy).not.toHaveBeenCalled();
  });

  it('skips when push_wanted is missing — no invented client prefs path', () => {
    const spy = vi.fn();
    stubNotification(spy);
    __browserNotifTest.onArrival(NOTE, {
      payload: { id: NOTE, type: 'post_like', title: 'Like', content: 'Someone liked', link_path: '/notifications' },
    });
    expect(spy).not.toHaveBeenCalled();
  });

  it('shows when push_wanted is true (same gate as native FCM)', () => {
    const spy = vi.fn();
    stubNotification(spy);
    __browserNotifTest.onArrival(NOTE, {
      payload: {
        id: NOTE,
        type: 'post_like',
        title: 'Like',
        content: 'Someone liked',
        link_path: '/post/1',
        push_wanted: true,
      },
    });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0][0]).toBe('Like');
  });
});
