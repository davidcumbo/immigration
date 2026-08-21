import React, { useState } from 'react';
import { Calendar, QrCode } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useLanguage } from '../../lib/LanguageContext';
import {
  useCommunityEventParticipants,
  useCommunityEvents,
} from '../../hooks/queries/useCommunityManagement';
import { PageFilterBar, filterToggleClassName } from '../ui/PageFilters';
import { Skeleton } from '../ui/Skeleton';
import { CommunityModal } from './CommunityModal';
import type { CommunityTabProps } from './types';
import {
  Badge, EmptyState, MobileList, Pagination, ResponsiveTable, SectionCard,
  displayName, formatDate, formatDateTime, secondaryButtonClass,
} from './CommunityShared';

const PAGE_SIZE = 25;

export function CommunityEventsTab({ context, scope }: CommunityTabProps) {
  const { t } = useLanguage();
  const [timeframe, setTimeframe] = useState<'upcoming' | 'past'>('upcoming');
  const [search, setSearch] = useState('');
  const [offset, setOffset] = useState(0);
  const [openEvent, setOpenEvent] = useState<{ id: string; title: string } | null>(null);

  // An Organizer has no country scope at all — the RPC ignores these filters and
  // returns exactly the events they are assigned to.
  const isOrganizer = context.role === 'organizer';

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
      <PageFilterBar
        label={t('cmTabEvents')}
        searchValue={search}
        onSearchChange={(value) => { setSearch(value); setOffset(0); }}
        searchPlaceholder={t('search')}
        className="mb-0"
      >
        {(['upcoming', 'past'] as const).map((value) => (
          <button
            key={value}
            type="button"
            onClick={() => { setTimeframe(value); setOffset(0); }}
            className={filterToggleClassName(timeframe === value)}
          >
            {value === 'upcoming' ? t('cmTimeframeUpcoming') : t('cmTimeframePast')}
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
            <ResponsiveTable
              head={
                <>
                  <th className="px-6 py-3">{t('title')}</th>
                  <th className="px-6 py-3">{t('city')}</th>
                  <th className="px-6 py-3">{t('date') || t('cmPeriod')}</th>
                  <th className="px-6 py-3">{t('cmOrganizerLabel')}</th>
                  <th className="px-6 py-3 text-right">{t('cmConfirmedParticipants')}</th>
                  <th className="px-6 py-3 text-right">{t('cmQrAttendances')}</th>
                  <th className="px-6 py-3 text-right">{t('cmAttendanceRate')}</th>
                  <th className="px-6 py-3 text-right">&nbsp;</th>
                </>
              }
            >
              {rows.map((row) => (
                <tr key={row.event_id}>
                  <td className="px-6 py-4 text-sm font-semibold text-foreground">
                    <Link to={`/eventos/${row.event_id}`} className="hover:text-accent transition-colors">
                      {row.title}
                    </Link>
                  </td>
                  <td className="px-6 py-4 text-sm font-semibold text-muted-foreground">{row.city}</td>
                  <td className="px-6 py-4 text-xs font-bold text-muted-foreground">{formatDate(row.event_date)}</td>
                  <td className="px-6 py-4 text-sm font-semibold text-muted-foreground">{row.organizer_name || '—'}</td>
                  <td className="px-6 py-4 text-sm font-semibold text-foreground text-right">{row.confirmed_participants}</td>
                  <td className="px-6 py-4 text-sm font-semibold text-accent text-right">{row.qr_attendances}</td>
                  <td className="px-6 py-4 text-sm font-semibold text-foreground text-right">
                    {row.attendance_rate === null ? '—' : `${row.attendance_rate}%`}
                  </td>
                  <td className="px-6 py-4 text-right">
                    <button
                      type="button"
                      onClick={() => setOpenEvent({ id: row.event_id, title: row.title })}
                      className={secondaryButtonClass}
                    >
                      {t('cmViewParticipants')}
                    </button>
                  </td>
                </tr>
              ))}
            </ResponsiveTable>

            <MobileList>
              {rows.map((row) => (
                <button
                  key={row.event_id}
                  type="button"
                  onClick={() => setOpenEvent({ id: row.event_id, title: row.title })}
                  className="w-full text-left p-4 space-y-1.5 active:bg-foreground/[0.03] transition-colors"
                >
                  <p className="text-sm font-semibold text-foreground truncate">{row.title}</p>
                  <p className="text-xs font-bold text-muted-foreground">
                    {row.city} · {formatDate(row.event_date)}
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    <Badge tone="muted">{t('cmConfirmedParticipants')}: {row.confirmed_participants}</Badge>
                    <Badge tone="accent"><QrCode size={11} /> {row.qr_attendances}</Badge>
                  </div>
                </button>
              ))}
            </MobileList>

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

      {openEvent && (
        <ParticipantsModal
          eventId={openEvent.id}
          title={openEvent.title}
          onClose={() => setOpenEvent(null)}
        />
      )}
    </div>
  );
}

function ParticipantsModal({
  eventId,
  title,
  onClose,
}: {
  eventId: string;
  title: string;
  onClose: () => void;
}) {
  const { t } = useLanguage();
  const [status, setStatus] = useState<string>('');
  const { data, isLoading, error } = useCommunityEventParticipants(eventId, status || null);
  const rows = data ?? [];

  const statusLabel = (value: string) =>
    value === 'inscrito' ? t('statusInscrito') :
    value === 'presente' ? t('statusPresente') :
    value === 'cancelou' ? t('statusCancelou') : t('statusNaoCompareceu');

  return (
    <CommunityModal title={title} onClose={onClose} wide>
      <div className="space-y-4">
        <div className="flex flex-wrap gap-2">
          {['', 'inscrito', 'presente', 'nao_compareceu', 'cancelou'].map((value) => (
            <button
              key={value || 'all'}
              type="button"
              onClick={() => setStatus(value)}
              className={filterToggleClassName(status === value)}
            >
              {value ? statusLabel(value) : t('all')}
            </button>
          ))}
        </div>

        {isLoading ? (
          <div className="space-y-2">
            {Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-10 w-full" />)}
          </div>
        ) : error ? (
          <EmptyState message={t('cmForbidden')} />
        ) : rows.length === 0 ? (
          <EmptyState message={t('noResultsForFilter')} />
        ) : (
          <div className="border border-border rounded-sm divide-y divide-border">
            {/* The RPC behind this list never returns the QR secret — only the
                attendance state the existing check-in flow already recorded. */}
            {rows.map((row) => (
              <div key={row.registration_id} className="p-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-foreground truncate">{displayName(row)}</p>
                  <p className="text-xs font-bold text-muted-foreground">
                    {row.checkin_at ? formatDateTime(row.checkin_at) : formatDateTime(row.registered_at)}
                  </p>
                </div>
                <Badge tone={row.status === 'presente' ? 'accent' : 'muted'}>
                  {statusLabel(row.status)}
                </Badge>
              </div>
            ))}
          </div>
        )}
      </div>
    </CommunityModal>
  );
}
