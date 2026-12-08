/**
 * Which display preferences an account brings to a device, decided from the profile row the
 * session already loaded.
 *
 * Theme and language are stored twice on purpose: in localStorage, so the right ones paint
 * on the very first frame, and on the profile, so they follow the account to a new device.
 * ThemeContext and LanguageContext used to reconcile the two by each asking the Auth server
 * who the user was and then reading one column of `profiles` — four requests at every
 * startup for two values that AuthContext's profile row already contained. They also ran
 * once, at mount, so signing in without reloading never applied the account's preferences
 * at all. Deciding from the loaded profile fixes both.
 *
 * Pure: the caller (components/AccountPreferencesSync.tsx) applies the result.
 */
import { isTheme, type Theme } from './themeModes';
import { LANGUAGE_REGISTRY } from './i18n/languageRegistry';

/**
 * Every language id that may appear on profiles.preferred_language across HIMMIH products
 * (including planned locales not yet selectable here). A value stored for a language this
 * surface does not offer yet is kept, never overwritten with the device language.
 */
export const ACCOUNT_LANGUAGES: readonly string[] = LANGUAGE_REGISTRY.map((entry) => entry.id);

export interface AccountPreferenceDecision<Language extends string> {
  /** Adopt this theme on this device, or null to leave the device's own choice alone. */
  theme: Theme | null;
  /** Adopt this language on this device, or null to leave it alone. */
  language: Language | null;
  /**
   * The account has no language stored yet (it was just created): save the one this device
   * is already using, so it carries over to the next device. Null when there is nothing to save.
   */
  saveLanguage: Language | null;
}

export function resolveAccountPreferences<Language extends string>(
  profile: { theme?: unknown; preferred_language?: unknown } | null | undefined,
  deviceLanguage: Language,
  supportedLanguages: readonly Language[],
): AccountPreferenceDecision<Language> {
  if (!profile) return { theme: null, language: null, saveLanguage: null };

  const theme = isTheme(profile.theme) ? profile.theme : null;

  const stored = profile.preferred_language;
  const hasStoredLanguage = typeof stored === 'string' && (supportedLanguages as readonly string[]).includes(stored);
  // Chosen in another HIMMIH product, in a language this app does not offer (yet): leave it alone.
  const storedElsewhere = !hasStoredLanguage && typeof stored === 'string' && ACCOUNT_LANGUAGES.includes(stored);

  return {
    theme,
    // An explicit preference on the account wins over whatever this browser detected.
    language: hasStoredLanguage ? (stored as Language) : null,
    saveLanguage: hasStoredLanguage || storedElsewhere ? null : deviceLanguage,
  };
}
