import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { Session, User } from '@supabase/supabase-js';
import { supabase } from './supabase';
import { forgetRetiredSecrets, purgeAllUserData } from './userCache';
import { shouldPurgeCachedUserData } from './sessionIsolation';
import { queryClient } from './queryClient';
import { claimPendingAvatar } from './pendingAvatar';
import { uploadToR2 } from './storage';
import { isCurrentUserWorker, logWorkerSession, type WorkerPermission } from './financeClient';
import { clearPlaybackTokenCache } from './shortsClient';
import { clearRouteState } from './routeState';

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
   * case, unlike `loading`, which also waits on the profile + worker network round trips.
   * Route-level gates (App.tsx) should block on this, not on `loading`: nothing a route
   * renders (Home included) needs `profile`/`worker` to decide *whether* to render, only
   * `session`. See App.tsx's AppContent for the one place `loading` is still the right gate
   * (the /auth redirect, which needs `worker` to pick '/admin' vs '/').
   */
  sessionLoading: boolean;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<any>(null);
  const [worker, setWorker] = useState<WorkerInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [sessionLoading, setSessionLoading] = useState(true);
  const lastUserIdRef = useRef<string | null>(null);

  const fetchWorker = async (userId: string, { logSession = false }: { logSession?: boolean } = {}) => {
    try {
      const { isWorker, permissions } = await isCurrentUserWorker(userId);
      setWorker(isWorker ? { permissions } : null);
      if (isWorker && logSession) {
        // Best-effort: a failed session-log entry must never block login.
        logWorkerSession().catch((err) => console.warn('Could not log worker session:', err));
      }
    } catch (err) {
      console.warn('Worker lookup failed:', err);
      setWorker(null);
    }
  };

  const fetchProfile = async (userId: string) => {
    try {
      // public.profiles is column-restricted for `authenticated` — it no longer
      // exposes email, birth_date, gender or the moderation fields. The
      // profiles_private view returns the full row for your OWN id (and for an
      // admin), which is what the session profile needs: ComplianceGate and
      // DeactivatedPage both read status/deactivated_until from it.
      const { data, error } = await supabase
        .from('profiles_private')
        .select('*')
        .eq('id', userId)
        .single();

      if (error) {
        console.warn('Profile fetch error:', error.message);
        setProfile(null);
        return null;
      } else {
        setProfile(data);
        return data;
      }
    } catch (err) {
      console.error('Error in fetchProfile:', err);
      setProfile(null);
      return null;
    }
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

  const refreshProfile = async () => {
    if (user) {
      await fetchProfile(user.id);
    }
  };

  useEffect(() => {
    // Initial session check
    // We only call this once to avoid locking issues
    let isMounted = true;

    // A secret an earlier version left in this browser (a pasted Gemini API key) is removed
    // on every load, whoever is signed in — see forgetRetiredSecrets.
    forgetRetiredSecrets();

    // `loading` gates the /auth redirect (which needs `worker`) behind a skeleton, so every
    // path out of the bootstrap must clear it. supabase-js puts no timeout on its fetches:
    // during a Supabase outage getSession/fetchProfile can stay pending forever, which left
    // the site showing an infinite skeleton instead of degrading. The timer is the only guard
    // against that case — a hang never rejects, so .catch() alone is not enough. Rendering
    // with a null profile is already supported.
    const failsafe = setTimeout(() => {
      if (isMounted) { setSessionLoading(false); setLoading(false); }
    }, 8000);

    const finishLoading = () => {
      if (!isMounted) return;
      clearTimeout(failsafe);
      setLoading(false);
    };

    supabase.auth.getSession().then(({ data: { session } }) => {
      if (isMounted) {
        lastUserIdRef.current = session?.user?.id || null;
        setSession(session);
        setUser(session?.user || null);
        // `session` is everything a route needs to decide whether to render (see
        // isPublicRoute/session checks in App.tsx) — unblock first paint here rather than
        // waiting on profile/worker below, which nothing on the initial render actually
        // needs. This is normally a synchronous localStorage read, so it clears almost
        // immediately; the 8s failsafe above still covers the rare case getSession itself
        // has to refresh an expired token over the network and hangs.
        setSessionLoading(false);
        if (session?.user) {
          const { id, email } = session.user;
          // Both must resolve before clearing `loading` — App.tsx's post-login
          // redirect decides '/' vs '/admin' off `worker`, so a not-yet-resolved
          // worker lookup would race it into the wrong destination. Nothing else
          // waits on `loading` any more, so this no longer blocks first paint.
          Promise.all([
            fetchProfile(id).then((profileData) => {
              if (isMounted) claimAvatarIfPending(id, email, profileData?.avatar_url);
            }),
            // Resuming an existing session (page load/refresh) — not a fresh login,
            // so just resolve the worker permissions, don't log a new session row.
            fetchWorker(id),
          ]).finally(finishLoading);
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
          clearRouteState();
        }
        lastUserIdRef.current = nextUserId ?? lastUserIdRef.current;
        setSession(session);
        setUser(session?.user || null);
        if (session?.user) {
          const { id, email } = session.user;
          Promise.all([
            fetchProfile(id).then((profileData) => {
              if (isMounted) claimAvatarIfPending(id, email, profileData?.avatar_url);
            }),
            // Only a real sign-in (not a token refresh) counts as "the worker started a session".
            fetchWorker(id, { logSession: event === 'SIGNED_IN' }),
          ]).finally(finishLoading);
        } else {
          setProfile(null);
          setWorker(null);
          finishLoading();
        }
      }
    });

    return () => {
      isMounted = false;
      clearTimeout(failsafe);
      subscription.unsubscribe();
    };
  }, []);

  const signOut = async () => {
    await purgeAllUserData();
    queryClient.clear();
    clearPlaybackTokenCache();
    clearRouteState();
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
