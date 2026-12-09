import { useSyncExternalStore } from 'react';
import { supabase } from './supabase';
import { didJustReconnect, getNetworkState, subscribeToNetworkState } from './networkStatus';
import { createSessionPulseFetcher, fetchEdgeSessionPulse, type EdgePulseOutcome } from './sessionPulseFetch';
import type { NextSession } from './nextSession';
import {
  createSessionPulseStore,
  type SessionPulse,
  type SessionPulseEnvironment,
} from './sessionPulseStore';

/**
 * The app's one session pulse: the real store, wired to the real client and the real browser.
 *
 * The behaviour lives in sessionPulseStore.ts (and is tested there); this file only supplies
 * the outside world. AuthContext owns the lifecycle — it starts the pulse when an account is
 * known and resets it when the session ends — so nothing else needs to, and nothing else may:
 * a second scheduler would be a second request per minute per tab.
 *
 * READING IT
 *   const { unreadMessages, unreadNotifications, pendingCompliance } = useSessionPulse();
 *
 * TELLING IT SOMETHING THIS TAB JUST LEARNED
 *   patchSessionPulse({ unreadNotifications: false })   // the notifications page was just read
 *
 * ASKING AGAIN RIGHT AFTER THIS TAB WROTE ONE OF THESE FACTS
 *   refreshSessionPulse({ force: true, fresh: true })   // messages marked read, a demand answered
 * (`fresh` makes the Worker read the database instead of its cache — see sessionPulseFetch.ts.)
 *
 * Do not open a Realtime channel for any of these three. See sessionPulseStore.ts for why.
 */

async function readPulseFromTables(userId: string): Promise<SessionPulse> {
  // `limit(1)`, not `count: 'exact'`: every consumer needs "is there one", never "how many",
  // and an exact count walks every matching row to produce a number nobody displays.
  const [direct, admin, notifications, compliance] = await Promise.all([
    supabase.from('direct_messages').select('id').eq('receiver_id', userId).eq('is_read', false).limit(1),
    supabase.from('admin_user_messages').select('id').eq('receiver_id', userId).eq('is_read', false).limit(1),
    supabase.from('notifications').select('id').eq('user_id', userId).eq('is_read', false).limit(1),
    supabase.from('compliance_demands').select('id').eq('user_id', userId).eq('status', 'pending').limit(1),
  ]);
  for (const result of [direct, admin, notifications, compliance]) {
    if (result.error) throw new Error(result.error.message);
  }
  return {
    unreadMessages: (direct.data?.length ?? 0) > 0 || (admin.data?.length ?? 0) > 0,
    unreadNotifications: (notifications.data?.length ?? 0) > 0,
    pendingCompliance: (compliance.data?.length ?? 0) > 0,
    unreadMessagesCount: null,
    unreadNotificationsCount: null,
    // The fallback for a database without session_pulse(): no countdown, rather than a fifth read.
    nextSession: null,
  };
}

const browserEnvironment: SessionPulseEnvironment = {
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
    // networkStatus.ts is the app's one connectivity listener — ride it rather than adding
    // a second pair of online/offline handlers that could disagree with it.
    let previous = getNetworkState();
    const unsubscribe = subscribeToNetworkState((current) => {
      if (didJustReconnect(previous, current)) callback();
      previous = current;
    });
    return () => { unsubscribe(); };
  },
};

/**
 * The Worker's cached pulse (worker/session/pulse.ts). Never throws: no session, or anything but
 * a valid pulse, is "unavailable" and the fetcher falls back to the RPC below.
 */
async function readPulseFromEdge({ fresh }: { fresh: boolean }): Promise<EdgePulseOutcome> {
  let token: string | null = null;
  try {
    token = (await supabase.auth.getSession()).data.session?.access_token ?? null;
  } catch {
    token = null;
  }
  if (!token) return { kind: 'unavailable' };
  return fetchEdgeSessionPulse(token, fresh, { fetch: (...args: Parameters<typeof fetch>) => fetch(...args) });
}

const fetchSessionPulse = createSessionPulseFetcher({
  // GET, not POST: the function is STABLE and takes no arguments, so it is a plain read —
  // which is also what lets a read replica answer it, should the platform ever run one.
  // (`undefined as never`: the generated type for an argument-free function is `Args: never`,
  // which leaves no value TypeScript will accept in the slot that precedes the options.)
  rpc: () => supabase.rpc('session_pulse', undefined as never, { get: true }),
  direct: readPulseFromTables,
  edge: readPulseFromEdge,
});

const store = createSessionPulseStore(fetchSessionPulse, browserEnvironment);

export const startSessionPulse = store.start;
export const resetSessionPulse = store.reset;
export const seedSessionPulse = store.seed;
export const refreshSessionPulse = store.refresh;
export const patchSessionPulse = store.patch;
export const getSessionPulse = store.getState;
export const subscribeToSessionPulse = store.subscribe;
/** Epoch ms of the last server pulse for this account. 0 means none yet — not an arrival. */
export const getSessionPulseUpdatedAt = store.getUpdatedAt;

/** Re-renders only when one of the three flags actually changes — not once per pulse. */
export function useSessionPulse(): SessionPulse {
  return useSyncExternalStore(store.subscribe, store.getState, store.getState);
}

const readNextSession = () => store.getState().nextSession;

/** The next booked session (lib/nextSession.ts); re-renders only when it changes, never for a badge. */
export function useNextSession(): NextSession | null {
  return useSyncExternalStore(store.subscribe, readNextSession, readNextSession);
}
