import { createClient } from '@supabase/supabase-js';
import type { Database } from './database.types';

export const supabase = createClient<Database>(
  import.meta.env.VITE_SUPABASE_URL!,
  import.meta.env.VITE_SUPABASE_ANON_KEY!,
  {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
      storageKey: 'edx-immigration-auth-token', // Custom storage key to avoid conflicts
      // Custom lock implementation to avoid "stolen lock" errors in some environments
      // We pass it directly as a function to match the expected type (name, timeout, callback)
      lock: async (_name: string, _acquireTimeout: number, callback: () => Promise<any>) => {
        return await callback();
      }
    }
  }
)
