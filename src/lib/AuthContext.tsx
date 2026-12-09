import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { Session, User } from '@supabase/supabase-js';
import { supabase } from './supabase';
import { forgetRetiredSecrets, purgeAllUserData } from './userCache';
import { shouldPurgeCachedUserData } from './sessionIsolation';
import { queryClient } from './queryClient';
import { claimPendingAvatar } from './pendingAvatar';
import { uploadToR2 } from './storage';
import { logWorkerSession, type WorkerPermission } from './financeClient';
import { clearPlaybackTokenCache } from './shortsClient';
import { clearMentoringJoins } from './mentoring';
import { clearActiveCall } from './activeCall';
import { clearActivePanfiloChat } from './activePanfiloChat';
import { clearRouteState } from './routeState';
import { resetHomeAggregator } from './homeAggregatorClient';
import { adoptSessionBlocksViewer, clearSessionBlocks } from './recommendations/blocking';
import { loadSessionAccount } from './sessionBootstrap';
import { nativeBridge } from './nativeBridge';
import { resetUnreadCounts, startUnreadCounts } from './unreadCounts';
import { resetComplianceFlag, seedComplianceFlag, startComplianceFlag } from './complianceFlag';
import { resetNextSessionLive, seedNextSessionLive, startNextSessionLive } from './nextSessionLive';
import {
  claimWorkerSessionLog,
  decideAccountLoad,
  releaseWorkerSessionLog,
  reuseEqual,
  reuseSession,
  reuseUser,
  workerSessionKey,
  type AccountLoadTrigger,
} from './authIdentity';

interface WorkerInfo {
  permissions: WorkerPermission[];
}

interface AuthContextType {
  session: Session | null;
  user: User | null;
  profile: any | null;
  worker: WorkerInfo | null;
  loading: boolean;
  /**
   * True until the initial `getSession()` call resolves — a local/fast read in the common
   * case, unlike `loading`, which also waits on the account's network round trip.
   * Route-level gates (App.tsx) should block on this, not on `loading`: nothing a route
   * renders (Home included) needs `profile`/`worker` to decide *whether* to render, only
   * `session`. `loading` is for what needs the account itself (the deactivation and
   * incomplete-profile checks in App.tsx, the staff console's gate).
   */
  sessionLoading: boolean;
  signOut: () => Promise<void>;
  /**
   * Reads the account again. After an edit (the default) it supersedes a read in flight, which
   * may predate the change. `ifMissing` is a screen that found no account once `loading` had
   * cleared: it joins a read still in flight (a slow network answer) and loads only when none
   * is pending — a hung BOOT is cut by ACCOUNT_LOAD_TIMEOUT_MS so MISSING can start a fresh one.
   */
  refreshProfile: (options?: { ifMissing?: boolean }) => Promise<void>;
}

/** Same ceiling as the bootstrap failsafe: a hang never rejects on its own (supabase-js). */
export const ACCOUNT_LOAD_TIMEOUT_MS = 8_000;

function rejectAfter(ms: number, message: string): Promise<never> {
  return new Promise((_, reject) => {
    setTimeout(() => reject(new Error(message)), ms);
  });
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

/** What is loaded (or loading) for the account on screen — see decideAccountLoad. */
interface AccountEntry {
  userId: string;
  loadedAt: number;
  sequence: number;
  promise: Promise<void> | null;
}

// Each method reaches for `localStorage` only when called: in the privacy modes that block
// storage, even naming it throws, and the claim/release helpers are what catch that.
const workerSessionMarkerStorage = {
  getItem: (key: string) => localStorage.getItem(key),
  setItem: (key: string, value: string) => localStorage.setItem(key, value),
  removeItem: (key: string) => localStorage.removeItem(key),
};

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<any>(null);
  const [worker, setWorker] = useState<WorkerInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [sessionLoading, setSessionLoading] = useState(true);
  const lastUserIdRef = useRef<string | null>(null);
  const mountedRef = useRef(false);
  const sessionRef = useRef<Session | null>(null);
  const accountRef = useRef<AccountEntry | null>(null);
  const accountSequenceRef = useRef(0);

  // supabase-js re-announces the session on every tab refocus and every token refresh, each
  // time with freshly parsed objects. Publishing those as-is re-ran every effect in the app
  // keyed on `session` or `user`; reuseSession/reuseUser hand back the object already in
  // state unless something in it really changed. See authIdentity.ts.
  const adoptSession = (next: Session | null) => {
    // Before anything renders with this session: what this account blocked in another page
    // lifetime or tab, while a page from before it can still arrive (lib/recommendations/blocking.ts).
    if (next?.user) adoptSessionBlocksViewer(next.user.id);
    sessionRef.current = next;
    setSession((previous) => reuseSession(previous, next));
    setUser((previous) => reuseUser(previous, next?.user ?? null));
  };

  // Claims an avatar parked at signup (see pendingAvatar.ts) the first time this
  // browser sees an authenticated session for the account it belongs to. This is
  // how the picture chosen on the registration form survives email confirmation:
  // signUp() returns no session while confirmation is pending, so AuthPage can't
  // upload it there and stashes it instead. Guarded on `avatarUrl` so it never
  // clobbers an avatar set some other way, and is a no-op for accounts that never
  // used the picker — claimPendingAvatar returns null instantly for those.
  const claimAvatarIfPending = async (userId: string, email: string | undefined, avatarUrl: string | null | undefined) => {
    if (avatarUrl) return;
    const blob = claimPendingAvatar(email);
    if (!blob) return;
    try {
      const { url } = await uploadToR2('avatars', blob, { filename: 'avatar.jpg' });
      const { error } = await supabase.from('profiles').update({ avatar_url: url }).eq('id', userId);
      if (error) throw error;
      setProfile((prev: any) => (prev ? { ...prev, avatar_url: url } : prev));
    } catch (err) {
      console.warn('Could not apply the pending signup avatar:', err);
    }
  };

  // "The worker started a session" is recorded once per sign-in — not once per auth event.
  // The row used to be written on every SIGNED_IN, which supabase-js also emits whenever
  // the tab regains focus; see workerSessionKey / claimWorkerSessionLog in authIdentity.ts.
  const recordWorkerSession = (userId: string, activeSession: Session) => {
    const sessionKey = workerSessionKey(activeSession);
    if (!claimWorkerSessionLog(workerSessionMarkerStorage, userId, sessionKey)) return;
    // Best-effort: a failed session-log entry must never block login.
    logWorkerSession().catch((err) => {
      releaseWorkerSessionLog(workerSessionMarkerStorage, userId, sessionKey);
      console.warn('Could not log worker session:', err);
    });
  };

  /**
   * Reads the account (profile, staff permissions, first pulse) — when it is actually needed.
   *
   * Every auth event funnels through here and decideAccountLoad picks one of three answers:
   * start a request, wait for the one already in flight, or do nothing because what is
   * loaded is recent. That is what turns startup's two announcements into one read, and a
   * tab refocus into none.
   *
   * The returned promise never rejects, so callers can chain `.finally` without a catch.
   */
  const loadAccount = (activeSession: Session, trigger: AccountLoadTrigger): Promise<void> => {
    const { id, email } = activeSession.user;
    const current = accountRef.current;
    const decision = decideAccountLoad({
      trigger,
      userId: id,
      current: current && { userId: current.userId, loadedAt: current.loadedAt, inFlight: current.promise !== null },
      now: Date.now(),
    });
    if (decision === 'skip') return Promise.resolve();
    if (decision === 'join') return current!.promise!;

    const hadAccount = current?.userId === id && current.loadedAt > 0;
    const sequence = (accountSequenceRef.current += 1);
    // Only the newest request may write. Signing out bumps the sequence too (see the auth
    // listener below), so an answer that lands after the session ended is dropped instead
    // of putting a profile back on screen for nobody.
    const isCurrent = () => mountedRef.current && accountSequenceRef.current === sequence;

    // Race the network against a clock: getSession's failsafe only clears `loading`, and a
    // hung session_bootstrap used to leave `promise` in flight forever — Settings stayed on
    // SettingsSkeleton (`!profile`) and own Profile joined that hung promise after MISSING.
    const promise = Promise.race([
      loadSessionAccount(id),
      rejectAfter(ACCOUNT_LOAD_TIMEOUT_MS, 'Account load timed out'),
    ])
      .then((account) => {
        if (!isCurrent()) return;
        setProfile((previous: any) => reuseEqual(previous, account.profile));
        setWorker((previous) => reuseEqual(previous, account.worker));
        // Seed compliance + next session from bootstrap when present; unread totals come
        // from the counter store (GET /api/session/unread-count), not session_pulse.
        if (account.pulse) {
          seedComplianceFlag(id, account.pulse.pendingCompliance);
          seedNextSessionLive(id, account.pulse.nextSession);
        }
        void claimAvatarIfPending(id, email, account.profile?.avatar_url);
        if (account.worker) recordWorkerSession(id, activeSession);
        const entry = accountRef.current;
        if (entry?.sequence === sequence) entry.loadedAt = Date.now();
      })
      .catch((err) => {
        console.warn('Account load failed:', err);
        if (!isCurrent()) return;
        // A first load that fails renders with no profile — already supported everywhere.
        // A failed REVALIDATION keeps what is on screen: a transient error must not blank a
        // profile that was fine a moment ago. `loadedAt` is left alone either way, so the
        // next auth event simply tries again.
        if (!hadAccount) {
          setProfile(null);
          setWorker(null);
        }
      })
      .finally(() => {
        const entry = accountRef.current;
        if (entry?.sequence === sequence) entry.promise = null;
      });

    accountRef.current = { userId: id, loadedAt: hadAccount ? current!.loadedAt : 0, sequence, promise };
    return promise;
  };

  const refreshProfile = async (options?: { ifMissing?: boolean }) => {
    const activeSession = sessionRef.current;
    if (activeSession?.user) await loadAccount(activeSession, options?.ifMissing ? 'MISSING' : 'MANUAL');
  };

  useEffect(() => {
    // Initial session check
    // We only call this once to avoid locking issues
    let isMounted = true;
    mountedRef.current = true;

    // A secret an earlier version left in this browser (a pasted model API key) is removed
    // on every load, whoever is signed in — see forgetRetiredSecrets.
    forgetRetiredSecrets();

    // `loading` gates the /auth redirect (which needs `worker`) behind a skeleton, so every
    // path out of the bootstrap must clear it. supabase-js puts no timeout on its fetches:
    // during a Supabase outage getSession/the account load can stay pending forever, which left
    // the site showing an infinite skeleton instead of degrading. The timer clears the flags;
    // ACCOUNT_LOAD_TIMEOUT_MS on loadAccount settles the in-flight promise so MISSING retries
    // are not glued to a hang. Rendering with a null profile is already supported.
    const failsafe = setTimeout(() => {
      if (isMounted) { setSessionLoading(false); setLoading(false); }
    }, ACCOUNT_LOAD_TIMEOUT_MS);

    const finishLoading = () => {
      if (!isMounted) return;
      clearTimeout(failsafe);
      setLoading(false);
    };

    supabase.auth.getSession().then(({ data: { session } }) => {
      if (isMounted) {
        lastUserIdRef.current = session?.user?.id || null;
        adoptSession(session);
        // `session` is everything a route needs to decide whether to render (see
        // isPublicRoute/session checks in App.tsx) — unblock first paint here rather than
        // waiting on the account below, which nothing on the initial render actually
        // needs. This is normally a synchronous localStorage read, so it clears almost
        // immediately; the 8s failsafe above still covers the rare case getSession itself
        // has to refresh an expired token over the network and hangs.
        setSessionLoading(false);
        if (session?.user) {
          startUnreadCounts(session.user.id);
          startComplianceFlag(session.user.id);
          startNextSessionLive(session.user.id);
          // The phone's notifications follow the member (src/native/push.ts); a no-op on the web.
          void nativeBridge()?.push.register(session.user.id);
          // Must resolve before clearing `loading` — what waits on it needs the profile and
          // `worker` (the staff console decides who is staff off `worker`). Routes wait on
          // `sessionLoading` only, so this does not block first paint. Resuming an existing
          // session, so this is a BOOT, not a sign-in.
          void loadAccount(session, 'BOOT').finally(finishLoading);
        } else {
          finishLoading();
        }
      }
    }).catch((err) => {
      console.error('Auth bootstrap failed:', err);
      if (isMounted) setSessionLoading(false);
      finishLoading();
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (isMounted) {
        // Wipe cached personal data when the session ends or a different account
        // takes over, so nothing from the previous user leaks into this one's UI.
        const nextUserId = session?.user?.id || null;
        // The predicate is in sessionIsolation.ts so this security rule can be
        // asserted without mounting React — behaviour is unchanged.
        if (shouldPurgeCachedUserData(event, lastUserIdRef.current, nextUserId)) {
          // Not awaited: this callback is synchronous (Supabase does not wait
          // for it), and queryClient.clear() right below already blanks
          // everything rendered from memory immediately — the IndexedDB
          // removal underneath purgeAllUserData() finishes moments later.
          void purgeAllUserData();
          queryClient.clear();
          // Shorts playback tokens live in a module-scope map, outside React Query's cache,
          // so clearing the query cache alone would leave the previous account's still-valid
          // media authorization usable by whoever signs in next.
          clearPlaybackTokenCache();
          // The same for video-session participant tokens (lib/mentoring.ts): one would let the
          // next account on this device walk into the previous one's call.
          clearMentoringJoins();
          // And the call in progress, if any: it is that account's (lib/activeCall.ts).
          clearActiveCall();
          clearActivePanfiloChat();
          clearRouteState();
          // Whether the Home aggregator serves this account (it decides per account), what its
          // first pages said — a page of the leaving account still in flight must not seed the
          // next one's strips — and who this account blocked or muted in this session.
          resetHomeAggregator();
          clearSessionBlocks();
        }
        lastUserIdRef.current = nextUserId ?? lastUserIdRef.current;
        adoptSession(session);
        if (session?.user) {
          // Idempotent for the account already running; switches cleanly to a new one.
          startUnreadCounts(session.user.id);
          startComplianceFlag(session.user.id);
          startNextSessionLive(session.user.id);
          // The phone's notifications follow the member (src/native/push.ts); a no-op on the web.
          void nativeBridge()?.push.register(session.user.id);
          // NOT returned and NOT awaited: supabase-js holds its auth lock while it waits for
          // this callback, and the account request needs that lock to read the token — a
          // returned promise here would deadlock sign-in.
          void loadAccount(session, event).finally(finishLoading);
        } else {
          accountRef.current = null;
          // Invalidates any account request still in the air for the session that just ended.
          accountSequenceRef.current += 1;
          resetUnreadCounts();
          resetComplianceFlag();
          resetNextSessionLive();
          setProfile(null);
          setWorker(null);
          finishLoading();
        }
      }
    });

    return () => {
      isMounted = false;
      mountedRef.current = false;
      clearTimeout(failsafe);
      subscription.unsubscribe();
      resetUnreadCounts();
      resetComplianceFlag();
      resetNextSessionLive();
    };
  }, []);

  const signOut = async () => {
    await purgeAllUserData();
    queryClient.clear();
    clearPlaybackTokenCache();
    clearMentoringJoins();
    clearActiveCall();
    clearActivePanfiloChat();
    clearRouteState();
    resetHomeAggregator();
    clearSessionBlocks();
    resetUnreadCounts();
    resetComplianceFlag();
    resetNextSessionLive();
    // This phone stops receiving the member's notifications before the session ends.
    await nativeBridge()?.push.forget().catch(() => undefined);
    await supabase.auth.signOut();
  };

  return (
    <AuthContext.Provider value={{ session, user, profile, worker, loading, sessionLoading, signOut, refreshProfile }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
