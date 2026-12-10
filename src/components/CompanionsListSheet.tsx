import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Avatar } from './Avatar';
import { AccompanyButton } from './AccompanyButton';
import { useAuth } from '../lib/AuthContext';
import { useLanguage } from '../lib/LanguageContext';
import { queryKeys } from '../lib/queryKeys';
import { INFINITE_QUERY_MAX_PAGES } from '../lib/queryPolicy';
import {
  COMPANIONS_PAGE_SIZE,
  fetchAccompanying,
  fetchCompanions,
  seedAccompanyStatuses,
  type Companion,
} from '../lib/recommendations/accompany';
import { formatCount } from '../lib/formatCount';
import { RailRowsSkeleton } from './ui/Skeleton';
import { cancelProfilePrefetch, scheduleProfilePrefetch } from '../lib/prefetchProfileView';

type CompanionsPage = { rows: Companion[]; offset: number };

/**
 * Companheiros / Acompanhando — the list a profile's counter row opens.
 *
 * Same portal + bottom-sheet-on-mobile shell as UserActionMenu, same row idiom as
 * StoryLightbox's story-viewers sheet. `kind` picks which direction of the graph is shown;
 * the server (list_companions/list_accompanying) has already filtered out anything the
 * VIEWER should not see (blocked either direction, banned, inactive) before this ever
 * renders a row.
 *
 * Pages of COMPANIONS_PAGE_SIZE arrive as the list scrolls — never the whole graph at once.
 * The head shows `totalCount` from the profile counters (the full number), not the loaded page.
 * Next-page offset comes from the last page's own offset + length so maxPages trimming cannot
 * ask the same window twice.
 */
export function CompanionsListSheet({
  userId,
  kind,
  open,
  onClose,
  totalCount,
}: {
  userId: string;
  kind: 'companions' | 'accompanying';
  open: boolean;
  onClose: () => void;
  /** Authoritative profile counter — shown in the head even while only the first page is loaded. */
  totalCount?: number | null;
}) {
  const { t, language } = useLanguage();
  const { session } = useAuth();
  const viewerId = session?.user?.id;

  const queryClient = useQueryClient();
  const listRef = useRef<HTMLDivElement | null>(null);
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  // The list outlives its rows' statuses: the sheet stays mounted on the profile while closed, so
  // the list is held, while a status leaves the cache five minutes after its row does. Reopened
  // later, the list refetches behind the rows it still draws — and the rows wait for it
  // (`awaitingList`) instead of each asking for its status: its answer seeds them all.
  const {
    data,
    isLoading,
    isFetching,
    isFetchingNextPage,
    hasNextPage,
    fetchNextPage,
  } = useInfiniteQuery({
    queryKey:
      kind === 'companions'
        ? queryKeys.accompany.companions(viewerId, userId)
        : queryKeys.accompany.accompanying(viewerId, userId),
    queryFn: async ({ pageParam }): Promise<CompanionsPage> => {
      const startedAt = Date.now();
      const offset = typeof pageParam === 'number' ? pageParam : 0;
      const rows = await (kind === 'companions'
        ? fetchCompanions(userId, COMPANIONS_PAGE_SIZE, offset)
        : fetchAccompanying(userId, COMPANIONS_PAGE_SIZE, offset));
      // Each row already says whether the viewer accompanies it, so its button asks nothing.
      seedAccompanyStatuses(queryClient, viewerId, rows.map((row) => [row.id, { following: row.accompanying }]), startedAt);
      return { rows, offset };
    },
    initialPageParam: 0,
    getNextPageParam: (lastPage) => {
      if (lastPage.rows.length < COMPANIONS_PAGE_SIZE) return undefined;
      return lastPage.offset + lastPage.rows.length;
    },
    maxPages: INFINITE_QUERY_MAX_PAGES.companions,
    enabled: open && Boolean(viewerId) && Boolean(userId),
  });

  const rows = data?.pages.flatMap((page) => page.rows) ?? [];
  const headCount = typeof totalCount === 'number' && Number.isFinite(totalCount)
    ? Math.max(0, Math.floor(totalCount))
    : rows.length;
  const title =
    kind === 'companions' ? t('companions') || 'Companheiros' : t('accompanying') || 'Acompanhando';
  const emptyText =
    kind === 'companions'
      ? t('noCompanionsYet') || 'Ainda sem companheiros.'
      : t('noAccompanyingYet') || 'Ainda não acompanha ninguém.';

  const fetchNextPageRef = useRef(fetchNextPage);
  fetchNextPageRef.current = fetchNextPage;
  const fetchingNextRef = useRef(isFetchingNextPage);
  fetchingNextRef.current = isFetchingNextPage;
  // Stable on open + hasNextPage — length / fetch-flip rebinds chained pages open.
  useEffect(() => {
    if (!open || !hasNextPage) return;
    const root = listRef.current;
    const sentinel = sentinelRef.current;
    if (!root || !sentinel || typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting) || fetchingNextRef.current) return;
        void fetchNextPageRef.current();
      },
      { root, rootMargin: '160px' },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [open, hasNextPage]);

  return createPortal(
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-[10000] flex flex-col justify-end sm:items-center sm:justify-center"
          onClick={onClose}
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 bg-black/70 backdrop-blur-sm"
          />
          <motion.div
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', damping: 28, stiffness: 320 }}
            role="dialog"
            aria-modal="true"
            aria-label={title}
            onClick={(e) => e.stopPropagation()}
            className="ui-liquid-dialog ui-liquid-dialog--sheet relative flex max-h-[75vh] w-full flex-col overflow-hidden sm:max-h-[70vh] sm:max-w-md"
          >
            {/* The platform's sheet head: title centred, round control right, the grip on a phone. */}
            <div className="ui-sheet-head">
              <h3 className="ui-section-label">
                {title} · {formatCount(headCount, language)}
              </h3>
              <button onClick={onClose} aria-label={t('close') || 'Fechar'} className="ui-control">
                <X size={18} />
              </button>
            </div>

            <div ref={listRef} className="custom-scrollbar flex-1 overflow-y-auto px-2 pb-2 pt-1">
              {isLoading ? (
                <div className="px-1 py-2" aria-busy="true">
                  <RailRowsSkeleton variant="person" rows={6} />
                </div>
              ) : rows.length === 0 ? (
                <p className="py-10 text-center text-sm font-semibold text-muted-foreground">
                  {emptyText}
                </p>
              ) : (
                <div className="space-y-1">
                  {rows.map((row) => (
                    <div
                      key={row.id}
                      className="flex items-center gap-3 rounded-sm p-2 transition-colors hover:bg-surface-2"
                    >
                      <Link
                        to={`/profile/${row.id}`}
                        onClick={onClose}
                        onPointerEnter={() => scheduleProfilePrefetch(queryClient, row.id, viewerId)}
                        onPointerLeave={() => cancelProfilePrefetch(row.id)}
                        onTouchStart={() => scheduleProfilePrefetch(queryClient, row.id, viewerId)}
                        onTouchEnd={() => cancelProfilePrefetch(row.id)}
                        className="flex min-w-0 flex-1 items-center gap-3"
                      >
                        <Avatar
                          src={row.avatarUrl}
                          userId={row.id}
                          className="h-9 w-9 shrink-0 overflow-hidden rounded-full border border-border"
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold text-foreground">
                            {row.fullName || t('anonymous') || 'Utilizador'}
                          </span>
                          {row.profession && (
                            <span className="block truncate text-xs text-muted-foreground">
                              {row.profession}
                            </span>
                          )}
                        </span>
                      </Link>
                      {row.id !== viewerId && (
                        <AccompanyButton userId={row.id} userName={row.fullName} size="sm" surface="companions_list" awaitingList={isFetching && !isFetchingNextPage} />
                      )}
                    </div>
                  ))}
                  <div ref={sentinelRef} className="h-px w-full" aria-hidden="true" />
                  {isFetchingNextPage && (
                    <div className="flex justify-center py-3" role="status" aria-label={t('loading') || 'A carregar'}>
                      <Loader2 size={16} className="animate-spin text-muted-foreground" />
                    </div>
                  )}
                </div>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body
  );
}

export default CompanionsListSheet;
