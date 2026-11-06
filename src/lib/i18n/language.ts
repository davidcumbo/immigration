/**
 * Language primitives, kept apart from LanguageContext.tsx.
 *
 * These are needed both by the React provider and by loadLocale.ts, and by
 * main.tsx before React mounts. Holding them in their own module keeps
 * loadLocale free of any import back into the provider (which would be a
 * cycle), and lets main.tsx resolve the active language without pulling the
 * whole context module in first.
 */

/** 'sw' is Kiswahili (Kiswahili sanifu), offered across HIMMIH, HIMMIH Ads and HIMMIH Business. */
export type Language = 'en' | 'pt' | 'fr' | 'es' | 'sw';

export const SUPPORTED_LANGUAGES: Language[] = ['en', 'pt', 'fr', 'es', 'sw'];

/** The BCP-47 tag Intl needs for each interface language — European Portuguese, not Brazilian. */
const LOCALE_TAGS: Record<Language, string> = { en: 'en-GB', pt: 'pt-PT', fr: 'fr-FR', es: 'es-ES', sw: 'sw' };

/** The Intl locale for an interface language; anything unknown formats as British English. */
export function localeTag(language: string): string {
  return LOCALE_TAGS[language as Language] ?? 'en-GB';
}

/**
 * Picks a default language for a visitor who hasn't chosen one yet, from the
 * browser/device locale (navigator.language, e.g. "pt-BR" -> "pt"). Falls back
 * to English when the visitor's language isn't one of those offered here.
 */
export function detectBrowserLanguage(): Language {
  if (typeof navigator === 'undefined') return 'en';
  const candidates = navigator.languages && navigator.languages.length
    ? navigator.languages
    : [navigator.language];
  for (const candidate of candidates) {
    if (!candidate) continue;
    const primary = candidate.split('-')[0].toLowerCase();
    if (SUPPORTED_LANGUAGES.includes(primary as Language)) {
      return primary as Language;
    }
  }
  return 'en';
}

/**
 * The language this visit should start in: an explicit stored preference when
 * there is a valid one, otherwise the browser's. Shared by main.tsx (which
 * preloads that dictionary before the first render) and LanguageProvider
 * (which initialises its state from it), so the two can never disagree and
 * cause a load of one language followed by a render in another.
 */
export function resolveInitialLanguage(): Language {
  try {
    const stored = localStorage.getItem('language');
    if (stored && SUPPORTED_LANGUAGES.includes(stored as Language)) {
      return stored as Language;
    }
  } catch {
    // Privacy modes can throw on storage access; fall through to detection.
  }
  return detectBrowserLanguage();
}
