import React, { useState } from 'react';
import { Calendar, Clock, MessageCircle, ExternalLink, Trash2 as CancelIcon, Loader2, ArrowLeft, Search, CheckCircle, XCircle, AlertCircle } from 'lucide-react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '../lib/supabase';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { cn } from '../lib/utils';
import { motion } from 'motion/react';
import { BookingCardSkeleton } from '../components/ui/Skeleton';

export function MyReservationsPage() {
  const [searchTerm, setSearchTerm] = useState('');
  const [searchParams, setSearchParams] = useSearchParams();
  const [activeTab, setActiveTab] = useState<'approved' | 'pending'>((searchParams.get('tab') as 'approved' | 'pending') || 'pending');
  const { t } = useLanguage();
  const { addToast } = useToast();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  // Fetch Session
  const { data: session } = useQuery({
    queryKey: ['session'],
    queryFn: async () => {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) navigate('/auth');
      return session;
    }
  });

  // Fetch Business Profile
  const { data: businessProfile } = useQuery({
    queryKey: ['businessProfile', session?.user?.id],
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
    queryKey: ['bookings', businessProfile?.id],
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
      queryClient.invalidateQueries({ queryKey: ['bookings'] });
    },
    onError: (err) => {
      console.error('Error updating status:', err);
      addToast(t('errorUpdatingStatus'), 'error');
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
      queryClient.invalidateQueries({ queryKey: ['bookings'] });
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

  if (loading) {
    return (
      <div className="min-h-screen bg-background px-4 py-8 text-foreground flex items-center justify-center">
        <Loader2 className="animate-spin text-accent" size={32} />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background pb-20 md:pb-10 text-foreground">
      {/* Header */}
      <div className="bg-background/80 border-b border-border sticky top-16 z-20 backdrop-blur-md">
        <div className="max-w-4xl mx-auto px-4 py-4">
          <div className="hidden md:flex flex-col gap-2 mb-4">
            <div className="flex items-center gap-3">
              <button
                onClick={() => navigate(-1)}
                className="w-8 h-8 shrink-0 flex items-center justify-center rounded-sm hover:bg-foreground/5 transition-colors text-slate-400 hover:text-foreground"
              >
                <ArrowLeft size={24} />
              </button>
              <Calendar className="text-accent shrink-0" size={28} />
              <h1 className="text-base font-semibold text-foreground translate-y-[8px]">{t('bookings')}</h1>
            </div>
            <p className="text-sm text-muted-foreground font-semibold ml-11">{t('manageYourBookings')}</p>
          </div>

          <div className="relative mb-4">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground" size={14} />
            <input 
              type="text"
              placeholder={t('search')?.toUpperCase()}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full bg-surface border border-border rounded-sm py-3 pl-10 pr-4 text-xs font-semibold placeholder-muted-foreground text-foreground focus:outline-none focus:border-accent/50 transition-all"
            />
          </div>

          {businessProfile && (
            <div className="flex items-center gap-2 p-1 bg-surface border border-border rounded-sm">
              <button 
                onClick={() => {
                  setActiveTab('approved');
                  setSearchParams({ tab: 'approved' });
                }}
                className={cn(
                  "flex-1 py-3 text-sm font-semibold rounded-sm transition-all",
                  activeTab === 'approved' ? "bg-accent text-accent-foreground" : "text-muted-foreground hover:text-foreground"
                )}
              >
                {t('confirmedBookings')}
              </button>
              <button 
                onClick={() => {
                  setActiveTab('pending');
                  setSearchParams({ tab: 'pending' });
                }}
                className={cn(
                  "flex-1 py-3 text-sm font-semibold rounded-sm transition-all",
                  activeTab === 'pending' ? "bg-accent text-accent-foreground" : "text-muted-foreground hover:text-foreground"
                )}
              >
                {t('bookingRequests')}
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="max-w-4xl mx-auto px-1 sm:px-4 py-8">
        {filteredBookings.length === 0 ? (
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
            {filteredBookings.map((booking: any, index: number) => (
              <BookingCard 
                key={booking.id} 
                booking={booking} 
                index={index} 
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
                    className="flex-1 md:flex-none flex items-center justify-center gap-2 px-4 py-3 bg-accent hover:opacity-95 text-accent-foreground rounded-sm text-sm font-semibold transition-all"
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
                      className="flex-1 md:flex-none px-5 py-3 bg-accent border border-accent/20 text-accent-foreground font-semibold rounded-sm text-sm hover:opacity-90 transition-all"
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
