import { useEffect, useRef, useState } from 'react';
import { Check, Languages } from 'lucide-react';
import { motion, AnimatePresence, useReducedMotion } from 'motion/react';
import { useLanguage, Language } from '../lib/LanguageContext';
import { LANGUAGE_REGISTRY } from '../lib/i18n/languageRegistry';
import './languageSymbolMenu.css';

/**
 * The language picker of the signed-out screens (/auth and the landing at /): only the languages
 * symbol, opening a small menu in the platform's liquid glass (`ui-liquid-dialog`, the measured
 * iOS 26 material — never a hand-made glass). Closes on a click elsewhere and on Escape.
 *
 * Planned registry locales are listed as disabled (“Em breve”) so the full catalogue is visible
 * without selecting a language that has no human dictionary yet.
 */
export function LanguageSymbolMenu() {
  const { language, setLanguage, t, languageLoading } = useLanguage();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const reduceMotion = useReducedMotion();
  const current = LANGUAGE_REGISTRY.find((entry) => entry.id === language)?.nativeName ?? '';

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
            {LANGUAGE_REGISTRY.map((entry) => {
              const selectable = entry.availability === 'available';
              const selected = language === entry.id;
              return (
                <button
                  key={entry.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={selectable ? selected : undefined}
                  aria-disabled={!selectable || undefined}
                  disabled={!selectable}
                  className="lang-symbol-item"
                  onClick={() => {
                    if (!selectable) return;
                    setLanguage(entry.id as Language);
                    setOpen(false);
                  }}
                >
                  <span>
                    {entry.nativeName}
                    {!selectable ? ` · ${t('languageComingSoon') || 'Em breve'}` : ''}
                  </span>
                  {selected && selectable && <Check size={16} />}
                </button>
              );
            })}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
