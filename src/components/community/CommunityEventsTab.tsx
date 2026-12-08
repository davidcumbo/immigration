import React, { useState } from 'react';
import { Calendar, PlusCircle } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { useCommunityEvents } from '../../hooks/queries/useCommunityManagement';
import { PageFilterBar, filterToggleClassName } from '../ui/PageFilters';
import { ExpandingSearchBar } from '../ui/ExpandingSearchBar';
import { UiEmptyState } from '../ui/Surface';
import type { CommunityTabProps } from './types';
import {
  EmptyState, ListRow, Pagination, RowsSkeleton, SectionCard, formatDate,
} from './CommunityShared';

const PAGE_SIZE = 25;

export function CommunityEventsTab({ context, scope }: CommunityTabProps) {
  const { t } = useLanguage();
  const [timeframe, setTimeframe] = useState<'all' | 'upcoming' | 'past'>('all');
  const [search, setSearch] = useState('');
  const [showSearch, setShowSearch] = useState(false);
  const [offset, setOffset] = useState(0);

  // An Organizer has no country scope at all — the RPC ignores these filters and
  // returns exactly the events they are assigned to.
  const isOrganizer = context.role === 'organizer';
  // Any signed-in staffer on this console may create a free event; monetization
  // stays gated on CreateEventPage / the DB trigger for leaders only.
  const canCreateEvent = true;

  const { data, isLoading, error } = useCommunityEvents(
    {
      countryId: isOrganizer ? null : scope.countryId,
      city: scope.city,
      timeframe,
      search: search.trim() || null,
      limit: PAGE_SIZE,
      offset,
    },
    isOrganizer || !!scope.countryId,
  );

  const rows = data ?? [];
  const total = rows[0]?.total_count ?? 0;

  if (!isOrganizer && !scope.countryId) return <UiEmptyState icon={<Calendar size={26} />} title={t('cmSelectCountry')} />;

  return (
    <div className="ui-list-page">
      {canCreateEvent && (
        <section className="ui-card">
          <ListRow to="/eventos/criar" lead={<PlusCircle className="ui-list-icon" aria-hidden="true" />} title={t('createEvent')} />
        </section>
      )}

      <ExpandingSearchBar
        open={showSearch}
        value={search}
        onValueChange={(value) => { setSearch(value); setOffset(0); }}
        onOpenChange={setShowSearch}
        placeholder={t('search')}
        label={t('search')}
        closeLabel={t('close') || 'Close'}
        className="mb-2"
      />
      <PageFilterBar label={t('cmTabEvents')}>
        {(['all', 'upcoming', 'past'] as const).map((value) => (
          <button
            key={value}
            type="button"
            onClick={() => { setTimeframe(value); setOffset(0); }}
            className={filterToggleClassName(timeframe === value)}
          >
            {value === 'all'
              ? t('all')
              : value === 'upcoming'
                ? t('cmTimeframeUpcoming')
                : t('cmTimeframePast')}
          </button>
        ))}
      </PageFilterBar>

      <SectionCard title={t('cmTabEvents')}>
        {isLoading ? (
          <RowsSkeleton rows={4} />
        ) : error ? (
          <EmptyState message={t('cmForbidden')} />
        ) : rows.length === 0 ? (
          <EmptyState message={t('cmNoEvents')} />
        ) : (
          <>
            {rows.map((row) => (
              <ListRow
                key={row.event_id}
                to={`/eventos/${row.event_id}`}
                title={row.title}
                hints={[`${row.city} · ${formatDate(row.event_date)}`]}
              />
            ))}
            <Pagination
              offset={offset}
              limit={PAGE_SIZE}
              total={total}
              onChange={setOffset}
              labels={{
                previous: t('cmPrevious'),
                next: t('cmNext'),
                range: (from, to, n) => `${from}–${to} / ${n}`,
              }}
            />
          </>
        )}
      </SectionCard>
    </div>
  );
}
