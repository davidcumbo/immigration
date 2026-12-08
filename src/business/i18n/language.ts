/**
 * Language for HIMMIH Business — the same mechanism as HIMMIH and HIMMIH Ads (a `language` value
 * in localStorage, the same languages, the same browser-locale fallback), reimplemented here
 * because the Business entry must never reach HIMMIH's src/lib/i18n or Ads' src/ads/i18n
 * (src/business/shellIsolation.test.ts).
 *
 * business.immitrip.com is its own origin, so HIMMIH's stored language is NOT visible here. It
 * arrives as `?lang=` on the handoff link (src/pages/BusinessHandoffPage.tsx) and is kept as a
 * SEPARATE kind of preference from a choice made in Business itself — see
 * `resolveInitialBusinessLanguage`.
 */

import { mappedDeliveryLanguage } from '../../lib/i18n/officialLanguageFallback';

/** Kiswahili ('sw') is standard Swahili (Kiswahili sanifu), the form used across East Africa. */
export type BusinessLanguage = 'en' | 'pt' | 'es' | 'fr' | 'sw';

/** Order shown in the switcher: HIMMIH's primary language first. */
export const BUSINESS_LANGUAGES: readonly BusinessLanguage[] = ['pt', 'en', 'es', 'fr', 'sw'];

/** Each language named in itself, so a reader who cannot read the current UI can still find theirs. */
export const BUSINESS_LANGUAGE_NAMES: Readonly<Record<BusinessLanguage, string>> = {
  pt: 'Português',
  en: 'English',
  es: 'Español',
  fr: 'Français',
  sw: 'Kiswahili',
};

const LANGUAGE_KEY = 'language';
/**
 * Where the stored language came from. 'explicit' = chosen in the Business switcher, and it wins over
 * everything. 'inherited' = carried over from HIMMIH, and a later handoff from HIMMIH in another
 * language replaces it. Without this distinction, either the Business choice would be overwritten by
 * every sign-in from HIMMIH, or the first inherited language would stick forever.
 */
const SOURCE_KEY = 'languageSource';

export function isBusinessLanguage(value: unknown): value is BusinessLanguage {
  return typeof value === 'string' && (BUSINESS_LANGUAGES as readonly string[]).includes(value);
}

/** Accept a catalogue tag, or map an African / Arabic UI tag onto the Business catalogue. */
function resolveBusinessLanguageTag(value: string | null | undefined): BusinessLanguage | null {
  if (!value) return null;
  if (isBusinessLanguage(value)) return value;
  const mapped = mappedDeliveryLanguage(value);
  return isBusinessLanguage(mapped) ? mapped : null;
}

export function detectBrowserLanguage(): BusinessLanguage {
  if (typeof navigator === 'undefined') return 'en';
  const candidates = navigator.languages?.length ? navigator.languages : [navigator.language];
  for (const candidate of candidates) {
    const primary = candidate?.split(/[-_]/)[0]?.toLowerCase();
    const resolved = resolveBusinessLanguageTag(primary);
    if (resolved) return resolved;
  }
  return 'en';
}

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null; // Privacy modes can throw on storage access.
  }
}

function write(language: BusinessLanguage, source: 'explicit' | 'inherited'): void {
  try {
    window.localStorage.setItem(LANGUAGE_KEY, language);
    window.localStorage.setItem(SOURCE_KEY, source);
  } catch {
    // A viewer preference only.
  }
}

/** The HIMMIH account's language (profiles.preferred_language), as business_bootstrap reports it. */
export function storeAccountLanguage(language: BusinessLanguage): void {
  write(language, 'inherited');
}

/** The reader picked this in Business: it now wins over anything HIMMIH sends. */
export function storeExplicitLanguage(language: BusinessLanguage): void {
  write(language, 'explicit');
}

/**
 * The language this visit starts in, and the one place the precedence lives:
 *   1. a language the reader chose in Business           — always wins
 *   2. `?lang=` carried over from HIMMIH                  — remembered as 'inherited'
 *   3. a previously inherited language                    — survives a direct visit later
 *   4. the browser's locale, restricted to the languages offered
 *
 * `search` is a parameter so tests do not have to drive `window.location`.
 */
export function resolveInitialBusinessLanguage(search: string = typeof window === 'undefined' ? '' : window.location.search): BusinessLanguage {
  const stored = read(LANGUAGE_KEY);
  const source = read(SOURCE_KEY);
  if (source === 'explicit' && isBusinessLanguage(stored)) return stored;

  const carried = resolveBusinessLanguageTag(new URLSearchParams(search).get('lang'));
  if (carried) {
    write(carried, 'inherited');
    return carried;
  }
  if (isBusinessLanguage(stored)) return stored;
  return detectBrowserLanguage();
}

/**
 * The language to use WITHOUT writing anything: the stored `language` if it is one Business offers,
 * else the browser's. For business.html opened on a HIMMIH address (src/business/entry.tsx), where
 * the storage is HIMMIH's own — so this reads the reader's HIMMIH language, and must never overwrite it.
 */
export function peekBusinessLanguage(): BusinessLanguage {
  const stored = read(LANGUAGE_KEY);
  return isBusinessLanguage(stored) ? stored : detectBrowserLanguage();
}

/**
 * Drops `?lang=` from the address bar once it has been read, so it does not end up in a bookmark
 * or a shared link. The path and — crucially on /auth/callback — the `#handoff=` fragment are
 * kept exactly as they were.
 */
export function forgetCarriedLanguage(): void {
  if (typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  if (!url.searchParams.has('lang')) return;
  url.searchParams.delete('lang');
  window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
}

/**
 * `<html lang>` follows the reader's language. business.html ships `lang="en"`; left alone, screen
 * readers pronounce Portuguese with English rules and browsers offer to "translate from English".
 */
export function applyDocumentLanguage(language: BusinessLanguage): void {
  if (typeof document !== 'undefined') document.documentElement.lang = language;
}
