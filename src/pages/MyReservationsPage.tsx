import React, { useState } from 'react';
import { Calendar, Clock, MapPin, Ticket, MessageCircle, ExternalLink, Trash2 as CancelIcon, ArrowLeft, Search, CheckCircle, XCircle, AlertCircle } from 'lucide-react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/AuthContext';
import { sensitiveQueryOptions } from '../lib/queryOptions';
import { queryKeys } from '../lib/queryKeys';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { bookingErrorMessageKey } from '../lib/bookings';
import { cn } from '../lib/utils';
import { motion } from 'motion/react';
import { BookingCardSkeleton } from '../components/ui/Skeleton';
import { PageHeader } from '../components/ui/PageHeader';
import { PageFilterBar } from '../components/ui/PageFilters';
import { JoinSessionButton } from '../components/mentoring/JoinSessionButton';

export function MyReservationsPage() {
  const [searchTerm, setSearchTerm] = useState('');
  const [searchParams, setSearchParams] = useSearchParams();
  const [activeTab, setActiveTab] = useState<'approved' | 'pending'>((searchParams.get('tab') as 'approved' | 'pending') || 'pending');
  const { t } = useLanguage();
  const { addToast } = useToast();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  // Session comes from AuthContext, the platform's one source of truth for it
  // (see AuthContext.tsx) — not fetched again here. This page used to run its
  // own `['session']` query duplicating that state, with a redirect to /auth
  // fired as a side effect INSIDE the queryFn: a function React Query can
  // re-invoke on a retry or a refetch, which could re-navigate a page the
  // visitor is legitimately still on. It was also unreachable in practice —
  // App.tsx's route for this page already guards on `session` and renders
  // <Navigate to="/auth"> before this component ever mounts otherwise.
  const { session } = useAuth();

  // Fetch Business Profile
  const { data: businessProfile } = useQuery({
    ...sensitiveQueryOptions(),
    queryKey: queryKeys.business.profile(session?.user?.id ?? ''),
    queryFn: async () => {
      if (!session?.user?.id) return null;
      const { data } = await supabase
        .from('business_profiles')
        .select('*')
        .eq('owner_id', session.user.id)
        .single();
      return data;
    },
    enabled: !!session?.user?.id
  });

  // Fetch Bookings
  const { data: businessBookings = [], isLoading: loading } = useQuery({
    ...sensitiveQueryOptions(),
    queryKey: queryKeys.bookings.forBusiness(businessProfile?.id ?? ''),
    queryFn: async () => {
      if (!businessProfile?.id) return [];
      const { data, error } = await supabase
        .from('bookings')
        .select(`
          *,
          user:profiles(id, full_name, avatar_url),
          service:services(id, title, price, currency)
        `)
        .eq('business_id', businessProfile.id)
        .order('booking_date', { ascending: false });

      if (error) throw error;
      return data || [];
    },
    enabled: !!businessProfile?.id
  });

  // Fetch the user's OWN event reservations — separate from the block above,
  // which is the business side (a specialist managing requests made TO them).
  // This is the customer side: events this account registered to attend.
  const { data: eventRegistrations = [], isLoading: loadingEventRegistrations } = useQuery({
    ...sensitiveQueryOptions(),
    queryKey: queryKeys.bookings.eventReservations(session?.user?.id),
    queryFn: async () => {
      if (!session?.user?.id) return [];
      const { data, error } = await supabase
        .from('event_participants')
        .select(`
          id, event_id, status, registered_at,
          event:events(id, title, event_date, start_time, city, countries(name))
        `)
        .eq('user_id', session.user.id)
        .order('registered_at', { ascending: false });

      if (error) throw error;
      return data || [];
    },
    enabled: !!session?.user?.id
  });

  // Mutation: Update Status
  const updateStatusMutation = useMutation({
    mutationFn: async ({ id, status }: { id: string, status: 'approved' | 'rejected' }) => {
      const { error } = await supabase
        .from('bookings')
        .update({ status })
        .eq('id', id);
      if (error) throw error;
      // Note: Notification is now handled by Postgres Trigger!
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.bookings.forBusiness(businessProfile?.id ?? '') });
    },
    onError: (err) => {
      console.error('Error updating status:', err);
      addToast(t(bookingErrorMessageKey(err, 'errorUpdatingStatus')), 'error');
    }
  });

  // Mutation: Cancel Booking
  const cancelBookingMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from('bookings')
        .delete()
        .eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.bookings.forBusiness(businessProfile?.id ?? '') });
    },
    onError: (err) => {
      console.error('Error cancelling booking:', err);
      addToast(t('errorCancellingBooking'), 'error');
    }
  });

  const handleUpdateStatus = (id: string, status: 'approved' | 'rejected') => {
    updateStatusMutation.mutate({ id, status });
  };

  const handleCancelBooking = (id: string) => {
    if (!confirm(t('confirmCancelBooking'))) return;
    cancelBookingMutation.mutate(id);
  };

  const filteredBookings = businessBookings
    .filter((booking: any) => booking.status === activeTab)
    .filter((booking: any) =>
      booking.user?.full_name?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      booking.service?.title?.toLowerCase().includes(searchTerm.toLowerCase())
    );

  // Maps an event_participants status onto this page's two tabs. 'rejeitado'/
  // 'cancelou'/'nao_compareceu' map to neither and are left out of both — the
  // same gap the specialist bookings above already have for 'rejected', which
  // never shows on this page either.
  const EVENT_STATUS_TAB: Record<string, 'approved' | 'pending'> = {
    inscrito: 'approved',
    presente: 'approved',
    pendente: 'pending',
  };

  const filteredEventRegistrations = eventRegistrations
    .filter((reg: any) => EVENT_STATUS_TAB[reg.status] === activeTab)
    .filter((reg: any) =>
      reg.event?.title?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      reg.event?.city?.toLowerCase().includes(searchTerm.toLowerCase())
    );

  return (
    <div className="ui-page min-h-screen bg-background pb-20 md:pb-10 text-foreground">
      {/* Header */}
      <div className="bg-background">
        <div className="max-w-4xl mx-auto px-1 sm:px-4">
          <PageHeader
            onBack={() => navigate(-1)}
            icon={<Calendar className="text-accent shrink-0" size={28} />}
            title={t('bookings')}
          />
          <p className="text-sm font-semibold text-muted-foreground mb-6">{t('manageYourBookings')}</p>

          <PageFilterBar
            searchValue={searchTerm}
            onSearchChange={setSearchTerm}
            searchPlaceholder={t('search') || 'Pesquisar'}
            className="mb-6"
          />

          {/* Previously gated on `businessProfile` alone — fine while this page
              only showed a specialist's own bookings, but event reservations
              apply to any signed-in user, business or not. Without this, a
              regular user had no way to switch to the Pedidos tab short of
              typing ?tab=pending in the URL by hand. */}
          {(businessProfile || eventRegistrations.length > 0) && (
            <div className="flex items-center gap-1 overflow-x-auto scrollbar-hide border-b border-border">
              {([
                { id: 'approved', label: t('confirmedBookings'), icon: CheckCircle },
                { id: 'pending', label: t('bookingRequests'), icon: Clock },
              ] as { id: typeof activeTab; label: string; icon: typeof CheckCircle }[]).map((tab) => (
                <button
                  key={tab.id}
                  onClick={() => {
                    setActiveTab(tab.id);
                    setSearchParams({ tab: tab.id });
                  }}
                  className={cn(
                    "shrink-0 flex items-center gap-2 px-4 py-3 text-xs font-semibold border-b-2 -mb-px transition-colors whitespace-nowrap",
                    activeTab === tab.id
                      ? "border-accent text-accent"
                      : "border-transparent text-muted-foreground hover:text-foreground"
                  )}
                >
                  <tab.icon size={14} />
                  {tab.label}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="max-w-4xl mx-auto px-1 sm:px-4 py-8">
        {loading || loadingEventRegistrations ? (
          <div className="grid grid-cols-1 gap-4">
            <BookingCardSkeleton />
            <BookingCardSkeleton />
          </div>
        ) : filteredBookings.length === 0 && filteredEventRegistrations.length === 0 ? (
          <div className="text-center py-20 bg-surface border border-border rounded-sm">
            <div className="w-16 h-16 bg-accent/10 border border-accent/20 rounded-sm flex items-center justify-center mx-auto mb-6">
              <Calendar size={28} className="text-accent" />
            </div>
            <h3 className="text-sm font-semibold text-foreground mb-2">
              {activeTab === 'approved' ? t('noBookings') : t('noRequests')}
            </h3>
            <p className="text-sm text-muted-foreground max-w-xs mx-auto font-semibold opacity-80 leading-relaxed">
              {activeTab === 'approved'
                ? t('noConfirmedBookingsDesc')
                : t('noPendingRequestsDesc')}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4">
            {filteredEventRegistrations.map((registration: any, index: number) => (
              <EventReservationCard
                key={registration.id}
                registration={registration}
                index={index}
                t={t}
              />
            ))}
            {filteredBookings.map((booking: any, index: number) => (
              <BookingCard
                key={booking.id}
                booking={booking}
                index={filteredEventRegistrations.length + index}
                activeTab="business"
                onUpdateStatus={handleUpdateStatus}
                onCancel={handleCancelBooking}
                t={t}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function BookingCard({ booking, index, activeTab, onUpdateStatus, onCancel, t }: any) {
  return (
    <motion.div 
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: index * 0.05 }}
      className="bg-surface border border-border rounded-sm overflow-hidden hover:border-accent/30 transition-all group p-6 flex flex-col gap-6"
    >
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div className="flex items-center gap-4">
          <div className="w-16 h-16 rounded-sm bg-surface-2 border border-border overflow-hidden shrink-0">
            {activeTab === 'my' ? (
              booking.business?.logo_url ? (
                <img src={booking.business.logo_url} alt="" className="w-full h-full object-cover" />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-lg font-semibold text-muted-foreground">
                  {booking.business?.business_name?.charAt(0)}
                </div>
              )
            ) : (
              booking.user?.avatar_url ? (
                <img src={booking.user.avatar_url} alt="" className="w-full h-full object-cover" />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-lg font-semibold text-muted-foreground">
                  {booking.user?.full_name?.charAt(0)}
                </div>
              )
            )}
          </div>
          <div>
            <h4 className="text-sm font-semibold text-foreground group-hover:text-accent transition-colors">
              {activeTab === 'my' ? booking.business?.business_name : booking.user?.full_name}
            </h4>
            <p className="text-xs font-semibold text-muted-foreground mt-1">{booking.service?.title}</p>
            <div className="flex flex-wrap items-center gap-3 mt-2">
              <span className={cn(
                "text-xs px-2.5 py-1 rounded-sm font-semibold border",
                booking.status === 'approved' && "bg-accent/10 text-accent border-accent/20",
                booking.status === 'pending' && "bg-accent/10 text-accent border-accent/20",
                booking.status === 'rejected' && "bg-accent/10 text-accent border-accent/20"
              )}>
                {booking.status === 'approved' ? t('confirmed') : 
                 booking.status === 'rejected' ? t('rejected') : t('pending')}
              </span>
              <span className="text-sm text-muted-foreground font-semibold opacity-75">
                ID: #{booking.id.slice(0, 8).toUpperCase()}
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-col md:items-end gap-4">
          <div className="flex items-center gap-4 bg-surface-2/30 px-4 py-2.5 rounded-sm border border-border">
            <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <Calendar size={14} className="text-accent" />
              <span>{booking.booking_date}</span>
            </div>
            <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <Clock size={14} className="text-accent" />
              <span>{booking.booking_time}</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 w-full md:w-auto">
            {activeTab === 'my' ? (
              <>
                <Link 
                  to={`/specialists/${booking.business?.id}`}
                  className="flex-1 md:flex-none flex items-center justify-center gap-2 px-4 py-3 bg-surface hover:bg-surface-2 border border-border rounded-sm text-sm font-semibold transition-colors text-foreground"
                >
                  <ExternalLink size={12} />
                  {t('viewBusiness')}
                </Link>

                {booking.status === 'approved' && (
                  <Link 
                    to={`/messages?type=user&id=${booking.business?.owner_id}`}
                    className="flex-1 md:flex-none flex items-center justify-center gap-2 px-4 py-3 bg-cta hover:opacity-95 text-cta-foreground rounded-sm text-sm font-semibold transition-all"
                  >
                    <MessageCircle size={12} />
                    {t('messageBusiness')}
                  </Link>
                )}
                
                {booking.status === 'pending' && (
                  <button 
                    onClick={() => onCancel(booking.id)}
                    className="flex-1 md:flex-none flex items-center justify-center gap-2 px-4 py-3 bg-accent/10 hover:bg-accent/20 border border-accent/20 text-accent rounded-sm text-sm font-semibold transition-colors"
                  >
                    <CancelIcon size={12} />
                    {t('cancelBooking')}
                  </button>
                )}
              </>
            ) : (
              <>
                {booking.status === 'pending' && (
                  <>
                    <button 
                      onClick={() => onUpdateStatus(booking.id, 'approved')}
                      className="flex-1 md:flex-none px-5 py-3 bg-cta border border-accent/20 text-cta-foreground font-semibold rounded-sm text-sm hover:opacity-90 transition-all"
                    >
                      {t('approve')}
                    </button>
                    <button 
                      onClick={() => onUpdateStatus(booking.id, 'rejected')}
                      className="flex-1 md:flex-none px-5 py-3 bg-accent/10 hover:bg-accent/20 border border-accent/20 text-accent font-semibold rounded-sm text-sm transition-all"
                    >
                      {t('reject')}
                    </button>
                  </>
                )}
                {booking.status === 'approved' && <JoinSessionButton bookingId={booking.id} fill />}
                <Link
                  to={`/messages?type=user&id=${booking.user_id}`}
                  className="flex-1 md:flex-none flex items-center justify-center gap-2 px-4 py-3 bg-surface hover:bg-surface-2 border border-border rounded-sm text-sm font-semibold transition-colors text-foreground"
                >
                  <MessageCircle size={12} />
                  {t('message')}
                </Link>
              </>
            )}
          </div>
        </div>
      </div>

      {activeTab === 'my' && booking.status === 'rejected' && (
        <div className="pt-4 border-t border-border flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-2 text-xs text-accent font-semibold bg-accent/5 px-3 py-2 rounded-sm border border-accent/10">
            <AlertCircle size={12} />
            <span>{t('specialistUnavailable')}</span>
            <Link to="/specialists" className="text-foreground hover:text-accent underline ml-1">{t('viewOtherSpecialists')}</Link>
          </div>
          <button 
            onClick={() => onCancel(booking.id)}
            className="flex items-center justify-center gap-2 px-4 py-3 bg-accent/10 hover:bg-accent/20 border border-accent/20 text-accent rounded-sm text-sm font-semibold transition-colors"
          >
            <CancelIcon size={12} />
            {t('deleteBookingBtn')}
          </button>
        </div>
      )}
    </motion.div>
  );
}

/**
 * A signed-in user's own event reservation. Deliberately does not reimplement
 * the QR code here — EventDetailPage already generates it (the `my_event_qr`
 * RPC + the `qrcode` package) the moment `registration.status === 'inscrito'`,
 * so "View reservation" links straight to `/eventos/:id`, where all of that —
 * date, venue, contribution, calendar export, and the QR itself — already
 * renders. Forking a second QR renderer here would just be two places to keep
 * in sync with the check-in flow in EventManagePage.
 */
function EventReservationCard({ registration, index, t }: any) {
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
