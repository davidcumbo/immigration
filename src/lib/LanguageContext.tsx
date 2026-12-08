import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from 'react';
import {
  SUPPORTED_LANGUAGES,
  applyDocumentLanguage,
  detectBrowserLanguage,
  resolveInitialLanguage,
  type Language,
} from './i18n/language';
import {
  getLoadedLocale,
  getLocaleLoadState,
  loadLocale,
  subscribeLocaleLoadState,
  type LocaleDictionary,
  type LocaleLoadState,
} from './i18n/loadLocale';
import { saveOwnPreferences } from './ownPreferences';

/**
 * Dictionaries live in src/lib/i18n/locales/<lang>.ts, one chunk each (loadLocale).
 * socialMain awaits the active language before the first render.
 */

export { SUPPORTED_LANGUAGES, detectBrowserLanguage, type Language };

interface LanguageContextType {
  t: (key: string) => string;
  translateValue: (value: any) => string;
  language: Language;
  /** True while a newly selected dictionary is downloading. */
  languageLoading: boolean;
  /** Last load failure for the attempted language, if any. */
  languageLoadError: string | null;
  /** Retry the last failed language load. */
  retryLanguageLoad: () => void;
  /** The user's own choice: applies it here AND saves it to the account. */
  setLanguage: (lang: Language) => void;
  /** Applies a language that came FROM the account. Never writes back. */
  adoptLanguage: (lang: Language) => void;
}

const LanguageContext = createContext<LanguageContextType | null>(null);

function useLocaleLoadState(): LocaleLoadState {
  return useSyncExternalStore(subscribeLocaleLoadState, getLocaleLoadState, getLocaleLoadState);
}

export const LanguageProvider = ({ children }: { children: React.ReactNode }) => {
  const [language, setLanguage] = useState<Language>(() => resolveInitialLanguage());
  const [dictionary, setDictionary] = useState<LocaleDictionary>(
    () => getLoadedLocale(resolveInitialLanguage()) ?? {},
  );
  const [pendingLanguage, setPendingLanguage] = useState<Language | null>(null);
  const loadState = useLocaleLoadState();

  useEffect(() => {
    try {
      localStorage.setItem('language', language);
    } catch {
      /* private mode */
    }
    applyDocumentLanguage(language);
  }, [language]);

  useEffect(() => {
    const preloaded = getLoadedLocale(language);
    if (preloaded) {
      setDictionary(preloaded);
      setPendingLanguage(null);
      return;
    }

    let active = true;
    setPendingLanguage(language);
    loadLocale(language).then((next) => {
      if (!active) return;
      setDictionary(next);
      setPendingLanguage(null);
    });
    return () => { active = false; };
  }, [language]);

  const adoptLanguage = useCallback(async (lang: Language) => {
    await loadLocale(lang).catch(() => { /* loadLocale degrades safely */ });
    setLanguage(lang);
  }, []);

  const setLanguageWithSync = useCallback(async (lang: Language) => {
    const previous = language;
    try {
      await adoptLanguage(lang);
    } catch {
      setLanguage(previous);
      return;
    }

    // One write path for preferred_language (ownPreferences). Do not also write
    // profiles.language — that column is unrelated legacy noise in Settings.
    void saveOwnPreferences({ preferred_language: lang });
  }, [adoptLanguage, language]);

  const retryLanguageLoad = useCallback(() => {
    const target = pendingLanguage ?? language;
    void loadLocale(target).then((next) => {
      setDictionary(next);
      setPendingLanguage(null);
      setLanguage(target);
    });
  }, [language, pendingLanguage]);

  const t = useCallback((key: string) => dictionary[key] || '', [dictionary]);

  const translateValue = useCallback((value: any) => {
    if (!value) return '';
    if (typeof value === 'string') return value;
    return value[language] || value.en || (typeof value === 'object' ? Object.values(value)[0] : String(value));
  }, [language]);

  const languageLoading = loadState.status === 'loading'
    || (pendingLanguage !== null && !getLoadedLocale(language));
  const languageLoadError = loadState.status === 'error' ? loadState.message : null;

  const contextValue = useMemo(
    () => ({
      t,
      translateValue,
      language,
      languageLoading,
      languageLoadError,
      retryLanguageLoad,
      setLanguage: setLanguageWithSync,
      adoptLanguage,
    }),
    [
      t,
      translateValue,
      language,
      languageLoading,
      languageLoadError,
      retryLanguageLoad,
      setLanguageWithSync,
      adoptLanguage,
    ],
  );

  return (
    <LanguageContext.Provider value={contextValue}>
      {children}
    </LanguageContext.Provider>
  );
};

export const useLanguage = () => {
  const context = useContext(LanguageContext);
  if (!context) {
    throw new Error('useLanguage must be used within a LanguageProvider');
  }
  return context;
};
