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
  | 'am' | 'ti' | 'so' | 'zu' | 'zgh';

export const SUPPORTED_LANGUAGES: Language[] = availableLanguageIds() as Language[];

/** Dev-only pseudo locale id (never in production builds / never selectable in prod). */
export const PSEUDO_LANGUAGE = 'pseudo' as const;
export type PseudoLanguage = typeof PSEUDO_LANGUAGE;

export function localeTag(language: string): string {
  return getLanguageEntry(language)?.intlTag ?? 'en-GB';
}

/**
 * Related BCP-47 / ISO tags the device may report that map onto a registry id.
 * Primary tags that already match a registry id (ln, ha, zu, …) need no entry.
 */
const BROWSER_LANGUAGE_ALIASES: Readonly<Record<string, Language>> = {
  // Fulfulde / Pulaar family → ff
  fuv: 'ff',
  ffm: 'ff',
  fuc: 'ff',
  fue: 'ff',
  fuf: 'ff',
  // Tamazight / Berber family → zgh
  tzm: 'zgh',
  shi: 'zgh',
  rif: 'zgh',
  // Kikongo variants
  kwy: 'kg',
  // Modern Standard Arabic tag → ar
  arb: 'ar',
};

export function detectBrowserLanguage(): Language {
  if (typeof navigator === 'undefined') return 'en';
  const candidates = navigator.languages?.length
    ? navigator.languages
    : [navigator.language];
  for (const candidate of candidates) {
    if (!candidate) continue;
    const normalized = candidate.toLowerCase().replace('_', '-');
    const primary = normalized.split('-')[0];
    if (isAvailableLanguage(primary)) return primary as Language;
    const aliased = BROWSER_LANGUAGE_ALIASES[primary];
    if (aliased && isAvailableLanguage(aliased)) return aliased;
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
