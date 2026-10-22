import React, { useState, useEffect, useRef } from 'react';
import { openSafeExternalUrl } from '../lib/safeUrl';
import {
  Calendar, MessageSquare, Settings, LogOut, Plus, ChevronRight, Clock,
  CheckCircle2, Send, Image as ImageIcon, Loader2, XCircle, Shield, Users, Compass,
} from 'lucide-react';
import { DashboardSkeleton, MessageSkeleton } from '../components/ui/Skeleton';
import { motion, AnimatePresence } from 'motion/react';
import { cn } from '../lib/utils';
import { Link, useNavigate } from 'react-router-dom';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { supabase } from '../lib/supabase';
import { messageApi } from '../lib/socialApi';
import { uploadToR2 } from '../lib/storage';
import { useImageCropper } from '../components/useImageCropper';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { QUERY_TIMING } from '../lib/queryPolicy';
import { useAuth } from '../lib/AuthContext';
import { fetchSupportContactId } from '../lib/supportContact';
import { ProfessionalHub, useHubBusinessProfile } from './ProfessionalHub';
import { formatBookingSlot } from '../lib/professionalHub';
import { PageHeader } from '../components/ui/PageHeader';
import { JoinSessionButton } from '../components/mentoring/JoinSessionButton';

// Shape returned by the `get_user_stats` RPC.
interface UserStats {
  bookings?: number;
  messages?: number;
  groups?: number;
}

interface MyBooking {
  id: string;
  status: string | null;
  booking_date: string | null;
  booking_time: string | null;
  business: { name: string | null; business_name: string | null } | null;
  service: { title: string | null } | null;
}

/** Unique channel names: a re-subscribe must never be handed the channel still closing. */
let supportChannelSerial = 0;

export function Dashboard() {
  const { t } = useLanguage();
  const { addToast } = useToast();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user, signOut } = useAuth();
  const [showChat, setShowChat] = useState(false);
  const [messages, setMessages] = useState<any[]>([]);
  const [newMessage, setNewMessage] = useState('');
  const [uploadingImage, setUploadingImage] = useState(false);
  const { requestCrop, cropper } = useImageCropper();
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [adminId, setAdminId] = useState<string | null>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);

  // Owning a business page is what makes /dashboard the Professional Hub. The
  // professional workspace used to be a tab in here (and a second panel inside
  // the public page); both are gone -- there is one workspace now.
  const { data: businessProfile, isLoading: loadingBusiness } = useHubBusinessProfile();

  async function fetchAdminId() {
    // Was a select on `profiles` by a hardcoded email, which stopped returning anything
    // once profiles.email was restricted — leaving this chat unable to load or send.
    const id = await fetchSupportContactId(queryClient);
    if (id) setAdminId(id);
  }

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('chat') === 'true') {
      setShowChat(true);
    }
  }, []);

  useEffect(() => {
    if (user) fetchAdminId();
  }, [user?.id]);

  const { data: stats, isLoading: loadingStats } = useQuery<UserStats>({
    queryKey: ['user-stats', user?.id],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_user_stats', { p_user_id: user!.id });
      if (error) throw error;
      return (data ?? {}) as UserStats;
    },
    enabled: !!user?.id,
    staleTime: QUERY_TIMING.frequentlyChangingStaleTime,
  });

  // The user's own upcoming consultations, as a client. This card used to
  // render a hardcoded placeholder booking.
  const { data: myBookings } = useQuery<MyBooking[]>({
    queryKey: ['my-upcoming-bookings', user?.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('bookings')
        .select(
          'id, status, booking_date, booking_time, business:business_profiles(name, business_name), service:services(title)',
        )
        .eq('user_id', user!.id)
        .order('booking_date', { ascending: true })
        .limit(5);
      if (error) throw error;
      return (data ?? []) as unknown as MyBooking[];
    },
    enabled: !!user?.id && !businessProfile,
    staleTime: QUERY_TIMING.frequentlyChangingStaleTime,
  });

  useEffect(() => {
    if (showChat && user && adminId) {
      fetchMessages();

      // A chat, so it may hold a Realtime channel — while it is open, and filtered to this
      // account. The filter used to be `or(sender_id.eq…,receiver_id.eq…)`, which Realtime
      // does not support (a subscription takes ONE column comparison). Replies addressed to
      // the user are what need to arrive live; what the user sends is appended by
      // sendMessage below instead of waiting for its own echo.
      const subscription = supabase
        .channel(`support_chat_${user.id}_${(supportChannelSerial += 1)}`)
        .on('postgres_changes', {
          event: 'INSERT',
          schema: 'public',
          table: 'admin_user_messages',
          filter: `receiver_id=eq.${user.id}`
        }, (payload) => {
          // De-duped on id: this effect re-subscribes whenever `adminId`
          // resolves or `showChat` toggles, and a realtime delivery landing in
          // the gap around a re-subscribe could otherwise double-append the
          // same row.
          setMessages(prev => (prev.some((m) => m.id === payload.new.id) ? prev : [...prev, payload.new]));
        })
        .subscribe();

      return () => {
        // Realtime channel — removeChannel deregisters as well as closing.
        void supabase.removeChannel(subscription);
      };
    }
  }, [showChat, user?.id, adminId]);

  useEffect(() => {
    if (chatEndRef.current) {
      chatEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages]);

  const fetchMessages = async () => {
    if (!user || !adminId) return;
    try {
      setLoadingMessages(true);
      const { data, error } = await supabase
        .from('admin_user_messages')
        .select('*')
        .or(`sender_id.eq.${user.id},receiver_id.eq.${user.id}`)
        .order('created_at', { ascending: true });

      if (error) throw error;
      setMessages(data || []);
    } catch (err) {
      console.error('Error fetching messages:', err);
    } finally {
      setLoadingMessages(false);
    }
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !user || !adminId) return;

    // A chat bubble renders the attachment at its own shape, so the cropper opens in
    // 'original' mode: the sender can trim or zoom in on the part that matters, and a
    // screenshot sent as-is arrives whole.
    const cropped = await requestCrop(file, 'chatImage');
    if (!cropped) return;

    try {
      setUploadingImage(true);
      const { url: publicUrl } = await uploadToR2('chat_images', cropped);
      await sendMessage(publicUrl);
    } catch (err) {
      console.error('Error uploading image:', err);
      addToast(t('errorUploadingImage'), 'error');
    } finally {
      setUploadingImage(false);
    }
  };

  const sendMessage = async (imageUrl?: string) => {
    if (!newMessage.trim() && !imageUrl) return;
    if (!user || !adminId) return;

    try {
      const id = crypto.randomUUID();
      const text = newMessage;
      await messageApi.sendAdmin({ id, receiverId: adminId, text, imageUrl });
      // Shown from here, not from a Realtime echo: the channel above only carries messages
      // addressed TO this account. Same client-supplied id the row was stored under.
      setMessages(prev => (prev.some((m) => m.id === id) ? prev : [...prev, {
        id,
        sender_id: user.id,
        receiver_id: adminId,
        message: text,
        image_url: imageUrl ?? null,
        is_read: false,
        created_at: new Date().toISOString(),
      }]));
      setNewMessage('');
    } catch (err) {
      console.error('Error sending message:', err);
    }
  };

  if (!user || loadingStats || loadingBusiness) {
    return (
      <div className="ui-page min-h-screen bg-background px-4 pb-20 text-foreground sm:px-6 md:px-6 md:pb-6 lg:px-8 lg:pb-8">
        <DashboardSkeleton />
      </div>
    );
  }

  // One workspace for professionals. No competing "Professional Panel".
  if (businessProfile) {
    return <ProfessionalHub business={businessProfile} />;
  }

  const USER_STATS = [
    { label: t('bookings'), value: (stats?.bookings || 0).toString(), icon: Calendar },
    { label: t('messages'), value: (stats?.messages || 0).toString(), icon: MessageSquare },
    { label: t('groups'), value: (stats?.groups || 0).toString(), icon: Users },
  ];

  return (
    <div className="ui-page min-h-screen bg-background px-4 pb-20 text-foreground sm:px-6 md:px-6 md:pb-6 lg:px-8 lg:pb-8 overflow-x-hidden">
      <div className="max-w-6xl mx-auto">
        <PageHeader
          showOnMobile
          backTo="/"
          title="Dashboard"
          right={
            <>
              <button type="button" onClick={() => navigate('/relocation')} className="ui-pill">
                <Compass size={14} /> {t('relocTitle')}
              </button>
              <button type="button" onClick={() => navigate('/settings')} className="ui-pill">
                <Settings size={14} /> {t('settings')}
              </button>
              <button type="button" onClick={() => { void signOut(); }} className="ui-pill ui-pill--danger">
                <LogOut size={14} /> {t('logout')}
              </button>
            </>
          }
        />
        <p className="text-sm font-semibold text-muted-foreground mb-6">{t('manageJourney')}</p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 max-w-6xl mx-auto text-left">
        <div className="lg:col-span-2 space-y-8">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-6">
            {USER_STATS.map((stat) => (
              <button
                key={stat.label}
                type="button"
                onClick={() => stat.label === t('messages') && setShowChat(true)}
                className="bg-surface border border-border rounded-sm p-6 text-left hover:border-accent/30 transition-all active:scale-95 group focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                <div className="p-3 bg-accent/10 text-accent w-fit rounded-sm border border-accent/20 mb-4 transition-transform group-hover:scale-105">
                  <stat.icon size={20} />
                </div>
                <div className="text-3xl font-semibold mb-1 text-foreground tabular-nums">{stat.value}</div>
                <div className="text-xs text-muted-foreground font-semibold opacity-85">{stat.label}</div>
              </button>
            ))}
          </div>

          <div className="bg-surface border border-border rounded-sm p-6 sm:p-8">
            <div className="flex items-center justify-between gap-3 mb-6">
              <h3 className="text-sm font-semibold text-foreground">{t('upcomingConsultations')}</h3>
              <Link
                to="/reservations"
                className="text-sm text-accent font-semibold hover:text-accent/80 transition-colors border-b border-accent/20 pb-0.5 shrink-0"
              >
                {t('viewAll')}
              </Link>
            </div>
            {(myBookings?.length ?? 0) === 0 ? (
              <p className="text-sm font-semibold text-muted-foreground">
                {t('hubNoUpcoming') || 'Sem marcações agendadas.'}
              </p>
            ) : (
              <div className="space-y-3">
                {myBookings!.map((booking) => (
                  <div
                    key={booking.id}
                    className="p-4 bg-surface-2/30 border border-border rounded-sm has-[a:hover]:border-accent/30 transition-all"
                  >
                    {/* The card is the box; the Link is the row inside it, so the video session's
                        button sits in the same card and never inside the Link. The hover look
                        (name, chevron, border) follows the Link alone, not the button. */}
                    <Link
                      to="/reservations"
                      className="group flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-4 min-w-0">
                        <div className="w-11 h-11 rounded-sm bg-surface flex items-center justify-center text-accent border border-border shrink-0">
                          <Calendar size={20} />
                        </div>
                        <div className="min-w-0">
                          <div className="font-semibold text-foreground group-hover:text-accent transition-colors text-sm break-words">
                            {booking.business?.name || booking.business?.business_name || t('specialist') || 'Especialista'}
                          </div>
                          <div className="text-xs text-muted-foreground font-semibold flex items-center gap-2 mt-1">
                            <Clock size={12} className="text-accent shrink-0" />
                            {formatBookingSlot(booking.booking_date, booking.booking_time)}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        <div className="px-3 py-1.5 rounded-sm text-xs font-semibold flex items-center gap-2 border bg-accent/10 text-accent border-accent/20">
                          {booking.status === 'approved' ? <CheckCircle2 size={12} /> : <Clock size={12} />}
                          {booking.status === 'approved' ? t('confirmed') : t('pending')}
                        </div>
                        <ChevronRight size={18} className="text-muted-foreground group-hover:text-foreground transition-all" />
                      </div>
                    </Link>
                    {booking.status === 'approved' && <JoinSessionButton bookingId={booking.id} className="mt-3 justify-end" />}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="space-y-8 text-left">
          <div className="bg-surface border border-border rounded-sm p-6 sm:p-8">
            <div className="flex items-center justify-between gap-3 mb-6">
              <h3 className="text-sm font-semibold text-foreground">{t('businessPages')}</h3>
              <button
                onClick={() => navigate('/register-business')}
                aria-label={t('createBusinessPage') || 'Criar página profissional'}
                className="p-2.5 bg-cta hover:opacity-90 border border-accent/20 text-cta-foreground rounded-sm transition-all active:scale-90 shrink-0"
              >
                <Plus size={16} />
              </button>
            </div>

            <p className="text-sm text-muted-foreground leading-relaxed font-semibold opacity-85">
              {t('hubNoBusinessYet') ||
                'Ainda não tem uma página profissional. Crie uma para aceder ao Hub Profissional.'}
            </p>
          </div>
        </div>
      </div>

      <AnimatePresence>
        {showChat && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-6">
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setShowChat(false)} className="absolute inset-0 bg-black/80 backdrop-blur-sm" />
            <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.95 }} className="ui-liquid-dialog relative w-full max-w-2xl flex flex-col h-[80vh] overflow-hidden">
              {/* Header */}
              <div className="p-6 border-b border-border flex items-center justify-between">
                <div className="flex items-center gap-4">
                  <div className="w-12 h-12 bg-accent rounded-lg flex items-center justify-center">
                    <Shield size={24} className="text-black" />
                  </div>
                  <div>
                    <h3 className="ui-section-label">{t('supportLabel')}</h3>
                    <p className="text-sm text-accent font-semibold">{t('administration')}</p>
                  </div>
                </div>
                <button onClick={() => setShowChat(false)} className="p-2 hover:bg-foreground/5 rounded-full transition-colors text-slate-500 hover:text-foreground">
                  <XCircle size={28} />
                </button>
              </div>

              {/* Chat Area */}
              <div className="flex-1 overflow-y-auto p-6 space-y-6 scrollbar-hide">
                {loadingMessages ? (
                  <MessageSkeleton />
                ) : messages.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-slate-500 space-y-4">
                    <MessageSquare size={64} className="opacity-10" />
                    <p className="text-sm font-semibold opacity-50">{t('startConversationWithAdmin')}</p>
                  </div>
                ) : (
                  messages.map((msg) => {
                    const isMe = msg.sender_id === user?.id;
                    return (
                      <div key={msg.id} className={cn("flex", isMe ? "justify-end" : "justify-start")}>
                        <div className={cn(
                          "max-w-[80%] p-4 rounded-lg space-y-2 relative",
                          isMe ? "bg-accent text-black rounded-tr-none px-5" : "bg-border border border-border rounded-tl-none px-5"
                        )}>
                          {!isMe && (
                            <p className="text-xs font-semibold text-accent">
                              {t('teamLabel')}
                            </p>
                          )}
                          {msg.image_url && (
                             <div className="rounded-lg overflow-hidden border border-border mb-2 bg-foreground/5">
                              <img src={msg.image_url} alt={t('sentAlt')} className="max-w-full rounded-lg cursor-pointer hover:scale-105 transition-transform duration-500" onClick={() => openSafeExternalUrl(msg.image_url)} />
                            </div>
                          )}
                          {msg.message && <p className="text-sm leading-relaxed font-medium">{msg.message}</p>}
                          <p className={cn("text-xs font-semibold opacity-50", isMe ? "text-right" : "text-left")}>
                            {new Date(msg.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </p>
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={chatEndRef} />
              </div>

              {/* Input Area */}
              <div className="p-6 border-t border-border">
                <div className="flex items-end gap-3">
                  <div className="flex-1 relative">
                    <textarea
                      value={newMessage}
                      onChange={(e) => setNewMessage(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault();
                          sendMessage();
                        }
                      }}
                      className="w-full px-5 py-4 bg-border border border-border rounded-2xl text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/50 transition-all resize-none pr-12 placeholder:text-slate-500 placeholder:italic"
                      rows={1}
                      placeholder={t('writeMessage')}
                    />
                    <label className="absolute right-3 bottom-3 p-2 hover:bg-foreground/10 rounded-xl cursor-pointer transition-all active:scale-95">
                      <input type="file" accept="image/*" className="hidden" onChange={handleImageUpload} disabled={uploadingImage} />
                      {uploadingImage ? <Loader2 className="animate-spin text-accent" size={20} /> : <ImageIcon size={20} className="text-slate-500" />}
                    </label>
                  </div>
                  <button
                    onClick={() => sendMessage()}
                    disabled={!newMessage.trim() && !uploadingImage}
                    className="p-4 bg-accent hover:bg-accent-hover text-black rounded-2xl transition-all flex items-center justify-center disabled:opacity-50 active:scale-90"
                  >
                    <Send size={24} />
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
      {cropper}
    </div>
  );
}
