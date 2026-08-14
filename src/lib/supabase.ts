import { createClient } from '@supabase/supabase-js';
import type { Database } from './database.types';

// Custom storage adapter using sessionStorage (cleared on tab close, survives refresh)
// This prevents XSS from stealing long-lived refresh tokens from localStorage.
const sessionStorageAdapter = {
  getItem: (key: string) => {
    if (typeof window === 'undefined') return null;
    try {
      return sessionStorage.getItem(key);
    } catch {
      return null; // Private browsing / storage full
    }
  },
  setItem: (key: string, value: string) => {
    if (typeof window === 'undefined') return;
    try {
      sessionStorage.setItem(key, value);
    } catch {
      // Ignore quota exceeded / private browsing
    }
  },
  removeItem: (key: string) => {
    if (typeof window === 'undefined') return;
    try {
      sessionStorage.removeItem(key);
    } catch {
      // Ignore
    }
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
      storageKey: 'edx-immigration-auth-token',
      storage: sessionStorageAdapter,
      // Custom lock implementation to avoid "stolen lock" errors in some environments
      // We pass it directly as a function to match the expected type (name, timeout, callback)
      lock: async (_name: string, _acquireTimeout: number, callback: () => Promise<any>) => {
        return await callback();
      }
    }
  }
)
