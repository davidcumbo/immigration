import { createContext, Fragment, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  applyDocumentLanguage, forgetCarriedLanguage, resolveInitialBusinessLanguage, storeAccountLanguage, storeExplicitLanguage, type BusinessLanguage,
} from './language';
import { loadBusinessDictionary } from './load';
import { activeBusinessLanguage, activeBusinessLocale, setActiveBusinessLanguage, t, tn } from './runtime';

export { BUSINESS_LANGUAGES, BUSINESS_LANGUAGE_NAMES, type BusinessLanguage } from './language';
export { t, tn } from './runtime';

interface BusinessLanguageValue {
  language: BusinessLanguage;
  /** BCP-47 locale for Intl — see runtime.ts `intlLocaleFor`. */
  locale: string;
  setLanguage(language: BusinessLanguage): void;
  /** The HIMMIH account's language, applied when Business loads (not saved back, not a pick). */
  adoptLanguage(language: BusinessLanguage): void;
  t: typeof t;
  tn: typeof tn;
}

const BusinessLanguageContext = createContext<BusinessLanguageValue | null>(null);

/**
 * Resolves and loads the starting language BEFORE the first render, so a Portuguese reader never
 * sees the page flash in English first. The boot splash already covers this wait. Never rejects —
 * `loadBusinessDictionary` falls back to English and then to an empty dictionary on its own.
 */
export async function bootBusinessLanguage(): Promise<BusinessLanguage> {
  const language = resolveInitialBusinessLanguage();
  forgetCarriedLanguage();
  setActiveBusinessLanguage(language, await loadBusinessDictionary(language));
  applyDocumentLanguage(language);
  return language;
}

/** Fired when the READER picks a language in Business (BusinessContext saves it to the account). */
export const LANGUAGE_PICKED_EVENT = 'himmih-business-language-picked';

export function BusinessLanguageProvider({ initialLanguage, children }: { initialLanguage: BusinessLanguage; children: ReactNode }) {
  const [language, setLanguageState] = useState(initialLanguage);
  // Two quick picks (pt, then fr) start two loads; whichever the reader chose LAST must win,
  // even if the earlier dictionary happens to arrive second.
  const latest = useRef(0);

  const switchTo = useCallback((next: BusinessLanguage) => {
    const request = ++latest.current;
    void loadBusinessDictionary(next).then((dictionary) => {
      if (request !== latest.current) return;
      setActiveBusinessLanguage(next, dictionary);
      applyDocumentLanguage(next);
      setLanguageState(next);
    });
  }, []);
  const setLanguage = useCallback((next: BusinessLanguage) => {
    storeExplicitLanguage(next);
    switchTo(next);
    window.dispatchEvent(new CustomEvent<BusinessLanguage>(LANGUAGE_PICKED_EVENT, { detail: next }));
  }, [switchTo]);
  const adoptLanguage = useCallback((next: BusinessLanguage) => {
    storeAccountLanguage(next);
    switchTo(next);
  }, [switchTo]);

  const value = useMemo<BusinessLanguageValue>(
    () => ({ language, locale: activeBusinessLocale(), setLanguage, adoptLanguage, t, tn }),
    [language, setLanguage, adoptLanguage],
  );
  return <BusinessLanguageContext.Provider value={value}>{children}</BusinessLanguageContext.Provider>;
}

/**
 * A translated sentence with React nodes in it — a bold amount, a link — where word order differs
 * by language ("short by **€12**" / "il manque **12 €**"). Pass the template from `t(key)` with
 * no variables, so its `{placeholders}` are still in it; each is replaced by `values[name]`.
 * Text stays text: nothing here is parsed as HTML.
 */
export function Interpolate({ template, values }: { template: string; values: Readonly<Record<string, ReactNode>> }) {
  // split() with a capture group puts the placeholder names at the odd indices.
  const parts = template.split(/\{(\w+)\}/g);
  return <>{parts.map((part, i) => (i % 2 === 1 ? <Fragment key={i}>{part in values ? values[part] : `{${part}}`}</Fragment> : part))}</>;
}

/**
 * Subscribes a component to language changes and hands it `t`. Every component that renders
 * translated text should get `t` from here rather than importing it, or it will not re-render when
 * the reader switches language.
 *
 * Outside the provider (a component rendered on its own in a test) it still works against the
 * booted module state instead of throwing — in the app the provider is always the root.
 */
export function useBusinessT(): BusinessLanguageValue {
  const value = useContext(BusinessLanguageContext);
  if (value) return value;
  return { language: activeBusinessLanguage(), locale: activeBusinessLocale(), setLanguage: storeExplicitLanguage, adoptLanguage: storeAccountLanguage, t, tn };
}
