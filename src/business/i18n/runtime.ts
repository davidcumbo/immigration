import type { BusinessLanguage } from './language';
import type { BusinessDictionary } from './load';

/**
 * The active language as plain module state, so `t()` can be called from anywhere — including
 * src/business/format.ts, which is not a React module and must not become one. React reactivity comes
 * from BusinessLanguageProvider (./index.tsx), which updates this state BEFORE it re-renders, so every
 * render after a language change reads the new dictionary.
 *
 * Kept free of React on purpose: format.ts imports this, and importing the provider instead
 * would drag component code into a formatting module.
 */

/** Region used when the browser does not already say one for the chosen language. HIMMIH is a
 *  European-Portuguese product, so the defaults are the European forms (prices are in US dollars). Kiswahili
 *  has no European form: plain 'sw' is CLDR's standard Swahili, which writes dollars as "US$"
 *  (sw-KE writes a bare "$") — unambiguous for Business plans and credits, priced in US dollars. */
const DEFAULT_REGION: Readonly<Record<BusinessLanguage, string>> = {
  pt: 'pt-PT',
  en: 'en-GB',
  es: 'es-ES',
  fr: 'fr-FR',
  sw: 'sw',
};

/**
 * BCP-47 locale for Intl, for the chosen language. If the browser already names a region for
 * that language it is kept — a reader on a pt-BR device who chooses Portuguese keeps Brazilian
 * formatting, one on en-US keeps US dates — otherwise the European default applies. Either way
 * the LANGUAGE is the one chosen; only the regional conventions come from the device.
 */
export function intlLocaleFor(language: BusinessLanguage): string {
  if (typeof navigator !== 'undefined') {
    const list = navigator.languages?.length ? navigator.languages : [navigator.language];
    const match = list.find((tag) => tag?.split('-')[0].toLowerCase() === language);
    if (match) return match;
  }
  return DEFAULT_REGION[language];
}

const state: { language: BusinessLanguage; dictionary: BusinessDictionary; locale: string } = {
  language: 'en',
  dictionary: {},
  locale: DEFAULT_REGION.en,
};

export function setActiveBusinessLanguage(language: BusinessLanguage, dictionary: BusinessDictionary): void {
  state.language = language;
  state.dictionary = dictionary;
  state.locale = intlLocaleFor(language);
}

export const activeBusinessLanguage = (): BusinessLanguage => state.language;
/** For Intl.NumberFormat / DateTimeFormat / DisplayNames — never `undefined` (the browser's). */
export const activeBusinessLocale = (): string => state.locale;

type Vars = Readonly<Record<string, string | number>>;

function interpolate(template: string, vars?: Vars): string {
  if (!vars) return template;
  // An unknown placeholder is left visible rather than blanked, so a missing variable shows up
  // in review instead of silently eating part of a sentence.
  return template.replace(/\{(\w+)\}/g, (whole, name: string) => (name in vars ? String(vars[name]) : whole));
}

/**
 * The string for `key` in the active language. A key missing from the dictionary returns the key
 * itself — which src/business/i18n/dictionaries.test.ts makes impossible for a shipped key, by failing
 * the build when the dictionaries do not all hold exactly the same keys.
 */
export function t(key: string, vars?: Vars): string {
  return interpolate(state.dictionary[key] ?? key, vars);
}

/**
 * Plural-aware `t`: looks up `key.one` / `key.other` (and the other CLDR categories where a
 * language has them) for `count`, with `{count}` available to the template. French puts 0 in
 * "one" and English does not — Intl.PluralRules knows that, so no rule is hand-written here.
 */
export function tn(key: string, count: number, vars?: Vars): string {
  const category = new Intl.PluralRules(state.locale).select(count);
  const template = state.dictionary[`${key}.${category}`] ?? state.dictionary[`${key}.other`] ?? key;
  return interpolate(template, { count: new Intl.NumberFormat(state.locale).format(count), ...vars });
}
