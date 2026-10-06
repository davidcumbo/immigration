import { supabase } from './supabase';
import { isCurrentUserWorker, type WorkerPermission } from './financeClient';
import { createSessionAccountLoader } from './sessionAccount';

/**
 * Loads the signed-in account — profile, staff permissions and first pulse — in one request.
 *
 * The rule for when the direct table reads below are used instead lives in
 * sessionAccount.ts; this file only connects it to the real Supabase client. AuthContext is
 * the only caller.
 */
export const loadSessionAccount = createSessionAccountLoader<WorkerPermission>({
  // GET: the function is STABLE and argument-free — a read, and replica-routable as one.
  // `undefined as never`: the generated type for an argument-free function is `Args: never`,
  // which leaves no value TypeScript will accept in the slot that precedes the options.
  rpc: () => supabase.rpc('session_bootstrap', undefined as never, { get: true }),

  async profile(userId) {
    // public.profiles is column-restricted for `authenticated` — it no longer exposes email,
    // birth_date, gender or the moderation fields. The profiles_private view returns the full
    // row for your OWN id (and for an admin), which is what the session profile needs.
    const { data, error } = await supabase
      .from('profiles_private')
      .select('*')
      .eq('id', userId)
      .single();
    if (error) {
      console.warn('Profile fetch error:', error.message);
      return null;
    }
    return data;
  },

  async worker(userId) {
    try {
      const { isWorker, permissions } = await isCurrentUserWorker(userId);
      return isWorker ? { permissions } : null;
    } catch (err) {
      console.warn('Worker lookup failed:', err);
      return null;
    }
  },
});
