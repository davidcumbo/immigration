import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { supabase } from './supabase';
import {
  SUPPORTED_LANGUAGES,
  detectBrowserLanguage,
  resolveInitialLanguage,
  type Language,
} from './i18n/language';
import { getLoadedLocale, loadLocale, type LocaleDictionary } from './i18n/loadLocale';

/**
 * The ~3,197-key translation dictionary used to be a literal in this file, with
 * all four languages side by side per key. That put 647 KB raw / 199 KB gzip on
 * the critical path of every visit — 45% of the first-paint JS — so each
 * visitor downloaded four languages in order to read one.
 *
 * The dictionaries now live in src/lib/i18n/locales/<lang>.ts, one chunk each,
 * fetched on demand (see loadLocale.ts). main.tsx awaits the active language
 * before the first render, so nothing here ever paints untranslated keys.
 */

// Re-exported so the handful of modules that imported these from here
// (main.tsx, Navigation, AuthPage, ResetPassword, aiClient) keep working
// unchanged; src/lib/i18n/language.ts is the definition.
export { SUPPORTED_LANGUAGES, detectBrowserLanguage, type Language };

interface LanguageContextType {
  t: (key: string) => string;
  translateValue: (value: any) => string;
  language: Language;
  setLanguage: (lang: Language) => void;
}

const LanguageContext = createContext<LanguageContextType | null>(null);

export const LanguageProvider = ({ children }: { children: React.ReactNode }) => {
  // Same resolution main.tsx used to pick which dictionary to preload, so the
  // getLoadedLocale() call below is a synchronous hit on the normal path.
  const [language, setLanguage] = useState<Language>(() => resolveInitialLanguage());

  /**
   * The dictionary currently being rendered. It deliberately lags `language`
   * during a switch: swapping `language` immediately while the new dictionary
   * is still in flight would blank every string on screen for the duration of
   * the fetch. Holding the previous dictionary until the new one resolves means
   * a language switch repaints once, from one complete language to another.
   */
  const [dictionary, setDictionary] = useState<LocaleDictionary>(
    () => getLoadedLocale(resolveInitialLanguage()) ?? {}
  );

  useEffect(() => {
    localStorage.setItem('language', language);
    document.documentElement.lang = language;
  }, [language]);

  useEffect(() => {
    const preloaded = getLoadedLocale(language);
    if (preloaded) {
      setDictionary(preloaded);
      return;
    }

    let active = true;
    loadLocale(language).then((next) => {
      // Guard against an out-of-order resolve: switching en -> pt -> fr quickly
      // must end on fr, even if pt's chunk lands last.
      if (active) setDictionary(next);
    });
    return () => { active = false; };
  }, [language]);

  // Load language preference from database when user logs in
  useEffect(() => {
    const loadUserLanguagePreference = async () => {
      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) return;

        const { data: profile } = await supabase
          .from('profiles')
          .select('preferred_language')
          .eq('id', user.id)
          .single();

        const prefLang = profile?.preferred_language;
        if (prefLang && SUPPORTED_LANGUAGES.includes(prefLang as Language)) {
          // Explicit preference on the account (set previously via setLanguage) wins.
          setLanguage(prefLang as Language);
        } else {
          // No explicit preference yet — e.g. right after signup. Keep the
          // browser-detected language already applied for this visitor and save
          // it to the profile so it carries over to logins from other devices.
          const detected = (localStorage.getItem('language') as Language | null) || 'en';
          await supabase.from('profiles').update({ preferred_language: detected }).eq('id', user.id);
        }
      } catch (err) {
        console.debug('Could not load user language preference');
      }
    };

    loadUserLanguagePreference();
  }, []);

  // Save language preference to database when changed
  const setLanguageWithSync = useCallback(async (lang: Language) => {
    // Warm the dictionary before flipping `language`, so the effect above finds
    // it already loaded and the swap is a single synchronous repaint.
    await loadLocale(lang).catch(() => { /* loadLocale already degrades safely */ });
    setLanguage(lang);

    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (user) {
        await supabase
          .from('profiles')
          .update({ preferred_language: lang })
          .eq('id', user.id);
      }
    } catch (err) {
      console.debug('Could not save language preference to database');
    }
  }, []);

  // Translation function: returns '' for a missing key — NOT the raw key.
  // Callers across the codebase rely on `t('x') || 'fallback'` to show a
  // hardcoded string for keys not yet added here; returning the key itself
  // defeated that (a truthy string always short-circuits `||`) and surfaced
  // literal keys like "finTab" in the financial dashboard.
  //
  // The old implementation also fell back per key to English. That fallback is
  // now resolved when the locale files are generated, so each dictionary is
  // already complete and no second language has to be fetched to answer a key.
  const t = useCallback((key: string) => dictionary[key] || '', [dictionary]);

  const translateValue = useCallback((value: any) => {
    if (!value) return '';
    if (typeof value === 'string') return value;
    return value[language] || value['en'] || (typeof value === 'object' ? Object.values(value)[0] : String(value));
  }, [language]);

  // Memoised so consumers re-render when the dictionary or language actually
  // changes, rather than on every render of this provider.
  const contextValue = useMemo(
    () => ({ t, translateValue, language, setLanguage: setLanguageWithSync }),
    [t, translateValue, language, setLanguageWithSync]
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
