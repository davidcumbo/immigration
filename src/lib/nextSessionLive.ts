/**
 * Next booked mentoring session — formerly carried on session_pulse().next_session.
 * One RPC a minute while the tab is visible (`session_next_session`), no unread badges.
 */

import { useSyncExternalStore } from 'react';
import { supabase } from './supabase';
import { didJustReconnect, getNetworkState, subscribeToNetworkState } from './networkStatus';
import { parseNextSession, sameNextSession, type NextSession } from './nextSession';

const TIMING = Object.freeze({
  intervalMs: 60_000,
  minGapMs: 20_000,
  maxBackoffMs: 5 * 60_000,
  jitter: 0.1,
});

type Env = {
  now(): number;
  random(): number;
  setTimer(callback: () => void, delayMs: number): unknown;
  clearTimer(handle: unknown): void;
  isVisible(): boolean;
  onVisible(callback: () => void): () => void;
  onReconnect(callback: () => void): () => void;
};

const browserEnv: Env = {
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

let state: NextSession | null = null;
let activeUserId: string | null = null;
let lastAttemptAt = 0;
let failures = 0;
let timer: unknown = null;
let detachers: Array<() => void> = [];
const listeners = new Set<() => void>();

function commit(next: NextSession | null): void {
  if (sameNextSession(state, next)) return;
  state = next;
  listeners.forEach((listener) => listener());
}

function disarm(): void {
  if (timer !== null) {
    browserEnv.clearTimer(timer);
    timer = null;
  }
}

function nextDelay(): number {
  const base = failures === 0 ? TIMING.intervalMs : Math.min(TIMING.intervalMs * 2 ** failures, TIMING.maxBackoffMs);
  return Math.round(base * (1 - TIMING.jitter + 2 * TIMING.jitter * browserEnv.random()));
}

function arm(): void {
  disarm();
  if (!activeUserId) return;
  timer = browserEnv.setTimer(() => {
    timer = null;
    if (!activeUserId) return;
    if (browserEnv.isVisible()) void refresh({ force: true });
    else arm();
  }, nextDelay());
}

async function refresh(options: { force?: boolean } = {}): Promise<void> {
  const userId = activeUserId;
  if (!userId) return;
  const now = browserEnv.now();
  if (!options.force && now - lastAttemptAt < TIMING.minGapMs) return;
  lastAttemptAt = now;
  try {
    const { data, error } = await supabase.rpc('session_next_session', undefined as never, { get: true });
    if (error) throw error;
    if (activeUserId !== userId) return;
    failures = 0;
    commit(parseNextSession(data));
  } catch {
    if (activeUserId === userId) failures += 1;
  } finally {
    if (activeUserId === userId) arm();
  }
}

export function startNextSessionLive(userId: string): void {
  if (activeUserId === userId && detachers.length > 0) return;
  disarm();
  detachers.forEach((detach) => detach());
  if (activeUserId !== userId) {
    state = null;
    listeners.forEach((listener) => listener());
  }
  activeUserId = userId;
  detachers = [
    browserEnv.onVisible(() => { void refresh(); }),
    browserEnv.onReconnect(() => { void refresh({ force: true }); }),
  ];
  arm();
  void refresh({ force: true });
}

export function resetNextSessionLive(): void {
  disarm();
  detachers.forEach((detach) => detach());
  detachers = [];
  activeUserId = null;
  state = null;
  failures = 0;
  listeners.forEach((listener) => listener());
}

export function seedNextSessionLive(userId: string, session: NextSession | null): void {
  if (activeUserId !== null && activeUserId !== userId) return;
  activeUserId = userId;
  failures = 0;
  lastAttemptAt = browserEnv.now();
  commit(session);
}

export function refreshNextSessionLive(options?: { force?: boolean }): Promise<void> {
  return refresh(options);
}

export function useNextSession(): NextSession | null {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    () => state,
    () => state,
  );
}
