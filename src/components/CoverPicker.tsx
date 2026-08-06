import React, { useState } from 'react';
import { Check, X } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { cn } from '../lib/utils';
import { useLanguage } from '../lib/LanguageContext';
import { COVER_CATEGORIES, CoverCategory, coverUrl, coversByCategory } from '../lib/postCovers';

interface CoverPickerProps {
  open: boolean;
  value: string | null;
  onSelect: (url: string | null) => void;
  onClose: () => void;
}

export const CoverPicker: React.FC<CoverPickerProps> = ({ open, value, onSelect, onClose }) => {
  const { t } = useLanguage();
  const [category, setCategory] = useState<CoverCategory>('places');
  const covers = coversByCategory(category);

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
            className="relative w-full max-w-3xl bg-surface border border-border rounded-sm overflow-hidden max-h-[85vh] flex flex-col"
          >
            <div className="p-5 border-b border-border flex items-start justify-between gap-4 shrink-0">
              <div className="min-w-0">
                <h3 className="text-base font-semibold text-foreground">{t('coverTemplates')}</h3>
                <p className="text-sm font-semibold text-muted-foreground mt-0.5 leading-relaxed">
                  {t('coverTemplatesHint')}
                </p>
              </div>
              <button
                onClick={onClose}
                className="p-2 text-muted-foreground hover:text-foreground hover:bg-surface-2 rounded-sm transition-colors shrink-0"
              >
                <X size={18} />
              </button>
            </div>

            <div className="px-5 pt-4 shrink-0">
              <div className="flex items-center gap-2 overflow-x-auto scrollbar-hide pb-1">
                {COVER_CATEGORIES.map((c) => (
                  <button
                    key={c.id}
                    onClick={() => setCategory(c.id)}
                    className={cn(
                      "px-3 py-1.5 rounded-sm border text-xs font-semibold whitespace-nowrap transition-all shrink-0",
                      category === c.id
                        ? "bg-accent text-accent-foreground border-accent"
                        : "bg-surface-2 text-muted-foreground border-border hover:text-foreground hover:border-accent/30"
                    )}
                  >
                    {t(c.translationKey)}
                  </button>
                ))}
              </div>
            </div>

            <div className="p-5 overflow-y-auto scrollbar-hide flex-1 min-h-0">
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {covers.map((cover) => {
                  const url = coverUrl(cover.id);
                  const selected = value === url;
                  return (
                    <button
                      key={cover.id}
                      onClick={() => { onSelect(url); onClose(); }}
                      className={cn(
                        "relative aspect-[3/2] rounded-sm overflow-hidden border transition-all group",
                        selected ? "border-accent ring-1 ring-accent" : "border-border hover:border-accent/40"
                      )}
                    >
                      <img
                        src={url}
                        alt=""
                        loading="lazy"
                        className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                      />
                      {selected && (
                        <div className="absolute inset-0 bg-accent/20 flex items-center justify-center">
                          <div className="w-8 h-8 rounded-sm bg-accent text-accent-foreground flex items-center justify-center">
                            <Check size={18} />
                          </div>
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {value && (
              <div className="p-5 pt-0 shrink-0">
                <button
                  onClick={() => { onSelect(null); onClose(); }}
                  className="w-full py-2.5 bg-surface-2 text-foreground font-semibold text-sm rounded-sm hover:bg-border transition-colors border border-border"
                >
                  {t('removeCover')}
                </button>
              </div>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
