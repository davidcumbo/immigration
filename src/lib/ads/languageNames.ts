/**
 * Language names → ISO 639-1, for ad targeting. Profiles store spoken languages as typed
 * Portuguese names ("Português", "Mandarim"); advertisers target codes. Small and synchronous — the
 * reader's languages are needed on the Feed's first render. Unknown means unknown (null): a
 * language-targeted ad is then not shown, rather than shown to the wrong reader.
 */

import { LANGUAGE_NAMES } from './languageNames.generated';
import { normalizePlaceName } from './placeName';

/** The languages advertisers can target (src/ads/format.ts LANGUAGE_CODES). */
const LANGUAGE_CODES = new Set(
  'pt en es fr ar zh hi bn ru de it nl pl uk ro tr fa ur sw am yo ig ha zu tl vi th ko ja id ms ln kg wo ff ne si ta te el sv'.split(' '),
);

/** What people write that Intl does not produce. Keys are already normalized. */
const LANGUAGE_SYNONYMS: Readonly<Record<string, string>> = {
  mandarim: 'zh', mandarin: 'zh', 'chines mandarim': 'zh', cantones: 'zh', cantonese: 'zh',
  tagalo: 'tl', tagalog: 'tl', filipino: 'tl',
  farsi: 'fa', persa: 'fa', persian: 'fa',
  kiswahili: 'sw', suaili: 'sw',
  quicongo: 'kg', kikongo: 'kg', kongo: 'kg',
  fula: 'ff', fulani: 'ff', peul: 'ff', fulfulde: 'ff',
  ioruba: 'yo', amarico: 'am', amharic: 'am',
  bahasa: 'id', 'bahasa indonesia': 'id', indonesio: 'id', malaio: 'ms',
  brasileiro: 'pt', 'portugues do brasil': 'pt', 'portugues brasileiro': 'pt', 'portugues europeu': 'pt',
  castelhano: 'es', castellano: 'es',
  'ingles americano': 'en', 'ingles britanico': 'en',
};

/** ISO 639-1 for a typed language name, code or locale tag, or null when not targetable. */
export function languageCodeFromText(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  // "pt-BR", "en_US": the language part is what targeting is about.
  const raw = value.trim().replace(/^([a-z]{2})[-_][a-z]{2,4}$/i, '$1');
  const key = normalizePlaceName(raw);
  if (!key || key.length > 40) return null;
  if (LANGUAGE_CODES.has(key)) return key;
  return LANGUAGE_SYNONYMS[key] ?? LANGUAGE_NAMES[key] ?? null;
}
