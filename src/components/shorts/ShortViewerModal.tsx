import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useScrollLock } from '../../lib/scrollLock';
import { Loader2, Video, X } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { QUERY_TIMING } from '../../lib/queryPolicy';
import { fetchShortById } from '../../lib/shortsClient';
import type { ShortFeedItem, ShortPlaybackToken } from '../../lib/shortsClient';
import type { ShortsSurface } from '../../lib/shortsConfig';
import { ShortsFeed } from './ShortsFeed';
import { ShortsChromeIdleProvider, useShortsChromeIdle } from './ShortsChromeIdle';
import { useShortsImmersive } from '../../hooks/useShortsImmersive';
import './shortChrome.css';
import { cn } from '../../lib/utils';

interface Props {
  shortId: string;
  /**
   * Which stream keeps playing once the opened Short ends. The caller owns this because
   * the answer depends entirely on where the Short was opened FROM — a business profile
   * continues through that page's Shorts, the home grid continues through the browse
   * feed. Same signature ShortsFeed expects, so it is passed straight through.
   */
  loadPage: (cursor: { excludeIds: string[]; before: string | null }) => Promise<ShortFeedItem[]>;
  /** Analytics bucket for everything watched in this modal. */
  surface: ShortsSurface;
  /** Changing this restarts the stream — see ShortsFeed's reset effect. */
  resetKey: string;
  initialShort?: ShortFeedItem;
  /** Opening queue (e.g. viral rail) so swipe is not stuck on one Short. */
  initialItems?: ShortFeedItem[];
  initialToken?: ShortPlaybackToken;
  /** False for Home/profile global queue — do not loop the same seed ids. */
  recycleWhenEmpty?: boolean;
  emptyMessage?: string;
  onClose: () => void;
}

/**
 * Opens a Short over whatever surface launched it, preserving that surface's tab and
 * scroll position — no route change, so closing returns to exactly the same view.
 */
export function ShortViewerModal({
  shortId, loadPage, surface, resetKey, initialShort, initialItems, initialToken,
  recycleWhenEmpty,
  emptyMessage = 'Este Short já não está disponível.', onClose,
}: Props) {
  const { data: fetchedShort = null, isLoading, isError } = useQuery({
    queryKey: ['shorts-viewer', shortId],
    queryFn: () => fetchShortById(shortId),
    enabled: !initialShort,
    staleTime: QUERY_TIMING.frequentlyChangingStaleTime,
  });
  const short = initialShort ?? fetchedShort;
  useShortsImmersive();

  // One counted scroll lock for the whole platform (lib/scrollLock.ts): the Path drawer that opens
  // inside this viewer holds its own token, so closing them in any order — or both at once on a
  // route change or Back — leaves the page scrollable. Escape goes through a ref: one listener.
  useScrollLock(true, 'ShortViewerModal');
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => event.key === 'Escape' && onCloseRef.current();
    window.addEventListener('keydown', keydown);
    return () => window.removeEventListener('keydown', keydown);
  }, []);

  if (typeof document === 'undefined') return null;
  return createPortal(
    // edgeToEdge: the modal already covers BottomNav; cards must not leave a tab-bar gap.
    <ShortsChromeIdleProvider edgeToEdge>
      <ShortViewerChrome
        onClose={onClose}
        isLoading={isLoading}
        short={short}
        shortId={shortId}
        surface={surface}
        loadPage={loadPage}
        initialItems={initialItems}
        initialToken={initialToken}
        recycleWhenEmpty={recycleWhenEmpty}
        resetKey={resetKey}
        emptyMessage={emptyMessage}
        isError={isError}
      />
    </ShortsChromeIdleProvider>,
    document.body,
  );
}

function ShortViewerChrome({
  onClose, isLoading, short, shortId, surface, loadPage, initialItems, initialToken,
  recycleWhenEmpty, resetKey, emptyMessage, isError,
}: {
  onClose: () => void;
  isLoading: boolean;
  short: ShortFeedItem | null;
  shortId: string;
  surface: ShortsSurface;
  loadPage: Props['loadPage'];
  initialItems?: ShortFeedItem[];
  initialToken?: ShortPlaybackToken;
  recycleWhenEmpty?: boolean;
  resetKey: string;
  emptyMessage: string;
  isError: boolean;
}) {
  const chromeIdle = useShortsChromeIdle();
  const chromeTop = cn('short-chrome', 'short-chrome--top', chromeIdle && 'short-chrome--idle');
  return (
    <div
      className={cn(
        // Phone: edge-to-edge open — the Short is the whole screen. Computer unchanged.
        'fixed inset-0 z-[120] flex overscroll-none bg-black',
        'items-stretch justify-stretch',
        'md:items-center md:justify-center md:bg-black/85 md:p-4',
      )}
      role="dialog"
      aria-modal="true"
      aria-label="Visualizador de Shorts"
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <button
        type="button"
        onClick={onClose}
        className={cn(
          'absolute right-3 top-[calc(0.75rem+env(safe-area-inset-top))] z-[130] flex h-9 w-9 items-center justify-center rounded-full bg-transparent text-white hover:bg-black/35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 md:right-5 md:top-5',
          chromeTop,
        )}
        aria-label="Fechar Short"
      >
        <X size={20} strokeWidth={2.8} />
      </button>
      <div
        className={cn(
          'relative overflow-hidden bg-black',
          'h-[100dvh] w-[100vw] max-w-[100vw]',
          'md:h-[calc(100dvh-2rem)] md:w-auto md:max-w-none md:aspect-[9/16] md:rounded-sm md:border md:border-white/15',
        )}
        onMouseDown={(event) => event.stopPropagation()}
      >
        {isLoading ? (
          <div className="flex h-full items-center justify-center">
            <Loader2 size={30} className="animate-spin text-white/70" />
          </div>
        ) : short ? (
          <ShortsFeed
            key={shortId}
            surface={surface}
            loadPage={loadPage}
            initialShort={short}
            initialItems={initialItems}
            initialToken={initialToken}
            recycleWhenEmpty={recycleWhenEmpty}
            resetKey={resetKey}
            emptyMessage={emptyMessage}
          />
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-3 px-8 text-center text-white/75">
            <Video size={30} />
            <p className="text-sm font-semibold">
              {isError ? 'Não foi possível abrir este Short.' : emptyMessage}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

export default ShortViewerModal;
