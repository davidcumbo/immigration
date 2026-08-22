import React, { useState } from 'react';
import { ArrowRight, Calendar, CalendarDays, MapPin, PlusCircle } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useLanguage } from '../../lib/LanguageContext';
import { useCommunityEvents } from '../../hooks/queries/useCommunityManagement';
import { PageFilterBar, filterToggleClassName } from '../ui/PageFilters';
import { Skeleton } from '../ui/Skeleton';
import type { CommunityTabProps } from './types';
import {
  EmptyState, Pagination, SectionCard, formatDate, primaryButtonClass,
} from './CommunityShared';

const PAGE_SIZE = 25;

export function CommunityEventsTab({ context, scope }: CommunityTabProps) {
  const { t } = useLanguage();
  const [timeframe, setTimeframe] = useState<'all' | 'upcoming' | 'past'>('all');
  const [search, setSearch] = useState('');
  const [offset, setOffset] = useState(0);

  // An Organizer has no country scope at all — the RPC ignores these filters and
  // returns exactly the events they are assigned to.
  const isOrganizer = context.role === 'organizer';
  const canCreateEvent =
    context.role === 'global_admin' ||
    context.role === 'country_leader' ||
    context.role === 'city_leader';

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

  if (!isOrganizer && !scope.countryId) return <EmptyState message={t('cmSelectCountry')} />;

  return (
    <div className="space-y-6">
      {canCreateEvent && (
        <div className="flex justify-end">
          <Link to="/eventos/criar" className={primaryButtonClass}>
            <PlusCircle size={14} />
            {t('createEvent')}
          </Link>
        </div>
      )}

      <PageFilterBar
        label={t('cmTabEvents')}
        searchValue={search}
        onSearchChange={(value) => { setSearch(value); setOffset(0); }}
        searchPlaceholder={t('search')}
        className="mb-6"
      >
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

      <SectionCard title={t('cmTabEvents')} icon={<Calendar size={16} className="text-accent shrink-0" />}>
        {isLoading ? (
          <div className="p-4 space-y-3">
            {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-12 w-full" />)}
          </div>
        ) : error ? (
          <EmptyState message={t('cmForbidden')} />
        ) : rows.length === 0 ? (
          <EmptyState message={t('cmNoEvents')} />
        ) : (
          <>
            <div className="space-y-2 p-1 sm:p-4">
              {rows.map((row) => (
                <Link
                  key={row.event_id}
                  to={`/eventos/${row.event_id}`}
                  className="group flex min-w-0 items-center gap-3 rounded-sm border border-border bg-surface-2/30 p-3 transition-colors hover:border-accent sm:p-4"
                >
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-sm border border-accent/25 bg-accent/10 text-accent">
                    <CalendarDays size={19} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <h3 className="truncate text-sm font-bold text-foreground transition-colors group-hover:text-accent sm:text-base">
                      {row.title}
                    </h3>
                    <p className="mt-1 flex min-w-0 items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                      <MapPin size={12} className="shrink-0 text-accent" />
                      <span className="truncate">{row.city}</span>
                      <span aria-hidden="true">·</span>
                      <span className="shrink-0">{formatDate(row.event_date)}</span>
                    </p>
                  </div>
                  <ArrowRight size={17} className="shrink-0 text-muted-foreground transition-colors group-hover:text-accent" />
                </Link>
              ))}
            </div>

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
