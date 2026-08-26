import React, { useCallback, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Loader2, Video, X } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { QUERY_TIMING } from '../../lib/queryPolicy';
import { fetchPageShorts, fetchShortById } from '../../lib/shortsClient';
import type { ShortFeedItem, ShortPlaybackToken } from '../../lib/shortsClient';
import { ShortsFeed } from './ShortsFeed';

interface Props {
  shortId: string;
  businessPageId: string;
  initialShort?: ShortFeedItem;
  initialToken?: ShortPlaybackToken;
  onClose: () => void;
}

/** Opens a Short over its profile, preserving the profile tab and scroll position. */
export function ShortViewerModal({ shortId, businessPageId, initialShort, initialToken, onClose }: Props) {
  const { data: fetchedShort = null, isLoading, isError } = useQuery({
    queryKey: ['shorts-viewer', shortId],
    queryFn: () => fetchShortById(shortId),
    enabled: !initialShort,
    staleTime: QUERY_TIMING.frequentlyChangingStaleTime,
  });
  const short = initialShort ?? fetchedShort;
  const loadPage = useCallback(
    ({ before }: { excludeIds: string[]; before: string | null }) =>
      fetchPageShorts(businessPageId, 30, before),
    [businessPageId]
  );

  useEffect(() => {
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const keydown = (event: KeyboardEvent) => event.key === 'Escape' && onClose();
    window.addEventListener('keydown', keydown);
    return () => {
      document.body.style.overflow = overflow;
      window.removeEventListener('keydown', keydown);
    };
  }, [onClose]);

  if (typeof document === 'undefined') return null;
  return createPortal(
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-[#1a1a1b] md:bg-black/85 md:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Visualizador de Shorts"
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <button
        type="button"
        onClick={onClose}
        className="absolute right-3 top-3 z-[130] flex h-11 w-11 items-center justify-center rounded-full bg-black/65 text-white hover:bg-black focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 md:right-5 md:top-5"
        aria-label="Fechar Short"
      >
        <X size={24} />
      </button>
      <div
        className="relative h-full w-full overflow-hidden bg-black md:h-[calc(100dvh-2rem)] md:w-auto md:aspect-[9/16] md:rounded-sm md:border md:border-white/15"
        onMouseDown={(event) => event.stopPropagation()}
      >
        {isLoading ? (
          <div className="flex h-full items-center justify-center">
            <Loader2 size={30} className="animate-spin text-white/70" />
          </div>
        ) : short ? (
          <ShortsFeed
            key={shortId}
            surface="page"
            loadPage={loadPage}
            initialShort={short}
            initialToken={initialToken}
            resetKey={`${businessPageId}-${shortId}`}
            emptyMessage="Este Short já não está disponível."
          />
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-3 px-8 text-center text-white/75">
            <Video size={30} />
            <p className="text-sm font-semibold">
              {isError ? 'Não foi possível abrir este Short.' : 'Este Short já não está disponível.'}
            </p>
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}

export default ShortViewerModal;
