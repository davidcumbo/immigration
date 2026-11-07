import { supabase } from './supabase';

/**
 * The one place immitrip.com writes the member's display preferences to their own profile row: the look
 * (ThemeContext), the language (AccountPreferencesSync) and Settings › Acessibilidade (accountAccessibility.ts).
 * An own-row update the database already guards (RLS on profiles; profiles_accessibility_check for the
 * accessibility shape). Fire and forget: the device already shows the choice; a failed save is retried by the
 * member's next change, and the next session re-reads the account.
 */
export function saveOwnPreferences(patch: { theme?: string; preferred_language?: string; accessibility?: object }): void {
  // getSession() reads the stored session; getUser() is a round trip to the Auth server, and all this needs is the id.
  void supabase.auth.getSession().then(({ data: { session } }) => {
    const userId = session?.user?.id;
    if (!userId) return;
    supabase.from('profiles').update(patch).eq('id', userId)
      .then(({ error }) => { if (error) console.debug('Could not save a preference to the account'); });
  });
}
