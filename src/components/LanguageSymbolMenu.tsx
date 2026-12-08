import { useEffect, useRef, useState } from 'react';
import { Check, Languages } from 'lucide-react';
import { motion, AnimatePresence, useReducedMotion } from 'motion/react';
import { useLanguage, Language } from '../lib/LanguageContext';
import { LANGUAGE_REGISTRY } from '../lib/i18n/languageRegistry';
import './languageSymbolMenu.css';

const LANGUAGES: { code: Language; label: string }[] = LANGUAGE_REGISTRY
  .filter((entry) => entry.availability === 'available')
  .map((entry) => ({ code: entry.id as Language, label: entry.nativeName }));

/**
 * The language picker of the signed-out screens (/auth and the landing at /): only the languages
 * symbol, opening a small menu in the platform's liquid glass (`ui-liquid-dialog`, the measured
 * iOS 26 material — never a hand-made glass). Closes on a click elsewhere and on Escape.
 *
 * Only `available` registry locales are listed — each must ship a complete dictionary.
 */
export function LanguageSymbolMenu() {
  const { language, setLanguage, t, languageLoading } = useLanguage();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const reduceMotion = useReducedMotion();
  const current = LANGUAGES.find((l) => l.code === language)?.label ?? '';

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <div className="lang-symbol" ref={rootRef}>
      <button
        type="button"
        className="lang-symbol-btn"
        onClick={() => setOpen(!open)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`${t('authLanguageLabel')}: ${current}`}
        title={t('authLanguageLabel')}
        aria-busy={languageLoading || undefined}
      >
        <Languages size={19} />
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            role="menu"
            aria-label={t('authLanguageLabel')}
            className="lang-symbol-menu ui-liquid-dialog"
            initial={{ opacity: 0, y: -6, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.96 }}
            transition={{ duration: reduceMotion ? 0 : 0.18, ease: [0.22, 1, 0.36, 1] }}
          >
            {LANGUAGES.map((lang) => (
              <button
                key={lang.code}
                type="button"
                role="menuitemradio"
                aria-checked={language === lang.code}
                className="lang-symbol-item"
                onClick={() => {
                  setLanguage(lang.code);
                  setOpen(false);
                }}
              >
                <span>{lang.label}</span>
                {language === lang.code && <Check size={16} />}
              </button>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
