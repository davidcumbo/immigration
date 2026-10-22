import React, { useMemo } from 'react';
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
import { UiTabStrip } from '../ui/Surface';
import { BookingCard } from '../booking/BookingCard';
import { useBookingPages } from '../booking/useBookings';
import {
  SectionHeading, HubCard, EmptyState, RowSkeletons, HubButton,
} from './HubPrimitives';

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

  if (overview.isError) {
    return (
      <EmptyState
        icon={<AlertCircle size={16} />}
        title={t('hubLoadError')}
      />
    );
  }

  return (
    <div className="space-y-4">
      <SectionHeading title={t('hubNavSchedule')} description={t('agendaDescription')} />

      {availability.data && !availability.data.ready && (
        <HubCard className="flex flex-wrap items-center gap-3 p-3 sm:p-4">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-foreground">{t('agendaSetupTitle')}</p>
            <p className="text-xs font-semibold text-muted-foreground">{t('agendaSetupBody')}</p>
          </div>
          <Link to="/dashboard?section=availability" className="ui-pill ui-pill--primary">
            {t('agendaSetupAction')}
          </Link>
        </HubCard>
      )}

      <UiTabStrip
        label={t('agendaTabsLabel')}
        value={view}
        onChange={select}
        tabs={[
          { id: 'requests', label: pending > 0 ? `${t('agendaTabRequests')} (${pending})` : t('agendaTabRequests') },
          { id: 'upcoming', label: t('agendaTabUpcoming') },
          { id: 'history', label: t('agendaTabHistory') },
        ]}
      />

      {!overview.isSuccess || pages.isPending ? (
        <RowSkeletons count={4} />
      ) : pages.isError ? (
        <EmptyState icon={<AlertCircle size={16} />} title={t('hubLoadError')} />
      ) : items.length === 0 ? (
        <EmptyState icon={<Calendar size={16} />} title={t(EMPTY_KEYS[view])} />
      ) : (
        <div className="space-y-2">
          {days.map((group) => (
            <section key={group.day} aria-label={dayLabel(group.day)}>
              <h3 className="sticky top-0 z-10 bg-background py-2 text-xs font-bold text-muted-foreground">
                {dayLabel(group.day)}
              </h3>
              <ul className="space-y-3">
                {group.items.map((item) => (
                  <li key={item.id}>
                    <BookingCard item={item} variant="specialist" />
                  </li>
                ))}
              </ul>
            </section>
          ))}
          {pages.hasNextPage && (
            <div className="flex justify-center pt-2">
              <HubButton disabled={pages.isFetchingNextPage} onClick={() => pages.fetchNextPage()}>
                {t('bookingsLoadMore')}
              </HubButton>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default ScheduleSection;
