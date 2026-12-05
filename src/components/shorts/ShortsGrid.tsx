import React from 'react';
import { Clapperboard, Eye, Loader2 } from 'lucide-react';
import { formatShortCount } from '../../lib/shortsConfig';
import type { ShortFeedItem, ShortPlaybackToken } from '../../lib/shortsClient';
import { shortMediaUrl } from '../../lib/shortsClient';
import { mediaSrc } from '../../lib/platform';
import { useLanguage } from '../../lib/LanguageContext';

interface ShortsGridProps {
  items: ShortFeedItem[];
  /** Poster tokens, keyed by short id. A tile with no usable token shows the placeholder. */
  tokens: Record<string, ShortPlaybackToken>;
  loading: boolean;
  emptyMessage: string;
  /** Opens the Short directly over this grid, without an intermediate route. */
  onSelect: (short: ShortFeedItem) => void;
  /**
   * An extra cell after the tile at `index` (0-based) — the Explore grid's sponsored tile. Opt-in:
   * without it the grid renders exactly as before.
   */
  renderAfter?: (index: number) => React.ReactNode;
}

/**
 * The Shorts browse grid — the discovery half of the Shorts surface.
 *
 * Three tight columns of compact 3:4 poster crops, the platform's discovery grid, showing
 * more Shorts per screen. The original 9:16 video is preserved in the player;
 * only this browse thumbnail is cropped. Deliberately NOT a second vertical player:
 * tapping one hands the Short to the existing full-screen modal player rather than
 * navigating through an intermediate page or forking a parallel playback implementation.
 *
 * Nothing here mounts a <video>. A grid of autoplaying videos is what makes a feed
 * download hundreds of megabytes and stall a mid-range phone — the posters are static
 * images served from the same tokenized media route, so a screenful of tiles costs a
 * screenful of thumbnails.
 */
export function ShortsGrid({ items, tokens, loading, emptyMessage, onSelect, renderAfter }: ShortsGridProps) {
  const { language } = useLanguage();
  if (items.length === 0) {
    return (
      <div className="flex min-h-64 flex-col items-center justify-center gap-3 rounded-sm border border-border bg-surface px-6 text-center">
        {loading ? (
          <Loader2 size={28} className="animate-spin text-muted-foreground" />
        ) : (
          <>
            <Clapperboard size={28} className="text-accent" />
            <p className="text-sm font-semibold text-foreground">{emptyMessage}</p>
          </>
        )}
      </div>
    );
  }

  // In the Guardados cart's frame (the owner, 2026-10-30: "o mesmo contorno e cantos"): `.ui-card` draws
  // the hairline and the rounded corners, clips the tiles to them, and shows its surface in the gaps.
  return (
    <div className="ui-card ui-card--flush grid grid-cols-3 gap-[2px] sm:gap-1">
      {items.map((short, index) => {
        const posterUrl = shortMediaUrl(short.id, short.poster_path, tokens[short.id]);
        return (
          <React.Fragment key={short.id}>
            <button
              type="button"
              onClick={() => onSelect(short)}
              aria-label={short.caption || `Short de ${short.page_name ?? 'uma página'}`}
              className="group relative block aspect-[3/4] overflow-hidden bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
            >
              {posterUrl ? (
                <img
                  src={mediaSrc(posterUrl)}
                  alt={short.caption ?? ''}
                  loading={index < 6 ? 'eager' : 'lazy'}
                  fetchPriority={index < 3 ? 'high' : 'auto'}
                  decoding="async"
                  className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center">
                  <Clapperboard size={20} className="text-muted-foreground" />
                </div>
              )}

              {/* View count, the one stat this layout has room for — same placement every
                  short-video grid uses, over a flat scrim rather than a gradient (the
                  platform's design system is flat surfaces only). */}
              <span className="pointer-events-none absolute bottom-1.5 left-1.5 flex items-center gap-1 rounded-sm bg-black/55 px-1.5 py-0.5 fs-11 font-normal text-white">
                <Eye size={11} />
                {formatShortCount(short.views_count, language)}
              </span>
            </button>
            {renderAfter?.(index)}
          </React.Fragment>
        );
      })}
    </div>
  );
}

export default ShortsGrid;
