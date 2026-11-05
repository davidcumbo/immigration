import React, { useRef } from 'react';
import { Bookmark, Briefcase, Building2, Check, Clapperboard, Compass, FileText, MessageSquare, Play, ShoppingBag } from 'lucide-react';
import { useCanvasEntry } from '../../hooks/useCanvasCatalog';
import { resolveCanvasUrl } from '../../lib/canvas/catalog';
import { useLanguage } from '../../lib/LanguageContext';
import { shortMediaUrl, type ShortPlaybackToken } from '../../lib/shortsClient';
import type { SavedItemType, SavedItemView } from '../../lib/savedItems';
import { cn } from '../../lib/utils';
import './saved.css';
import { mediaSrc } from '../../lib/platform';

/** Short-poster tokens keyed by short id (see useShortPosterTokens). */
export type PosterTokens = Record<string, ShortPlaybackToken>;

const TYPE_ICON: Record<SavedItemType, React.ComponentType<{ size?: number }>> = {
  post: FileText,
  short: Clapperboard,
  job: Briefcase,
  accommodation: Building2,
  journey: Compass,
  message: MessageSquare,
  direct_message: MessageSquare,
  market_item: ShoppingBag,
};

const TYPE_LABEL_KEY: Record<SavedItemType, string> = {
  post: 'savedTypePost',
  short: 'savedTypeShort',
  job: 'savedTypeJob',
  accommodation: 'savedTypeStay',
  journey: 'savedTypeJourney',
  message: 'savedTypeMessage',
  direct_message: 'savedTypeMessage',
  market_item: 'savedTypeProduct',
};

/** "1 item" / "12 itens". */
export function formatSavedCount(t: (key: string) => string, count: number): string {
  return count === 1 ? t('savedItemsCountOne') : t('savedItemsCount').replace('{count}', String(count));
}

export function SavedTypeIcon({ type, size = 16 }: { type: SavedItemType; size?: number }) {
  const Icon = TYPE_ICON[type];
  return <Icon size={size} />;
}

export function useSavedTypeLabel() {
  const { t } = useLanguage();
  return (type: SavedItemType) => t(TYPE_LABEL_KEY[type]);
}

/**
 * The picture a saved item is drawn with: its own photo, a Short's signed poster, or — for a
 * text post written on a Canvas background — that background. `isCanvas` tells the tile to put
 * the words over it.
 */
function useSavedPicture(view: SavedItemView | undefined, tokens: PosterTokens): { src: string; isCanvas: boolean } {
  const { data: canvasEntry } = useCanvasEntry(view && !view.image ? view.canvasId : null);
  if (!view) return { src: '', isCanvas: false };
  if (view.image) return { src: view.image, isCanvas: false };
  if (view.type === 'short' && view.targetId) {
    return { src: shortMediaUrl(view.targetId, view.shortPosterPath, tokens[view.targetId]) || '', isCanvas: false };
  }
  if (canvasEntry) return { src: resolveCanvasUrl(canvasEntry, 'thumb'), isCanvas: true };
  return { src: '', isCanvas: false };
}

/** One cell of a mosaic, or a sheet row's thumb: the picture, else the type's symbol. */
export function SavedThumb({ view, tokens, iconSize = 18 }: { view?: SavedItemView; tokens: PosterTokens; iconSize?: number }) {
  const { src } = useSavedPicture(view, tokens);
  return (
    <span className="saved-thumb">
      {src ? (
        <img src={mediaSrc(src)} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" />
      ) : view ? (
        <SavedTypeIcon type={view.type} size={iconSize} />
      ) : null}
    </span>
  );
}

/**
 * A collection's picture. A chosen cover fills it; otherwise the four newest items make a 2×2
 * mosaic (fewer than four leave the remaining cells as quiet surface, as on Instagram); an empty
 * collection shows the bookmark.
 */
export function SavedCover({
  views,
  cover,
  tokens,
  mini = false,
}: {
  views: SavedItemView[];
  cover?: SavedItemView;
  tokens: PosterTokens;
  mini?: boolean;
}) {
  if (cover) {
    return (
      <span className={cn('saved-cover', mini && 'saved-cover--mini')}>
        <SavedThumb view={cover} tokens={tokens} iconSize={mini ? 16 : 28} />
      </span>
    );
  }
  if (views.length === 0) {
    return (
      <span className={cn('saved-cover saved-cover--placeholder', mini && 'saved-cover--mini')}>
        <Bookmark size={mini ? 16 : 28} />
      </span>
    );
  }
  if (views.length === 1) {
    return (
      <span className={cn('saved-cover', mini && 'saved-cover--mini')}>
        <SavedThumb view={views[0]} tokens={tokens} iconSize={mini ? 16 : 28} />
      </span>
    );
  }
  const cells = [0, 1, 2, 3].map((index) => views[index]);
  return (
    <span className={cn('saved-cover saved-cover--mosaic', mini && 'saved-cover--mini')}>
      {cells.map((view, index) => (
        <SavedThumb key={view?.id ?? `empty-${index}`} view={view} tokens={tokens} iconSize={mini ? 10 : 18} />
      ))}
    </span>
  );
}

const LONG_PRESS_MS = 450;

/**
 * One saved item in the grid. A tap opens it (or toggles it while selecting); a long press
 * starts selecting with this tile chosen — the gesture Instagram uses on the same grid.
 */
export function SavedTile({
  view,
  tokens,
  selecting,
  selected,
  disabled,
  onOpen,
  onToggle,
  onLongPress,
}: {
  view: SavedItemView;
  tokens: PosterTokens;
  selecting: boolean;
  selected: boolean;
  /** Shown but not choosable (already in the collection being added to). */
  disabled?: boolean;
  onOpen: (view: SavedItemView) => void;
  onToggle: (view: SavedItemView) => void;
  onLongPress?: (view: SavedItemView) => void;
}) {
  const { t } = useLanguage();
  const typeLabel = useSavedTypeLabel()(view.type);
  const { src, isCanvas } = useSavedPicture(view, tokens);
  const timer = useRef<number | null>(null);
  const longPressed = useRef(false);

  const title = view.available ? (view.title || view.text || typeLabel) : t('savedUnavailable');
  const sub = view.available && view.title && view.text && !src ? view.text : view.context;
  const showWords = !src || isCanvas;

  const clearTimer = () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
  };

  return (
    <button
      type="button"
      className={cn(
        'saved-tile',
        isCanvas && 'saved-tile--over-photo',
        !view.available && 'saved-tile--unavailable',
      )}
      aria-label={`${typeLabel}: ${title}`}
      aria-pressed={selecting ? selected : undefined}
      aria-disabled={disabled || undefined}
      onPointerDown={() => {
        if (!onLongPress || selecting) return;
        longPressed.current = false;
        clearTimer();
        timer.current = window.setTimeout(() => {
          longPressed.current = true;
          onLongPress(view);
        }, LONG_PRESS_MS);
      }}
      onPointerUp={clearTimer}
      onPointerLeave={clearTimer}
      onPointerCancel={clearTimer}
      onContextMenu={(event) => { if (onLongPress) event.preventDefault(); }}
      onClick={() => {
        if (longPressed.current) {
          longPressed.current = false;
          return;
        }
        if (disabled) return;
        if (selecting) onToggle(view);
        else onOpen(view);
      }}
    >
      {src && <img src={mediaSrc(src)} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" />}
      {showWords && (
        <span className="saved-tile-text">
          <span className="saved-tile-title">{title}</span>
          {sub && <span className="saved-tile-sub">{sub}</span>}
        </span>
      )}
      {view.type !== 'post' && (
        <span className="saved-tile-badge" aria-hidden="true">
          {view.type === 'short' ? <Play size={12} /> : <SavedTypeIcon type={view.type} size={12} />}
        </span>
      )}
      {(selecting || disabled) && (
        <span className="saved-tile-check" aria-hidden="true">
          {(selected || disabled) && <Check size={14} strokeWidth={3} />}
        </span>
      )}
    </button>
  );
}
