import type { BusinessLanguage } from './language';

/**
 * One chunk per language, fetched on demand — the technique src/lib/i18n/loadLocale.ts uses for
 * HIMMIH, reimplemented because the Business entry cannot reach that module.
 *
 * The importers MUST stay a literal map of static `import()` calls. A computed specifier such as
 * `import(\`./${language}.ts\`)` makes Vite bundle every dictionary into one chunk again,
 * silently undoing the split this module exists for — and nothing fails when that happens.
 */
export type BusinessDictionary = Readonly<Record<string, string>>;

const importers: Record<BusinessLanguage, () => Promise<{ default: BusinessDictionary }>> = {
  en: () => import('./en'),
  pt: () => import('./pt'),
  es: () => import('./es'),
  fr: () => import('./fr'),
  sw: () => import('./sw'),
};

const loaded = new Map<BusinessLanguage, BusinessDictionary>();
const inFlight = new Map<BusinessLanguage, Promise<BusinessDictionary>>();

/** Already-resolved dictionary, or null if it has not loaded yet. */
export function getLoadedBusinessDictionary(language: BusinessLanguage): BusinessDictionary | null {
  return loaded.get(language) ?? null;
}

/** Test seam. */
export function resetBusinessDictionaryCache(): void {
  loaded.clear();
  inFlight.clear();
}

/**
 * Resolves `language`, caching it. Never rejects — Business boots through this, and a rejection here
 * would leave the launch screen up with nothing behind it:
 *   1. retry once (the usual cause is a transient network blip),
 *   2. fall back to English, so the app is readable rather than blank,
 *   3. return {} — every `t()` then yields its key, which is ugly but never crashes.
 * A stale-deploy 404 is handled one layer up by installChunkRecovery (src/lib/chunkRecovery.ts).
 */
export function loadBusinessDictionary(language: BusinessLanguage): Promise<BusinessDictionary> {
  const cached = loaded.get(language);
  if (cached) return Promise.resolve(cached);
  const pending = inFlight.get(language);
  if (pending) return pending;

  const request = (async (): Promise<BusinessDictionary> => {
    let dictionary: BusinessDictionary | null = null;
    for (let attempt = 0; attempt < 2 && !dictionary; attempt++) {
      try {
        dictionary = (await importers[language]()).default;
      } catch {
        // retried once below, then falls back
      }
    }
    if (!dictionary && language !== 'en') {
      return loadBusinessDictionary('en');
    }
    const resolved = dictionary ?? {};
    loaded.set(language, resolved);
    return resolved;
  })().finally(() => inFlight.delete(language));

  inFlight.set(language, request);
  return request;
}
