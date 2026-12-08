import { languageVersion } from './languageRegistry';
import { PSEUDO_LANGUAGE, SUPPORTED_LANGUAGES, type Language } from './language';

/**
 * Dynamic locale loading.
 *
 * One Vite chunk per available language via a literal `import()` map (computed
 * template literals would collapse chunks). Dictionaries are static assets —
 * never React Query / Redis. HTTP cache uses hashed `/assets/*` immutable URLs;
 * this module adds an in-memory cache (current + previous only) and a tiny
 * sessionStorage stamp keyed by language+version so a bumped registry version
 * drops a stale in-tab dictionary without waiting for a full reload.
 */

export type LocaleDictionary = Record<string, string>;

export type LocaleLoadState =
  | { status: 'idle' }
  | { status: 'loading'; language: string }
  | { status: 'ready'; language: string }
  | { status: 'error'; language: string; message: string };

type CacheEntry = { dictionary: LocaleDictionary; version: string };

/** Dictionaries kept in RAM — at most current + previous language. */
const loaded = new Map<string, CacheEntry>();
/** In-flight loads so concurrent callers share one request. */
const inFlight = new Map<string, Promise<LocaleDictionary>>();

let currentLanguage: string | null = null;
let previousLanguage: string | null = null;
let loadState: LocaleLoadState = { status: 'idle' };
const loadListeners = new Set<(state: LocaleLoadState) => void>();

const SESSION_PREFIX = 'himmih.i18n.dict.';

/**
 * Literal importers — Vite emits one chunk per entry. Do not replace with
 * `import(\`./locales/${lang}\`)`.
 */
const importers: Record<Language, () => Promise<{ default: LocaleDictionary }>> = {
  en: () => import('./locales/en'),
  pt: () => import('./locales/pt'),
  fr: () => import('./locales/fr'),
  es: () => import('./locales/es'),
  sw: () => import('./locales/sw'),
  ha: () => import('./locales/ha'),
  ibinda: () => import('./locales/ibinda'),
  ar: () => import('./locales/ar'),
  umb: () => import('./locales/umb'),
  kg: () => import('./locales/kg'),
  ln: () => import('./locales/ln'),
  fon: () => import('./locales/fon'),
  om: () => import('./locales/om'),
  wo: () => import('./locales/wo'),
  ff: () => import('./locales/ff'),
  am: () => import('./locales/am'),
  ti: () => import('./locales/ti'),
  so: () => import('./locales/so'),
  zu: () => import('./locales/zu'),
  zgh: () => import('./locales/zgh'),
};

const FALLBACK_LANGUAGE: Language = 'en';

function setLoadState(next: LocaleLoadState): void {
  loadState = next;
  loadListeners.forEach((listener) => listener(next));
}

export function getLocaleLoadState(): LocaleLoadState {
  return loadState;
}

export function subscribeLocaleLoadState(listener: (state: LocaleLoadState) => void): () => void {
  loadListeners.add(listener);
  return () => { loadListeners.delete(listener); };
}

export function getLoadedLocale(language: string): LocaleDictionary | null {
  const entry = loaded.get(language);
  if (!entry) return null;
  if (entry.version !== languageVersion(language)) {
    loaded.delete(language);
    return null;
  }
  return entry.dictionary;
}

export function resetLocaleCache(): void {
  loaded.clear();
  inFlight.clear();
  currentLanguage = null;
  previousLanguage = null;
  setLoadState({ status: 'idle' });
}

/** Keep only current + previous dictionaries in memory. */
function remember(language: string, dictionary: LocaleDictionary): void {
  const version = languageVersion(language);
  if (currentLanguage && currentLanguage !== language) {
    previousLanguage = currentLanguage;
  }
  currentLanguage = language;
  loaded.set(language, { dictionary, version });
  for (const key of [...loaded.keys()]) {
    if (key !== currentLanguage && key !== previousLanguage) loaded.delete(key);
  }
  try {
    sessionStorage.setItem(`${SESSION_PREFIX}${language}`, version);
  } catch {
    /* private mode */
  }
}

async function importOnce(language: string): Promise<LocaleDictionary> {
  if (language === PSEUDO_LANGUAGE) {
    if (!import.meta.env.DEV) {
      throw new Error('pseudo locale is development-only');
    }
    const mod = await import('./locales/pseudo');
    return mod.default;
  }
  const importer = importers[language as Language];
  if (!importer) throw new Error(`no dictionary importer for "${language}"`);
  return (await importer()).default;
}

/**
 * Resolves the dictionary for `language`, caching it in memory.
 *
 * Failure: retry once → fall back to English → `{}`. Never rejects to callers
 * that use the public API (errors surface via load state for UI retry).
 */
export async function loadLocale(language: string): Promise<LocaleDictionary> {
  if (
    language !== PSEUDO_LANGUAGE
    && !(SUPPORTED_LANGUAGES as string[]).includes(language)
  ) {
    setLoadState({ status: 'error', language, message: 'unsupported_language' });
    return loadLocale(FALLBACK_LANGUAGE);
  }

  const cached = getLoadedLocale(language);
  if (cached) {
    remember(language, cached);
    setLoadState({ status: 'ready', language });
    return cached;
  }

  const pending = inFlight.get(language);
  if (pending) return pending;

  setLoadState({ status: 'loading', language });

  const request = (async (): Promise<LocaleDictionary> => {
    try {
      return await importOnce(language);
    } catch {
      try {
        return await importOnce(language);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'load_failed';
        if (language !== FALLBACK_LANGUAGE) {
          console.warn(`[i18n] could not load "${language}", falling back to English`);
          setLoadState({ status: 'error', language, message });
          try {
            return await loadLocale(FALLBACK_LANGUAGE);
          } catch {
            /* empty below */
          }
        }
        console.error('[i18n] no dictionary could be loaded; UI will use inline fallbacks');
        setLoadState({ status: 'error', language, message });
        return {};
      }
    }
  })();

  inFlight.set(language, request);
  try {
    const dictionary = await request;
    remember(language, dictionary);
    if (Object.keys(dictionary).length > 0) {
      setLoadState({ status: 'ready', language });
    }
    return dictionary;
  } finally {
    inFlight.delete(language);
  }
}

export function coerceLanguage(value: unknown): Language | null {
  return typeof value === 'string' && (SUPPORTED_LANGUAGES as string[]).includes(value)
    ? (value as Language)
    : null;
}
