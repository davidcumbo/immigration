import React from 'react';
import { Link } from 'react-router-dom';
import { Clapperboard, Eye, Loader2 } from 'lucide-react';
import { formatShortCount } from '../../lib/shortsConfig';
import type { ShortFeedItem, ShortPlaybackToken } from '../../lib/shortsClient';
import { shortMediaUrl } from '../../lib/shortsClient';

interface ShortsGridProps {
  items: ShortFeedItem[];
  /** Poster tokens, keyed by short id. A tile with no usable token shows the placeholder. */
  tokens: Record<string, ShortPlaybackToken>;
  loading: boolean;
  emptyMessage: string;
  /**
   * Opens the Short in place (a modal over the current surface) instead of navigating to
   * /shorts/:id. The href stays on the tile either way, so ctrl/cmd/middle-click still
   * opens the standalone page in a new tab — only a plain click is intercepted.
   */
  onSelect?: (short: ShortFeedItem) => void;
}

/**
 * The Shorts browse grid — the discovery half of the Shorts surface.
 *
 * Three tight columns of 9:16 posters, the layout every short-video product converged on
 * because it shows the most thumbnails per screen while keeping each one's real aspect
 * ratio. Deliberately NOT a second vertical player: tapping one hands the Short to the
 * existing full-screen player — in a modal when the caller passes `onSelect`, otherwise
 * by navigating to /shorts/:id — rather than forking a parallel playback implementation.
 *
 * Nothing here mounts a <video>. A grid of autoplaying videos is what makes a feed
 * download hundreds of megabytes and stall a mid-range phone — the posters are static
 * images served from the same tokenized media route, so a screenful of tiles costs a
 * screenful of thumbnails.
 */
export function ShortsGrid({ items, tokens, loading, emptyMessage, onSelect }: ShortsGridProps) {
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

  return (
    <div className="grid grid-cols-3 gap-[2px] bg-background sm:gap-1">
      {items.map((short) => {
        const posterUrl = shortMediaUrl(short.id, short.poster_path, tokens[short.id]);
        return (
          <Link
            key={short.id}
            to={`/shorts/${short.id}`}
            onClick={(event) => {
              if (!onSelect) return;
              // Leave every "open in a new tab" gesture to the browser — the href is real
              // and still works. Only a plain primary click becomes the in-place modal.
              if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
              if (event.button !== 0) return;
              event.preventDefault();
              onSelect(short);
            }}
            aria-label={short.caption || `Short de ${short.page_name ?? 'uma página'}`}
            className="group relative block aspect-[9/16] overflow-hidden bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
          >
            {posterUrl ? (
              <img
                src={posterUrl}
                alt={short.caption ?? ''}
                loading="lazy"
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
            <span className="pointer-events-none absolute bottom-1.5 left-1.5 flex items-center gap-1 rounded-sm bg-black/55 px-1.5 py-0.5 text-[11px] font-bold text-white">
              <Eye size={11} />
              {formatShortCount(short.views_count)}
            </span>
          </Link>
        );
      })}
    </div>
  );
}

export default ShortsGrid;
