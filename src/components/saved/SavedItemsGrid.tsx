import React, { useEffect, useRef } from 'react';
import { Loader2 } from 'lucide-react';
import type { SavedItemView } from '../../lib/savedItems';
import { SavedTile, type PosterTokens } from './SavedMedia';
import './saved.css';

/** Nine quiet squares shaped like the grid they stand in for — never one page-wide spinner. */
export function SavedGridSkeleton({ count = 9 }: { count?: number }) {
  return (
    <div className="saved-grid" aria-busy="true">
      {Array.from({ length: count }, (_, index) => (
        <span key={index} className="saved-tile saved-tile--skeleton animate-pulse" aria-hidden="true" />
      ))}
    </div>
  );
}

/**
 * The saved-items grid: three columns of square tiles (four on a wide screen), loading the next
 * page as its end scrolls into view. Selection is owned by the caller so the page and the
 * "Adicionar itens" picker share this one grid.
 */
export function SavedItemsGrid({
  views,
  tokens,
  selecting,
  selectedIds,
  disabledIds,
  hasMore,
  loadingMore,
  onLoadMore,
  onOpen,
  onToggle,
  onLongPress,
}: {
  views: SavedItemView[];
  tokens: PosterTokens;
  selecting: boolean;
  selectedIds: ReadonlySet<string>;
  disabledIds?: ReadonlySet<string>;
  hasMore: boolean;
  loadingMore: boolean;
  onLoadMore: () => void;
  onOpen: (view: SavedItemView) => void;
  onToggle: (view: SavedItemView) => void;
  onLongPress?: (view: SavedItemView) => void;
}) {
  const sentinel = useRef<HTMLDivElement | null>(null);
  const loadMore = useRef(onLoadMore);
  loadMore.current = onLoadMore;

  // Observer stays on hasMore — rebinding on views.length remounted after every
  // page and chained loads while the sentinel stayed on screen.
  useEffect(() => {
    const node = sentinel.current;
    if (!node || !hasMore) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) loadMore.current();
      },
      { rootMargin: '600px 0px' },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [hasMore]);

  return (
    <>
      <div className="saved-grid">
        {views.map((view) => (
          <SavedTile
            key={view.id}
            view={view}
            tokens={tokens}
            selecting={selecting}
            selected={selectedIds.has(view.id)}
            disabled={disabledIds?.has(view.id)}
            onOpen={onOpen}
            onToggle={onToggle}
            onLongPress={onLongPress}
          />
        ))}
      </div>
      {(hasMore || loadingMore) && (
        <div ref={sentinel} className="saved-more">
          {loadingMore && <Loader2 size={20} className="animate-spin" />}
        </div>
      )}
    </>
  );
}
