import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import { Bookmark } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { dismissSavePrompt, useSavePrompt } from '../../lib/savePrompt';
import type { SavedItemRef } from '../../lib/savedItems';
import { usePrefetchSavedCollections } from '../../hooks/useSavedCollections';
import { SaveToCollectionSheet } from './SaveToCollectionSheet';
import { cn } from '../../lib/utils';
import './saved.css';

const SNACKBAR_MS = 5000;

/**
 * Mounted once (App.tsx, signed-in only). After any save it shows Instagram's prompt —
 * "Guardado · Guardar na coleção" — for five seconds; its action opens the "Guardar em" sheet.
 * Save buttons raise it through `promptSaveToCollection` (lib/savePrompt.ts).
 *
 * The snackbar is liquid glass and only ever animates `transform`: a liquid surface whose own
 * opacity is below 1 loses the page behind its glass (see project_liquid_glass).
 */
export function SaveToCollectionHost() {
  const { t } = useLanguage();
  const prompt = useSavePrompt();
  const [sheetItem, setSheetItem] = useState<SavedItemRef | null>(null);

  // This host lives above the routes, so a sheet opened over a page used to survive the
  // system Back button and float over the next page. A dialog never outlives the page it
  // was opened on: every navigation closes it.
  const { pathname } = useLocation();
  useEffect(() => {
    setSheetItem(null);
  }, [pathname]);

  useEffect(() => {
    if (!prompt) return;
    if (prompt.mode === 'sheet') {
      setSheetItem(prompt.ref);
      dismissSavePrompt();
      return;
    }
    const timer = window.setTimeout(() => dismissSavePrompt(prompt.ref), SNACKBAR_MS);
    return () => window.clearTimeout(timer);
  }, [prompt]);

  const snackbar = prompt?.mode === 'snackbar' ? prompt : null;
  const prefetchCollections = usePrefetchSavedCollections();

  return (
    <>
      {createPortal(
        <AnimatePresence>
          {snackbar && (
            <motion.div
              key={snackbar.seq}
              role="status"
              initial={{ y: 96 }}
              animate={{ y: 0 }}
              exit={{ y: 120 }}
              transition={{ type: 'spring', damping: 30, stiffness: 360 }}
              // On the Shorts canvas the action rail runs down the right edge, where the
              // centred snackbar sat: for five seconds after every save it took the taps
              // meant for "Mais opções" and the Path compass. There it keeps left of the rail.
              className={cn('saved-snackbar ui-liquid', pathname.startsWith('/shorts') && 'saved-snackbar--beside-rail')}
            >
              <Bookmark size={18} className="shrink-0 fill-accent text-accent" aria-hidden="true" />
              <span className="saved-snackbar-label">{t('savedToast')}</span>
              <button
                type="button"
                className="saved-snackbar-action"
                onPointerDown={prefetchCollections}
                onClick={() => {
                  setSheetItem(snackbar.ref);
                  dismissSavePrompt();
                }}
              >
                {t('savedSaveToCollection')}
              </button>
            </motion.div>
          )}
        </AnimatePresence>,
        document.body,
      )}
      <SaveToCollectionSheet open={!!sheetItem} item={sheetItem} onClose={() => setSheetItem(null)} />
    </>
  );
}

export default SaveToCollectionHost;
