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
      <div className="min-h-screen bg-[#0a0a0b] px-4 py-8 text-white flex items-center justify-center">
        <Loader2 className="animate-spin text-[#1d9bf0]" size={32} />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#0a0a0b] pb-20 md:pb-10 text-white">
      {/* Header */}
      <div className="bg-[#0a0a0b]/80 border-b border-[#343536] sticky top-16 z-20 backdrop-blur-md">
        <div className="max-w-4xl mx-auto px-4 py-4">
          <div className="flex items-center gap-4 mb-4">
            <button 
              onClick={() => navigate(-1)}
              className="p-3 bg-[#1a1a1b] border border-[#343536] hover:bg-[#272729] rounded-sm text-white transition-colors flex items-center justify-center"
            >
              <ArrowLeft size={16} />
            </button>
            <div>
              <h1 className="text-[15px] font-black tracking-widest uppercase italic text-white mb-0.5">{t('bookings')}</h1>
              <p className="text-[10px] text-[#818384] font-black uppercase tracking-widest opacity-85 italic">{t('manageYourBookings')}</p>
            </div>
          </div>

          <div className="relative mb-4">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#818384]" size={14} />
            <input 
              type="text"
              placeholder={t('search')?.toUpperCase()}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full bg-[#1a1a1b] border border-[#343536] rounded-sm py-3 pl-10 pr-4 text-xs font-black uppercase tracking-widest italic placeholder-[#818384] text-white focus:outline-none focus:border-[#1d9bf0]/50 transition-all"
            />
          </div>

          {businessProfile && (
            <div className="flex items-center gap-2 p-1 bg-[#1a1a1b] border border-[#343536] rounded-sm">
              <button 
                onClick={() => {
                  setActiveTab('approved');
                  setSearchParams({ tab: 'approved' });
                }}
                className={cn(
                  "flex-1 py-3 text-[10px] font-black uppercase tracking-widest rounded-sm transition-all italic",
                  activeTab === 'approved' ? "bg-[#1d9bf0] text-black" : "text-[#818384] hover:text-black"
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
                  "flex-1 py-3 text-[10px] font-black uppercase tracking-widest rounded-sm transition-all italic",
                  activeTab === 'pending' ? "bg-[#1d9bf0] text-black" : "text-[#818384] hover:text-black"
                )}
              >
                {t('bookingRequests')}
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="max-w-4xl mx-auto px-4 py-8">
        {filteredBookings.length === 0 ? (
          <div className="text-center py-20 bg-[#1a1a1b] border border-[#343536] rounded-sm">
            <div className="w-16 h-16 bg-[#1d9bf0]/10 border border-[#1d9bf0]/20 rounded-sm flex items-center justify-center mx-auto mb-6">
              <Calendar size={28} className="text-[#1d9bf0]" />
            </div>
            <h3 className="text-sm font-black uppercase tracking-widest italic text-white mb-2">
              {activeTab === 'approved' ? t('noBookings') : t('noRequests')}
            </h3>
            <p className="text-[10px] text-[#818384] max-w-xs mx-auto uppercase tracking-widest font-black italic opacity-80 leading-relaxed">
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
      className="bg-[#1a1a1b] border border-[#343536] rounded-sm overflow-hidden hover:border-[#1d9bf0]/30 transition-all group p-6 flex flex-col gap-6"
    >
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div className="flex items-center gap-4">
          <div className="w-16 h-16 rounded-sm bg-[#272729] border border-[#343536] overflow-hidden shrink-0">
            {activeTab === 'my' ? (
              booking.business?.logo_url ? (
                <img src={booking.business.logo_url} alt="" className="w-full h-full object-cover" />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-lg font-black text-[#818384]">
                  {booking.business?.business_name?.charAt(0)}
                </div>
              )
            ) : (
              booking.user?.avatar_url ? (
                <img src={booking.user.avatar_url} alt="" className="w-full h-full object-cover" />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-lg font-black text-[#818384]">
                  {booking.user?.full_name?.charAt(0)}
                </div>
              )
            )}
          </div>
          <div>
            <h4 className="text-sm font-black italic uppercase tracking-widest text-white group-hover:text-[#1d9bf0] transition-colors">
              {activeTab === 'my' ? booking.business?.business_name : booking.user?.full_name}
            </h4>
            <p className="text-xs font-black italic uppercase tracking-wider text-[#818384] mt-1">{booking.service?.title}</p>
            <div className="flex flex-wrap items-center gap-3 mt-2">
              <span className={cn(
                "text-[8px] uppercase tracking-widest px-2.5 py-1 rounded-sm font-black border italic",
                booking.status === 'approved' && "bg-[#1d9bf0]/10 text-[#1d9bf0] border-[#1d9bf0]/20",
                booking.status === 'pending' && "bg-[#1d9bf0]/10 text-[#1d9bf0] border-[#1d9bf0]/20",
                booking.status === 'rejected' && "bg-[#1d9bf0]/10 text-[#1d9bf0] border-[#1d9bf0]/20"
              )}>
                {booking.status === 'approved' ? t('confirmed') : 
                 booking.status === 'rejected' ? t('rejected') : t('pending')}
              </span>
              <span className="text-[10px] text-[#818384] font-black uppercase tracking-widest italic opacity-75">
                ID: #{booking.id.slice(0, 8).toUpperCase()}
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-col md:items-end gap-4">
          <div className="flex items-center gap-4 bg-[#272729]/30 px-4 py-2.5 rounded-sm border border-[#343536]">
            <div className="flex items-center gap-2 text-[10px] font-black uppercase tracking-widest text-white italic">
              <Calendar size={14} className="text-[#1d9bf0]" />
              <span>{booking.booking_date}</span>
            </div>
            <div className="flex items-center gap-2 text-[10px] font-black uppercase tracking-widest text-white italic">
              <Clock size={14} className="text-[#1d9bf0]" />
              <span>{booking.booking_time}</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 w-full md:w-auto">
            {activeTab === 'my' ? (
              <>
                <Link 
                  to={`/specialists/${booking.business?.id}`}
                  className="flex-1 md:flex-none flex items-center justify-center gap-2 px-4 py-3 bg-[#1a1a1b] hover:bg-[#272729] border border-[#343536] rounded-sm text-[10px] font-black uppercase tracking-widest transition-colors italic text-white"
                >
                  <ExternalLink size={12} />
                  {t('viewBusiness')}
                </Link>

                {booking.status === 'approved' && (
                  <Link 
                    to={`/messages?type=user&id=${booking.business?.owner_id}`}
                    className="flex-1 md:flex-none flex items-center justify-center gap-2 px-4 py-3 bg-[#1d9bf0] hover:opacity-95 text-black rounded-sm text-[10px] font-black uppercase tracking-widest transition-all italic"
                  >
                    <MessageCircle size={12} />
                    {t('messageBusiness')}
                  </Link>
                )}
                
                {booking.status === 'pending' && (
                  <button 
                    onClick={() => onCancel(booking.id)}
                    className="flex-1 md:flex-none flex items-center justify-center gap-2 px-4 py-3 bg-[#1d9bf0]/10 hover:bg-[#1d9bf0]/20 border border-[#1d9bf0]/20 text-[#1d9bf0] rounded-sm text-[10px] font-black uppercase tracking-widest transition-colors italic"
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
                      className="flex-1 md:flex-none px-5 py-3 bg-[#1d9bf0] border border-[#1d9bf0]/20 text-black font-black rounded-sm text-[10px] uppercase tracking-widest hover:opacity-90 transition-all italic"
                    >
                      {t('approve')}
                    </button>
                    <button 
                      onClick={() => onUpdateStatus(booking.id, 'rejected')}
                      className="flex-1 md:flex-none px-5 py-3 bg-[#1d9bf0]/10 hover:bg-[#1d9bf0]/20 border border-[#1d9bf0]/20 text-[#1d9bf0] font-black rounded-sm text-[10px] uppercase tracking-widest transition-all italic"
                    >
                      {t('reject')}
                    </button>
                  </>
                )}
                <Link 
                  to={`/messages?type=user&id=${booking.user_id}`}
                  className="flex-1 md:flex-none flex items-center justify-center gap-2 px-4 py-3 bg-[#1a1a1b] hover:bg-[#272729] border border-[#343536] rounded-sm text-[10px] font-black uppercase tracking-widest transition-colors italic text-white"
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
        <div className="pt-4 border-t border-[#343536] flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-2 text-[9px] text-[#1d9bf0] font-black uppercase tracking-widest italic bg-[#1d9bf0]/5 px-3 py-2 rounded-sm border border-[#1d9bf0]/10">
            <AlertCircle size={12} />
            <span>{t('specialistUnavailable')}</span>
            <Link to="/specialists" className="text-white hover:text-[#1d9bf0] underline ml-1">{t('viewOtherSpecialists')}</Link>
          </div>
          <button 
            onClick={() => onCancel(booking.id)}
            className="flex items-center justify-center gap-2 px-4 py-3 bg-[#1d9bf0]/10 hover:bg-[#1d9bf0]/20 border border-[#1d9bf0]/20 text-[#1d9bf0] rounded-sm text-[10px] font-black uppercase tracking-widest transition-colors italic"
          >
            <CancelIcon size={12} />
            {t('deleteBookingBtn')}
          </button>
        </div>
      )}
    </motion.div>
  );
}
