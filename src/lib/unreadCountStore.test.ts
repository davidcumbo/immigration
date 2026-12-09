import { describe, expect, it, vi } from 'vitest';
import { createUnreadCountStore, EMPTY_UNREAD_COUNTS } from './unreadCountStore';

function env() {
  const timers = new Map<unknown, () => void>();
  let now = 1_000;
  let timerId = 0;
  return {
    now: () => now,
    advance(ms: number) { now += ms; },
    flush() {
      for (const cb of [...timers.values()]) cb();
      timers.clear();
    },
    env: {
      now: () => now,
      random: () => 0.5,
      setTimer: (callback: () => void) => {
        const id = ++timerId;
        timers.set(id, callback);
        return id;
      },
      clearTimer: (handle: unknown) => { timers.delete(handle); },
      isVisible: () => true,
      onVisible: () => () => {},
      onReconnect: () => () => {},
    },
  };
}

describe('createUnreadCountStore', () => {
  it('starts empty and commits fetched totals', async () => {
    const e = env();
    const fetchCounts = vi.fn(async () => ({ messages: 3, notifications: 1 }));
    const store = createUnreadCountStore(fetchCounts, e.env);
    expect(store.getState()).toEqual(EMPTY_UNREAD_COUNTS);
    store.start('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
    await Promise.resolve();
    await Promise.resolve();
    expect(fetchCounts).toHaveBeenCalled();
    expect(store.getState()).toEqual({ messages: 3, notifications: 1 });
  });

  it('patch updates without a fetch', () => {
    const e = env();
    const store = createUnreadCountStore(async () => EMPTY_UNREAD_COUNTS, e.env);
    store.seed('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', { messages: 2, notifications: 0 });
    store.patch({ messages: 0 });
    expect(store.getState()).toEqual({ messages: 0, notifications: 0 });
  });

  it('keeps an optimistic notification digit while GET still returns 0 (queue lag)', async () => {
    const e = env();
    let server = { messages: 0, notifications: 0 };
    const store = createUnreadCountStore(async () => ({ ...server }), e.env);
    store.start('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
    await Promise.resolve();
    await Promise.resolve();
    store.patch({ notifications: 1 });
    expect(store.getState().notifications).toBe(1);
    // Poll before himmih-unread-counters has the bump — must not wipe the "1".
    await store.refresh({ force: true });
    expect(store.getState().notifications).toBe(1);
    server = { messages: 0, notifications: 1 };
    await store.refresh({ force: true });
    expect(store.getState().notifications).toBe(1);
  });

  it('clears the hold when the tray SETs notifications to 0', async () => {
    const e = env();
    const store = createUnreadCountStore(async () => ({ messages: 0, notifications: 0 }), e.env);
    store.seed('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', { messages: 0, notifications: 0 });
    store.patch({ notifications: 2 });
    store.patch({ notifications: 0 });
    await store.refresh({ force: true });
    expect(store.getState().notifications).toBe(0);
  });

  it('patch bumps updatedAt so in-app alerts see a live arrival', () => {
    const e = env();
    const store = createUnreadCountStore(async () => EMPTY_UNREAD_COUNTS, e.env);
    store.seed('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', { messages: 0, notifications: 0 });
    const before = store.getUpdatedAt();
    e.advance(50);
    store.patch({ notifications: 1 });
    expect(store.getUpdatedAt()).toBeGreaterThan(before);
  });
});

describe('UNREAD_COUNT_TIMING', () => {
  it('polls the precomputed edge counter often enough for near-instant catch-up', async () => {
    const { UNREAD_COUNT_TIMING } = await import('./unreadCountStore');
    expect(UNREAD_COUNT_TIMING.intervalMs).toBeLessThanOrEqual(15_000);
    expect(UNREAD_COUNT_TIMING.optimisticHoldMs).toBeGreaterThanOrEqual(40_000);
  });
});
