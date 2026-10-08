import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { MARKET_CATEGORIES, stripLeadingEmoji } from '../../lib/marketListing';
import './market.css';

/**
 * The category pictures: the platform's own files (public/market-categories/v1, one transparent
 * 224px WebP per category, ~10 KB each, cached for a year by public/_headers). A changed picture
 * gets a new folder version, never a rewrite under the same name.
 */
const PICTURES = '/market-categories/v1/';

/**
 * "Shop by category" as the Apple Store draws it (owner's rule, 2026-10-08): a picture and a name
 * per category in one row that slides sideways, with a round arrow to page it where there is a
 * pointer. Tapping a category filters the catalogue; tapping it again clears the filter. Only the
 * first six pictures load with the page; the rest load as the row is slid.
 */
export function MarketCategoryStrip({ value, onChange }: { value: string; onChange: (subcategory: string) => void }) {
  const { t } = useLanguage();
  const strip = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ start: true, end: true });

  const measure = useCallback(() => {
    const el = strip.current;
    if (!el) return;
    const max = el.scrollWidth - el.clientWidth;
    setEdges({ start: el.scrollLeft <= 2, end: el.scrollLeft >= max - 2 });
  }, []);

  useEffect(() => {
    measure();
    const el = strip.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [measure]);

  const page = (direction: 1 | -1) => {
    const el = strip.current;
    if (!el) return;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    el.scrollBy({ left: direction * Math.round(el.clientWidth * 0.8), behavior: reduce ? 'auto' : 'smooth' });
  };

  return (
    <div className="market-categories-wrap">
      <div ref={strip} className="market-categories" role="toolbar" aria-label={t('marketCategories')} onScroll={measure}>
        {MARKET_CATEGORIES.map((category, index) => {
          const selected = value === category.id;
          return (
            <button
              key={category.id}
              type="button"
              className="market-category"
              aria-pressed={selected}
              onClick={() => onChange(selected ? 'all' : category.id)}
            >
              <span className="market-category-media" aria-hidden="true">
                <img
                  src={`${PICTURES}${category.id}.webp`}
                  alt=""
                  width={112}
                  height={112}
                  loading={index < 6 ? 'eager' : 'lazy'}
                  decoding="async"
                  draggable={false}
                />
              </span>
              <span className="market-category-label">{stripLeadingEmoji(t(category.labelKey))}</span>
            </button>
          );
        })}
      </div>
      {!edges.start && (
        <button type="button" className="ui-control market-categories-arrow market-categories-arrow--prev" aria-label={t('previous')} onClick={() => page(-1)}>
          <ChevronLeft size={18} aria-hidden="true" />
        </button>
      )}
      {!edges.end && (
        <button type="button" className="ui-control market-categories-arrow market-categories-arrow--next" aria-label={t('next')} onClick={() => page(1)}>
          <ChevronRight size={18} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
