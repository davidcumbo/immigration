/**
 * Language primitives, kept apart from LanguageContext.tsx.
 *
 * Needed by the React provider, loadLocale.ts, and socialMain.tsx before React
 * mounts. Definitions of which locales exist live in languageRegistry.ts;
 * this module exposes the selectable (`available`) set used at runtime.
 */

import {
  applyDocumentLanguage,
  availableLanguageIds,
  getLanguageEntry,
  isAvailableLanguage,
  languageDirection,
} from './languageRegistry';

/** Selectable HIMMIH UI languages — mirrors registry availability: available. */
export type Language =
  | 'en' | 'pt' | 'fr' | 'es' | 'sw'
  | 'ha' | 'ibinda' | 'ar' | 'umb' | 'kg' | 'ln' | 'fon' | 'om' | 'wo' | 'ff'
  | 'ti' | 'so' | 'zu' | 'zgh';

export const SUPPORTED_LANGUAGES: Language[] = availableLanguageIds() as Language[];

/** Dev-only pseudo locale id (never in production builds / never selectable in prod). */
export const PSEUDO_LANGUAGE = 'pseudo' as const;
export type PseudoLanguage = typeof PSEUDO_LANGUAGE;

export function localeTag(language: string): string {
  return getLanguageEntry(language)?.intlTag ?? 'en-GB';
}

export function detectBrowserLanguage(): Language {
  if (typeof navigator === 'undefined') return 'en';
  const candidates = navigator.languages?.length
    ? navigator.languages
    : [navigator.language];
  for (const candidate of candidates) {
    if (!candidate) continue;
    const primary = candidate.split('-')[0].toLowerCase();
    if (isAvailableLanguage(primary)) return primary as Language;
  }
  return 'en';
}

/**
 * Language this visit should start in: stored preference when valid, else browser.
 */
export function resolveInitialLanguage(): Language {
  try {
    const stored = localStorage.getItem('language');
    if (stored && isAvailableLanguage(stored)) return stored as Language;
  } catch {
    // Privacy modes can throw on storage access.
  }
  return detectBrowserLanguage();
}

export { applyDocumentLanguage, languageDirection, isAvailableLanguage };
