import React, { useEffect, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Inbox } from 'lucide-react';
import { useAuth } from '../../lib/AuthContext';
import { useLanguage } from '../../lib/LanguageContext';
import { fillCopy } from '../../lib/bookingTime';
import { PANFILO_INBOX_VIEWS, fetchPanfiloInbox, type PanfiloInboxView } from '../../lib/panfiloHub';
import { queryKeys } from '../../lib/queryKeys';
import { sensitiveQueryOptions } from '../../lib/queryOptions';
import { INFINITE_QUERY_MAX_PAGES } from '../../lib/queryPolicy';
import { nextBookingCursor } from '../booking/useBookings';
import { UiEmptyState, UiTabStrip } from '../ui/Surface';
import { FormError } from './FormError';
import { HubButton, RowSkeletons } from './HubPrimitives';
import { PanfiloRequestCard } from './PanfiloRequestCard';

/**
 * The specialist's Panfilo.ai requests: the new ones waiting for an answer, the answered ones and
 * the archive, each page by page. The view lives in `?view=`, beside the Hub's `section`, the way
 * the Agenda keeps its own. It also tells the section how many are still live — new or answered —
 * so switching the mode off can offer to decline them. A failed read is red; an empty view says
 * what it waits for.
 */

const EMPTY_KEYS: Readonly<Record<PanfiloInboxView, string>> = {
  new: 'panfiloInboxEmptyNewDesc',
  answered: 'panfiloInboxEmptyAnsweredDesc',
  archive: 'panfiloInboxEmptyArchiveDesc',
};

/** The first page has no cursor; the type says a later one does. */
const FIRST_PAGE: string | null = null;

/** The view the address names, or null when it names none the inbox has. */
function parseView(value: string | null): PanfiloInboxView | null {
  return PANFILO_INBOX_VIEWS.find((view) => view === value) ?? null;
}

export function PanfiloInbox({ requestsOpen, onOpenCount }: {
  /** Whether the platform lets member requests reach pages yet: an empty inbox says so while it does not. */
  requestsOpen: boolean;
  /**
   * How many requests are still live, as the server counts them: the new ones and the answered ones,
   * which is what declining them all acts on (panfilo_recipients_decline_open).
   */
  onOpenCount: (count: number) => void;
}) {
  const { t } = useLanguage();
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const viewerId = user?.id ?? '';
  const view = parseView(params.get('view')) ?? 'new';

  const pages = useInfiniteQuery({
    ...sensitiveQueryOptions(),
    queryKey: queryKeys.bookings.panfiloInbox(viewerId, view),
    queryFn: ({ pageParam }) => fetchPanfiloInbox(view, pageParam),
    initialPageParam: FIRST_PAGE,
    getNextPageParam: (last, held) => nextBookingCursor(last.nextCursor, held.length),
    maxPages: INFINITE_QUERY_MAX_PAGES.bookings,
    enabled: viewerId !== '',
  });

  const first = pages.data?.pages[0];
  const openCount = first ? first.counts.new + first.counts.answered : undefined;
  useEffect(() => {
    if (openCount !== undefined) onOpenCount(openCount);
  }, [openCount, onOpenCount]);
  const items = useMemo(() => pages.data?.pages.flatMap((page) => page.items) ?? [], [pages.data]);

  const select = (next: PanfiloInboxView) => {
    const updated = new URLSearchParams(params);
    updated.set('view', next);
    setParams(updated);
  };
  const tabLabel = (key: string, count: number) => (count > 0 ? `${t(key)} (${count})` : t(key));
  const emptyKey = view === 'new' && !requestsOpen ? 'panfiloInboxEmptyDesc' : EMPTY_KEYS[view];

  return (
    <div className="space-y-3">
      <UiTabStrip
        label={t('panfiloInboxTabsLabel')}
        value={view}
        onChange={select}
        tabs={[
          { id: 'new', label: tabLabel('panfiloInboxTabNew', first?.counts.new ?? 0) },
          { id: 'answered', label: tabLabel('panfiloInboxTabAnswered', first?.counts.answered ?? 0) },
          { id: 'archive', label: t('panfiloInboxTabArchive') },
        ]}
      />
      {first && (
        <p className="ui-card-hint">
          {fillCopy(t('panfiloCapacityUsed'), { used: String(first.capacity.used), max: String(first.capacity.max) })}
        </p>
      )}

      {pages.isPending ? (
        <RowSkeletons count={3} />
      ) : pages.isError ? (
        <FormError message={t('hubLoadError')} />
      ) : items.length === 0 ? (
        <UiEmptyState icon={<Inbox size={20} />} title={t('panfiloInboxEmptyTitle')} desc={t(emptyKey)} />
      ) : (
        <ul className="space-y-3">
          {items.map((item) => (
            <li key={item.recipientId}>
              <PanfiloRequestCard item={item} view={view} />
            </li>
          ))}
        </ul>
      )}
      {pages.hasNextPage && (
        <div className="flex justify-center pt-2">
          <HubButton disabled={pages.isFetchingNextPage} onClick={() => pages.fetchNextPage()}>
            {t('bookingsLoadMore')}
          </HubButton>
        </div>
      )}
    </div>
  );
}
