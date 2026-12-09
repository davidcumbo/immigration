/**
 * Pending compliance demand flag — formerly session_pulse().pending_compliance.
 * One `limit(1)` read a minute while visible. Unread badges use unreadCounts, not this.
 */

import { useSyncExternalStore } from 'react';
import { supabase } from './supabase';
import { didJustReconnect, getNetworkState, subscribeToNetworkState } from './networkStatus';

const TIMING = Object.freeze({
  intervalMs: 60_000,
  minGapMs: 20_000,
  maxBackoffMs: 5 * 60_000,
  jitter: 0.1,
});

let pending = false;
let activeUserId: string | null = null;
let lastAttemptAt = 0;
let failures = 0;
let timer: unknown = null;
let detachers: Array<() => void> = [];
const listeners = new Set<() => void>();

function commit(next: boolean): void {
  if (pending === next) return;
  pending = next;
  listeners.forEach((listener) => listener());
}

function disarm(): void {
  if (timer !== null) {
    clearTimeout(timer as ReturnType<typeof setTimeout>);
    timer = null;
  }
}

function nextDelay(): number {
  const base = failures === 0 ? TIMING.intervalMs : Math.min(TIMING.intervalMs * 2 ** failures, TIMING.maxBackoffMs);
  return Math.round(base * (1 - TIMING.jitter + 2 * TIMING.jitter * Math.random()));
}

function arm(): void {
  disarm();
  if (!activeUserId) return;
  timer = setTimeout(() => {
    timer = null;
    if (!activeUserId) return;
    if (typeof document === 'undefined' || document.visibilityState === 'visible') void refresh({ force: true });
    else arm();
  }, nextDelay());
}

async function refresh(options: { force?: boolean } = {}): Promise<void> {
  const userId = activeUserId;
  if (!userId) return;
  const now = Date.now();
  if (!options.force && now - lastAttemptAt < TIMING.minGapMs) return;
  lastAttemptAt = now;
  try {
    const { data, error } = await supabase
      .from('compliance_demands')
      .select('id')
      .eq('user_id', userId)
      .eq('status', 'pending')
      .limit(1);
    if (error) throw error;
    if (activeUserId !== userId) return;
    failures = 0;
    commit((data?.length ?? 0) > 0);
  } catch {
    if (activeUserId === userId) failures += 1;
  } finally {
    if (activeUserId === userId) arm();
  }
}

export function startComplianceFlag(userId: string): void {
  if (activeUserId === userId && detachers.length > 0) return;
  disarm();
  detachers.forEach((detach) => detach());
  if (activeUserId !== userId) {
    pending = false;
    listeners.forEach((listener) => listener());
  }
  activeUserId = userId;
  const onVisible = () => { void refresh(); };
  const onVisibilityChange = () => {
    if (document.visibilityState === 'visible') onVisible();
  };
  document.addEventListener('visibilitychange', onVisibilityChange);
  window.addEventListener('focus', onVisible);
  let previous = getNetworkState();
  const unsubNet = subscribeToNetworkState((current) => {
    if (didJustReconnect(previous, current)) void refresh({ force: true });
    previous = current;
  });
  detachers = [
    () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('focus', onVisible);
    },
    () => { unsubNet(); },
  ];
  arm();
  void refresh({ force: true });
}

export function resetComplianceFlag(): void {
  disarm();
  detachers.forEach((detach) => detach());
  detachers = [];
  activeUserId = null;
  pending = false;
  failures = 0;
  listeners.forEach((listener) => listener());
}

export function seedComplianceFlag(userId: string, value: boolean): void {
  if (activeUserId !== null && activeUserId !== userId) return;
  activeUserId = userId;
  failures = 0;
  lastAttemptAt = Date.now();
  commit(value);
}

export function refreshComplianceFlag(options?: { force?: boolean }): Promise<void> {
  return refresh(options);
}

export function usePendingCompliance(): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    () => pending,
    () => pending,
  );
}
