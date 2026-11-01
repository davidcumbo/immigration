import { useEffect, useMemo } from 'react';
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
import { DashCard, DashMeter, DashTabs } from '../../dashboard/DashKit';
import '../../dashboard/hub-panfilo.css';
import { nextBookingCursor } from '../booking/useBookings';
import { FormError } from './FormError';
import { PanfiloRequestCard } from './PanfiloRequestCard';

/**
 * The specialist's Panfilo.ai requests: the new ones waiting for an answer, the answered ones and
 * the archive, each page by page. The view lives in `?view=`, beside the Hub's `section`, the way
 * the Agenda keeps its own. It also tells the section how many are still live — new or answered —
 * so switching the mode off can offer to decline them. A failed read is red; an empty view says
 * what it waits for.
 *
 * It draws into the section's dashboard grid as ONE card (the owner, 2026-11-01: the requests "em
 * forma organizada e profissional (uma lista)"): the title, the week's capacity, the views, and under
 * them the requests as one list, a row each that opens in place. What waits for an answer is counted
 * in the video's orange.
 */

const EMPTY_KEYS: Readonly<Record<PanfiloInboxView, string>> = {
  new: 'panfiloInboxEmptyNewDesc',
  answered: 'panfiloInboxEmptyAnsweredDesc',
  archive: 'panfiloInboxEmptyArchiveDesc',
};

const TAB_KEYS: Readonly<Record<PanfiloInboxView, string>> = {
  new: 'panfiloInboxTabNew',
  answered: 'panfiloInboxTabAnswered',
  archive: 'panfiloInboxTabArchive',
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
  const emptyKey = view === 'new' && !requestsOpen ? 'panfiloInboxEmptyDesc' : EMPTY_KEYS[view];
  // A failed read shows the failure alone: whatever an earlier read left is not offered as current.
  const listed = !pages.isPending && !pages.isError && items.length > 0;
  // What the server counts on the tabs: only the live views carry a figure.
  const counts: Readonly<Record<PanfiloInboxView, number>> = { new: first?.counts.new ?? 0, answered: first?.counts.answered ?? 0, archive: 0 };
  const capacityUsed = first ? fillCopy(t('panfiloCapacityUsed'), { used: String(first.capacity.used), max: String(first.capacity.max) }) : undefined;

  return (
    <DashCard span={12} index={0} title={t('panfiloInboxTitle')} description={capacityUsed}>
      {first && <DashMeter value={first.capacity.used} max={first.capacity.max} label={capacityUsed ?? ''} />}
      <DashTabs label={t('panfiloInboxTabsLabel')} role="tablist">
        {PANFILO_INBOX_VIEWS.map((id) => (
          <button key={id} type="button" role="tab" aria-selected={view === id} className="dash-tab" onClick={() => select(id)}>
            {t(TAB_KEYS[id])}
            {counts[id] > 0 && <span className={id === 'new' ? 'dash-nav-count' : 'dash-chip'}>{counts[id]}</span>}
          </button>
        ))}
      </DashTabs>

      {pages.isPending ? (
        <div className="hubd-skeletons" aria-hidden="true">
          {[0, 1, 2].map((row) => <div key={row} className="dash-skeleton" style={{ height: 60 }} />)}
        </div>
      ) : pages.isError ? (
        <FormError message={t('hubLoadError')} />
      ) : !listed && (
        <div className="hubd-empty">
          <span className="hubd-ico"><Inbox size={16} aria-hidden="true" /></span>
          <h3 className="hubd-empty-title">{t('panfiloInboxEmptyTitle')}</h3>
          <p className="dash-card-desc">{t(emptyKey)}</p>
        </div>
      )}

      {/* One list, one row per request: each opens in place. */}
      {listed && (
        <ul className="dash-rows hubd-requests">
          {items.map((item, position) => (
            <li key={item.recipientId}>
              <PanfiloRequestCard item={item} view={view} index={Math.min(position + 1, 7)} />
            </li>
          ))}
        </ul>
      )}
      {pages.hasNextPage && (
        <div className="hubd-more">
          <button type="button" className="dash-btn" disabled={pages.isFetchingNextPage} onClick={() => pages.fetchNextPage()}>
            {t('bookingsLoadMore')}
          </button>
        </div>
      )}
    </DashCard>
  );
}
