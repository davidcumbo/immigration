// Drives the REAL onlineManager (@tanstack/react-query's own connectivity
// signal) via its setOnline() test hook, and the REAL queryClient singleton
// this module reads from — not a re-implementation of either.
//
// networkStatus.ts keeps its state at module scope (by design — it is meant
// to be one shared, app-wide store), so this file does NOT reset modules
// between tests: doing that would give networkStatus.ts a fresh internal
// `onlineManager`/`queryClient` import disconnected from the ones this test
// file drives, and the two would never talk to each other. Instead, fake
// timers run for the whole file so every test can deterministically flush
// networkStatus.ts's reconnect-grace timer back to a clean baseline in
// `afterEach`, regardless of what the test itself did.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { onlineManager } from '@tanstack/react-query';
import { queryClient } from './queryClient';
import { __testing, didJustReconnect, getNetworkState, subscribeToNetworkState } from './networkStatus';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => { resolve = res; });
  return { promise, resolve };
}

beforeEach(() => {
  vi.useFakeTimers();
  onlineManager.setOnline(true);
  queryClient.clear();
});

afterEach(() => {
  // Flush any pending reconnect-grace timer this test left behind, so the
  // next test always starts from a clean 'online' baseline regardless of
  // what this one did.
  vi.advanceTimersByTime(__testing.RECONNECT_GRACE_MS + 1);
  vi.useRealTimers();
  onlineManager.setOnline(true);
  queryClient.clear();
});

describe('getNetworkState', () => {
  it('is online when onlineManager reports online', () => {
    expect(getNetworkState()).toBe('online');
  });

  it('reports offline immediately when the browser goes offline', () => {
    onlineManager.setOnline(false);
    expect(getNetworkState()).toBe('offline');
  });

  it('returns to reconnecting (not straight to online) the instant connectivity returns', () => {
    onlineManager.setOnline(false);
    onlineManager.setOnline(true);
    expect(getNetworkState()).toBe('reconnecting');
  });
});

describe('reconnecting resolves to online once real fetch activity settles', () => {
  it('stays reconnecting while a query is actively fetching, then flips to online', async () => {
    onlineManager.setOnline(false);
    onlineManager.setOnline(true);
    expect(getNetworkState()).toBe('reconnecting');

    const inFlight = deferred<string>();
    const fetchPromise = queryClient.fetchQuery({
      queryKey: ['network-status-test'],
      queryFn: () => inFlight.promise,
    });
    // fetchQuery does not synchronously register the query as "fetching" in
    // the cache — under fake timers, advancing by 0 flushes that microtask
    // without needing real timers (a plain `await` alone would never resolve
    // under vi.useFakeTimers()).
    await vi.advanceTimersByTimeAsync(0);

    // Still reconnecting: a real refetch is in flight.
    expect(getNetworkState()).toBe('reconnecting');

    inFlight.resolve('done');
    await fetchPromise;

    expect(getNetworkState()).toBe('online');
  });
});

describe('reconnecting has a bounded fallback when nothing needs refetching', () => {
  it('falls back to online after the grace window even with zero fetch activity', () => {
    onlineManager.setOnline(false);
    onlineManager.setOnline(true);
    expect(getNetworkState()).toBe('reconnecting');

    vi.advanceTimersByTime(__testing.RECONNECT_GRACE_MS + 1);

    expect(getNetworkState()).toBe('online');
  });

  it('does not fall back before the grace window elapses', () => {
    onlineManager.setOnline(false);
    onlineManager.setOnline(true);

    vi.advanceTimersByTime(__testing.RECONNECT_GRACE_MS - 100);

    expect(getNetworkState()).toBe('reconnecting');
  });
});

describe('didJustReconnect', () => {
  it('is true going from offline to online', () => {
    expect(didJustReconnect('offline', 'online')).toBe(true);
  });

  it('is true going from offline to reconnecting', () => {
    expect(didJustReconnect('offline', 'reconnecting')).toBe(true);
  });

  it('is false when already online', () => {
    expect(didJustReconnect('online', 'online')).toBe(false);
  });

  it('is false when going offline', () => {
    expect(didJustReconnect('online', 'offline')).toBe(false);
  });

  it('is false transitioning within the non-offline states', () => {
    expect(didJustReconnect('reconnecting', 'online')).toBe(false);
  });
});

describe('subscribeToNetworkState', () => {
  it('notifies listeners only when the tri-state value actually changes', () => {
    const seen: string[] = [];
    const unsubscribe = subscribeToNetworkState((state) => seen.push(state));

    onlineManager.setOnline(false);
    onlineManager.setOnline(false); // no-op: onlineManager itself dedupes same-value calls
    onlineManager.setOnline(true);

    unsubscribe();
    onlineManager.setOnline(false); // after unsubscribe: must not be seen

    expect(seen).toEqual(['offline', 'reconnecting']);
  });
});
