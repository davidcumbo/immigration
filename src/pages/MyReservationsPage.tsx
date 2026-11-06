import React, { useMemo } from 'react';
import { Calendar, CalendarClock, ChevronRight, Clock, ExternalLink, MapPin, Ticket } from 'lucide-react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { motion } from 'motion/react';
import { useAuth } from '../lib/AuthContext';
import { useLanguage } from '../lib/LanguageContext';
import { sensitiveQueryOptions } from '../lib/queryOptions';
import { queryKeys } from '../lib/queryKeys';
import { fetchEventReservations, type EventRegistrationRow } from '../lib/eventReservations';
import { useHubBusinessProfile } from '../lib/professionalHub';
import { PageHeader } from '../components/ui/PageHeader';
import '../components/ui/listRows.css';
import { UiEmptyState, UiTabStrip } from '../components/ui/Surface';
import { BookingCardSkeleton } from '../components/ui/Skeleton';
import { AssistantProposalCards, ProposalNoticeLine, useAssistantProposals } from '../components/ai/AssistantProposals';
import { BookingCard } from '../components/booking/BookingCard';
import { useBookingPages } from '../components/booking/useBookings';
import { PanfiloRequestTracker } from '../components/panfilo/PanfiloRequestTracker';

type ReservationsTab = 'upcoming' | 'past' | 'proposals' | 'events';

const TABS: readonly ReservationsTab[] = ['upcoming', 'past', 'proposals', 'events'];

/** The tab the address names, or null when it names none the page has (the old ?tab=approved|pending too). */
function parseTab(value: string | null): ReservationsTab | null {
  return TABS.find((tab) => tab === value) ?? null;
}

/**
 * The customer's own bookings, upcoming and past, the requests for quotes Panfilo.ai sent for them
 * (Propostas), and the events they registered for. A specialist manages the bookings made to them in
 * the Agenda, which this page links to. The tab lives in `?tab=`, and the other parameters are kept
 * as they are.
 */
export function MyReservationsPage() {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const tab = parseTab(params.get('tab')) ?? 'upcoming';
  const business = useHubBusinessProfile();

  const select = (next: ReservationsTab) => {
    const updated = new URLSearchParams(params);
    updated.set('tab', next);
    setParams(updated);
  };

  return (
    <div className="ui-page min-h-screen bg-background pb-20 text-foreground md:pb-10">
      <div className="mx-auto max-w-2xl px-1 sm:px-4">
        <PageHeader
          onBack={() => navigate(-1)}
          title={t('myReservations')}
          subtitle={t('manageYourBookings')}
        />

        {business.data && (
          <div className="ui-card mb-4">
            <Link to="/dashboard?section=schedule" className="ui-list-row">
              <CalendarClock className="ui-list-icon ui-list-icon--accent" aria-hidden="true" />
              <span className="ui-list-main">
                <span className="ui-list-title">{t('reservationsOpenAgenda')}</span>
                <span className="ui-list-desc">{t('reservationsOwnerDesc')}</span>
              </span>
              <ChevronRight className="ui-list-chevron" aria-hidden="true" />
            </Link>
          </div>
        )}

        <UiTabStrip
          label={t('reservationsTabsLabel')}
          value={tab}
          onChange={select}
          tabs={[
            { id: 'upcoming', label: t('reservationsTabUpcoming') },
            { id: 'past', label: t('reservationsTabPast') },
            { id: 'proposals', label: t('reservationsTabProposals') },
            { id: 'events', label: t('reservationsTabEvents') },
          ]}
        />

        <div className="py-6">
          {tab === 'events' ? <EventRows /> : tab === 'proposals' ? <ProposalRows /> : <BookingRows scope={tab} />}
        </div>
      </div>
    </div>
  );
}

/**
 * Modo PANFILO.ai: the requests Panfilo.ai sent for the member and the quotes they received, with the
 * same cards the chat draws for a choice made here — accepting a quote is confirmed on the server's
 * signed card, on this page as in the chat.
 */
function ProposalRows() {
  const { user } = useAuth();
  const proposals = useAssistantProposals({ userId: user?.id });
  return (
    <div className="space-y-4">
      <PanfiloRequestTracker variant="page" onPropose={proposals.propose} />
      <AssistantProposalCards
        proposals={proposals.proposals}
        applying={proposals.applying}
        onApply={(proposal) => void proposals.apply(proposal)}
        onDismiss={proposals.dismiss}
        onReprepare={(proposal, args) => void proposals.reprepare(proposal, args)}
      />
      <ProposalNoticeLine notice={proposals.notice} />
    </div>
  );
}

function BookingRows({ scope }: { scope: 'upcoming' | 'past' }) {
  const { t } = useLanguage();
  const pages = useBookingPages({ as: 'customer', scope });
  const items = useMemo(() => pages.data?.pages.flatMap((page) => page.items) ?? [], [pages.data]);

  if (pages.isPending) {
    return (
      <div className="grid grid-cols-1 gap-4">
        <BookingCardSkeleton />
        <BookingCardSkeleton />
      </div>
    );
  }
  if (pages.isError) {
    return <p role="alert" className="text-sm font-semibold text-error">{t('hubLoadError')}</p>;
  }
  if (items.length === 0) {
    return (
      <UiEmptyState
        className="ui-card--flush"
        icon={<Calendar size={26} />}
        title={t(scope === 'upcoming' ? 'reservationsEmptyUpcoming' : 'reservationsEmptyPast')}
      />
    );
  }
  return (
    <div className="space-y-4">
      <ul className="space-y-4">
        {items.map((item) => (
          <li key={item.id}>
            <BookingCard item={item} variant="customer" />
          </li>
        ))}
      </ul>
      {pages.hasNextPage && (
        <div className="flex justify-center">
          <button
            type="button"
            className="ui-pill"
            disabled={pages.isFetchingNextPage}
            onClick={() => pages.fetchNextPage()}
          >
            {t('bookingsLoadMore')}
          </button>
        </div>
      )}
    </div>
  );
}

/** The events the viewer registered for. They are not bookings, so they keep their own query and card. */
function EventRows() {
  const { t } = useLanguage();
  const { user } = useAuth();
  const viewerId = user?.id ?? '';
  const registrations = useQuery({
    ...sensitiveQueryOptions(),
    queryKey: queryKeys.bookings.eventReservations(viewerId),
    queryFn: () => fetchEventReservations(viewerId),
    enabled: !!viewerId,
  });

  if (registrations.isPending) {
    return (
      <div className="grid grid-cols-1 gap-4">
        <BookingCardSkeleton />
      </div>
    );
  }
  if (registrations.isError) {
    return <p role="alert" className="text-sm font-semibold text-error">{t('hubLoadError')}</p>;
  }
  if (registrations.data.length === 0) {
    return (
      <UiEmptyState
        className="ui-card--flush"
        icon={<Ticket size={26} />}
        title={t('reservationsEmptyEvents')}
      />
    );
  }
  return (
    <div className="grid grid-cols-1 gap-4">
      {registrations.data.map((registration, index) => (
        <EventReservationCard key={registration.id} registration={registration} index={index} />
      ))}
    </div>
  );
}

/**
 * A signed-in user's own event reservation. It does not draw the QR code: EventDetailPage already
 * generates it once the registration is confirmed, so the card links there.
 */
function EventReservationCard({ registration, index }: { registration: EventRegistrationRow; index: number }) {
  const { t } = useLanguage();
  const event = registration.event;
  const statusLabel =
    registration.status === 'presente' ? t('statusPresente')
    : registration.status === 'inscrito' ? t('statusInscrito')
    : t('evRequestPending');

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: index * 0.05 }}
      className="bg-surface border border-border rounded-sm overflow-hidden hover:border-accent/30 transition-all group p-6 flex flex-col md:flex-row md:items-center justify-between gap-6"
    >
      <div className="flex items-center gap-4 min-w-0">
        <div className="w-16 h-16 rounded-sm bg-accent/10 border border-accent/20 flex items-center justify-center shrink-0">
          <Ticket size={22} className="text-accent" />
        </div>
        <div className="min-w-0">
          <h4 className="text-sm font-semibold text-foreground group-hover:text-accent transition-colors truncate">
            {event?.title || t('eventReservation')}
          </h4>
          {event?.city && (
            <p className="text-xs font-semibold text-muted-foreground mt-1 flex items-center gap-1">
              <MapPin size={11} className="shrink-0" />
              {event.city}{event.countries?.name ? `, ${event.countries.name}` : ''}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-3 mt-2">
            <span className="text-xs px-2.5 py-1 rounded-sm font-semibold border bg-accent/10 text-accent border-accent/20">
              {statusLabel}
            </span>
          </div>
        </div>
      </div>

      <div className="flex flex-col md:items-end gap-4">
        {event && (
          <div className="flex items-center gap-4 bg-surface-2/30 px-4 py-2.5 rounded-sm border border-border">
            <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <Calendar size={14} className="text-accent" />
              <span>{event.event_date}</span>
            </div>
            <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <Clock size={14} className="text-accent" />
              <span>{event.start_time}</span>
            </div>
          </div>
        )}

        <Link
          to={`/eventos/${registration.event_id}`}
          className="flex-1 md:flex-none flex items-center justify-center gap-2 px-4 py-3 bg-cta hover:opacity-95 text-cta-foreground rounded-sm text-sm font-semibold transition-all"
        >
          <ExternalLink size={12} />
          {t('viewEventReservation')}
        </Link>
      </div>
    </motion.div>
  );
}
