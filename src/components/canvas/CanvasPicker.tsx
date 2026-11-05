import React, { useEffect, useState } from 'react';
import { Check, X } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { cn } from '../../lib/utils';
import { useLanguage } from '../../lib/LanguageContext';
import { useCanvasCategory, useCanvasManifest } from '../../hooks/useCanvasCatalog';
import { canvasCategoryLabel } from '../../lib/canvas/categoryLabels';
import { resolveVariantUrls } from '../../lib/canvas/catalog';
import type { CanvasBackground, CanvasPopularEntry } from '../../lib/canvas/types';
import { mediaSrc } from '../../lib/platform';

interface CanvasPickerProps {
  open: boolean;
  /** Selected background id, or null for "Clean" (no photo). */
  value: string | null;
  /**
   * `entry` is the tile that was tapped (null for "Clean"). Its thumbnail is already in the
   * browser's cache, so a caller can paint it the same instant — the story composer does,
   * while the full-size photo resolves behind it. Callers that only need the id ignore it.
   */
  onSelect: (id: string | null, entry: CanvasBackground | CanvasPopularEntry | null) => void;
  onClose: () => void;
  /** Drives aspect ratio only — both frames read the same static catalog. */
  frame: 'post' | 'story';
}

const SKELETON_COUNT = 8;

/**
 * The one Canvas background picker, used by both the feed-post composer (frame="post")
 * and the Turismo story composer (frame="story"). Opening it costs exactly one fetch
 * (manifest.json, cached — see useCanvasManifest); switching category costs exactly one
 * more (that category's shard, cached per category). Never a database query, never a
 * full-resolution image — thumbnails only, via <picture> so each browser downloads
 * whichever single format (AVIF or WebP) it actually needs.
 */
export const CanvasPicker: React.FC<CanvasPickerProps> = ({ open, value, onSelect, onClose, frame }) => {
  const { t } = useLanguage();
  const { data: manifest, isError: manifestError } = useCanvasManifest();
  // null selects the curated "Popular" tab (manifest.popular) rather than any real category.
  const [category, setCategory] = useState<string | null>(null);
  const { data: categoryEntries, isLoading: categoryLoading } = useCanvasCategory(category);

  // Reopening the picker always starts back at Popular, never wherever it was left.
  useEffect(() => {
    if (open) setCategory(null);
  }, [open]);

  const tiles: Array<CanvasBackground | CanvasPopularEntry> =
    category === null ? manifest?.popular ?? [] : categoryEntries ?? [];
  const showSkeletons = category !== null && categoryLoading && tiles.length === 0;
  const aspectClass = frame === 'story' ? 'aspect-[9/16]' : 'aspect-[4/5]';

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[10000] flex items-center justify-center p-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="absolute inset-0 bg-black/80 backdrop-blur-sm"
          />
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 20 }}
            role="dialog"
            aria-modal="true"
            aria-label={t('canvasPickerTitle') || 'Fundos'}
            className="ui-card ui-card--flush ui-liquid-dialog relative w-full max-w-3xl max-h-[85vh] flex flex-col"
          >
            <div className="p-4 border-b border-border flex items-start justify-between gap-4 shrink-0">
              <div className="min-w-0">
                <h3 className="ui-section-label">{t('canvasPickerTitle') || 'Fundos'}</h3>
                <p className="text-sm font-semibold text-muted-foreground mt-0.5 leading-relaxed">
                  {t('canvasPickerHint') || 'Escolha uma fotografia para o fundo.'}
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label={t('close')}
                className="p-2 text-muted-foreground hover:text-foreground hover:bg-surface-2 rounded-sm transition-colors shrink-0"
              >
                <X size={18} />
              </button>
            </div>

            <div className="px-5 pt-4 shrink-0">
              <div className="flex items-center gap-2 overflow-x-auto scrollbar-hide pb-1">
                <CategoryTab
                  active={category === null}
                  label={t('canvasPopular') || 'Popular'}
                  onClick={() => setCategory(null)}
                />
                {(manifest?.categories ?? []).map((c) => (
                  <CategoryTab
                    key={c.id}
                    active={category === c.id}
                    label={canvasCategoryLabel(c.id)}
                    onClick={() => setCategory(c.id)}
                  />
                ))}
              </div>
            </div>

            <div className="p-5 overflow-y-auto scrollbar-hide flex-1 min-h-0">
              <div className="grid grid-cols-3 sm:grid-cols-4 gap-3">
                <button
                  type="button"
                  onClick={() => { onSelect(null, null); onClose(); }}
                  aria-pressed={value === null}
                  aria-label={t('canvasClean') || 'Limpo (sem fundo)'}
                  className={cn(
                    aspectClass,
                    'relative rounded-sm overflow-hidden border flex items-center justify-center bg-surface-2 transition-all',
                    value === null ? 'border-accent ring-1 ring-accent' : 'border-border hover:border-accent/40'
                  )}
                >
                  <span className="text-xs font-bold text-muted-foreground px-2 text-center">
                    {t('canvasClean') || 'Aa Limpo'}
                  </span>
                  {value === null && <SelectedMark />}
                </button>

                {showSkeletons &&
                  Array.from({ length: SKELETON_COUNT }).map((_, i) => (
                    <div key={i} className={cn(aspectClass, 'rounded-sm bg-surface-2 border border-border')} />
                  ))}

                {tiles.map((entry) => {
                  const urls = resolveVariantUrls(entry.thumb);
                  const selected = value === entry.id;
                  return (
                    <button
                      key={entry.id}
                      type="button"
                      onClick={() => { onSelect(entry.id, entry); onClose(); }}
                      aria-pressed={selected}
                      className={cn(
                        aspectClass,
                        'relative rounded-sm overflow-hidden border transition-all group',
                        selected ? 'border-accent ring-1 ring-accent' : 'border-border hover:border-accent/40'
                      )}
                    >
                      <picture>
                        <source srcSet={urls.avif} type="image/avif" />
                        <img
                          src={mediaSrc(urls.webp)}
                          alt=""
                          loading="lazy"
                          decoding="async"
                          width={entry.width}
                          height={entry.height}
                          className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                        />
                      </picture>
                      {selected && <SelectedMark />}
                    </button>
                  );
                })}
              </div>

              {manifestError && (
                <p className="mt-4 text-xs font-semibold text-danger text-center">
                  {t('canvasLoadFailed') || 'Não foi possível carregar os fundos. Tente novamente.'}
                </p>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};

function CategoryTab({ active, label, onClick }: { active: boolean; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        'px-3 py-1.5 rounded-sm border text-xs font-semibold whitespace-nowrap transition-all shrink-0',
        active
          ? 'bg-cta text-cta-foreground border-cta'
          : 'bg-surface-2 text-muted-foreground border-border hover:text-foreground hover:border-accent/30'
      )}
    >
      {label}
    </button>
  );
}

function SelectedMark() {
  return (
    <div className="absolute inset-0 bg-accent/20 flex items-center justify-center">
      <div className="w-8 h-8 rounded-sm bg-accent text-accent-foreground flex items-center justify-center">
        <Check size={18} />
      </div>
    </div>
  );
}
