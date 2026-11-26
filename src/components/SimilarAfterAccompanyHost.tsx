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
    if (!seed?.id || !viewerId) return;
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

  const open = Boolean(seed) && (loading || people.length > 0);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    window.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  const dismiss = (id: string) => {
    setDismissingId(id);
    setPeople((prev) => {
      const next = prev.filter((person) => person.id !== id);
      if (!next.length) close();
      return next;
    });
    setDismissingId(undefined);
  };

  const name = (seed?.name || '').trim();
  const title = name
    ? (t('similarAfterAccompanyTitleNamed') || 'Semelhantes a {{name}}').replace(/\{\{\s*name\s*\}\}/g, name)
    : (t('similarAfterAccompanyTitle') || 'Pessoas semelhantes');
  const ignoreLabel = t('similarAfterAccompanyIgnore') || t('close') || 'Ignorar';

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          key={seed?.id || 'similar'}
          className="fixed inset-0 z-[120] flex items-end justify-center sm:items-center"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
        >
          <button
            type="button"
            aria-label={ignoreLabel}
            onClick={close}
            className="similar-after-glass absolute inset-0"
          />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            initial={{ y: 48, opacity: 0, scale: 0.98 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ y: 32, opacity: 0, scale: 0.98 }}
            transition={{ type: 'spring', damping: 28, stiffness: 340 }}
            className="relative z-[1] mx-auto w-full max-w-2xl px-3 pb-[max(1rem,env(safe-area-inset-bottom))] pt-2 sm:px-4 sm:pb-6"
          >
            <section className="similar-after-modal overflow-hidden rounded-2xl text-foreground">
              <div className="flex items-center justify-between gap-3 px-3 py-3 sm:px-4">
                <h2 id={titleId} className="min-w-0 truncate text-sm font-bold sm:text-base">{title}</h2>
                <button
                  type="button"
                  onClick={close}
                  aria-label={ignoreLabel}
                  title={ignoreLabel}
                  data-similar-ignore
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-foreground/10 text-foreground hover:bg-foreground/15"
                >
                  <X size={20} strokeWidth={2.5} />
                </button>
              </div>
              {loading && !people.length ? (
                <div className="flex h-44 items-center justify-center text-muted-foreground">
                  <Loader2 size={22} className="animate-spin" aria-hidden="true" />
                  <span className="sr-only">{t('loading') || 'A carregar'}</span>
                </div>
              ) : (
                <ul className="suggestion-rail flex snap-x snap-mandatory gap-3 overflow-x-auto overscroll-x-contain px-3 pb-4 sm:px-4">
                  {people.map((person) => (
                    <SuggestedPersonCard
                      key={person.id}
                      person={person}
                      surface={SURFACE}
                      borderless
                      onDismiss={dismiss}
                      dismissingId={dismissingId}
                    />
                  ))}
                </ul>
              )}
            </section>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

export default SimilarAfterAccompanyHost;
