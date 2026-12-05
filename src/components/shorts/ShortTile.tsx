import React, { useEffect, useState } from 'react';
import { Clapperboard, Eye, Heart } from 'lucide-react';
import { formatShortCount, formatShortDuration } from '../../lib/shortsConfig';
import { fetchPlaybackTokens, isPlaybackTokenUsable, shortMediaUrl } from '../../lib/shortsClient';
import type { ShortPlaybackToken } from '../../lib/shortsClient';
import { mediaSrc } from '../../lib/platform';
import { useLanguage } from '../../lib/LanguageContext';

/** What a profile tile draws of a Short — a page's own Short or one someone reposted. */
export interface ShortTileItem {
  id: string;
  caption: string | null;
  poster_path: string | null;
  video_path: string | null;
  duration_seconds: number | null;
  views_count: number;
  likes_count: number;
}

/**
 * Playback tokens for the posters of a grid of Shorts. Posters live behind the same tokenized
 * media route as the videos, so the bucket is never addressable directly — not even for a
 * thumbnail. Anything whose token is missing or already past its lifetime is minted again, so a
 * grid left open longer than the token TTL keeps its posters. Tokens are held here only.
 */
export function useShortPosterTokens(items: readonly ShortTileItem[]): Record<string, ShortPlaybackToken> {
  const [tokens, setTokens] = useState<Record<string, ShortPlaybackToken>>({});
  useEffect(() => {
    const ids = items
      .filter((item) => (item.poster_path || item.video_path) && !isPlaybackTokenUsable(tokens[item.id]))
      .map((item) => item.id);
    if (ids.length === 0) return;
    let cancelled = false;
    fetchPlaybackTokens(ids)
      .then((minted) => {
        if (!cancelled) setTokens((current) => ({ ...current, ...minted }));
      })
      .catch(() => {
        // A poster that cannot be fetched falls back to the placeholder icon. Not worth a toast
        // on a grid the viewer did not explicitly ask to load; opening the Short reports errors.
      });
    return () => { cancelled = true; };
    // `tokens` is deliberately absent: including it would re-run this on every mint and the
    // guard above would then have to carry the loop-breaking, not the dependency list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items]);
  return tokens;
}

/**
 * One Short in a profile grid: its poster (or a placeholder), with its views, likes and length
 * along the bottom. `onOpen` makes it a button that opens the Short; without it the poster is
 * dimmed (a draft, a Short in review). `children` are drawn over it (a status, a delete button).
 */
export function ShortTile({ item, token, onOpen, children }: {
  item: ShortTileItem;
  token: ShortPlaybackToken | undefined;
  onOpen?: () => void;
  children?: React.ReactNode;
}) {
  const { language } = useLanguage();
  const posterUrl = shortMediaUrl(item.id, item.poster_path, token);
  const poster = posterUrl ? (
    <img
      src={mediaSrc(posterUrl)}
      alt={onOpen ? item.caption ?? '' : ''}
      aria-hidden={onOpen ? undefined : true}
      className={onOpen ? 'h-full w-full object-cover' : 'h-full w-full object-cover opacity-60'}
    />
  ) : (
    <div className="flex h-full w-full items-center justify-center">
      <Clapperboard size={20} className="text-white/40" />
    </div>
  );
  return (
    <div className="group relative aspect-square overflow-hidden bg-surface-2">
      {onOpen ? (
        <button
          type="button"
          onClick={onOpen}
          className="block h-full w-full text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
          aria-label={`Abrir Short${item.caption ? `: ${item.caption}` : ''}`}
        >
          {poster}
        </button>
      ) : (
        <div className="h-full w-full">{poster}</div>
      )}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center gap-3 bg-black/55 px-2 py-1.5">
        <span className="flex items-center gap-1 fs-10 font-normal text-white/90">
          <Eye size={10} /> {formatShortCount(item.views_count, language)}
        </span>
        <span className="flex items-center gap-1 fs-10 font-normal text-white/90">
          <Heart size={10} /> {formatShortCount(item.likes_count, language)}
        </span>
        <span className="ml-auto fs-10 font-bold text-white/70">
          {formatShortDuration(item.duration_seconds)}
        </span>
      </div>
      {children}
    </div>
  );
}
