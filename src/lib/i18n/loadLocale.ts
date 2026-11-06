import { SUPPORTED_LANGUAGES, type Language } from './language';

/**
 * Dynamic locale loading.
 *
 * The four dictionaries used to live inline in LanguageContext.tsx, which put
 * all of them — 647 KB raw / 199 KB gzip, ~3,197 keys × 4 languages — on the
 * critical path of every visit, so each visitor downloaded four languages to
 * read one. They are now one chunk per language, fetched on demand.
 *
 * These are static assets, not server state: they are cached in this module's
 * memory and must never go into the React Query cache or its persisted
 * localStorage snapshot. Nothing here touches the edge/Redis/R2 layers — the
 * locale chunks are hashed build assets served by the existing
 * `max-age=31536000, immutable` rule for /assets/*.
 */

export type LocaleDictionary = Record<string, string>;

/** Dictionaries already resolved this session. */
const loaded = new Map<Language, LocaleDictionary>();
/** In-flight loads, so two callers asking at once share one request. */
const inFlight = new Map<Language, Promise<LocaleDictionary>>();

/**
 * The importers are written as a literal map of static `import()` calls rather
 * than a computed `import(\`./locales/${lang}.ts\`)`. Vite can only emit a
 * separate chunk per language from statically analysable specifiers; a template
 * literal makes it bundle all four into one chunk again, silently undoing the
 * split this module exists for.
 */
const importers: Record<Language, () => Promise<{ default: LocaleDictionary }>> = {
  en: () => import('./locales/en'),
  pt: () => import('./locales/pt'),
  fr: () => import('./locales/fr'),
  es: () => import('./locales/es'),
  sw: () => import('./locales/sw'),
};

const FALLBACK_LANGUAGE: Language = 'en';

/** Already-resolved dictionary for a language, or null if it has not loaded yet. */
export function getLoadedLocale(language: Language): LocaleDictionary | null {
  return loaded.get(language) ?? null;
}

/** Test seam: drops every cached dictionary. */
export function resetLocaleCache(): void {
  loaded.clear();
  inFlight.clear();
}

async function importOnce(language: Language): Promise<LocaleDictionary> {
  const module = await importers[language]();
  return module.default;
}

/**
 * Resolves the dictionary for `language`, caching it in memory.
 *
 * Failure handling is deliberately layered, because a failed chunk fetch here
 * would otherwise leave the UI with no strings at all:
 *   1. retry once — the common cause is a transient network blip
 *   2. fall back to English, so the app is readable rather than blank
 *   3. give up and return {} — every t() call then yields '', which is exactly
 *      what t() already returned for an unknown key, so callers relying on
 *      `t('x') || 'fallback'` still show their hardcoded fallback text
 *
 * A stale-deploy 404 is handled a layer above this by the existing
 * `vite:preloadError` guard in main.tsx, which reloads the tab once; this path
 * covers everything that guard does not.
 */
export async function loadLocale(language: Language): Promise<LocaleDictionary> {
  const cached = loaded.get(language);
  if (cached) return cached;

  const pending = inFlight.get(language);
  if (pending) return pending;

  const request = (async (): Promise<LocaleDictionary> => {
    try {
      return await importOnce(language);
    } catch {
      try {
        return await importOnce(language);
      } catch {
        if (language !== FALLBACK_LANGUAGE) {
          console.warn(`[i18n] could not load "${language}", falling back to English`);
          try {
            return await loadLocale(FALLBACK_LANGUAGE);
          } catch {
            /* fall through to the empty dictionary below */
          }
        }
        console.error('[i18n] no dictionary could be loaded; UI will use inline fallbacks');
        return {};
      }
    }
  })();

  inFlight.set(language, request);
  try {
    const dictionary = await request;
    loaded.set(language, dictionary);
    return dictionary;
  } finally {
    inFlight.delete(language);
  }
}

/** Normalizes anything read out of storage into a supported language. */
export function coerceLanguage(value: unknown): Language | null {
  return typeof value === 'string' && (SUPPORTED_LANGUAGES as string[]).includes(value)
    ? (value as Language)
    : null;
}
