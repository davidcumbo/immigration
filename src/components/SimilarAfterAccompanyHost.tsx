/**
 * After Acompanhar succeeds anywhere, a horizontal carousel of similar profiles.
 * Falls back to general people suggestions when similar-to is empty; still soft-empty
 * if both answers are empty.
 */

import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import { Loader2, X } from 'lucide-react';
import { useAuth } from '../lib/AuthContext';
import { useLanguage } from '../lib/LanguageContext';
import {
  clearSimilarAfterAccompany,
  fetchSimilarToSeed,
  subscribeSimilarAfterAccompany,
  type SimilarAfterSeed,
} from '../lib/similarAfterAccompany';
import type { SuggestedPerson } from '../lib/peopleSuggestions';
import { SuggestedPersonCard } from './PeopleSuggestions';

const SURFACE = 'similar_after_accompany';

export function SimilarAfterAccompanyHost() {
  const { session } = useAuth();
  const { t } = useLanguage();
  const { pathname } = useLocation();
  const titleId = useId();
  const viewerId = session?.user?.id;
  const accessToken = session?.access_token;

  const [seed, setSeed] = useState<SimilarAfterSeed | null>(null);
  const [people, setPeople] = useState<SuggestedPerson[]>([]);
  const [loading, setLoading] = useState(false);
  const [dismissingId, setDismissingId] = useState<string | undefined>();
  const seqRef = useRef(0);
  const prevPathname = useRef(pathname);

  useEffect(() => {
    if (!viewerId) return;
    return subscribeSimilarAfterAccompany((next) => {
      setSeed(next);
      setPeople([]);
      setDismissingId(undefined);
    });
  }, [viewerId]);

  // Clear only on a real navigation. Skipping the first mount keeps a buffered seed that
  // subscribe delivered before this host finished loading (lazy App mount).
  useEffect(() => {
    if (prevPathname.current === pathname) return;
    prevPathname.current = pathname;
    seqRef.current += 1;
    setSeed(null);
    setPeople([]);
    setLoading(false);
    clearSimilarAfterAccompany();
  }, [pathname]);

  useEffect(() => {
    if (!seed?.id || !viewerId || !accessToken) return;
    const seq = ++seqRef.current;
    let cancelled = false;
    setLoading(true);
    void fetchSimilarToSeed(seed.id, accessToken, viewerId).then((items) => {
      if (cancelled || seq !== seqRef.current) return;
      setPeople(items);
      setLoading(false);
      if (!items.length) {
        setSeed(null);
        clearSimilarAfterAccompany();
      }
    });
    return () => { cancelled = true; };
  }, [seed?.id, viewerId, accessToken]);

  const close = () => {
    seqRef.current += 1;
    setSeed(null);
    setPeople([]);
    setLoading(false);
    clearSimilarAfterAccompany();
  };

  const dismiss = (id: string) => {
    setDismissingId(id);
    setPeople((prev) => {
      const next = prev.filter((person) => person.id !== id);
      if (!next.length) close();
      return next;
    });
    setDismissingId(undefined);
  };

  const open = Boolean(seed) && (loading || people.length > 0);
  const name = (seed?.name || '').trim();
  const title = name
    ? (t('similarAfterAccompanyTitleNamed') || 'Semelhantes a {{name}}').replace(/\{\{\s*name\s*\}\}/g, name)
    : (t('similarAfterAccompanyTitle') || 'Pessoas semelhantes');

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          key={seed?.id || 'similar'}
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          initial={{ y: 120, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: 160, opacity: 0 }}
          transition={{ type: 'spring', damping: 28, stiffness: 340 }}
          className="fixed inset-x-0 bottom-0 z-[120] mx-auto w-full max-w-2xl px-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-4"
        >
          <section className="overflow-hidden rounded-2xl border border-border bg-surface text-foreground shadow-[0_-8px_40px_rgba(0,0,0,0.55)]">
            <div className="flex items-center justify-between gap-3 border-b border-border px-3 py-2.5 sm:px-4">
              <h2 id={titleId} className="min-w-0 truncate text-sm font-bold sm:text-base">{title}</h2>
              <button
                type="button"
                onClick={close}
                aria-label={t('close') || 'Fechar'}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-foreground/10 hover:text-foreground"
              >
                <X size={18} />
              </button>
            </div>
            {loading && !people.length ? (
              <div className="flex h-40 items-center justify-center text-muted-foreground">
                <Loader2 size={22} className="animate-spin" aria-hidden="true" />
                <span className="sr-only">{t('loading') || 'A carregar'}</span>
              </div>
            ) : (
              <ul className="suggestion-rail flex snap-x snap-mandatory gap-3 overflow-x-auto overscroll-x-contain px-3 py-3 sm:px-4">
                {people.map((person) => (
                  <SuggestedPersonCard
                    key={person.id}
                    person={person}
                    surface={SURFACE}
                    onDismiss={dismiss}
                    dismissingId={dismissingId}
                  />
                ))}
              </ul>
            )}
          </section>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

export default SimilarAfterAccompanyHost;
