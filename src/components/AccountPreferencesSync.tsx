import { useEffect, useRef } from 'react';
import { useAuth } from '../lib/AuthContext';
import { useTheme } from '../lib/ThemeContext';
import { SUPPORTED_LANGUAGES, useLanguage } from '../lib/LanguageContext';
import { supabase } from '../lib/supabase';
import { resolveAccountPreferences } from '../lib/accountPreferences';

/**
 * Applies the signed-in account's saved theme and language to this device.
 *
 * Renders nothing. It sits inside AuthProvider (so it can read the loaded profile) and
 * below ThemeProvider/LanguageProvider (so it can drive them) — which is the reason this is
 * a component and not an effect inside either provider: both of those are mounted ABOVE
 * AuthProvider and cannot see the profile. See lib/accountPreferences.ts for the rule.
 *
 * Applied once per account, not on every profile reload: the account is the source of truth
 * when a session begins, and from then on the user's own choice on this device is. Re-applying
 * later would race a theme the user just switched against a profile that has not caught up.
 */
export function AccountPreferencesSync() {
  const { profile } = useAuth();
  const { adoptTheme } = useTheme();
  const { language, adoptLanguage } = useLanguage();
  const appliedForRef = useRef<string | null>(null);
  const profileId: string | null = profile?.id ?? null;

  useEffect(() => {
    if (!profileId) {
      // Signed out: the next sign-in — even by the same account — applies again.
      appliedForRef.current = null;
      return;
    }
    if (appliedForRef.current === profileId) return;
    appliedForRef.current = profileId;

    const decision = resolveAccountPreferences(profile, language, SUPPORTED_LANGUAGES);
    if (decision.theme) adoptTheme(decision.theme);
    if (decision.language) adoptLanguage(decision.language);
    if (decision.saveLanguage) {
      // No explicit preference yet — e.g. right after signup. Keep the browser-detected
      // language already applied for this visitor and save it to the profile so it carries
      // over to logins from other devices.
      supabase.from('profiles').update({ preferred_language: decision.saveLanguage }).eq('id', profileId)
        .then(({ error }) => { if (error) console.debug('Could not save language preference to database'); });
    }
    // Keyed on the account id alone, deliberately: `profile` gets a new object whenever it is
    // reloaded and `language` changes whenever the user switches it — neither is a new session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profileId]);

  return null;
}
