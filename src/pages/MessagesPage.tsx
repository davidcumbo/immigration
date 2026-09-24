import React, { useState, useEffect, useRef } from 'react';
import { openSafeExternalUrl } from '../lib/safeUrl';
import { createPortal } from 'react-dom';
import { 
  MessageSquare, 
  Shield, 
  Users, 
  Send, 
  Image as ImageIcon, 
  Loader2, 
  Search,
  ArrowLeft,
  MoreVertical,
  MoreHorizontal,
  Ban,
  Trash2,
  Bookmark,
  Zap,
  Clock,
  X,
  Calendar,
  Landmark,
  CheckCheck,
  AlertCircle,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  ListFilter,
  Check,
  Minus,
  Pencil,
  Plus,
  User as UserIcon,
} from 'lucide-react';
import './messagesIos.css';
import { Avatar } from '../components/Avatar';
import { PaymentModal } from '../components/PaymentModal';
import { motion, AnimatePresence } from 'motion/react';
import { Skeleton, MessageSkeleton } from '../components/ui/Skeleton';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { cn } from '../lib/utils';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { useAuth } from '../lib/AuthContext';
import { supabase } from '../lib/supabase';
import { uploadToR2 } from '../lib/storage';
import { messageApi, describeSocialError } from '../lib/socialApi';
import { useImageCropper } from '../components/useImageCropper';
import {
  messageTableFor,
  supportsReplies,
  type OutgoingMessageIntent,
} from '../lib/messagePayload';
import { useReconnectEffect } from '../lib/networkStatus';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '../lib/queryKeys';
import { sensitiveQueryOptions } from '../lib/queryOptions';
import { UserActionMenu } from '../components/UserActionMenu';
import { StoryLightbox, type LightboxStory } from '../components/StoryLightbox';
import { getRouteUiState, setRouteUiState } from '../lib/routeState';
import {
  MESSAGE_PAGE_SIZE,
  appendRealtimeMessage,
  cursorFilter,
  mergeMessagePage,
  prependOlderMessages,
  toChronological,
  type MessageCursor,
} from '../lib/messagePagination';

/**
 * Explicit column lists replace the previous `select('*')`.
 *
 * The payload barely changes — both tables are eight columns wide and the UI
 * uses all of them — but naming them removes a standing deployment hazard:
 * narrowing a column grant against a `select('*')` call site has taken this
 * platform down before, because PostgREST rejects the whole row rather than
 * the column. Keep these in sync with the UI, not with the table.
 */
const ADMIN_MESSAGE_COLUMNS = 'id, sender_id, receiver_id, message, image_url, reply_to_id, is_read, created_at';
const DIRECT_MESSAGE_COLUMNS = 'id, sender_id, receiver_id, content, business_id, accommodation_id, story_id, story_preview_url, is_read, created_at';

interface Conversation {
  id: string;
  type: 'admin' | 'user';
  name: string;
  lastMessage?: string;
  lastMessageTime?: string;
  unreadCount?: number;
  icon?: string;
  avatar?: string;
  isPinned?: boolean;
  businessId?: string;
}

interface CachedMessageThread {
  messages: any[];
  cursor: MessageCursor | null;
  hasMore: boolean;
}

const DAY_MS = 86_400_000;
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
const clock = (d: Date, locale: string) => d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });

/** The app's language as a BCP-47 tag, for the date/time formatting Messages does by hand. */
const LOCALE_BY_LANGUAGE: Record<string, string> = { pt: 'pt-PT', en: 'en-GB', es: 'es-ES', fr: 'fr-FR' };

/**
 * The date a row in Messages carries: the time today, "Ontem" yesterday, the weekday's name
 * for the rest of the week, and dd/mm/aa beyond that — Apple's own progression, which is what
 * the reference shows ("Ontem", "quarta-feira", "12/09/26").
 */
function inboxDate(iso: string, locale: string, yesterdayLabel: string): string {
  const d = new Date(iso);
  const days = Math.round((startOfDay(new Date()) - startOfDay(d)) / DAY_MS);
  if (days <= 0) return clock(d, locale);
  if (days === 1) return yesterdayLabel;
  if (days < 7) return d.toLocaleDateString(locale, { weekday: 'long' });
  return d.toLocaleDateString(locale, { day: '2-digit', month: '2-digit', year: '2-digit' });
}

/**
 * The centred caption above a run of messages: "segunda-feira, 16:27" inside the last week,
 * "sex., 11/09, 10:11" before that — weekday, date, then the time of the run's first message.
 */
function chatSeparator(iso: string, locale: string, todayLabel: string): string {
  const d = new Date(iso);
  const days = Math.round((startOfDay(new Date()) - startOfDay(d)) / DAY_MS);
  if (days < 7) {
    const day = days <= 0 ? todayLabel : d.toLocaleDateString(locale, { weekday: 'long' });
    return `${day}, ${clock(d, locale)}`;
  }
  const weekday = d.toLocaleDateString(locale, { weekday: 'short' });
  const date = `${d.getDate()}/${String(d.getMonth() + 1).padStart(2, '0')}`;
  return `${weekday}, ${date}, ${clock(d, locale)}`;
}

/** A contact's avatar when it has no photo: their initial on the gradient, else the silhouette. */
function AvatarFace({ src, name, big }: { src?: string; name: string; big?: boolean }) {
  if (src) return <Avatar src={src} className="h-full w-full object-cover" />;
  const initial = name.trim().charAt(0);
  return /\p{L}/u.test(initial) ? <>{initial.toUpperCase()}</> : <UserIcon size={big ? 32 : 24} fill="currentColor" strokeWidth={0} />;
}

const AccommodationPreview = ({ id }: { id: string }) => {
  const [accommodation, setAccommodation] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchAcc = async () => {
      try {
        const { data, error } = await supabase
          .from('accommodations')
          .select('*')
          .eq('id', id)
          .single();
        if (data) setAccommodation(data);
      } catch (err) {
        console.error('Error fetching accommodation preview:', err);
      } finally {
        setLoading(false);
      }
    };
    fetchAcc();
  }, [id]);

  if (loading || !accommodation) return null;

  return (
    <div className="mt-2 p-3 bg-surface-2 rounded-lg border border-border flex gap-3 items-center">
      {accommodation.images?.[0] && (
        <img 
          src={accommodation.images[0]} 
          alt={accommodation.title} 
          className="w-16 h-16 object-cover rounded-md shrink-0"
        />
      )}
      <div className="min-w-0">
        <h4 className="text-xs font-bold truncate text-blue-400">{accommodation.title}</h4>
        <p className="text-sm text-muted-foreground truncate">{accommodation.location_city}, {accommodation.location_country}</p>
        <p className="text-sm font-bold mt-1">{accommodation.price} {accommodation.currency}</p>
      </div>
    </div>
  );
};

function AppointmentsModal({
  open,
  onClose,
  loading,
  bookings,
  t,
}: {
  open: boolean;
  onClose: () => void;
  loading: boolean;
  bookings: any[];
  t: (key: string) => string;
}) {
  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[10000] flex flex-col justify-end sm:items-center sm:justify-center" onClick={onClose}>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 bg-black/10 backdrop-blur-md dark:bg-black/45"
          />
          <motion.div
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', damping: 28, stiffness: 320 }}
            role="dialog"
            aria-modal="true"
            aria-label={t('bookedServices')}
            onClick={(event) => event.stopPropagation()}
            className="relative flex w-full flex-col overflow-hidden rounded-t-sm border-2 border-white bg-[rgba(255,255,255,0.42)] shadow-[0_24px_80px_rgba(0,0,0,0.55)] backdrop-blur-[28px] dark:border-black/95 dark:bg-[rgba(26,26,27,0.70)] dark:shadow-[0_24px_80px_rgba(0,0,0,0.80)] sm:max-w-lg sm:rounded-sm"
            style={{ maxHeight: 'min(82vh, 720px)' }}
          >
            <div className="relative shrink-0 border-b border-black/25 bg-[rgba(255,255,255,0.16)] pb-3 pt-2 backdrop-blur-xl dark:border-black/90 dark:bg-[rgba(0,0,0,0.10)]">
              <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-black/25 dark:bg-white/20 sm:hidden" />
              <h3 className="text-center text-sm font-semibold text-foreground">{t('bookedServices')}</h3>
              <button
                type="button"
                onClick={onClose}
                className="absolute right-3 top-2 rounded-sm border border-transparent p-1.5 text-muted-foreground transition-colors hover:border-border hover:bg-surface-2 hover:text-foreground"
                aria-label={t('close')}
              >
                <X size={18} />
              </button>
            </div>

            <div className="scrollbar-hide min-h-0 flex-1 overflow-y-auto px-4 py-4">
              {loading ? (
                <div className="flex justify-center py-12">
                  <Loader2 className="animate-spin text-accent" size={24} />
                </div>
              ) : bookings.length === 0 ? (
                <div className="py-16 text-center">
                  <Calendar size={28} className="mx-auto mb-4 text-muted-foreground" />
                  <p className="text-sm font-semibold text-muted-foreground">{t('noServiceScheduledBetween')}</p>
                </div>
              ) : (
                <div className="divide-y divide-black/20 dark:divide-black/70">
                  {bookings.map((booking) => (
                    <div key={booking.id} className="py-4 text-left">
                      <div className="mb-2 flex items-center justify-between gap-3">
                        <h4 className="min-w-0 truncate text-sm font-bold text-foreground">
                          {booking.service?.title || t('customServiceLabel')}
                        </h4>
                        <span className="shrink-0 rounded-sm border border-accent/20 bg-accent/10 px-2 py-1 text-[10px] font-bold text-accent">
                          {booking.status === 'approved' ? t('confirmed') : booking.status === 'rejected' ? t('rejected') : t('pending')}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs font-semibold text-muted-foreground">
                        <span className="flex items-center gap-1.5"><Calendar size={12} className="text-accent" />{new Date(booking.booking_date).toLocaleDateString()}</span>
                        <span className="flex items-center gap-1.5"><Clock size={12} className="text-accent" />{booking.booking_time}</span>
                        <span className="ml-auto text-[10px]">#{booking.id.slice(0, 6).toUpperCase()}</span>
                      </div>
                      {booking.service?.price && (
                        <p className="mt-3 text-sm font-black text-accent">{booking.service.price} {booking.service.currency}</p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

export function MessagesPage({
  presentation = 'page',
  initialSearch = '',
}: {
  presentation?: 'page' | 'dock';
  initialSearch?: string;
} = {}) {
  const { t, language } = useLanguage();
  const { addToast } = useToast();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [routeSearchParams, setRouteSearchParams] = useSearchParams();
  const [dockSearchParams, setDockSearchParams] = useState(() => new URLSearchParams(initialSearch));
  const isDock = presentation === 'dock';
  const searchParams = isDock ? dockSearchParams : routeSearchParams;
  const setSearchParams = (next: Record<string, string>, options?: { replace?: boolean }) => {
    if (isDock) setDockSearchParams(new URLSearchParams(next));
    else setRouteSearchParams(next, options);
  };
  const cachedConversations = user
    ? queryClient.getQueryData<Conversation[]>(queryKeys.messages.conversations(user.id))
    : undefined;
  const cachedSelectedId = user
    ? getRouteUiState(user.id, '/messages', 'selectedConversation')
    : undefined;
  const initialSelected = cachedConversations?.find(item => item.id === cachedSelectedId) || null;
  const initialThread = user && initialSelected
    ? queryClient.getQueryData<CachedMessageThread>(queryKeys.messages.thread(user.id, initialSelected.id))
    : undefined;
  const [adminId, setAdminId] = useState<string | null>(null);
  const [initialBusinessId] = useState(searchParams.get('businessId'));
  const [userToBusinessMap, setUserToBusinessMap] = useState<Map<string, string>>(new Map());
  const [conversations, setConversations] = useState<Conversation[]>(() => cachedConversations || []);
  const [selectedConv, setSelectedConv] = useState<Conversation | null>(() => initialSelected);
  const [conversationSearch, setConversationSearch] = useState(() => {
    const cached = user ? getRouteUiState(user.id, '/messages', 'search') : undefined;
    return typeof cached === 'string' ? cached : '';
  });
  const [activeMessageActionsId, setActiveMessageActionsId] = useState<string | null>(null);
  // Inbox chrome: "Editar" reveals a delete control on every row; the filter control narrows the
  // list to conversations with something unread.
  const [editMode, setEditMode] = useState(false);
  const [unreadOnly, setUnreadOnly] = useState(false);
  // The single story a reply thumbnail was tapped for — StoryLightbox takes a `stories`
  // array for its own scroll-snap paging, but reopening from a chat message never has a
  // feed page around it, only this one row, so it always gets an array of exactly one.
  const [viewingStory, setViewingStory] = useState<LightboxStory | null>(null);

  const openStoryReply = async (storyId: string) => {
    const { data, error } = await supabase
      .rpc('get_turismo_post_by_id', { p_post_id: storyId })
      .maybeSingle();
    if (error || !data) {
      addToast(t('storyNoLongerAvailable'), 'info');
      return;
    }
    setViewingStory(data as LightboxStory);
  };
  const [replyingTo, setReplyingTo] = useState<any>(null);
  const [messages, setMessages] = useState<any[]>(() => initialThread?.messages || []);
  const [newMessage, setNewMessage] = useState(() => {
    const draft = user && initialSelected
      ? getRouteUiState(user.id, '/messages', 'draft:' + initialSelected.id)
      : undefined;
    return typeof draft === 'string' ? draft : '';
  });
  const [loading, setLoading] = useState(() => !cachedConversations);
  const [loadingMessages, setLoadingMessages] = useState(() => !initialThread && Boolean(initialSelected));
  // Cursor pagination state. `messageCursor` points at the oldest row currently
  // on screen; null once the history is exhausted.
  const [messageCursor, setMessageCursor] = useState<MessageCursor | null>(() => initialThread?.cursor || null);
  const [hasMoreMessages, setHasMoreMessages] = useState(() => initialThread?.hasMore || false);
  const [loadingOlderMessages, setLoadingOlderMessages] = useState(false);
  const skipThreadCacheWriteRef = useRef(false);

  // Whether this conversation's table can store a reply. Derived from the
  // schema-backed capability map rather than checked inline, so the UI and the
  // insert payload can never disagree about what is supported.
  const conversationSupportsReplies = supportsReplies(messageTableFor(selectedConv?.type));

  // A reply in progress belongs to the conversation it was started in. Without
  // this, starting a reply in the support chat and then switching to a direct
  // conversation carried the composer banner across — quoting a message that is
  // not in the thread on screen, and that this table could not store anyway.
  useEffect(() => {
    setReplyingTo(null);
  }, [selectedConv?.id]);

  useEffect(() => {
    if (!user) return;
    setRouteUiState(user.id, '/messages', 'search', conversationSearch);
  }, [conversationSearch, user]);

  useEffect(() => {
    if (!user || !selectedConv) return;
    skipThreadCacheWriteRef.current = true;
    setRouteUiState(user.id, '/messages', 'selectedConversation', selectedConv.id);
    const cached = queryClient.getQueryData<CachedMessageThread>(
      queryKeys.messages.thread(user.id, selectedConv.id),
    );
    if (cached) {
      setMessages(cached.messages);
      setMessageCursor(cached.cursor);
      setHasMoreMessages(cached.hasMore);
      setLoadingMessages(false);
    } else {
      setMessages([]);
      setMessageCursor(null);
      setHasMoreMessages(false);
    }
    const draft = getRouteUiState(user.id, '/messages', 'draft:' + selectedConv.id);
    setNewMessage(typeof draft === 'string' ? draft : '');
  }, [queryClient, selectedConv?.id, user]);

  useEffect(() => {
    if (!user || !selectedConv) return;
    if (skipThreadCacheWriteRef.current) {
      skipThreadCacheWriteRef.current = false;
      return;
    }
    queryClient.setQueryData<CachedMessageThread>(
      queryKeys.messages.thread(user.id, selectedConv.id),
      { messages, cursor: messageCursor, hasMore: hasMoreMessages },
    );
  }, [hasMoreMessages, messageCursor, messages, queryClient, selectedConv?.id, user]);

  useEffect(() => {
    if (!user || !selectedConv) return;
    setRouteUiState(user.id, '/messages', 'draft:' + selectedConv.id, newMessage);
  }, [newMessage, selectedConv?.id, user]);
  const [savedMessageIds, setSavedMessageIds] = useState<Set<string>>(new Set());
  const [showServices, setShowServices] = useState(false);
  const [showUserActions, setShowUserActions] = useState(false);

  /**
   * Whether messaging is disabled with the open conversation's partner — checked whenever
   * a 'user' conversation is opened, and refreshed after the action menu changes anything.
   * Symmetric by design (see users_are_blocked): this is true whether the viewer blocked
   * them or they blocked the viewer, since either one disables the thread the same way.
   */
  const { data: messagingBlocked } = useQuery({
    ...sensitiveQueryOptions(),
    queryKey: [...queryKeys.recommendations.all, 'relationship', selectedConv?.id ?? 'none'] as const,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('rec_relationship_status', {
        p_user_id: selectedConv!.id,
      });
      if (error || !data) return false;
      return Boolean((data as unknown as { blocked?: boolean }).blocked);
    },
    enabled: selectedConv?.type === 'user',
  });
  const [bookings, setBookings] = useState<any[]>([]);
  const [loadingBookings, setLoadingBookings] = useState(false);

  // "Pay" button (§17): only shown on the support conversation, and only when
  // an admin has activated payment assistance server-side for this user. The
  // backend (payment_assistance_sessions RLS + fin_create_payment_claim) is
  // the real authorization boundary — this state only controls visibility.
  const [paymentAssistanceActive, setPaymentAssistanceActive] = useState(false);
  const [showPaymentModal, setShowPaymentModal] = useState(false);

  useEffect(() => {
    if (!user || selectedConv?.type !== 'admin') { setPaymentAssistanceActive(false); return; }
    supabase
      .from('payment_assistance_sessions')
      .select('active')
      .eq('user_id', user.id)
      .maybeSingle()
      .then(({ data }) => setPaymentAssistanceActive(Boolean((data as { active?: boolean } | null)?.active)));
  }, [user, selectedConv?.type]);

  useEffect(() => {
    if (showServices && selectedConv && user) {
      fetchBookings();
    }
  }, [showServices, selectedConv, user]);

  const fetchBookings = async () => {
    if (!selectedConv || !user) return;
    const cacheKey = queryKeys.bookings.forConversation(user.id, selectedConv.id);
    const cached = queryClient.getQueryData<any[]>(cacheKey);
    if (cached) {
      setBookings(cached);
      setLoadingBookings(false);
      return;
    }
    setLoadingBookings(true);
    try {
      const businessIdFromMap = userToBusinessMap.get(selectedConv.id);
      
      // Get my business profiles to check if I am the specialist
      const { data: myBusinesses } = await supabase
        .from('business_profiles')
        .select('id')
        .eq('owner_id', user.id);
      
      const myBusinessIds = new Set(myBusinesses?.map(b => b.id) || []);
      
      let query = supabase
        .from('bookings')
        .select(`
          *,
          service:services(title, price, currency)
        `);

      if (businessIdFromMap) {
        if (myBusinessIds.has(businessIdFromMap)) {
          // I am the specialist talking to a client
          query = query.eq('business_id', businessIdFromMap).eq('user_id', selectedConv.id);
        } else {
          // I am the client talking to a specialist
          query = query.eq('business_id', businessIdFromMap).eq('user_id', user.id);
        }
      } else {
        // Fallback or legacy check: see if they have any business
        const { data: theirBusiness } = await supabase
          .from('business_profiles')
          .select('id')
          .eq('owner_id', selectedConv.id)
          .maybeSingle();
          
        if (theirBusiness) {
          query = query.eq('business_id', theirBusiness.id).eq('user_id', user.id);
        } else if (myBusinesses && myBusinesses.length > 0) {
          // Check if they booked with my first business (simplification)
          query = query.eq('business_id', myBusinesses[0].id).eq('user_id', selectedConv.id);
        } else {
          setBookings([]);
          return;
        }
      }

      const { data, error } = await query.order('booking_date', { ascending: false });
      if (error) throw error;
      const nextBookings = data || [];
      setBookings(nextBookings);
      queryClient.setQueryData(cacheKey, nextBookings);
    } catch (err) {
      console.error('Error fetching bookings:', err);
    } finally {
      setLoadingBookings(false);
    }
  };

  useEffect(() => {
    if (user) {
      fetchSavedMessages();
    }
  }, [user]);

  const fetchSavedMessages = async () => {
    try {
      const { data, error } = await supabase
        .from('saved_items')
        .select('direct_message_id, message_id')
        .eq('user_id', user?.id);
      
      if (error) throw error;
      const ids = new Set<string>();
      data?.forEach(s => {
        if (s.direct_message_id) ids.add(s.direct_message_id);
        if (s.message_id) ids.add(s.message_id);
      });
      setSavedMessageIds(ids);
    } catch (err) {
      console.error('Error fetching saved messages:', err);
    }
  };

  const handleToggleSaveMessage = async (msgId: string, type: 'direct' | 'group') => {
    if (!user) return;

    try {
      const isSaved = savedMessageIds.has(msgId);
      const column = type === 'direct' ? 'direct_message_id' : 'message_id';
      const itemType = type === 'direct' ? 'direct_message' : 'message';

      if (isSaved) {
        const { error } = await supabase
          .from('saved_items')
          .delete()
          .eq('user_id', user.id)
          .eq(column, msgId);
        
        if (error) throw error;
        setSavedMessageIds(prev => {
          const next = new Set(prev);
          next.delete(msgId);
          return next;
        });
      } else {
        const { error } = await supabase
          .from('saved_items')
          .insert({
            user_id: user.id,
            [column]: msgId,
            item_type: itemType
          });
        
        if (error) throw error;
        setSavedMessageIds(prev => new Set(prev).add(msgId));
      }
    } catch (err) {
      console.error('Error toggling save message:', err);
    }
  };
  const [uploadingImage, setUploadingImage] = useState(false);
  const { requestCrop, cropper } = useImageCropper();
  const chatEndRef = useRef<HTMLDivElement>(null);
  // The scrollable message column. Needed to hold the reader's position when an
  // older page is prepended, and to tell an initial load (scroll to newest)
  // apart from a pagination load (stay put).
  const messagesContainerRef = useRef<HTMLDivElement>(null);
  // Set immediately before an older page is prepended; consumed by the
  // auto-scroll effect so that one render does not jump to the newest message.
  const suppressAutoScrollRef = useRef(false);

  useEffect(() => {
    if (!user || !selectedConv) return;
    const node = messagesContainerRef.current;
    if (!node) return;
    const field = 'scroll:' + selectedConv.id;
    const saved = getRouteUiState(user.id, '/messages', field);
    const save = () => {
      setRouteUiState(user.id, '/messages', field, Math.max(0, Math.round(node.scrollTop)));
    };
    node.addEventListener('scroll', save, { passive: true });
    if (typeof saved === 'number') {
      suppressAutoScrollRef.current = true;
      requestAnimationFrame(() => {
        requestAnimationFrame(() => { node.scrollTop = saved; });
      });
    }
    return () => {
      save();
      node.removeEventListener('scroll', save);
    };
  }, [selectedConv?.id, user]);

  useEffect(() => {
    const init = async () => {
      if (user) {
        const supportId = await fetchAdminId();
        const cached = queryClient.getQueryData<Conversation[]>(
          queryKeys.messages.conversations(user.id),
        );
        const hasCachedSnapshot = cached !== undefined;
        if (hasCachedSnapshot) {
          setConversations(cached);
          const requestedId = searchParams.get('id');
          if (requestedId) {
            setSelectedConv(cached.find(item => item.id === requestedId) || null);
          }
          setLoading(false);
        }
        // An empty array is a renderable snapshot, not proof that the inbox is
        // still empty. Always reconcile after hydration so a first-render []
        // can never suppress the only database request for this route.
        await fetchConversations(user.id, supportId, !hasCachedSnapshot);
      }
    };
    init();
  }, [queryClient, user]);

  const fetchAdminId = async () => {
    const cached = queryClient.getQueryData<string | null>(queryKeys.messages.supportContact());
    if (cached !== undefined && cached !== null) {
      setAdminId(cached);
      return cached;
    }
    // Was a lookup by hardcoded email on profiles. profiles.email is admin-only
    // now, and every user opening Messages ran this — so the support account id
    // comes from an RPC that resolves it server-side instead.
    const { data } = await supabase.rpc('support_contact_id');
    const id = (data as string | null) ?? null;
    if (id) setAdminId(id);
    queryClient.setQueryData(queryKeys.messages.supportContact(), id);
    // Returned as well as stored: setAdminId only lands on the next render, and
    // fetchConversations runs immediately after this in the same async flow.
    return id;
  };

  const fetchConversations = async (
    userId: string,
    supportId: string | null = adminId,
    showInitialLoading = true,
  ) => {
    try {
      if (showInitialLoading) setLoading(true);
      const convs: Conversation[] = [];

      // 1. Fetch all messages from both tables to find unique interactions
      const [adminMsgsRes, directMsgsRes] = await Promise.all([
        supabase
          .from('admin_user_messages')
          .select('id, sender_id, receiver_id, message, created_at')
          .or(`sender_id.eq.${userId},receiver_id.eq.${userId}`)
          .order('created_at', { ascending: false }),
        supabase
          .from('direct_messages')
          .select('id, sender_id, receiver_id, content, created_at, business_id')
          .or(`sender_id.eq.${userId},receiver_id.eq.${userId}`)
          .order('created_at', { ascending: false })
      ]);

      if (adminMsgsRes.error) throw adminMsgsRes.error;
      if (directMsgsRes.error) throw directMsgsRes.error;

      // Merge and sort all messages to find the absolute latest for each contact
      const allMsgs = [
        ...(adminMsgsRes.data || []).map(m => ({ ...m, type: 'admin' as const })),
        ...(directMsgsRes.data || []).map(m => ({ ...m, type: 'direct' as const, message: m.content }))
      ].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

      const userIds = new Set<string>();
      const lastMessagesMap = new Map<string, any>();
      const businessMap = new Map<string, string>(); 
      const contactBusinessIds = new Set<string>();

      allMsgs.forEach((msg: any) => {
        const otherId = msg.sender_id === userId ? msg.receiver_id : msg.sender_id;
        if (!userIds.has(otherId)) {
          userIds.add(otherId);
          lastMessagesMap.set(otherId, msg);
        }
        
        // If there's a business_id in any message with this contact, track it
        if (msg.business_id) {
          businessMap.set(otherId, msg.business_id);
          contactBusinessIds.add(msg.business_id);
        }
      });

      setUserToBusinessMap(businessMap);

      // Ensure admin is in the list
      if (supportId && !userIds.has(supportId)) {
        userIds.add(supportId);
      }

      // Ensure target user from search params is in the list
      const targetId = searchParams.get('id');
      if (targetId && !userIds.has(targetId)) {
        userIds.add(targetId);
      }

      if (userIds.size > 0) {
        // Fetch profiles and business profiles in parallel
        const [profilesRes, businessByOwnerRes, businessByIdRes] = await Promise.all([
          supabase
            .from('profiles')
            .select('id, full_name, avatar_url')
            .in('id', Array.from(userIds)),
          supabase
            .from('business_profiles')
            .select('id, business_name, logo_url, owner_id')
            .in('owner_id', Array.from(userIds)),
          contactBusinessIds.size > 0 ? supabase
            .from('business_profiles')
            .select('id, business_name, logo_url, owner_id')
            .in('id', Array.from(contactBusinessIds)) : Promise.resolve({ data: [] })
        ]);

        if (profilesRes.error) throw profilesRes.error;

        const allBusinessProfiles = [
          ...(businessByOwnerRes.data || []),
          ...(businessByIdRes.data || [])
        ];

        // Fetch unread counts
        const { data: unreadAdmin } = await supabase
          .from('admin_user_messages')
          .select('sender_id')
          .eq('receiver_id', userId)
          .eq('is_read', false);
          
        const { data: unreadDirect } = await supabase
          .from('direct_messages')
          .select('sender_id')
          .eq('receiver_id', userId)
          .eq('is_read', false);

        const unreadCounts = new Map<string, number>();
        unreadAdmin?.forEach(msg => {
          unreadCounts.set(msg.sender_id, (unreadCounts.get(msg.sender_id) || 0) + 1);
        });
        unreadDirect?.forEach(msg => {
          unreadCounts.set(msg.sender_id, (unreadCounts.get(msg.sender_id) || 0) + 1);
        });

        // Pre-fetch my business IDs
        const { data: myBusinesses } = await supabase
          .from('business_profiles')
          .select('id')
          .eq('owner_id', userId);
        const myBusinessIds = new Set(myBusinesses?.map(b => b.id) || []);

        profilesRes.data?.forEach(profile => {
          const lastMsg = lastMessagesMap.get(profile.id);
          // Identified by id, not by a hardcoded email: profiles.email is no
          // longer readable from a session.
          const isAdmin = !!supportId && profile.id === supportId;
          
          // Improved Name/Avatar Logic
          let displayName = profile.full_name || t('userSingular');
          let displayAvatar = profile.avatar_url;
          
          let amISpecialistForThisConv = false;
          const conversationBusinessId = businessMap.get(profile.id);
          
          if (isAdmin) {
            displayName = 'Suporte IMMIGRATION';
            displayAvatar = "/logo_edx.png";
          } else {
            // Check if I (current user) am acting as a specialist in this conversation
            amISpecialistForThisConv = !!(conversationBusinessId && myBusinessIds.has(conversationBusinessId));
            
            if (!amISpecialistForThisConv) {
              // Either I'm a client speaking to a business, 
              // or it's a user-to-user chat where the other person might be a business.
              let business = conversationBusinessId ? allBusinessProfiles.find(b => b.id === conversationBusinessId) : null;
              if (!business) {
                business = allBusinessProfiles.find(b => b.owner_id === profile.id);
              }
              
              if (business) {
                displayName = business.business_name;
                displayAvatar = business.logo_url;
              }
            }
          }
          
          convs.push({
            id: profile.id,
            type: isAdmin ? 'admin' : 'user',
            name: displayName,
            icon: isAdmin ? '🛡️' : undefined,
            avatar: displayAvatar,
            lastMessage: lastMsg?.message || (isAdmin ? 'Inicie uma conversa com o suporte' : 'Nenhuma mensagem ainda'),
            lastMessageTime: lastMsg?.created_at,
            unreadCount: unreadCounts.get(profile.id) || 0,
            businessId: !isAdmin && !amISpecialistForThisConv ? (businessMap.get(profile.id) || allBusinessProfiles.find(b => b.owner_id === profile.id)?.id) : undefined
          });
        });
      }

      // Sort conversations by last message time
      convs.sort((a, b) => {
        const timeA = a.lastMessageTime ? new Date(a.lastMessageTime).getTime() : 0;
        const timeB = b.lastMessageTime ? new Date(b.lastMessageTime).getTime() : 0;
        return timeB - timeA;
      });

      // Pin support chat to top
      const supportIdx = convs.findIndex(c => c.type === 'admin');
      if (supportIdx > -1) {
        const support = convs.splice(supportIdx, 1)[0];
        support.isPinned = true;
        convs.unshift(support);
      } else {
        // If support not in messages yet, we can still show it if we have adminId
        // but it's usually better to let the initial logic handle it.
      }

      setConversations(convs);
      queryClient.setQueryData(queryKeys.messages.conversations(userId), convs);

      // Handle initial selection from search params
      const type = searchParams.get('type');
      const id = searchParams.get('id');
      
      if (type === 'admin' || (type === 'user' && id)) {
        const targetId = type === 'admin' ? supportId : id;
        const conv = convs.find(c => c.id === targetId);
        if (conv) setSelectedConv(conv);
        else if (type === 'admin' && supportId) {
           // If admin not in list but we want to talk to them
           setSelectedConv(convs.find(c => c.id === supportId) || null);
        }
      } else if (convs.length > 0 && !searchParams.get('id')) {
        // No auto-selection to show list first
        // setSelectedConv(convs[0]);
      }

    } catch (err) {
      console.error('Error fetching conversations:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (selectedConv && user) {
      const cachedThread = queryClient.getQueryData<CachedMessageThread>(
        queryKeys.messages.thread(user.id, selectedConv.id),
      );
      if (!cachedThread) void fetchMessages();
      fetchBookings(); // Fetch bookings info for count/badge
      
      const adminSubscription = supabase
        .channel(`admin_chat_${user.id}_${selectedConv.id}`)
        .on('postgres_changes', { 
          event: 'INSERT', 
          schema: 'public', 
          table: 'admin_user_messages'
        }, (payload) => {
          const newMsg = payload.new;
          const isFromSelected = (newMsg.sender_id === user.id && newMsg.receiver_id === selectedConv.id) ||
                                (newMsg.sender_id === selectedConv.id && newMsg.receiver_id === user.id);
          
          if (isFromSelected) {
            // appendRealtimeMessage de-duplicates on (source, id) and returns the
            // SAME array when the message is already present, so a repeated
            // delivery cannot re-render the thread. It also caps retention, which
            // the previous unbounded concat did not.
            setMessages(prev => appendRealtimeMessage(prev, { ...newMsg, type: 'admin', message: newMsg.message }));
            if (newMsg.receiver_id === user.id) {
              supabase.from('admin_user_messages').update({ is_read: true }).eq('id', newMsg.id).then();
            }
          }
        })
        .subscribe();

      const directSubscription = supabase
        .channel(`direct_chat_${user.id}_${selectedConv.id}`)
        .on('postgres_changes', { 
          event: 'INSERT', 
          schema: 'public', 
          table: 'direct_messages'
        }, (payload) => {
          const newMsg = payload.new;
          const isFromSelected = (newMsg.sender_id === user.id && newMsg.receiver_id === selectedConv.id) ||
                                (newMsg.sender_id === selectedConv.id && newMsg.receiver_id === user.id);
          
          if (isFromSelected) {
            setMessages(prev => appendRealtimeMessage(prev, { ...newMsg, type: 'direct', message: newMsg.content }));
            if (newMsg.receiver_id === user.id) {
              supabase.from('direct_messages').update({ is_read: true }).eq('id', newMsg.id).then();
            }
          }
        })
        .subscribe();

      // Mark messages as read
      Promise.all([
        supabase.from('admin_user_messages').update({ is_read: true }).eq('receiver_id', user.id).eq('sender_id', selectedConv.id).eq('is_read', false),
        supabase.from('direct_messages').update({ is_read: true }).eq('receiver_id', user.id).eq('sender_id', selectedConv.id).eq('is_read', false)
      ]);

      return () => {
        // removeChannel, not unsubscribe: unsubscribe() closes the socket topic
        // but leaves the channel object registered on the Supabase client. These
        // channels are keyed by the selected conversation, so switching chats
        // repeatedly accumulated one dead channel object per switch for the life
        // of the tab. removeChannel unsubscribes AND deregisters.
        void supabase.removeChannel(adminSubscription);
        void supabase.removeChannel(directSubscription);
      };
    }
  }, [selectedConv, user, adminId, queryClient]);

  // Both channels above auto-reconnect their own socket after a drop, but a
  // message sent to/from this conversation during the gap is simply missed —
  // resubscribing does not replay it. fetchMessages() self-guards on
  // !user/!selectedConv, so this is a no-op with nothing open.
  useReconnectEffect(() => { void fetchMessages(); });

  /**
   * Keeps the newest message in view.
   *
   * The suppression flag is a ref, not state, deliberately. This effect depends
   * on `messages`, and a prepend changes `messages` — so a state flag would
   * have to flip back to false afterwards, which would re-run this effect and
   * scroll to the bottom anyway, exactly the jump it is meant to prevent. A ref
   * is set before the prepend and consumed by the very run the prepend causes.
   */
  useEffect(() => {
    if (suppressAutoScrollRef.current) {
      suppressAutoScrollRef.current = false;
      return;
    }
    if (chatEndRef.current) {
      chatEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages]);

  /**
   * One bounded page of conversation history, newest first.
   *
   * Both tables are still read — see the note in lib/messagePagination.ts for
   * why reading only the table implied by `selectedConv.type` would risk hiding
   * history written against a previous admin account. What changed is that each
   * read is now limited and cursor-filtered instead of pulling the whole
   * conversation, which is what made opening a chat cost O(total history).
   */
  const fetchMessagePage = async (cursor: MessageCursor | null) => {
    if (!user || !selectedConv) return null;

    const pairFilter =
      `and(sender_id.eq.${user.id},receiver_id.eq.${selectedConv.id}),` +
      `and(sender_id.eq.${selectedConv.id},receiver_id.eq.${user.id})`;

    const applyWindow = (query: any) => {
      // Two separate .or() calls: PostgREST ANDs repeated top-level filters, so
      // this narrows the pair filter rather than widening it.
      const windowed = cursor ? query.or(cursorFilter(cursor)) : query;
      return windowed
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .limit(MESSAGE_PAGE_SIZE);
    };

    const [adminMsgsRes, directMsgsRes] = await Promise.all([
      applyWindow(
        supabase.from('admin_user_messages').select(ADMIN_MESSAGE_COLUMNS).or(pairFilter)
      ),
      applyWindow(
        supabase.from('direct_messages').select(DIRECT_MESSAGE_COLUMNS).or(pairFilter)
      ),
    ]);

    if (adminMsgsRes.error) throw adminMsgsRes.error;
    if (directMsgsRes.error) throw directMsgsRes.error;

    // `message` is normalised across the two schemas here, exactly as before:
    // admin rows carry `message`, direct rows carry `content`.
    const adminRows = (adminMsgsRes.data || []).map((m: any) => ({ ...m, type: 'admin' as const, message: m.message }));
    const directRows = (directMsgsRes.data || []).map((m: any) => ({ ...m, type: 'direct' as const, message: m.content }));

    return mergeMessagePage([adminRows, directRows], MESSAGE_PAGE_SIZE);
  };

  const fetchMessages = async () => {
    if (!user || !selectedConv) return;

    try {
      // Reconciliation must never replace a renderable cached thread with a
      // skeleton. Only a conversation with no usable snapshot is initial load.
      setLoadingMessages(messages.length === 0);
      const page = await fetchMessagePage(null);
      if (!page) return;

      setMessages(toChronological(page.items));
      setMessageCursor(page.nextCursor);
      setHasMoreMessages(page.hasMore);
    } catch (err) {
      console.error('Error fetching messages:', err);
    } finally {
      setLoadingMessages(false);
    }
  };

  /**
   * Loads the next older page and prepends it.
   *
   * The guard on `loadingOlderMessages` is what stops the "load older" control
   * from firing a second request while the first is still in flight — the
   * duplicate-page bug that repeated clicks or a scroll observer would
   * otherwise cause.
   */
  const loadOlderMessages = async () => {
    if (!messageCursor || loadingOlderMessages || !hasMoreMessages) return;

    const container = messagesContainerRef.current;
    // Anchor on distance from the BOTTOM: prepending changes scrollHeight, so
    // restoring the old scrollTop would jump. Bottom distance is invariant
    // under a prepend, which keeps the reader on the message they were looking at.
    const distanceFromBottom = container ? container.scrollHeight - container.scrollTop : 0;

    try {
      setLoadingOlderMessages(true);
      const page = await fetchMessagePage(messageCursor);
      if (!page) return;

      suppressAutoScrollRef.current = true;
      setMessages((previous) => prependOlderMessages(previous, page.items));
      setMessageCursor(page.nextCursor);
      setHasMoreMessages(page.hasMore);

      // Restore after the browser has laid the new rows out.
      requestAnimationFrame(() => {
        const node = messagesContainerRef.current;
        if (node) node.scrollTop = node.scrollHeight - distanceFromBottom;
      });
    } catch (err) {
      console.error('Error loading older messages:', err);
    } finally {
      setLoadingOlderMessages(false);
    }
  };

  const deleteConversation = async (convId: string) => {
    if (!user || !confirm(t('confirmDeleteWholeConversation'))) return;

    try {
      const lastMsg = conversations.find(c => c.id === convId);
      const table = lastMsg?.type === 'admin' ? 'admin_user_messages' : 'direct_messages';

      const { error } = await supabase
        .from(table)
        .delete()
        .or(`and(sender_id.eq.${user.id},receiver_id.eq.${convId}),and(sender_id.eq.${convId},receiver_id.eq.${user.id})`);

      if (error) throw error;

      setConversations(prev => prev.filter(c => c.id !== convId));
      if (selectedConv?.id === convId) {
        setSelectedConv(null);
        setMessages([]);
      }
    } catch (err) {
      console.error('Error deleting conversation:', err);
      addToast(t('toastErrDeleteConversation'), 'error');
    }
  };

  /**
   * Performs (or retries) one insert for an already-visible optimistic row.
   *
   * Both a fresh send and a retry converge here so they share one failure path.
   * The 23505 tolerance is what makes a retry safe to repeat: if the FIRST
   * attempt actually landed and only its response was lost (a dropped
   * connection, a slow tab), the retry's insert collides on the client-supplied
   * `id` primary key rather than creating a second message — that collision
   * means "this message already exists", which is success, not failure.
   *
   * No cache/state write on success beyond clearing `pending`: the realtime
   * subscription's own INSERT event will also arrive carrying this same id,
   * and appendRealtimeMessage already de-duplicates on (type, id) — so the
   * echo is absorbed as a no-op rather than reconciled here. That dedup is
   * exactly what stops a real double row.
   */
  const sendMessageAttempt = async (
    table: 'admin_user_messages' | 'direct_messages',
    tempId: string,
    intent: OutgoingMessageIntent
  ) => {
    try {
      // Writes go through the Worker's rate-limited /api/social/message and
      // /api/social/admin-message routes (production hardening) rather than
      // straight to Supabase — see worker/index.ts handleMessageCreate, which
      // picks the right column shape per table itself.
      const send = table === 'admin_user_messages' ? messageApi.sendAdmin : messageApi.sendDirect;
      await send({
        id: intent.id ?? tempId,
        receiverId: intent.receiverId,
        text: intent.text,
        imageUrl: intent.imageUrl ?? undefined,
        replyToId: intent.replyToId ?? undefined,
        businessId: intent.businessId ?? undefined,
      });

      setMessages(prev => prev.map(m => (m.id === tempId ? { ...m, pending: false, failed: false } : m)));
    } catch (err) {
      console.error('Error sending message:', err);
      setMessages(prev => prev.map(m => (m.id === tempId ? { ...m, pending: false, failed: true } : m)));
      // Previously console-only, which is how the reply bug stayed invisible:
      // the send failed, the composer kept the text, and nothing told the user.
      // Now the failed bubble itself is also the retry affordance, so this
      // toast does not need to duplicate one.
      addToast(
        describeSocialError(err, t('toastMessageSendFailed') || 'Não foi possível enviar a mensagem.', t('accountLockedApi')),
        'error',
      );
    }
  };

  const handleSendMessage = async (imageUrl?: string) => {
    if (!newMessage.trim() && !imageUrl) return;
    if (!user || !selectedConv) return;

    const lastMsg = conversations.find(c => c.id === selectedConv.id);
    const table = messageTableFor(lastMsg?.type);
    const tempId = crypto.randomUUID();
    const text = newMessage;
    const replyToId = replyingTo?.id;
    const businessId = userToBusinessMap.get(selectedConv.id) || initialBusinessId;

    // Shown immediately, before the network round-trip — the composer used to
    // stay empty until the realtime echo came back, which made every send feel
    // as slow as the socket rather than as fast as the tap. `type` matches what
    // the realtime handlers below tag their own rows with, which is what lets
    // appendRealtimeMessage recognise the eventual echo as the same message.
    setMessages(prev => appendRealtimeMessage(prev, {
      id: tempId,
      type: table === 'admin_user_messages' ? 'admin' : 'direct',
      sender_id: user.id,
      receiver_id: selectedConv.id,
      message: text,
      content: text,
      image_url: imageUrl ?? null,
      reply_to_id: replyToId ?? null,
      business_id: businessId ?? null,
      created_at: new Date().toISOString(),
      is_read: false,
      pending: true,
      failed: false,
    }));
    setNewMessage('');
    setReplyingTo(null);

    // The payload is assembled per table rather than shared then patched. The
    // previous shape put reply_to_id on every message, and direct_messages has
    // no such column — PostgREST rejected the whole insert, so replying in an
    // ordinary conversation silently sent nothing.
    await sendMessageAttempt(table, tempId, {
      senderId: user.id,
      receiverId: selectedConv.id,
      text,
      imageUrl,
      replyToId,
      businessId,
      id: tempId,
    });
  };

  /** Re-attempts a failed send using the exact content already shown in the bubble. */
  const retryFailedMessage = async (msg: any) => {
    if (msg.pending || !msg.failed) return;
    const table: 'admin_user_messages' | 'direct_messages' =
      msg.type === 'admin' ? 'admin_user_messages' : 'direct_messages';

    setMessages(prev => prev.map(m => (m.id === msg.id ? { ...m, pending: true, failed: false } : m)));

    await sendMessageAttempt(table, msg.id, {
      senderId: msg.sender_id,
      receiverId: msg.receiver_id,
      text: msg.message ?? msg.content ?? '',
      imageUrl: msg.image_url ?? undefined,
      replyToId: msg.reply_to_id ?? undefined,
      businessId: msg.business_id ?? undefined,
      id: msg.id,
    });
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !user || !selectedConv) return;

    if (selectedConv.type === 'user') {
      addToast('As imagens devem ser enviadas por email ou outro meio de concordância entre os dois usuários para evitar imagens inadequadas dentro da plataforma, pedimos a vossa compreensão, obrigado! EQUIPE IMMIGRATION.', 'info');
      return;
    }

    // Chat bubbles render at the image's own shape, so nothing is cropped away by
    // default — the cropper is here to trim and reframe, not to impose a ratio.
    const cropped = await requestCrop(file, 'chatImage');
    if (!cropped) return;

    try {
      setUploadingImage(true);
      const { url: publicUrl } = await uploadToR2('chat_images', cropped);
      await handleSendMessage(publicUrl);
    } catch (err) {
      console.error('Error uploading image:', err);
    } finally {
      setUploadingImage(false);
    }
  };

    // The waiting state is the loaded screen with its rows still empty — same header,
    // same geometry, same floating search. Drawn any other way, the inbox visibly
    // changes shape the moment the conversations land.
    if (loading) {
      return (
        <div className={cn('imsg mx-auto flex w-full overflow-hidden', isDock ? 'h-full' : 'h-[calc(100vh-32px)]')}>
          <div className={cn('imsg imsg-inbox relative z-20 w-full', !isDock && 'border-r border-border md:w-[360px] lg:w-[390px]')}>
            <header className="ui-bar imsg-uibar">
              <div className="ui-bar-side" />
              <h1>{isDock ? (t('conversations') || 'Conversas') : t('messages')}</h1>
              <div className="ui-bar-side" />
            </header>
            <p className="ui-subtitle imsg-subtitle">{t('loading') || 'A carregar...'}</p>
            <div className="imsg-scroll" aria-busy="true">
              {Array.from({ length: 8 }).map((_, i) => (
                <div key={i} className="imsg-row">
                  <span className="imsg-avatar"><Skeleton className="h-full w-full rounded-full" /></span>
                  <span className="imsg-rowbody">
                    <span className="imsg-rowhead"><Skeleton className="h-3.5 w-32" /></span>
                    <span className="imsg-preview"><Skeleton className="h-3 w-full max-w-[13rem]" /></span>
                  </span>
                </div>
              ))}
            </div>
          </div>
          <div className={cn('imsg-chat flex-1 flex-col items-center justify-center', isDock ? 'hidden' : 'hidden md:flex')}>
            <MessageSquare className="mb-3 text-muted-foreground" size={32} />
            <span className="text-sm font-semibold text-muted-foreground">{t('loadingMessagesPanel')}</span>
          </div>
        </div>
      );
    }

  const dateLocale = LOCALE_BY_LANGUAGE[language] || 'pt-PT';
  const visibleConversations = conversations.filter((conv) => {
    const query = conversationSearch.trim().toLowerCase();
    if (unreadOnly && !conv.unreadCount) return false;
    return !query || conv.name.toLowerCase().includes(query) || (conv.lastMessage || '').toLowerCase().includes(query);
  });

  return (
    <div className={cn(
      'imsg mx-auto flex w-full overflow-hidden',
      isDock ? 'h-full' : 'h-[calc(100vh-32px)] max-w-[1440px] border-x border-border',
    )}>
      {/* Sidebar — the inbox, drawn as Apple's Messages draws it: a large title, rows with no
          cards, and glass controls floating over the scroll (Editar, filter, and a search pill
          at the bottom) instead of a header bar and a search box in the flow. */}
      <div className={cn(
        'imsg imsg-inbox relative z-20 w-full',
        isDock ? 'border-r-0' : 'border-r border-border md:w-[360px] lg:w-[390px]',
        selectedConv && (isDock ? 'hidden' : 'hidden md:flex')
      )}>
        {/* The header is the Edit Profile page's own: `.ui-bar` with the title between two
            `.ui-bar-side` slots. Rendering it is also what stands the platform's old navbar
            down on a phone (surface.css), so the inbox carries the only header — which is why
            leaving has to be offered here. Back sits alone on the left, the way every other
            page draws it; edit and the unread filter share the right slot. Docked inside
            another page, the inbox is not the thing you would be leaving, so it has no back. */}
        <header className="ui-bar imsg-uibar">
          <div className="ui-bar-side">
            {!isDock && (
              <button
                type="button"
                className="ui-control"
                onClick={() => navigate(-1)}
                aria-label={t('back') || 'Voltar'}
                title={t('back') || 'Voltar'}
              >
                <ArrowLeft size={20} />
              </button>
            )}
          </div>
          <h1>{isDock ? (t('conversations') || 'Conversas') : t('messages')}</h1>
          <div className="ui-bar-side">
            <button
              type="button"
              className={cn('ui-control', editMode && 'ui-control--primary')}
              onClick={() => setEditMode((v) => !v)}
              aria-pressed={editMode}
              aria-label={editMode ? t('done') : t('edit')}
              title={editMode ? t('done') : t('edit')}
            >
              {editMode ? <Check size={20} /> : <Pencil size={18} />}
            </button>
            <button
              type="button"
              className={cn('ui-control', unreadOnly && 'ui-control--primary')}
              onClick={() => setUnreadOnly((v) => !v)}
              aria-pressed={unreadOnly}
              aria-label={t('imsgFilterUnread')}
              title={t('imsgFilterUnread')}
            >
              <ListFilter size={19} />
            </button>
          </div>
        </header>
        <p className="ui-subtitle imsg-subtitle">
          {conversations.length} {t('conversations')}{unreadOnly ? ` · ${t('imsgFilterUnread')}` : ''}
        </p>

        <div className="imsg-scroll">

          {visibleConversations.length === 0 ? (
            <div className="imsg-empty">{t('noResultsForFilter')}</div>
          ) : (
            visibleConversations.map((conv) => (
              <button
                key={conv.id}
                type="button"
                className="imsg-row"
                data-selected={selectedConv?.id === conv.id}
                onClick={() => {
                  if (editMode) return;
                  setSelectedConv(conv);
                  // replace: true — this is view state (which conversation is
                  // open), not real navigation. Without it, every conversation
                  // click pushed a new history entry, so the page's own back
                  // button had to be clicked once per conversation ever opened
                  // before it would actually leave /messages.
                  setSearchParams({ id: conv.id, type: conv.type }, { replace: true });
                }}
              >
                {conv.unreadCount ? <span className="imsg-unread" aria-hidden /> : null}
                {editMode && (
                  <span
                    role="button"
                    tabIndex={0}
                    aria-label={t('delete')}
                    className="imsg-delete"
                    onClick={(event) => { event.stopPropagation(); deleteConversation(conv.id); }}
                  >
                    <Minus size={16} strokeWidth={3.2} />
                  </span>
                )}
                <span className="imsg-avatar">
                  <AvatarFace src={conv.avatar} name={conv.name} />
                </span>
                <span className="imsg-rowbody">
                  <span className="imsg-rowhead">
                    <span className="imsg-name">{conv.name}</span>
                    {conv.lastMessageTime && (
                      <span className="imsg-time">{inboxDate(conv.lastMessageTime, dateLocale, t('imsgYesterday'))}</span>
                    )}
                    <ChevronRight className="imsg-chevron" strokeWidth={2.6} />
                  </span>
                  <span className="imsg-preview">{conv.lastMessage || ''}</span>
                </span>
              </button>
            ))
          )}
          {/* Room for the floating search bar, so the last row can scroll clear of it. */}
          <div aria-hidden style={{ height: 'calc(env(safe-area-inset-bottom) + 96px)' }} />
        </div>

        <div className="imsg-bottombar">
          <label className="imsg-search imsg-glass">
            <Search />
            <input
              type="text"
              placeholder={t('search')}
              aria-label={t('search')}
              value={conversationSearch}
              onChange={(event) => setConversationSearch(event.target.value)}
            />
          </label>
        </div>
      </div>

      {/* Main Chat Area */}
      <div className={cn(
        'relative h-full flex-1 flex-col bg-background',
        isDock
          ? (selectedConv ? 'flex' : 'hidden')
          : selectedConv
            ? 'fixed inset-0 z-[9999] flex h-[100dvh] md:relative md:inset-auto md:z-auto md:h-full'
            : 'hidden md:flex'
      )}>
        <AnimatePresence mode="wait">
          {selectedConv ? (
            <motion.div 
               key={selectedConv.id}
               initial={{ opacity: 0, x: 20 }}
               animate={{ opacity: 1, x: 0 }}
               exit={{ opacity: 0, x: -20 }}
               className="imsg-chat flex-1 overflow-hidden text-left"
            >
               {/* Header — no bar. As in Messages: a glass back circle, the contact's avatar
                  centred with the name in a glass capsule beneath it, and the conversation's own
                  controls as small glass circles at the right. It floats over the messages, which
                  scroll under its blur. On desktop the parent is `md:relative`, so the safe-area
                  inset it accounts for is simply 0. */}
              <header className="imsg-chathead">
                <div className="imsg-headside imsg-headside--left">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedConv(null);
                      setSearchParams({}, { replace: true });
                    }}
                    aria-label={t('back') || 'Voltar'}
                    className={cn('imsg-circle imsg-glass', !isDock && 'imsg-circle--phoneonly')}
                  >
                    <ChevronLeft size={24} strokeWidth={2.6} />
                  </button>
                </div>

                <div
                  className="imsg-headavatar"
                  style={selectedConv.businessId ? { cursor: 'pointer' } : undefined}
                  onClick={() => {
                    if (selectedConv.businessId) navigate(`/specialists/${selectedConv.businessId}`);
                  }}
                >
                  <AvatarFace src={selectedConv.avatar} name={selectedConv.name} big />
                </div>
                <div
                  className="imsg-headname imsg-glass"
                  data-link={Boolean(selectedConv.businessId)}
                  onClick={() => {
                    if (selectedConv.businessId) navigate(`/specialists/${selectedConv.businessId}`);
                  }}
                >
                  <span>{selectedConv.name}</span>
                  <ChevronRight strokeWidth={2.8} />
                </div>

                <div className="imsg-headside imsg-headside--right">
                  {selectedConv.type === 'admin' && paymentAssistanceActive && (
                    <button
                      type="button"
                      onClick={() => setShowPaymentModal(true)}
                      title={t('finPay') || 'Pagar'}
                      aria-label={t('finPay') || 'Pagar'}
                      className="imsg-circle imsg-circle--sm imsg-glass"
                      style={{ color: 'var(--imsg-out)' }}
                    >
                      <Landmark size={16} />
                    </button>
                  )}
                  {selectedConv.type !== 'admin' && (
                    <button
                      type="button"
                      onClick={() => setShowServices(!showServices)}
                      title={t('appointments')}
                      aria-label={t('appointments')}
                      className="imsg-circle imsg-circle--sm imsg-glass"
                      style={showServices ? { color: 'var(--imsg-blue)' } : undefined}
                    >
                      <Calendar size={16} />
                      {bookings.length > 0 && !showServices && (
                        <span className="imsg-badge">{bookings.length}</span>
                      )}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowUserActions(true)}
                    title={t('userOptions') || 'Opções'}
                    aria-label={t('userOptions') || 'Opções'}
                    aria-haspopup="dialog"
                    className="imsg-circle imsg-circle--sm imsg-glass"
                  >
                    <MoreHorizontal size={17} />
                  </button>
                </div>
              </header>

              <div className="flex-1 flex min-h-0 relative bg-background">
                {/* Messages Area */}
                <div
                  ref={messagesContainerRef}
                  className="imsg-messages"
                  onClick={() => setActiveMessageActionsId(null)}
                >
                  {loadingMessages ? (
                    <MessageSkeleton />
                  ) : (
                    <>
                      {hasMoreMessages && (
                        <div className="flex justify-center pb-4">
                          <button
                            type="button"
                            onClick={loadOlderMessages}
                            disabled={loadingOlderMessages}
                            className="rounded-full bg-surface-2 px-4 py-1.5 text-xs font-semibold text-muted-foreground ring-1 ring-border transition-opacity hover:opacity-80 disabled:opacity-50"
                          >
                            {loadingOlderMessages
                              ? (t('loading') || 'A carregar...')
                              : (t('loadOlderMessages') || 'Carregar mensagens anteriores')}
                          </button>
                        </div>
                      )}
                      {messages.map((msg, idx) => {
                        const isMe = msg.sender_id === user?.id;
                        const showDate = idx === 0 || new Date(msg.created_at).toDateString() !== new Date(messages[idx-1].created_at).toDateString();
                        const nextMessage = messages[idx + 1];
                        const isLastInGroup = !nextMessage
                          || nextMessage.sender_id !== msg.sender_id
                          || new Date(nextMessage.created_at).toDateString() !== new Date(msg.created_at).toDateString();
                        const hasText = Boolean(msg.message?.trim());
                        
                        return (
                          <div key={msg.id}>
                            {showDate && (
                              <div className="imsg-sep">{chatSeparator(msg.created_at, dateLocale, t('imsgToday'))}</div>
                            )}
                            <div className={cn('imsg-line', isMe ? 'imsg-line--out' : 'imsg-line--in')} data-last={isLastInGroup}>
                              <div className="imsg-stack">
                                {msg.reply_to_id && (
                                  <div className={cn("mb-1 max-w-full px-2 opacity-80", isMe ? "text-right" : "text-left")}>
                                     <div className="imsg-quote">
                                        Respondeu a: "{messages.find(m => m.id === msg.reply_to_id)?.message?.slice(0, 45) || 'Mensagem apagada'}..."
                                     </div>
                                   </div>
                                )}
                                {/* Instagram-style story reply: a small thumbnail snapshot of the story's
                                    own photo (see story_preview_url on the migration), not a live join —
                                    it keeps rendering after the story itself expires and is hard-deleted. */}
                                {msg.story_preview_url && (
                                  <button
                                    type="button"
                                    onClick={(event) => {
                                      event.stopPropagation();
                                      if (msg.story_id) openStoryReply(msg.story_id);
                                    }}
                                    disabled={!msg.story_id}
                                    className={cn(
                                      "mb-1 flex items-center gap-2 px-2",
                                      isMe ? "flex-row-reverse" : "flex-row",
                                      msg.story_id && "cursor-pointer"
                                    )}
                                  >
                                    <img
                                      src={msg.story_preview_url}
                                      alt=""
                                      className="h-14 w-10 shrink-0 rounded-lg object-cover ring-1 ring-border transition-opacity hover:opacity-90"
                                    />
                                    <span className="text-[11px] font-semibold text-muted-foreground">
                                      {isMe ? t('storyReplySentLabel') : t('storyReplyReceivedLabel')}
                                    </span>
                                  </button>
                                )}
                                <div className={cn('imsg-bubble', isMe && 'imsg-bubble--out', !hasText && 'imsg-bubble--media', msg.pending && 'imsg-bubble--pending', msg.failed && 'imsg-bubble--failed')} data-tail={isLastInGroup}
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    setActiveMessageActionsId((current) => current === msg.id ? null : msg.id);
                                  }}
                                >
                                  {msg.image_url && (
                                    <div className={cn("overflow-hidden rounded-2xl", hasText && "mb-2")}>
                                      <img src={msg.image_url} alt={t('sentAlt')} className="block max-h-80 max-w-full cursor-pointer object-cover transition-opacity hover:opacity-90" onClick={(event) => { event.stopPropagation(); openSafeExternalUrl(msg.image_url); }} />
                                    </div>
                                  )}
                                  {hasText && <p className="select-text whitespace-pre-wrap break-words">
                                    {msg.message?.split(/(EDXIMMIG-USR-[A-Z0-9]+)/g).map((part: string, i: number) => 
                                      part.match(/EDXIMMIG-USR-[A-Z0-9]+/) ? (
                                        <button 
                                          key={i} 
                                          onClick={async (event) => {
                                            event.stopPropagation();
                                            const { data } = await supabase
                                              .from('business_profiles')
                                              .select('id')
                                              .eq('public_id', part)
                                              .maybeSingle();
                                            if (data) navigate(`/specialists/${data.id}`);
                                          }}
                                          className="imsg-link font-semibold"
                                        >
                                          {part}
                                        </button>
                                      ) : part
                                    )}
                                  </p>}

                                  {activeMessageActionsId !== msg.id && (
                                    <button
                                      type="button"
                                      onClick={(event) => {
                                        event.stopPropagation();
                                        setActiveMessageActionsId(msg.id);
                                      }}
                                      className="imsg-more"
                                      title={t('moreOptions')}
                                      aria-label={t('moreOptions')}
                                    >
                                      <MoreVertical size={15} />
                                    </button>
                                  )}

                                  {activeMessageActionsId === msg.id && (
                                    <motion.div
                                      initial={{ opacity: 0, scale: 0.92 }}
                                      animate={{ opacity: 1, scale: 1 }}
                                      className="imsg-actions imsg-glass"
                                      onClick={(event) => event.stopPropagation()}
                                    >
                                      {/* Replies are storable only where the table has
                                          reply_to_id — the support conversation. Offering
                                          the control everywhere is what surfaced the bug:
                                          in a direct conversation it produced a send that
                                          could only fail, silently. */}
                                      {conversationSupportsReplies && (
                                        <button
                                          type="button"
                                          onClick={() => { setReplyingTo(msg); setActiveMessageActionsId(null); }}
                                          className="rounded-full p-1.5 text-muted-foreground transition-colors hover:bg-surface-2 hover:text-accent"
                                          title={t('replyTitle')}
                                        >
                                          <MessageSquare size={12} />
                                        </button>
                                      )}
                                      <button
                                        onClick={() => { handleToggleSaveMessage(msg.id, selectedConv?.type === 'admin' ? 'group' : 'direct'); setActiveMessageActionsId(null); }}
                                        className={cn("rounded-full p-1.5 transition-colors hover:bg-surface-2", savedMessageIds.has(msg.id) ? "text-accent" : "text-muted-foreground")}
                                        title={t('save')}
                                      >
                                        <Bookmark size={12} fill={savedMessageIds.has(msg.id) ? "currentColor" : "none"} />
                                      </button>
                                    </motion.div>
                                  )}
                                </div>
                                {/* No clock under the bubble and no read receipt: Messages puts the time in the
                                    caption above a run, and this table records no delivery state to show. What
                                    a sender does need beside a bubble is the two states that can go wrong. */}
                                {isMe && (msg.pending || msg.failed) && (
                                  <div className={cn('imsg-status', msg.failed && 'imsg-status--failed')}>
                                    {msg.pending ? (
                                      <Loader2 size={11} className="animate-spin" />
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={(event) => { event.stopPropagation(); retryFailedMessage(msg); }}
                                        className="flex items-center gap-1 font-semibold"
                                        title={t('tapToRetry') || 'Tentar novamente'}
                                      >
                                        <AlertCircle size={11} />
                                        {t('tapToRetry') || 'Tentar novamente'}
                                      </button>
                                    )}
                                  </div>
                                )}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                      <div ref={chatEndRef} />
                    </>
                  )}
                </div>

              </div>

              {/* Input Area — Messages' composer: a "+" circle (attach a photo), a bordered pill, and
                  the green send pill, which is only there once there is something to send. */}
              <footer className="imsg-composer">
                {selectedConv.type === 'user' && messagingBlocked ? (
                  // A block disables the thread SILENTLY for the other party (they see
                  // their own composer as normal — the block contract never notifies
                  // them). This banner only ever renders for the side that can see it:
                  // either the viewer blocked this person, or was blocked by them, and
                  // either way the viewer is allowed to know composing is unavailable.
                  <div className="imsg-blocked">
                    <Ban size={14} className="shrink-0" />
                    {t('recMessagingBlocked') || 'Não é possível enviar mensagens nesta conversa.'}
                  </div>
                ) : (
                <>
                <AnimatePresence>
                  {replyingTo && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      className="imsg-reply"
                    >
                      <div className="min-w-0">
                        <p style={{ color: 'var(--imsg-blue)' }}>{t('replyingLabel')}</p>
                        <p>"{replyingTo.message}"</p>
                      </div>
                      <button type="button" onClick={() => setReplyingTo(null)} aria-label={t('cancel')}>
                        <X size={14} />
                      </button>
                    </motion.div>
                  )}
                </AnimatePresence>
                <div className="imsg-composerrow">
                  <label className="imsg-circle imsg-glass imsg-plus" aria-label={t('addPhoto') || 'Adicionar foto'}>
                    <input type="file" accept="image/*" className="hidden" onChange={handleImageUpload} disabled={uploadingImage} />
                    {uploadingImage ? <Loader2 className="animate-spin" size={18} /> : <Plus size={22} strokeWidth={2.4} />}
                  </label>
                  <div className="imsg-field">
                    <textarea
                      value={newMessage}
                      onChange={(e) => {
                        setNewMessage(e.target.value);
                        e.target.style.height = 'auto';
                        e.target.style.height = e.target.scrollHeight + 'px';
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault();
                          handleSendMessage();
                        }
                      }}
                      rows={1}
                      placeholder={t('writeAMessagePlaceholder')}
                    />
                    <button
                      type="button"
                      className="imsg-send"
                      onClick={() => handleSendMessage()}
                      disabled={(!newMessage.trim() && !uploadingImage) || loadingMessages}
                      aria-label={t('send')}
                    >
                      <ArrowUp size={18} strokeWidth={3} />
                    </button>
                  </div>
                </div>
                </>
                )}
              </footer>
            </motion.div>
          ) : (
            <div className="h-full flex flex-col items-center justify-center text-center p-8 bg-background relative">
               <div className="w-16 h-16 bg-accent/10 border border-accent/20 rounded-sm flex items-center justify-center mx-auto mb-6">
                  <MessageSquare size={24} className="text-accent" />
               </div>
               <h3 className="text-sm font-semibold text-foreground mb-2">{t('welcomeMessages')}</h3>
               <p className="text-sm text-muted-foreground max-w-xs mx-auto font-semibold opacity-85 leading-relaxed">
                 {t('selectConversationLeft')}
               </p>
            </div>
          )}
        </AnimatePresence>
      </div>
      <AppointmentsModal
        open={showServices}
        onClose={() => setShowServices(false)}
        loading={loadingBookings}
        bookings={bookings}
        t={t}
      />
      <PaymentModal open={showPaymentModal} onClose={() => setShowPaymentModal(false)} />
      {cropper}
      {selectedConv && (
        <UserActionMenu
          userId={selectedConv.id}
          userName={selectedConv.name}
          open={showUserActions}
          onClose={() => setShowUserActions(false)}
          onDeleteConversation={() => deleteConversation(selectedConv.id)}
          deleteOnly={selectedConv.type !== 'user'}
        />
      )}
      <StoryLightbox
        stories={viewingStory ? [viewingStory] : []}
        activeId={viewingStory?.id ?? null}
        onActiveIdChange={() => {}}
        onClose={() => setViewingStory(null)}
      />
    </div>
  );
}
