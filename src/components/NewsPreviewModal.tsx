/**
 * News preview — opened from the Home sidebar's "Notícias de Última Hora" rail.
 *
 * The rail used to navigate straight to /blog?slug=…, which threw the reader out of the
 * feed to decide whether an item was worth reading. This shows the headline, image and
 * summary in place, and only leaves the page when they choose to.
 *
 * Deliberately a PREVIEW, not a reader: it never renders the article body. The full piece
 * lives on the blog route, which already owns its formatting, sharing and SEO — duplicating
 * that here would be a second article renderer to keep in sync.
 */

import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { X, ArrowRight, Clock, Rss } from 'lucide-react';
import { useLanguage } from '../lib/LanguageContext';
import { cn } from '../lib/utils';

export interface NewsPreviewItem {
  id: string;
  title: string;
  slug: string;
  category?: string | null;
  cover_image?: string | null;
  read_time?: number | null;
  /** Absent on entries cached before the sidebar payload carried them. */
  summary?: string | null;
  urgency?: string | null;
  author_name?: string | null;
  created_at?: string | null;
}

interface NewsPreviewModalProps {
  news: NewsPreviewItem | null;
  onClose: () => void;
  /** Navigates to the full article. Kept as a callback so routing stays with the caller. */
  onRead: (news: NewsPreviewItem) => void;
}

export function NewsPreviewModal({ news, onClose, onRead }: NewsPreviewModalProps) {
  const { t } = useLanguage();

  // Escape closes, and the page behind is locked so a scroll gesture over the sheet does
  // not run the feed underneath it.
  useEffect(() => {
    if (!news) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [news, onClose]);

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {news && (
        <div className="fixed inset-0 z-[100] flex flex-col justify-end sm:items-center sm:justify-center">
          {/*
            The backdrop is a SIBLING of the panel, not its parent: as a parent its exit
            fade multiplies into the panel, so the close reads as a flat fade instead of
            the panel moving. Same arrangement StoryLightbox uses.
          */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="absolute inset-0 bg-black/70"
            onClick={onClose}
          />

          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby="news-preview-title"
            // Bottom sheet on a phone, centred card from `sm` up — the platform's existing
            // modal shape, so this needs no new interaction vocabulary.
            initial={{ y: '100%', opacity: 1 }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', damping: 30, stiffness: 320 }}
            className="relative w-full sm:max-w-lg bg-surface border border-border rounded-t-sm sm:rounded-sm max-h-[85vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between gap-3 p-4 border-b border-border sticky top-0 bg-surface z-10">
              <span className="flex items-center gap-1.5 text-xs font-bold text-accent min-w-0">
                <Rss size={12} className="shrink-0" />
                <span className="truncate">{t('breakingNews') || 'Notícias de Última Hora'}</span>
              </span>
              <button
                type="button"
                onClick={onClose}
                aria-label={t('close') || 'Fechar'}
                className="w-8 h-8 shrink-0 flex items-center justify-center rounded-full text-muted-foreground hover:text-foreground hover:bg-foreground/5 transition-colors"
              >
                <X size={18} />
              </button>
            </div>

            {news.cover_image && (
              <div className="w-full aspect-video bg-surface-2 overflow-hidden border-b border-border">
                <img
                  src={news.cover_image}
                  alt=""
                  className="w-full h-full object-cover"
                  referrerPolicy="no-referrer"
                  loading="lazy"
                  decoding="async"
                />
              </div>
            )}

            <div className="p-5">
              <div className="flex flex-wrap items-center gap-2 mb-3">
                <span
                  className={cn(
                    'text-xs font-bold px-2 py-1 rounded-sm border',
                    news.urgency === 'alta'
                      ? 'bg-accent/10 text-accent border-accent/20'
                      : 'bg-surface-2 text-muted-foreground border-border'
                  )}
                >
                  {news.urgency === 'alta' ? t('urgent') || 'Urgente' : t('newsBadge') || 'Notícia'}
                </span>
                {news.category && (
                  <span className="text-xs font-bold text-muted-foreground">{news.category}</span>
                )}
                {typeof news.read_time === 'number' && news.read_time > 0 && (
                  <span className="flex items-center gap-1 text-xs font-bold text-muted-foreground">
                    <Clock size={11} /> {news.read_time} min
                  </span>
                )}
              </div>

              <h2
                id="news-preview-title"
                className="text-base font-semibold text-foreground leading-snug mb-2"
              >
                {news.title}
              </h2>

              {/* Absent for entries cached before the payload carried a summary, and for
                  news published without one. Nothing is invented to fill the gap. */}
              {news.summary && (
                <p className="text-sm font-semibold text-muted-foreground leading-relaxed">
                  {news.summary}
                </p>
              )}

              {news.author_name && (
                <p className="text-xs font-bold text-muted-foreground mt-4">{news.author_name}</p>
              )}

              <button
                type="button"
                onClick={() => onRead(news)}
                className="mt-5 w-full flex items-center justify-center gap-2 px-4 py-3 bg-accent text-accent-foreground border border-accent font-semibold text-xs rounded-sm transition-all active:scale-95 hover:opacity-90"
              >
                {t('readNews') || 'Ler notícia'}
                <ArrowRight size={14} />
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body
  );
}
