/**
 * Profiles store spoken languages as Portuguese display strings (legacy picker).
 * The UI must show them in the reader's language without rewriting the database.
 */

/** Stored Portuguese name → i18n key. */
export const SPOKEN_LANGUAGE_KEYS: Readonly<Record<string, string>> = {
  Português: 'langNamePortuguese',
  Inglês: 'langNameEnglish',
  Francês: 'langNameFrench',
  Espanhol: 'langNameSpanish',
  Árabe: 'langNameArabic',
  Mandarim: 'langNameMandarin',
  Suaíli: 'langNameSwahili',
  Lingala: 'langNameLingala',
  Africâner: 'langNameAfrikaans',
};

/** Options offered on the profile editor — stored value stays Portuguese. */
export const SPOKEN_LANGUAGE_OPTIONS: readonly string[] = Object.keys(SPOKEN_LANGUAGE_KEYS);

export function spokenLanguageI18nKey(stored: string): string | null {
  return SPOKEN_LANGUAGE_KEYS[stored] ?? null;
}

/** Resolve a stored language name for display; falls back to the stored string. */
export function spokenLanguageLabel(
  stored: string,
  t: (key: string) => string,
): string {
  const key = spokenLanguageI18nKey(stored);
  if (!key) return stored;
  const translated = t(key);
  return translated && translated !== key ? translated : stored;
}
