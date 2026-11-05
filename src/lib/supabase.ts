import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Database } from './database.types';
import { authUrlPrefix, boundTokenRefresh } from './authBoundedFetch';
import { nativeBridge } from './nativeBridge';
import { NATIVE_BUILD } from './platform';
import { realtimeReconnectAfterMs } from './reconnectBackoff';

export const AUTH_STORAGE_KEY = 'edx-immigration-auth-token';

// Mobile browsers routinely discard background tabs and their sessionStorage.
// Persisting the Supabase session in localStorage lets autoRefreshToken restore
// and rotate it after the browser is reopened. Existing sessionStorage sessions
// are migrated once so this release does not sign currently connected users out.
const persistentStorageAdapter = {
  getItem: (key: string) => {
    if (typeof window === 'undefined') return null;
    try {
      const persisted = localStorage.getItem(key);
      if (persisted) return persisted;

      const legacySession = sessionStorage.getItem(key);
      if (legacySession) {
        localStorage.setItem(key, legacySession);
        sessionStorage.removeItem(key);
      }
      return legacySession;
    } catch {
      // Some privacy modes block persistent storage. Preserve the previous
      // session-scoped fallback instead of breaking authentication entirely.
      try {
        return sessionStorage.getItem(key);
      } catch {
        return null;
      }
    }
  },
  setItem: (key: string, value: string) => {
    if (typeof window === 'undefined') return;
    try {
      localStorage.setItem(key, value);
      sessionStorage.removeItem(key);
    } catch {
      try {
        sessionStorage.setItem(key, value);
      } catch {
        // Storage unavailable: Supabase keeps the in-memory session for this page.
      }
    }
  },
  removeItem: (key: string) => {
    if (typeof window === 'undefined') return;
    try { localStorage.removeItem(key); } catch { /* Ignore */ }
    try { sessionStorage.removeItem(key); } catch { /* Ignore */ }
  },
};

/**
 * The staff console (vite.console.config.ts builds with mode "console") keeps its session in the
 * tab only — closing the tab ends it — and never adopts a session from a URL, so no link can sign
 * a staff member into an account that is not theirs. The production build folds this to `false`
 * and drops the adapter.
 */
const STAFF_CONSOLE = import.meta.env.MODE === 'console';

const tabOnlyStorageAdapter = {
  getItem: (key: string) => {
    try { return sessionStorage.getItem(key); } catch { return null; }
  },
  setItem: (key: string, value: string) => {
    try { sessionStorage.setItem(key, value); } catch { /* Supabase keeps the in-memory session for this page. */ }
  },
  removeItem: (key: string) => {
    try { sessionStorage.removeItem(key); } catch { /* Ignore */ }
  },
};

/**
 * The native app keeps the session in the phone's keychain / keystore (src/native/sessionStorage.ts).
 * The bridge is asked for it at every call, never once at load: this module may be evaluated
 * before the bridge is installed (the native chunk itself imports the client, for push), and the
 * same bundle opened in a browser has no bridge at all — both keep the web's localStorage. The
 * web build folds this to the web adapter.
 */
const nativeAwareStorageAdapter = {
  getItem: (key: string) => (nativeBridge()?.sessionStorage ?? persistentStorageAdapter).getItem(key),
  setItem: (key: string, value: string) => (nativeBridge()?.sessionStorage ?? persistentStorageAdapter).setItem(key, value),
  removeItem: (key: string) => (nativeBridge()?.sessionStorage ?? persistentStorageAdapter).removeItem(key),
};

function sessionStorageAdapter() {
  if (STAFF_CONSOLE) return tabOnlyStorageAdapter;
  if (NATIVE_BUILD) return nativeAwareStorageAdapter;
  return persistentStorageAdapter;
}

/**
 * Dev-only console handle for checking Realtime channel hygiene.
 *
 * `__immihChannels()` returns how many channels the client currently holds, and
 * their topics. It exists because "switching conversations must not accumulate
 * subscriptions" is otherwise not something anyone can actually verify by hand
 * — unsubscribe() leaves a channel registered, so the count is the only visible
 * difference between a correct teardown and a leaking one.
 *
 * Gated on a direct `import.meta.env.DEV` so Vite folds it to `false` and
 * Rollup drops this entirely from production. Do not write it as
 * `import.meta.env?.DEV`, which defeats that substitution.
 */
function installChannelInspector(client: SupabaseClient<Database>) {
  if (!import.meta.env.DEV || typeof window === 'undefined') return;
  (window as unknown as Record<string, unknown>).__immihChannels = () => {
    const channels = client.getChannels();
    console.debug(`[perf] realtime channels: ${channels.length}`);
    console.table(channels.map((channel) => ({ topic: channel.topic, state: channel.state })));
    return channels.length;
  };
}

export const supabase = createClient<Database>(
  import.meta.env.VITE_SUPABASE_URL!,
  import.meta.env.VITE_SUPABASE_ANON_KEY!,
  {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: !STAFF_CONSOLE,
      storageKey: AUTH_STORAGE_KEY,
      storage: sessionStorageAdapter(),
    },
    // The library reconnects a dropped socket after exactly 1 s, 2 s, 5 s, then every 10 s.
    // After a Realtime restart that sends every open chat back at the same millisecond, again
    // and again; this spreads each attempt across a growing window instead (reconnectBackoff.ts).
    realtime: {
      reconnectAfterMs: (tries: number) => realtimeReconnectAfterMs(tries),
    },
    // The token refresh auth-js sends on its own gets a deadline (authBoundedFetch.ts); every other request is untouched.
    global: {
      fetch: boundTokenRefresh((input, init) => fetch(input, init), authUrlPrefix(import.meta.env.VITE_SUPABASE_URL!)),
    },
  }
)

installChannelInspector(supabase);
