/**
 * App wiring for precomputed unread badge totals (src/lib/unreadCountStore.ts).
 * AuthContext owns start/reset. Badges read useUnreadCounts — never session pulse.
 */

import { useSyncExternalStore } from 'react';
import { supabase } from './supabase';
import { didJustReconnect, getNetworkState, subscribeToNetworkState } from './networkStatus';
import { platformUrl } from './platform';
import { SESSION_UNREAD_COUNT_ROUTE } from './unreadCountSync';
import {
  createUnreadCountStore,
  EMPTY_UNREAD_COUNTS,
  type UnreadCountEnvironment,
  type UnreadCountsState,
} from './unreadCountStore';

const browserEnvironment: UnreadCountEnvironment = {
  now: () => Date.now(),
  random: () => Math.random(),
  setTimer: (callback, delayMs) => setTimeout(callback, delayMs),
  clearTimer: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
  isVisible: () => typeof document === 'undefined' || document.visibilityState === 'visible',
  onVisible(callback) {
    if (typeof document === 'undefined' || typeof window === 'undefined') return () => {};
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') callback();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('focus', callback);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('focus', callback);
    };
  },
  onReconnect(callback) {
    let previous = getNetworkState();
    const unsubscribe = subscribeToNetworkState((current) => {
      if (didJustReconnect(previous, current)) callback();
      previous = current;
    });
    return () => { unsubscribe(); };
  },
};

async function fetchUnreadCounts(): Promise<UnreadCountsState> {
  let token: string | null = null;
  try {
    token = (await supabase.auth.getSession()).data.session?.access_token ?? null;
  } catch {
    token = null;
  }
  if (!token) return EMPTY_UNREAD_COUNTS;
  const response = await fetch(platformUrl(SESSION_UNREAD_COUNT_ROUTE), {
    method: 'GET',
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok) throw new Error(`unread_count_${response.status}`);
  const body = await response.json() as { messages?: unknown; notifications?: unknown };
  const messages = typeof body.messages === 'number' && Number.isInteger(body.messages) && body.messages > 0
    ? body.messages
    : 0;
  const notifications = typeof body.notifications === 'number' && Number.isInteger(body.notifications) && body.notifications > 0
    ? body.notifications
    : 0;
  return { messages, notifications };
}

const store = createUnreadCountStore(async () => fetchUnreadCounts(), browserEnvironment);

export const startUnreadCounts = store.start;
export const resetUnreadCounts = store.reset;
export const seedUnreadCounts = store.seed;
export const refreshUnreadCounts = store.refresh;
export const patchUnreadCounts = store.patch;
export const getUnreadCounts = store.getState;
export const subscribeToUnreadCounts = store.subscribe;
export const getUnreadCountsUpdatedAt = store.getUpdatedAt;

export function useUnreadCountsState(): UnreadCountsState {
  return useSyncExternalStore(store.subscribe, store.getState, store.getState);
}
