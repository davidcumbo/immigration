import { supabase } from './supabase';

/**
 * The one place immitrip.com writes the member's display preferences to their own profile row: the look
 * (ThemeContext), the language (AccountPreferencesSync) and Settings › Acessibilidade (accountAccessibility.ts).
 * An own-row update the database already guards (RLS on profiles; profiles_accessibility_check for the
 * accessibility shape). Fire and forget: the device already shows the choice; a failed save is retried by the
 * member's next change, and the next session re-reads the account.
 */
export function saveOwnPreferences(patch: {
  theme?: string;
  preferred_language?: string;
  accessibility?: object;
  /** The one topic on the member's profile, or null to take it off. The trigger writes the card. */
  pinned_topic_id?: string | null;
  /** The group's own chat (Geral), which has no topic row. One pin: this or a topic, never both. */
  pinned_group_chat_id?: string | null;
}): Promise<string | null> {
  // getSession() reads the stored session; getUser() is a round trip to the Auth server, and all this needs is the id.
  return supabase.auth.getSession().then(async ({ data: { session } }) => {
    const userId = session?.user?.id;
    if (!userId) return 'signed_out';
    const { error } = await supabase.from('profiles').update({
      ...patch,
      accessibility: patch.accessibility as never,
    }).eq('id', userId);
    if (error) {
      console.debug('Could not save a preference to the account');
      return error.message || 'save_failed';
    }
    return null;
  });
}
