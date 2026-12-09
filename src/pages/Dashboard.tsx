import React, { useState, useEffect, useRef } from 'react';
import { openSafeExternalUrl } from '../lib/openSafeExternalUrl';
import {
  Calendar, ChevronRight, MessageSquare, Settings, LogOut, Briefcase, Pencil, Send, Image as ImageIcon, Loader2, Users, Compass,
} from 'lucide-react';
import { DashboardSkeleton, MessageSkeleton, Skeleton } from '../components/ui/Skeleton';
import { cn } from '../lib/utils';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { openInsertChannel, supportBroadcastTopic } from '../lib/chatBroadcast';
import { supabase } from '../lib/supabase';
import { messageApi } from '../lib/socialApi';
import { uploadToR2 } from '../lib/storage';
import { useImageCropper } from '../components/useImageCropper';
import { ChatLazyImage } from '../components/chat/ChatLazyImage';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { QUERY_TIMING } from '../lib/queryPolicy';
import { useAuth } from '../lib/AuthContext';
import { fetchSupportContactId } from '../lib/supportContact';
import { hasSpecialistIdentity } from '../lib/specialistRegistration';
import {
  SPECIALIST_MIN_COMPANIONS,
  hasCompanionsForSpecialist,
} from '../lib/specialistCompanions';
import { CompanionsGate } from '../components/CompanionsGate';
import { useAccompanyRelationship } from '../hooks/useAccompanyRelationship';
import { ProfessionalHub, useHubBusinessProfile } from './ProfessionalHub';
import { PageHeader } from '../components/ui/PageHeader';
import { Avatar } from '../components/Avatar';
import { BookingCard } from '../components/booking/BookingCard';
import { useBookingPages } from '../components/booking/useBookings';
import { useSectionScreen } from '../hooks/useSectionScreen';
import '../components/ui/listRows.css';
import './contentPages.css';
import { useScreenBack } from '../hooks/useGoBack';

// Shape returned by the `get_user_stats` RPC.
interface UserStats {
  bookings?: number;
  messages?: number;
  groups?: number;
}

/** The screens a member's dashboard opens from its list (?section=). */
const SCREENS = ['support'] as const;

export function Dashboard() {
  const { t } = useLanguage();
  const { addToast } = useToast();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user, profile, signOut } = useAuth();
  const [view, openView] = useSectionScreen(SCREENS);
  const screenBack = useScreenBack();
  const showChat = view === 'support';
  const [searchParams, setSearchParams] = useSearchParams();
  const [messages, setMessages] = useState<any[]>([]);
  const [newMessage, setNewMessage] = useState('');
  const [uploadingImage, setUploadingImage] = useState(false);
  const { requestCrop, cropper } = useImageCropper();
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [adminId, setAdminId] = useState<string | null>(null);
  const chatLogRef = useRef<HTMLDivElement>(null);

  // Owning a business page is what makes /dashboard the Professional Hub. The
  // professional workspace used to be a tab in here (and a second panel inside
  // the public page); both are gone -- there is one workspace now.
  const { data: businessProfile, isLoading: loadingBusiness } = useHubBusinessProfile();
  const accompanyRel = useAccompanyRelationship(user?.id, 'dashboard', { includeCounts: Boolean(user?.id) });

  async function fetchAdminId() {
    // Was a select on `profiles` by a hardcoded email, which stopped returning anything
    // once profiles.email was restricted — leaving this chat unable to load or send.
    const id = await fetchSupportContactId(queryClient);
    if (id) setAdminId(id);
  }

  // The older link to the support chat (?chat=true) opens the screen that replaced it.
  useEffect(() => {
    if (searchParams.get('chat') === 'true') setSearchParams({ section: 'support' }, { replace: true });
    // Read once, on arrival: the address is rewritten to the screen's own right away.
    // eslint-disable-next-line react-hooks/exhaustive-deps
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

  // The user's own upcoming consultations, as a client. The card shows the first three rows of the list
  // that "As minhas marcações" also reads, so the two screens share one cache entry and one page size.
  const upcoming = useBookingPages({ as: 'customer', scope: 'upcoming' }, { enabled: !businessProfile });
  const upcomingItems = (upcoming.data?.pages.flatMap((page) => page.items) ?? []).slice(0, 3);

  useEffect(() => {
    if (showChat && user && adminId) {
      fetchMessages();

      // A private Broadcast of this account's support thread, while the chat is open.
      // The database emits the insert to both participants; the persisted id dedupes
      // the echo of a message this tab just sent.
      let cancelled = false;
      let subscription: Awaited<ReturnType<typeof openInsertChannel>> | null = null;
      void openInsertChannel(supportBroadcastTopic(user.id), (row) => {
        setMessages(prev => (prev.some((m) => m.id === row.id) ? prev : [...prev, row]));
      }).then((channel) => {
        if (cancelled) {
          void supabase.removeChannel(channel);
          return;
        }
        subscription = channel;
      });

      return () => {
        cancelled = true;
        if (subscription) void supabase.removeChannel(subscription);
      };
    }
  }, [showChat, user?.id, adminId]);

  // Pin hard when the support chat opens; after that only follow near the end
  // so a realtime append does not yank a reader who scrolled up.
  const pinSupportOnOpenRef = useRef(false);
  useEffect(() => {
    if (showChat) pinSupportOnOpenRef.current = true;
  }, [showChat]);
  useEffect(() => {
    const log = chatLogRef.current;
    if (!log) return;
    if (pinSupportOnOpenRef.current) {
      pinSupportOnOpenRef.current = false;
      log.scrollTop = log.scrollHeight;
      return;
    }
    const slack = 48;
    if (log.scrollHeight - log.scrollTop - log.clientHeight > slack) return;
    log.scrollTop = log.scrollHeight;
  }, [messages, showChat, loadingMessages]);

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

  // Becoming a specialist adds the page to THIS profile, so the profile must name and show the
  // person first (a specialist is never anonymous — the owner, 2026-10-22): without a name and a
  // photo the row leads to the editor instead of the registration.
  const identityComplete = hasSpecialistIdentity(profile);
  const companionsEnough = hasCompanionsForSpecialist(accompanyRel.companionCount);

  return (
    <div className="ui-page min-h-screen bg-background text-foreground">
      <div className="ui-shell settings-shell pb-16">
        {showChat ? (
          <PageHeader showOnMobile onBack={() => screenBack(() => openView(null))} title={t('supportLabel')} />
        ) : (
          <PageHeader showOnMobile backTo="/" title="Dashboard" />
        )}

        {!showChat && (
          // The member's own page as Settings is laid out (the owner, 2026-11-01): who they are, then groups of rows,
          // each leading to its own screen.
          <div className="ui-list-page content-page">
            <p className="content-intro">{t('manageJourney')}</p>
            <section className="ui-card">
              <button type="button" className="ui-list-row" onClick={() => navigate('/profile/edit')}>
                <span className="settings-avatar"><Avatar src={profile?.avatar_url ?? ''} userId={profile?.id ?? user?.id} className="w-full h-full" /></span>
                <span className="ui-list-main">
                  <span className="ui-list-title settings-name">{profile?.full_name || t('user')}</span>
                  <span className="ui-list-desc">{t('editProfile')}</span>
                </span>
                <ChevronRight className="ui-list-chevron" aria-hidden="true" />
              </button>
            </section>

            <section>
              <h2 className="ui-list-heading">{t('memberActivityGroup')}</h2>
              <nav className="ui-card" aria-label={t('memberActivityGroup')}>
                <DashboardLink icon={Calendar} label={t('bookings')} value={stats?.bookings || 0} onClick={() => navigate('/reservations')} />
                <DashboardLink icon={MessageSquare} label={t('messages')} value={stats?.messages || 0} onClick={() => openView('support')} />
                <DashboardLink icon={Users} label={t('groups')} value={stats?.groups || 0} onClick={() => navigate('/my-groups')} />
              </nav>
            </section>

            <section>
              <div className="ui-list-heading-row">
                <h2 className="ui-list-heading">{t('upcomingConsultations')}</h2>
                <Link to="/reservations" className="ui-list-link">{t('viewAll')}</Link>
              </div>
              {/* A failed read is said in red, never shown as "none" nor as the cards of an older read. */}
              {upcoming.isPending ? (
                <div className="ui-card" aria-busy="true">
                  <div className="ui-list-row content-skeleton-row" aria-hidden="true">
                    <div className="ui-list-main"><Skeleton className="h-4 w-1/2" /><Skeleton className="h-3 w-2/3" /></div>
                  </div>
                </div>
              ) : upcoming.isError ? (
                <div className="ui-card ui-card--padded">
                  <p role="alert" className="content-error">{t('hubLoadError')}</p>
                  <button type="button" className="ui-pill mt-3" onClick={() => void upcoming.refetch()}>{t('retry')}</button>
                </div>
              ) : upcomingItems.length === 0 ? (
                <div className="ui-card"><div className="ui-list-row"><p className="ui-list-desc">{t('hubNoUpcoming')}</p></div></div>
              ) : (
                <ul className="flex flex-col gap-3.5">
                  {upcomingItems.map((item) => (
                    <li key={item.id}>
                      <BookingCard item={item} variant="compact" />
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section>
              <h2 className="ui-list-heading">{t('memberToolsGroup')}</h2>
              <nav className="ui-card" aria-label={t('memberToolsGroup')}>
                <DashboardLink icon={Compass} label={t('relocTab')} onClick={() => navigate('/my-journey?tab=relocation')} />
                <DashboardLink icon={Settings} label={t('settings')} onClick={() => navigate('/settings')} />
                {!identityComplete ? (
                  <DashboardLink
                    icon={Pencil}
                    label={t('completeYourProfile') || 'Completa o teu perfil'}
                    desc={t('completeProfileToBecomeSpecialist') || 'Para te tornares especialista, o teu perfil precisa de um nome e de uma fotografia.'}
                    onClick={() => navigate('/profile/edit')}
                  />
                ) : companionsEnough ? (
                  <DashboardLink
                    icon={Briefcase}
                    label={t('becomeSpecialist') || 'Tornar-me especialista'}
                    desc={t('specialistIntro') || 'Acrescenta ao teu perfil os serviços, a agenda, as avaliações e o selo de especialista. A equipa HIMMIH TRIP analisa o pedido antes de a página ficar pública.'}
                    onClick={() => navigate('/register-business')}
                  />
                ) : null}
                {identityComplete && !companionsEnough && user && (
                  <div className="ui-list-row ui-list-notice">
                    <CompanionsGate
                      kind="specialist"
                      companions={accompanyRel.companionCount}
                      min={SPECIALIST_MIN_COMPANIONS}
                      userId={user.id}
                      className="ui-list-main space-y-3 py-2"
                    />
                  </div>
                )}
                <DashboardLink icon={LogOut} label={t('logout')} onClick={() => { void signOut(); }} />
              </nav>
            </section>
          </div>
        )}

        {showChat && (
          <div className="ui-list-page content-page">
            <section className="ui-card">
              <div ref={chatLogRef} className="content-chat-log">
                {loadingMessages ? (
                  <MessageSkeleton />
                ) : messages.length === 0 ? (
                  <p className="content-chat-empty">{t('startConversationWithAdmin')}</p>
                ) : (
                  messages.map((msg) => {
                    const isMe = msg.sender_id === user?.id;
                    return (
                      <div key={msg.id} className={cn('flex', isMe ? 'justify-end' : 'justify-start')}>
                        <div className={cn('content-chat-bubble', isMe ? 'content-chat-bubble--mine' : 'content-chat-bubble--theirs')}>
                          {!isMe && <p className="content-chat-meta content-chat-meta--team">{t('teamLabel')}</p>}
                          {msg.image_url && (
                            <ChatLazyImage
                              src={msg.image_url}
                              isOwn={isMe}
                              maxHeightClass="content-chat-image"
                              onOpen={() => openSafeExternalUrl(msg.image_url)}
                            />
                          )}
                          {msg.message && <p className="content-chat-text">{msg.message}</p>}
                          <p className="content-chat-meta">
                            {new Date(msg.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </p>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
              <div className="content-chat-composer">
                <textarea
                  value={newMessage}
                  onChange={(e) => setNewMessage(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      sendMessage();
                    }
                  }}
                  className="ui-input"
                  rows={1}
                  placeholder={t('writeMessage')}
                />
                <label className="ui-control" aria-label={t('sentAlt')}>
                  <input type="file" accept="image/*" className="hidden" onChange={handleImageUpload} disabled={uploadingImage} />
                  {uploadingImage ? <Loader2 className="animate-spin" size={18} aria-hidden="true" /> : <ImageIcon size={18} aria-hidden="true" />}
                </label>
                <button
                  type="button"
                  onClick={() => sendMessage()}
                  disabled={!newMessage.trim() && !uploadingImage}
                  className="ui-control ui-control--primary"
                  aria-label={t('send') || 'Enviar'}
                >
                  <Send size={18} aria-hidden="true" />
                </button>
              </div>
            </section>
          </div>
        )}
      </div>
      {cropper}
    </div>
  );
}

/** One row of the member's list: its mark, its label, what it holds (a number, a hint) and the chevron. */
function DashboardLink({ icon: Icon, label, desc, value, onClick }: {
  icon: React.ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
  label: string;
  desc?: string;
  value?: number;
  onClick: () => void;
}) {
  return (
    <button type="button" className="ui-list-row" onClick={onClick}>
      <Icon className="ui-list-icon" aria-hidden />
      <span className="ui-list-main">
        <span className="ui-list-title">{label}</span>
        {desc && <span className="ui-list-desc">{desc}</span>}
      </span>
      {value !== undefined && <span className="ui-list-value">{value}</span>}
      <ChevronRight className="ui-list-chevron" aria-hidden="true" />
    </button>
  );
}
