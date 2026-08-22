import { createClient } from '@supabase/supabase-js';
import type { Database } from './database.types';

const AUTH_STORAGE_KEY = 'edx-immigration-auth-token';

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

export const supabase = createClient<Database>(
  import.meta.env.VITE_SUPABASE_URL!,
  import.meta.env.VITE_SUPABASE_ANON_KEY!,
  {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
      storageKey: AUTH_STORAGE_KEY,
      storage: persistentStorageAdapter,
    }
  }
)
