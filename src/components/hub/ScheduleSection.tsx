import { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { AlertCircle, Calendar } from 'lucide-react';
import { useAuth } from '../../lib/AuthContext';
import { useLanguage } from '../../lib/LanguageContext';
import { localeTag } from '../../lib/i18n/language';
import { sensitiveQueryOptions } from '../../lib/queryOptions';
import { queryKeys } from '../../lib/queryKeys';
import { fetchHubOverview, hubQueryKeys } from '../../lib/professionalHub';
import { fetchAvailability } from '../../lib/availability';
import { formatLocalDay, groupByLocalDay, viewerTimeZone } from '../../lib/bookingTime';
import { DashCard, DashGrid, DashPage, DashTabs } from '../../dashboard/DashKit';
import '../../dashboard/hub-agenda.css';
import { BookingCard } from '../booking/BookingCard';
import { useBookingPages } from '../booking/useBookings';
import { HubLoadError } from './HubLoadError';

type AgendaView = 'requests' | 'upcoming' | 'history';

const VIEWS: readonly AgendaView[] = ['requests', 'upcoming', 'history'];

const EMPTY_KEYS: Record<AgendaView, string> = {
  requests: 'agendaEmptyRequests',
  upcoming: 'agendaEmptyUpcoming',
  history: 'agendaEmptyHistory',
};

/** The view the address names, or null when it names none the Agenda has. */
function parseView(value: string | null): AgendaView | null {
  return VIEWS.find((view) => view === value) ?? null;
}

/**
 * The specialist's Agenda: the requests waiting for an answer, the coming bookings and the history,
 * each page by page, grouped by the day they fall on in the business's zone. The view lives in
 * `?view=`; the other parameters (the Hub's `section`) are kept as they are.
 */
export function ScheduleSection() {
  const { t, language } = useLanguage();
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const viewerId = user?.id ?? '';

  const overview = useQuery({
    ...sensitiveQueryOptions(),
    queryKey: hubQueryKeys.overview(viewerId),
    queryFn: fetchHubOverview,
    enabled: !!viewerId,
  });
  const availability = useQuery({
    ...sensitiveQueryOptions(),
    queryKey: queryKeys.bookings.availability(viewerId),
    queryFn: fetchAvailability,
    enabled: !!viewerId,
  });

  // Requests open the Agenda when there are any; the list waits for the count so the first view is
  // never a list that is then replaced.
  const pending = overview.data?.pendingRequests ?? 0;
  const view = parseView(params.get('view')) ?? (pending > 0 ? 'requests' : 'upcoming');
  const pages = useBookingPages({ as: 'specialist', scope: view }, { enabled: overview.isSuccess });

  const items = useMemo(() => pages.data?.pages.flatMap((page) => page.items) ?? [], [pages.data]);
  const zone = availability.data?.timeZone ?? viewerTimeZone();
  const groups = useMemo(() => groupByLocalDay(items, zone, (item) => item.startsAt), [items, zone]);
  // The server lists history newest first; the days are grouped ascending, so history reverses them.
  const days = view === 'history' ? [...groups].reverse() : groups;
  const locale = localeTag(language);
  const dayLabel = (day: string) => formatLocalDay(day, locale, { weekday: 'long', day: 'numeric', month: 'long' });

  const select = (next: AgendaView) => {
    const updated = new URLSearchParams(params);
    updated.set('view', next);
    setParams(updated);
  };

  const tabs: Array<{ id: AgendaView; label: string }> = [
    { id: 'requests', label: t('agendaTabRequests') },
    { id: 'upcoming', label: t('agendaTabUpcoming') },
    { id: 'history', label: t('agendaTabHistory') },
  ];

  return (
    <DashPage className="hubd-agenda">
      <DashGrid>
        {availability.data && !availability.data.ready && (
          <DashCard span={12} index={0}>
            <ul className="dash-rows">
              <li className="dash-row dash-row--wrap">
                <AlertCircle className="h-4 w-4 shrink-0" style={{ color: 'var(--dash-accent)' }} aria-hidden="true" />
                <span className="dash-row-main">
                  <span className="dash-row-title dash-row-title--wrap">{t('agendaSetupTitle')}</span>
                  <span className="dash-row-desc hubd-wrap">{t('agendaSetupBody')}</span>
                </span>
                <Link to="/dashboard?section=availability" className="dash-btn dash-btn--ink">
                  {t('agendaSetupAction')}
                </Link>
              </li>
            </ul>
          </DashCard>
        )}

        <DashCard span={12} index={1} title={t('hubNavSchedule')} description={t('agendaDescription')}>
          {overview.isError ? (
            <HubLoadError onRetry={() => void overview.refetch()} />
          ) : (
            <>
              <div className="hubd-tabs">
                <DashTabs label={t('agendaTabsLabel')} role="tablist">
                  {tabs.map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={view === tab.id}
                      className="dash-tab"
                      onClick={() => select(tab.id)}
                    >
                      {tab.label}
                      {tab.id === 'requests' && pending > 0 && <span className="dash-chip dash-chip--accent">{pending}</span>}
                    </button>
                  ))}
                </DashTabs>
              </div>

              {!overview.isSuccess || pages.isPending ? (
                <div className="dash-skeleton" style={{ height: 240 }} />
              ) : pages.isError ? (
                <HubLoadError onRetry={() => void pages.refetch()} />
              ) : items.length === 0 ? (
                <p className="dash-empty">
                  <Calendar className="mr-2 inline h-4 w-4" aria-hidden="true" />
                  {t(EMPTY_KEYS[view])}
                </p>
              ) : (
                <div className="hubd-days">
                  {days.map((group) => (
                    <section key={group.day} aria-label={dayLabel(group.day)}>
                      <h3 className="hubd-day">{dayLabel(group.day)}</h3>
                      <ul className="hubd-bookings">
                        {group.items.map((item) => (
                          <li key={item.id}>
                            <BookingCard item={item} variant="specialist" tone="dash" />
                          </li>
                        ))}
                      </ul>
                    </section>
                  ))}
                  {pages.hasNextPage && (
                    <div className="hubd-more">
                      <button type="button" className="dash-btn" disabled={pages.isFetchingNextPage} onClick={() => pages.fetchNextPage()}>
                        {t('bookingsLoadMore')}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </DashCard>
      </DashGrid>
    </DashPage>
  );
}

export default ScheduleSection;
