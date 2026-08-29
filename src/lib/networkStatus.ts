/**
 * Centralized connectivity state: 'online' | 'offline' | 'reconnecting'.
 *
 * WHY THIS EXISTS
 * ----------------
 * Without it, any component that cares about connectivity reaches for its own
 * `window.addEventListener('online'/'offline')` — which is exactly the
 * pattern Phase 6 asks NOT to repeat per-component. This is the one place
 * that listens, and everything else reads from it.
 *
 * It rides on top of `onlineManager` from @tanstack/react-query — the SAME
 * signal that already drives `refetchOnReconnect: true` (queryClient.ts) —
 * rather than a second, independent `navigator.onLine` listener that could
 * drift from what React Query itself believes about connectivity.
 *
 * 'reconnecting' — what it means and why it isn't just a fixed timer:
 * the moment the browser comes back online, this enters 'reconnecting' and
 * stays there for as long as `queryClient` has a query actively fetching
 * (real activity — that IS refetchOnReconnect's refetch wave doing its
 * work), bounded by RECONNECT_GRACE_MS as a fallback for the case where
 * reconnecting triggers no refetches at all (nothing active was stale) —
 * without that bound, `wasOffline` would otherwise never clear and every
 * unrelated fetch for the rest of the session would misreport as
 * 'reconnecting'.
 */

import { useEffect, useRef, useSyncExternalStore } from 'react';
import { onlineManager } from '@tanstack/react-query';
import { queryClient } from './queryClient';

export type NetworkState = 'online' | 'offline' | 'reconnecting';

type Listener = (state: NetworkState) => void;

/** Safety ceiling on how long 'reconnecting' can show with no fetch activity behind it. */
const RECONNECT_GRACE_MS = 5000;

let cachedState: NetworkState = onlineManager.isOnline() ? 'online' : 'offline';
const listeners = new Set<Listener>();

let wasOffline = !onlineManager.isOnline();
let graceTimer: ReturnType<typeof setTimeout> | null = null;
/**
 * True once `isFetching() > 0` has actually been observed since the last
 * reconnect. Guards against clearing `wasOffline` on the FIRST cache event a
 * freshly-added query fires — which happens synchronously when a fetch is
 * kicked off but fires before that query's own fetchStatus flips to
 * 'fetching', so `isFetching()` still reads 0 at that exact instant. Without
 * this guard, that spurious zero would be indistinguishable from "the
 * refetch wave finished" and clear 'reconnecting' before the refetch had
 * even started.
 */
let reconnectFetchSeen = false;

function cancelGraceTimer(): void {
  if (graceTimer !== null) {
    clearTimeout(graceTimer);
    graceTimer = null;
  }
}

function clearGrace(): void {
  wasOffline = false;
  cancelGraceTimer();
}

function computeState(): NetworkState {
  if (!onlineManager.isOnline()) return 'offline';
  return wasOffline ? 'reconnecting' : 'online';
}

function notify(): void {
  const next = computeState();
  if (next === cachedState) return;
  cachedState = next;
  listeners.forEach((listener) => listener(cachedState));
}

let started = false;

/**
 * Wires the two underlying subscriptions. Idempotent — only the first call
 * does anything. Application code never needs to call this directly; both
 * `getNetworkState` and `subscribeToNetworkState` call it themselves.
 */
function ensureStarted(): void {
  if (started) return;
  started = true;

  onlineManager.subscribe((isOnline) => {
    cancelGraceTimer();
    wasOffline = true;
    if (isOnline) {
      reconnectFetchSeen = false;
      // Bounded fallback: clears 'reconnecting' even if nothing was stale
      // enough to actually refetch. The query-cache subscription below
      // clears it sooner, and correctly, when real fetch activity settles.
      graceTimer = setTimeout(() => {
        clearGrace();
        notify();
      }, RECONNECT_GRACE_MS);
    }
    notify();
  });

  queryClient.getQueryCache().subscribe(() => {
    if (wasOffline && onlineManager.isOnline()) {
      if (queryClient.isFetching() > 0) {
        reconnectFetchSeen = true;
      } else if (reconnectFetchSeen) {
        clearGrace();
      }
    }
    notify();
  });
}

export function getNetworkState(): NetworkState {
  ensureStarted();
  return cachedState;
}

export function subscribeToNetworkState(listener: Listener): () => void {
  ensureStarted();
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * The one hook every component should use for connectivity — never a direct
 * `window.addEventListener('online'/'offline')`. Re-renders only when the
 * tri-state value actually changes, not on every underlying event.
 */
export function useNetworkStatus(): NetworkState {
  return useSyncExternalStore(subscribeToNetworkState, getNetworkState, getNetworkState);
}

/**
 * Runs `onReconnect` once, exactly on the transition OUT of 'offline' (into
 * either 'reconnecting' or, if no fetch activity ever starts, straight to
 * 'online') — never on mount.
 *
 * WHY THIS EXISTS
 * ----------------
 * The realtime surfaces that are NOT on TanStack Query — messages,
 * notifications, group chat (all local `useState`, fed by a Supabase
 * Realtime subscription plus a one-time fetch on mount, see
 * MessagesPage.tsx / NotificationsPage.tsx / ChatGroupPage.tsx) have no
 * `refetchOnReconnect` to lean on, because they were never Query-managed in
 * the first place. Supabase's own Realtime client already auto-reconnects
 * the WebSocket after a drop, but anything that happened during the gap
 * (a message sent while this device's socket was down) is simply missed —
 * the channel resubscribing does not retroactively deliver it. This hook is
 * how those surfaces re-run the SAME fetch function they already call once
 * on mount, this time triggered by "we just came back online" rather than
 * "the component just mounted" — reusing existing fetch logic, not adding a
 * second one.
 */
/** Pure transition check, kept separate from the hook so it can be tested without rendering React. */
export function didJustReconnect(previousState: NetworkState, currentState: NetworkState): boolean {
  return previousState === 'offline' && currentState !== 'offline';
}

export function useReconnectEffect(onReconnect: () => void): void {
  const state = useNetworkStatus();
  const previousStateRef = useRef<NetworkState>(state);
  // Always the latest closure, updated on every render (not just when `state`
  // changes) — the effect below intentionally does not list `onReconnect` as
  // a dependency, so without this it could fire a callback captured from a
  // stale render (an outdated userId/session, an outdated fetch function).
  const latestOnReconnect = useRef(onReconnect);
  latestOnReconnect.current = onReconnect;

  useEffect(() => {
    if (didJustReconnect(previousStateRef.current, state)) {
      latestOnReconnect.current();
    }
    previousStateRef.current = state;
    // Deliberately keyed on `state` alone: depending on `onReconnect` too
    // would re-run this effect (without a real connectivity transition) on
    // every render that passes a new inline function.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);
}

/** Exported for networkStatus.test.ts only. */
export const __testing = { RECONNECT_GRACE_MS };
