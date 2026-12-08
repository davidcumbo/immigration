/**
 * Language for HIMMIH Ads. The same mechanism HIMMIH uses (a `language` value in localStorage,
 * the same languages, the same browser-locale fallback) — reimplemented here rather than
 * imported, exactly as `../theme.ts` does for appearance: HIMMIH's i18n lives in src/lib/i18n,
 * which the Ads entry must never reach (src/ads/shellIsolation.test.ts allowlists only src/ads/
 * plus eight framework-free helpers), and its dictionaries are 155–175 KB each against the few
 * hundred strings Ads needs.
 *
 * ads.immitrip.com is a different origin from immitrip.com, so HIMMIH's stored language is NOT
 * visible here. It arrives explicitly instead, as `?lang=` on the link HIMMIH follows into Ads
 * (src/pages/AdsHandoffPage.tsx), and is kept as a SEPARATE kind of preference from a choice the
 * advertiser makes in Ads itself — see `resolveInitialAdsLanguage`.
 */

import { mappedDeliveryLanguage } from '../../lib/i18n/officialLanguageFallback';

/** Kiswahili ('sw') is standard Swahili (Kiswahili sanifu), the form used across East Africa. */
export type AdsLanguage = 'en' | 'pt' | 'es' | 'fr' | 'sw';

/** Order shown in the switcher: HIMMIH's primary language first. */
export const ADS_LANGUAGES: readonly AdsLanguage[] = ['pt', 'en', 'es', 'fr', 'sw'];

/** Each language named in itself, so a reader who cannot read the current UI can still find theirs. */
export const ADS_LANGUAGE_NAMES: Readonly<Record<AdsLanguage, string>> = {
  pt: 'Português',
  en: 'English',
  es: 'Español',
  fr: 'Français',
  sw: 'Kiswahili',
};

const LANGUAGE_KEY = 'language';
/**
 * Where the stored language came from. 'explicit' = chosen in the Ads switcher, and it wins over
 * everything. 'inherited' = carried over from HIMMIH, and a later handoff from HIMMIH in another
 * language replaces it. Without this distinction, either the Ads choice would be overwritten by
 * every sign-in from HIMMIH, or the first inherited language would stick forever.
 */
const SOURCE_KEY = 'languageSource';

export function isAdsLanguage(value: unknown): value is AdsLanguage {
  return typeof value === 'string' && (ADS_LANGUAGES as readonly string[]).includes(value);
}

/** Accept a catalogue tag, or map an African / Arabic UI tag onto the Ads catalogue. */
function resolveAdsLanguageTag(value: string | null | undefined): AdsLanguage | null {
  if (!value) return null;
  if (isAdsLanguage(value)) return value;
  const mapped = mappedDeliveryLanguage(value);
  return isAdsLanguage(mapped) ? mapped : null;
}

export function detectBrowserLanguage(): AdsLanguage {
  if (typeof navigator === 'undefined') return 'en';
  const candidates = navigator.languages?.length ? navigator.languages : [navigator.language];
  for (const candidate of candidates) {
    const primary = candidate?.split(/[-_]/)[0]?.toLowerCase();
    const resolved = resolveAdsLanguageTag(primary);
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

function write(language: AdsLanguage, source: 'explicit' | 'inherited'): void {
  try {
    window.localStorage.setItem(LANGUAGE_KEY, language);
    window.localStorage.setItem(SOURCE_KEY, source);
  } catch {
    // A viewer preference only.
  }
}

/** The advertiser picked this in Ads: it now wins over anything HIMMIH sends. */
export function storeExplicitLanguage(language: AdsLanguage): void {
  write(language, 'explicit');
}

/**
 * The language this visit starts in, and the one place the precedence lives:
 *   1. a language the advertiser chose in Ads            — always wins
 *   2. `?lang=` carried over from HIMMIH                  — remembered as 'inherited'
 *   3. a previously inherited language                    — survives a direct visit later
 *   4. the browser's locale, restricted to the languages offered
 *
 * `search` is a parameter so tests do not have to drive `window.location`.
 */
export function resolveInitialAdsLanguage(search: string = typeof window === 'undefined' ? '' : window.location.search): AdsLanguage {
  const stored = read(LANGUAGE_KEY);
  const source = read(SOURCE_KEY);
  if (source === 'explicit' && isAdsLanguage(stored)) return stored;

  const carried = resolveAdsLanguageTag(new URLSearchParams(search).get('lang'));
  if (carried) {
    write(carried, 'inherited');
    return carried;
  }
  if (isAdsLanguage(stored)) return stored;
  return detectBrowserLanguage();
}

/**
 * The language to use WITHOUT writing anything: the stored `language` if it is one Ads offers,
 * else the browser's. For ads.html opened on a HIMMIH address (src/ads/entry.tsx), where the
 * storage is HIMMIH's own — so this reads the reader's HIMMIH language, and must never overwrite it.
 */
export function peekAdsLanguage(): AdsLanguage {
  const stored = read(LANGUAGE_KEY);
  return isAdsLanguage(stored) ? stored : detectBrowserLanguage();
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
 * `<html lang>` follows the reader's language. ads.html ships `lang="en"`; left alone, screen
 * readers pronounce Portuguese with English rules and browsers offer to "translate from English".
 */
export function applyDocumentLanguage(language: AdsLanguage): void {
  if (typeof document !== 'undefined') document.documentElement.lang = language;
}
