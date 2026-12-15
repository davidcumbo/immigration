import React, { useState, useEffect, useRef } from 'react';
import { openSafeExternalUrl } from '../lib/openSafeExternalUrl';
import { createPortal } from 'react-dom';
import {
  MessageSquare,
  Loader2,
  Search,
  ArrowLeft,
  MoreVertical,
  MoreHorizontal,
  Ban,
  Bookmark,
  CircleEllipsis,
  Reply,
  Copy,
  X,
  Calendar,
  Landmark,
  AlertCircle,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  ListFilter,
  Check,
  CheckCheck,
  Minus,
  Pencil,
  Plus,
  User as UserIcon,
} from 'lucide-react';
import './messagesIos.css';
import { Avatar } from '../components/Avatar';
import { MentionSuggest } from '../components/MentionSuggest';
import { PaymentModal } from '../components/PaymentModal';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { UiEmptyState } from '../components/ui/Surface';
import { ShareMenu } from '../components/ShareMenu';
import { DirectMessageBody, messagePreviewText } from '../components/messages/DirectMessageBody';
import { ChatBubbleFocusMenu, type ChatBubbleFocusAction } from '../components/chat/ChatBubbleFocusMenu';
import { encodeForwardedMessage, parseForwardedMessage } from '../lib/messageShareLinks';
import { siteUrl } from '../lib/platform';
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
import { MESSAGE_REACTIONS } from '../lib/quickReactions';
import {
  groupMessageReactions,
  isMessageReactionEmoji,
  withToggledReaction,
  type MessageReactionGroup,
} from '../lib/messageReactions';
import { useImageCropper } from '../components/useImageCropper';
import { ChatLazyImage } from '../components/chat/ChatLazyImage';
import { useArticleMentionComposer } from '../hooks/useArticleMentionComposer';
import {
  blogMentionSlugsInText,
  fetchBlogMentionTitlesBySlug,
} from '../lib/blogMentions';
import {
  messageTableFor,
  supportsReplies,
  type OutgoingMessageIntent,
} from '../lib/messagePayload';
import { useReconnectEffect } from '../lib/networkStatus';
import { useRefreshOnVisible } from '../hooks/useRefreshOnVisible';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '../lib/queryKeys';
import { sensitiveQueryOptions } from '../lib/queryOptions';
import { UserActionMenu } from '../components/UserActionMenu';
import { BookingCard } from '../components/booking/BookingCard';
import { ModalLayer } from '../components/ui/Modal';
import { useBookingPages } from '../components/booking/useBookings';
import type { BookingItem } from '../lib/bookings';
import { openStory } from '../lib/storyOpen';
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
import {
  applyIncomingToConversations,
  applyReadReceiptToMessages,
  counterpartOf,
  inboxBroadcastTopics,
  markConversationRead,
  normalizeIncomingMessage,
  reconcileThread,
  type MessageTable,
} from '../lib/messageInbox';
import { openInsertChannel } from '../lib/chatBroadcast';
import { freshAccessToken } from '../lib/freshAccessToken';
import { getUnreadCounts, patchUnreadCounts } from '../lib/unreadCounts';
import { syncUnreadCounts } from '../lib/unreadCountSync';
import { formatUnreadBadgeCount } from '../components/UnreadBadge';
import { openConversationChannel } from '../lib/chatHub/transport';
import { pairRowFromEvent } from '../lib/chatHub/rows';
import type { ChatMessageEvent } from '../lib/chatHub/protocol';
import { fetchSupportContactId } from '../lib/supportContact';
import { fetchInboxSummary } from '../lib/inboxSummaryClient';
import {
  INBOX_PAGE_SIZE,
  inboxUnreadTotal,
  takeInboxPage,
  type InboxEntry,
} from '../lib/inboxSummary';
import { chatSessionOpen, SessionChatGate, SessionChatStrip, useChatSession } from '../components/mentoring/session/SessionChat';
import { useSessionPhase } from '../components/mentoring/session/useSessionPhase';
import { mediaSrc } from '../lib/platform';
import { fetchEventMyChats, type EventMyChat } from '../lib/eventGroupChat';
import {
  IMSG_LOCALE_BY_LANGUAGE as LOCALE_BY_LANGUAGE,
  imsgChatSeparator as chatSeparator,
  imsgClock,
  imsgInboxDate as inboxDate,
} from '../lib/imsgDates';
import { chatSenderNameColor } from '../lib/chatSenderNameColor';
import { useTheme } from '../lib/ThemeContext';
import { baseTheme } from '../lib/themeModes';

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
/* Nested reactions ride the existing direct_messages from() — not a new call. */
const DIRECT_MESSAGE_SELECT = `${DIRECT_MESSAGE_COLUMNS}, direct_message_reactions(emoji, user_id)`;

interface Conversation {
  id: string;
  type: 'admin' | 'user';
  name: string;
  lastMessage?: string;
  lastMessageTime?: string;
  unreadCount?: number;
  avatar?: string;
  isPinned?: boolean;
}

interface CachedMessageThread {
  messages: any[];
  cursor: MessageCursor | null;
  hasMore: boolean;
}

/** A contact's avatar when it has no photo: their initial on the gradient, else the silhouette. */
function AvatarFace({ src, name, big, userId }: { src?: string; name: string; big?: boolean; userId?: string | null }) {
  if (src) return <Avatar src={src} userId={userId} className="h-full w-full object-cover" />;
  const initial = name.trim().charAt(0);
  return /\p{L}/u.test(initial) ? <>{initial.toUpperCase()}</> : <UserIcon size={big ? 32 : 24} fill="currentColor" strokeWidth={0} />;
}

function AppointmentsModal({
  open,
  onClose,
  loading,
  failed,
  onRetry,
  bookings,
  t,
}: {
  open: boolean;
  onClose: () => void;
  loading: boolean;
  /** The list could not be read: said so in red, never shown as "no bookings" nor as stale cards. */
  failed: boolean;
  onRetry: () => void;
  bookings: BookingItem[];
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
            // The platform's liquid card (surface.css `ui-liquid-dialog`) in place of this sheet's
            // own older glass (a 2px white frame, a 42% veil, a drop shadow); a sheet on a phone.
            className="ui-liquid-dialog ui-liquid-dialog--sheet relative flex w-full flex-col overflow-hidden sm:max-w-lg"
            style={{ maxHeight: 'min(82vh, 720px)' }}
          >
            {/* The reference's sheet head: title centred, round control right, one hairline;
                the grip on a phone is drawn by the sheet itself. */}
            <div className="ui-sheet-head">
              <h3 className="ui-section-label">{t('bookedServices')}</h3>
              <button type="button" onClick={onClose} className="ui-control" aria-label={t('close')}>
                <X size={18} />
              </button>
            </div>

            {/* The dialogs a card opens (a reason, the calendar chooser) stack above this sheet. */}
            <ModalLayer.Provider value="z-[10001]">
              <div className="scrollbar-hide min-h-0 flex-1 overflow-y-auto px-4 py-4">
                {loading ? (
                  <div className="space-y-3 py-2" aria-busy="true">
                    {Array.from({ length: 3 }, (_, i) => (
                      <div key={i} className="rounded-[var(--ui-radius)] border border-border bg-surface p-3">
                        <div className="flex items-center gap-3">
                          <Skeleton className="h-10 w-10 shrink-0 rounded-full" />
                          <div className="min-w-0 flex-1 space-y-2">
                            <Skeleton className="h-3.5 w-2/3" />
                            <Skeleton className="h-3 w-1/2" />
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : failed ? (
                  <div className="flex flex-col items-center gap-3 py-12 text-center">
                    <p role="alert" className="text-sm font-semibold text-error">{t('hubLoadError')}</p>
                    <button type="button" className="ui-pill" onClick={onRetry}>{t('retry')}</button>
                  </div>
                ) : bookings.length === 0 ? (
                  <div className="py-16 text-center">
                    <Calendar size={28} className="mx-auto mb-4 text-muted-foreground" />
                    <p className="text-sm font-semibold text-muted-foreground">{t('noServiceScheduledBetween')}</p>
                  </div>
                ) : (
                  <ul className="space-y-3">
                    {bookings.map((booking) => (
                      <li key={booking.id}>
                        {/* "Book again" opens the App-level booking dialog: the sheet closes first. */}
                        <BookingCard item={booking} variant="compact" onBookAgain={onClose} />
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </ModalLayer.Provider>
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
  const { theme } = useTheme();
  const lightNameBubble = baseTheme(theme) === 'light';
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
  const [conversations, setConversations] = useState<Conversation[]>(() =>
    (cachedConversations || []).slice(0, INBOX_PAGE_SIZE),
  );
  const [selectedConv, setSelectedConv] = useState<Conversation | null>(() => initialSelected);
  // What the Realtime handlers and the async fetches need to know "right now". They outlive
  // the render that created them, so they read these instead of a captured value — which is
  // also what lets the inbox channel stay subscribed across a conversation switch.
  const selectedConvRef = useRef<Conversation | null>(selectedConv);
  selectedConvRef.current = selectedConv;
  const conversationsRef = useRef<Conversation[]>(conversations);
  conversationsRef.current = conversations;
  /** Full `messages_inbox` summary — only a window is profile-resolved into `conversations`. */
  const inboxEntriesRef = useRef<InboxEntry[]>([]);
  /** Contacts from the summary that still need a profile before they can draw a row. */
  const pendingInboxRef = useRef<InboxEntry[]>([]);
  const [hasMoreInbox, setHasMoreInbox] = useState(
    () => (cachedConversations?.length ?? 0) > INBOX_PAGE_SIZE,
  );
  const [loadingMoreInbox, setLoadingMoreInbox] = useState(false);
  const loadingMoreInboxRef = useRef(false);
  const inboxLoaderRef = useRef<HTMLDivElement | null>(null);
  const userId = user?.id ?? null;
  const [conversationSearch, setConversationSearch] = useState(() => {
    const cached = user ? getRouteUiState(user.id, '/messages', 'search') : undefined;
    return typeof cached === 'string' ? cached : '';
  });
  const [showConversationSearch, setShowConversationSearch] = useState(() => conversationSearch.trim().length > 0);
  const [activeMessageActionsId, setActiveMessageActionsId] = useState<string | null>(null);
  const [chatFrame, setChatFrame] = useState<HTMLDivElement | null>(null);
  const [highlightedMessageId, setHighlightedMessageId] = useState<string | null>(null);
  const [forwardShare, setForwardShare] = useState<{ title: string; body: string } | null>(null);
  // Inbox chrome: "Editar" reveals a delete control on every row; the filter control narrows the
  // list to conversations with something unread.
  const [editMode, setEditMode] = useState(false);
  const [unreadOnly, setUnreadOnly] = useState(false);
  // The conversation waiting for the reader's "yes" to be deleted (the platform's dialog, never the browser's own).
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [replyingTo, setReplyingTo] = useState<any>(null);
  const [messages, setMessages] = useState<any[]>(() => initialThread?.messages || []);
  const messagesRef = useRef<any[]>(messages);
  const reloadOpenThreadRef = useRef<() => void>(() => {});
  messagesRef.current = messages;
  const [newMessage, setNewMessage] = useState(() => {
    const draft = user && initialSelected
      ? getRouteUiState(user.id, '/messages', 'draft:' + initialSelected.id)
      : undefined;
    return typeof draft === 'string' ? draft : '';
  });
  const articleMentions = useArticleMentionComposer();
  const [composerCaret, setComposerCaret] = useState(0);
  /** Exact blog_posts.title by slug — so DM paint matches the article, not a mangled slug. */
  const [blogTitleBySlug, setBlogTitleBySlug] = useState<Map<string, string>>(() => new Map());
  const [loading, setLoading] = useState(() => !cachedConversations);
  const [loadingMessages, setLoadingMessages] = useState(() => !initialThread && Boolean(initialSelected));
  // Cursor pagination state. `messageCursor` points at the oldest row currently
  // on screen; null once the history is exhausted.
  const [messageCursor, setMessageCursor] = useState<MessageCursor | null>(() => initialThread?.cursor || null);
  const [hasMoreMessages, setHasMoreMessages] = useState(() => initialThread?.hasMore || false);
  const [loadingOlderMessages, setLoadingOlderMessages] = useState(false);
  const loadingOlderMessagesRef = useRef(false);
  const olderMessagesLoaderRef = useRef<HTMLDivElement | null>(null);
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

  useEffect(() => {
    const slugs = new Set<string>();
    for (const msg of messages) {
      const text = typeof msg?.message === 'string' ? msg.message : typeof msg?.content === 'string' ? msg.content : '';
      for (const slug of blogMentionSlugsInText(text)) slugs.add(slug);
    }
    for (const slug of blogMentionSlugsInText(newMessage)) slugs.add(slug);
    const fromComposer = articleMentions.titleBySlug();
    for (const key of fromComposer.keys()) slugs.add(key);
    if (slugs.size === 0) return;
    let cancelled = false;
    void fetchBlogMentionTitlesBySlug([...slugs]).then((fetched) => {
      if (cancelled) return;
      setBlogTitleBySlug((prev) => {
        let changed = false;
        const next = new Map(prev);
        for (const [k, v] of fetched) {
          if (next.get(k) !== v) { next.set(k, v); changed = true; }
        }
        for (const [k, v] of fromComposer) {
          if (next.get(k) !== v) { next.set(k, v); changed = true; }
        }
        return changed ? next : prev;
      });
    });
    return () => { cancelled = true; };
    // titleBySlug() is read from the composer cache at effect time; listing articleMentions
    // would re-fire every render. Messages + draft text are the real triggers.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages, newMessage]);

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

  // Event meetup topics (confirmed participation only) — Worker-mediated, reused topics.
  const { data: eventChats = [] } = useQuery({
    queryKey: userId ? queryKeys.messages.eventChats(userId) : ['messages', 'event-chats', 'anon'],
    queryFn: fetchEventMyChats,
    enabled: Boolean(userId),
    staleTime: 20_000,
  });
  // Every booking between the two of you, in either role. Only a user conversation has one.
  const appointments = useBookingPages(
    { counterpart: selectedConv?.id ?? '' },
    { enabled: selectedConv?.type === 'user' },
  );
  const bookings = appointments.data?.pages.flatMap((page) => page.items) ?? [];
  const loadingBookings = appointments.isPending && appointments.fetchStatus !== 'idle';

  // A session that is not video runs in this chat (components/mentoring/session/SessionChat.tsx):
  // opened from the countdown with ?session=<booking>, the conversation shows the session's clock,
  // and the message box waits for the start and closes at the end.
  const chatSession = useChatSession(
    searchParams.get('session')?.toLowerCase() ?? null,
    selectedConv?.type === 'user' ? selectedConv.id : null,
  );
  const chatSessionPhase = useSessionPhase(chatSession);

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
  // Opening a conversation always lands on the newest bubble. Cleared by the
  // messages effect after the first pin (owner: always open at the bottom).
  const pinNewestOnOpenRef = useRef(false);

  useEffect(() => {
    if (!selectedConv) return;
    pinNewestOnOpenRef.current = true;
    // A stale prepend-suppress from another conversation must not win on open.
    suppressAutoScrollRef.current = false;
  }, [selectedConv?.id]);

  // Phone conversation: paint html/body with the Messages canvas so the strip
  // under the home indicator matches the room (same class of bug as /compose).
  useEffect(() => {
    if (isDock || !selectedConv) return;
    const probe = document.createElement('div');
    probe.className = 'imsg';
    probe.style.cssText = 'position:fixed;left:0;top:0;width:0;height:0;visibility:hidden;pointer-events:none';
    document.body.appendChild(probe);
    const bg = getComputedStyle(probe).getPropertyValue('--imsg-bg').trim()
      || getComputedStyle(probe).backgroundColor
      || '#000000';
    document.body.removeChild(probe);
    const root = document.documentElement;
    const previousRoot = root.style.backgroundColor;
    const previousBody = document.body.style.backgroundColor;
    root.style.backgroundColor = bg;
    document.body.style.backgroundColor = bg;
    return () => {
      root.style.backgroundColor = previousRoot;
      document.body.style.backgroundColor = previousBody;
    };
  }, [isDock, selectedConv, theme]);

  useEffect(() => {
    const init = async () => {
      if (user) {
        const supportId = await fetchAdminId();
        const cached = queryClient.getQueryData<Conversation[]>(
          queryKeys.messages.conversations(user.id),
        );
        const hasCachedSnapshot = cached !== undefined;
        if (hasCachedSnapshot) {
          // Paint only the first window from cache; the reconcile below refreshes the summary.
          setConversations(cached.slice(0, INBOX_PAGE_SIZE));
          setHasMoreInbox(cached.length > INBOX_PAGE_SIZE);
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

  /** Badge uses the full inbox summary, not only the hydrated window on screen. */
  const syncMessagesBadge = (list?: Conversation[]) => {
    const loaded = list ?? conversationsRef.current;
    const fromLoaded = loaded.reduce((sum, conv) => sum + (conv.unreadCount || 0), 0);
    const fromPending = pendingInboxRef.current.reduce(
      (sum, entry) => sum + (entry.unreadCount || 0),
      0,
    );
    const total = fromLoaded + fromPending;
    patchUnreadCounts({ messages: total });
    void freshAccessToken().then((token) => {
      if (!token) return;
      void syncUnreadCounts(token, { messages: total });
    });
  };

  const fetchAdminId = async () => {
    // Was a lookup by hardcoded email on profiles. profiles.email is admin-only
    // now, and every user opening Messages ran this — so the support account id
    // comes from an RPC that resolves it server-side instead (lib/supportContact.ts,
    // which also caches it for the session).
    const id = await fetchSupportContactId(queryClient);
    if (id) setAdminId(id);
    // Returned as well as stored: setAdminId only lands on the next render, and
    // fetchConversations runs immediately after this in the same async flow.
    return id;
  };

  /** Profile-resolve one window of inbox entries into Conversation rows. */
  const hydrateInboxEntries = async (
    entries: InboxEntry[],
    supportId: string | null,
  ): Promise<Conversation[]> => {
    if (entries.length === 0) return [];
    const ids = new Set(entries.map((entry) => entry.otherId));
    if (supportId) ids.add(supportId);
    const { data: profiles, error } = await supabase
      .from('profiles')
      .select('id, full_name, avatar_url')
      .in('id', Array.from(ids));
    if (error) throw error;

    const byId = new Map(entries.map((entry) => [entry.otherId, entry]));
    const convs: Conversation[] = [];
    profiles?.forEach((profile) => {
      const entry = byId.get(profile.id);
      const isAdmin = !!supportId && profile.id === supportId;
      convs.push({
        id: profile.id,
        type: isAdmin ? 'admin' : 'user',
        name: isAdmin ? 'Suporte IMMIGRATION' : (profile.full_name || t('userSingular')),
        avatar: isAdmin ? '/logo_edx.png' : profile.avatar_url,
        lastMessage: entry?.lastMessage || (isAdmin ? 'Inicie uma conversa com o suporte' : 'Nenhuma mensagem ainda'),
        lastMessageTime: entry?.lastMessageAt ?? null,
        unreadCount: entry?.unreadCount || 0,
        isPinned: isAdmin || undefined,
      });
    });
    convs.sort((a, b) => {
      if (a.type === 'admin' && b.type !== 'admin') return -1;
      if (b.type === 'admin' && a.type !== 'admin') return 1;
      const timeA = a.lastMessageTime ? new Date(a.lastMessageTime).getTime() : 0;
      const timeB = b.lastMessageTime ? new Date(b.lastMessageTime).getTime() : 0;
      return timeB - timeA;
    });
    return convs;
  };

  const fetchConversations = async (
    userId: string,
    supportId: string | null = adminId,
    showInitialLoading = true,
  ) => {
    try {
      if (showInitialLoading) setLoading(true);

      // One entry per contact from the database summary — not every historical message.
      // Only the first INBOX_PAGE_SIZE contacts are profile-resolved on open; the rest
      // hydrate as the inbox scrolls (lib/inboxSummary.ts).
      const inbox = await fetchInboxSummary(userId);
      inboxEntriesRef.current = inbox;

      const targetId = searchParams.get('id');
      const first = takeInboxPage(inbox, {
        mustIncludeIds: [supportId, targetId],
      });
      pendingInboxRef.current = first.remaining;
      setHasMoreInbox(first.remaining.length > 0);

      let pageEntries = first.page;
      // Support with no messages yet still belongs at the top of the tray.
      if (supportId && !pageEntries.some((entry) => entry.otherId === supportId)) {
        pageEntries = [
          {
            otherId: supportId,
            lastMessage: null,
            lastMessageAt: null,
            businessId: null,
            unreadCount: 0,
          },
          ...pageEntries,
        ];
      }
      if (targetId && !pageEntries.some((entry) => entry.otherId === targetId)
        && !inbox.some((entry) => entry.otherId === targetId)) {
        pageEntries = [
          ...pageEntries,
          {
            otherId: targetId,
            lastMessage: null,
            lastMessageAt: null,
            businessId: null,
            unreadCount: 0,
          },
        ];
      }

      const convs = await hydrateInboxEntries(pageEntries, supportId);
      setConversations(convs);
      queryClient.setQueryData(queryKeys.messages.conversations(userId), convs);
      // Absolute SET from the full summary — not only the hydrated window.
      patchUnreadCounts({ messages: inboxUnreadTotal(inbox) });
      void freshAccessToken().then((token) => {
        if (token) void syncUnreadCounts(token, { messages: inboxUnreadTotal(inbox) });
      });

      const type = searchParams.get('type');
      const id = searchParams.get('id');
      if (type === 'admin' || (type === 'user' && id)) {
        const wantId = type === 'admin' ? supportId : id;
        const conv = convs.find((c) => c.id === wantId);
        if (conv) setSelectedConv(conv);
        else if (type === 'admin' && supportId) {
          setSelectedConv(convs.find((c) => c.id === supportId) || null);
        }
      }
    } catch (err) {
      console.error('Error fetching conversations:', err);
    } finally {
      setLoading(false);
    }
  };

  const loadMoreInbox = async () => {
    if (!user || loadingMoreInboxRef.current || pendingInboxRef.current.length === 0) return;
    loadingMoreInboxRef.current = true;
    setLoadingMoreInbox(true);
    try {
      const next = takeInboxPage(pendingInboxRef.current);
      pendingInboxRef.current = next.remaining;
      setHasMoreInbox(next.remaining.length > 0);
      if (next.page.length === 0) return;
      const already = new Set(conversationsRef.current.map((conv) => conv.id));
      const fresh = next.page.filter((entry) => !already.has(entry.otherId));
      if (fresh.length === 0) return;
      const more = await hydrateInboxEntries(fresh, adminId);
      setConversations((current) => {
        const merged = [...current];
        for (const conv of more) {
          if (!merged.some((row) => row.id === conv.id)) merged.push(conv);
        }
        queryClient.setQueryData(queryKeys.messages.conversations(user.id), merged);
        return merged;
      });
    } catch (err) {
      console.error('Error loading more conversations:', err);
    } finally {
      loadingMoreInboxRef.current = false;
      setLoadingMoreInbox(false);
    }
  };
  const loadMoreInboxRef = useRef(loadMoreInbox);
  loadMoreInboxRef.current = loadMoreInbox;

  // Search / unread filter may need contacts still sitting in the unhydrated summary.
  useEffect(() => {
    const query = conversationSearch.trim();
    if (!unreadOnly && !query) return;
    let cancelled = false;
    const drain = async () => {
      while (!cancelled) {
        if (pendingInboxRef.current.length === 0) break;
        if (loadingMoreInboxRef.current) {
          await new Promise((resolve) => setTimeout(resolve, 40));
          continue;
        }
        const before = pendingInboxRef.current.length;
        await loadMoreInboxRef.current();
        if (pendingInboxRef.current.length === before) break;
      }
    };
    void drain();
    return () => { cancelled = true; };
  }, [conversationSearch, unreadOnly]);

  // Older inbox rows hydrate as the reader nears the end of the tray.
  // Do not rebind on conversations.length or loading flips — those remounted
  // the observer after every page and chained loads while the sentinel stayed on screen.
  const inboxLoadingRef = useRef(loading);
  inboxLoadingRef.current = loading;
  useEffect(() => {
    const node = inboxLoaderRef.current;
    if (!node || !hasMoreInbox || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries[0]?.isIntersecting || inboxLoadingRef.current) return;
        void loadMoreInboxRef.current();
      },
      { root: node.parentElement, rootMargin: '0px 0px 240px 0px' },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [hasMoreInbox]);

  // Always the latest closure: the Realtime handler and the refresh hooks below call this
  // long after the render that created them.
  const latestFetchConversations = useRef(fetchConversations);
  latestFetchConversations.current = fetchConversations;

  // The conversation the address names. The first load reads it (init, above); a link followed
  // while this page is already open — the session countdown's "Entrar", for one — changes it
  // afterwards, and is applied here: that conversation opens, or the list is read again to find it.
  const requestedId = searchParams.get('id');
  const appliedRequestRef = useRef(requestedId);
  useEffect(() => {
    if (requestedId === appliedRequestRef.current) return;
    appliedRequestRef.current = requestedId;
    if (!user || !requestedId || selectedConvRef.current?.id === requestedId) return;
    const known = conversationsRef.current.find((item) => item.id === requestedId);
    if (known) setSelectedConv(known);
    else void latestFetchConversations.current(user.id, adminId, false);
  }, [requestedId, user, adminId]);

  /**
   * Marks everything this contact sent the viewer as read — at most once at a time per
   * conversation, and only when there is something to mark.
   *
   * Opening a conversation used to issue both UPDATEs unconditionally, on every open and
   * again on every re-run of the effect it lived in (which, because that effect was keyed
   * on the `user` object, included every tab refocus). Both callers below now have evidence
   * first: the list says the conversation has unread messages, or the page just fetched
   * shows one.
   */
  const markingReadRef = useRef<Set<string>>(new Set());
  const markThreadRead = (conversationId: string) => {
    if (!userId || markingReadRef.current.has(conversationId)) return;
    markingReadRef.current.add(conversationId);

    // The digit goes out as the thread opens; the writes follow. If one fails, the next
    // reconcile of the list simply puts the count back.
    // Absolute SET into himmih-unread-counters (like NotificationsPage) — do NOT force a
    // GET afterwards: the queue may still hold the pre-clear total and would relight "1".
    const applyRead = (list: Conversation[]) => markConversationRead(list, conversationId);
    inboxEntriesRef.current = inboxEntriesRef.current.map((entry) => (
      entry.otherId === conversationId ? { ...entry, unreadCount: 0 } : entry
    ));
    pendingInboxRef.current = pendingInboxRef.current.map((entry) => (
      entry.otherId === conversationId ? { ...entry, unreadCount: 0 } : entry
    ));
    setConversations((current) => {
      const next = applyRead(current);
      syncMessagesBadge(next);
      return next;
    });
    queryClient.setQueryData<Conversation[]>(
      queryKeys.messages.conversations(userId),
      (current) => (current ? applyRead(current) : current),
    );

    void Promise.all([
      supabase.from('admin_user_messages').update({ is_read: true }).eq('receiver_id', userId).eq('sender_id', conversationId).eq('is_read', false),
      supabase.from('direct_messages').update({ is_read: true }).eq('receiver_id', userId).eq('sender_id', conversationId).eq('is_read', false),
    ]).finally(() => {
      markingReadRef.current.delete(conversationId);
    });
  };

  /**
   * The inbox's ONE Realtime channel: four filtered subscriptions, held for as long as the
   * inbox is open — and not a moment longer (owner's rule, 2026-10-05: Realtime is for
   * chats only; see lib/messageInbox.ts for why each subscription carries a filter).
   *
   * It replaces two things:
   *   - a pair of UNFILTERED channels per open conversation, torn down and re-created on
   *     every conversation switch and — because their effect was keyed on the `user`
   *     object — on every tab refocus;
   *   - the app-wide channel that used to patch these caches from every page, so that the
   *     inbox was current when it was next opened. That one is gone (hooks/useUnreadCounts.ts);
   *     the inbox now reconciles itself when it opens instead.
   *
   * Keyed on the account id alone, so it survives switching conversations: the handler reads
   * the open conversation from a ref rather than closing over it.
   */
  useEffect(() => {
    if (!userId) return;
    let listRefetchTimer: ReturnType<typeof setTimeout> | null = null;

    const onInsert = (table: MessageTable) => (payload: { new: Record<string, any> }) => {
      const incoming = normalizeIncomingMessage(table, payload.new);
      const otherId = counterpartOf(incoming, userId);
      const openConversation = selectedConvRef.current;
      const isOpenThread = openConversation?.id === otherId;
      const addressedToViewer = incoming.receiver_id === userId;

      if (isOpenThread) {
        // appendRealtimeMessage de-duplicates on (source, id) and returns the
        // SAME array when the message is already present, so a repeated
        // delivery — or the echo of a message this tab sent optimistically —
        // cannot re-render the thread. It also caps retention.
        setMessages(prev => appendRealtimeMessage(prev, incoming));
        // It arrived on screen, so it is read. Re-SET the messages badge from
        // the list so a Worker +1 bump on send cannot leave the Navbar at "1"
        // while the viewer is already looking at the bubble.
        if (addressedToViewer) {
          void supabase.from(table).update({ is_read: true }).eq('id', incoming.id).then(() => {
            syncMessagesBadge(conversationsRef.current);
          });
        }
      } else {
        // Not on screen: add it to that thread's cached copy, if it has one, so opening it
        // paints the message at once instead of waiting on the reconcile.
        queryClient.setQueryData<CachedMessageThread>(
          queryKeys.messages.thread(userId, otherId),
          (current) => (current?.messages
            ? { ...current, messages: appendRealtimeMessage(current.messages, incoming) }
            : current),
        );
        if (addressedToViewer) patchUnreadCounts({ messages: getUnreadCounts().messages + 1 });
      }

      const context = { viewerId: userId, openConversationId: openConversation?.id ?? null };
      if (applyIncomingToConversations(conversationsRef.current, incoming, context).known) {
        setConversations(prev => applyIncomingToConversations(prev, incoming, context).conversations);
        queryClient.setQueryData<Conversation[]>(
          queryKeys.messages.conversations(userId),
          (current) => (current ? applyIncomingToConversations(current, incoming, context).conversations : current),
        );
      } else if (!listRefetchTimer) {
        // Someone who is not in the list yet wrote: the row needs a name and an avatar the
        // payload does not carry, so re-read the list — once, however many messages arrive
        // in the same breath.
        listRefetchTimer = setTimeout(() => {
          listRefetchTimer = null;
          void latestFetchConversations.current(userId, undefined, false);
        }, 400);
      }
    };

    // Private Broadcast, one topic per table, both addressed only to this account.
    // Opened when the chat hub does not serve this account, or beside it in the hub's
    // compare stage (both feed onInsert; it dedupes by the persisted message id).
    let cancelled = false;
    let opening = false;
    const legacy: Awaited<ReturnType<typeof openInsertChannel>>[] = [];
    const openLegacy = () => {
      if (opening) return;
      opening = true;
      void (async () => {
        for (const binding of inboxBroadcastTopics(userId)) {
          const channel = await openInsertChannel(binding.topic, {
            onInsert: (row) => onInsert(binding.table)({ new: row }),
            onUpdate: (row) => {
              // Visualized mark: peer flipped is_read on a row this account sent.
              if (row.is_read !== true || row.sender_id !== userId) return;
              const peerId = typeof row.receiver_id === 'string' ? row.receiver_id : null;
              if (!peerId) return;
              setMessages((prev) => applyReadReceiptToMessages(prev, row, userId));
              queryClient.setQueryData<CachedMessageThread>(
                queryKeys.messages.thread(userId, peerId),
                (current) => {
                  if (!current?.messages) return current;
                  const next = applyReadReceiptToMessages(current.messages, row, userId);
                  return next === current.messages ? current : { ...current, messages: next };
                },
              );
            },
          });
          if (cancelled) {
            void supabase.removeChannel(channel);
            continue;
          }
          legacy.push(channel);
        }
      })();
    };

    // The chat hub (lib/chatHub/transport.ts): the account's mailbox object receives both pair
    // tables' events as the Worker publishes them. Decided per account by the ticket route.
    // Legacy Broadcast always opens too: INSERT is deduped by id, and UPDATE carries the
    // visualized mark (is_read) which the hub does not publish.
    const hub = openConversationChannel({ kind: 'inbox', userId }, {
      onMode: () => { openLegacy(); },
      onEvent: (event: ChatMessageEvent) => {
        const table: MessageTable = event.table === 'admin_user_messages' ? 'admin_user_messages' : 'direct_messages';
        onInsert(table)({ new: pairRowFromEvent(event) });
      },
      onResync: () => { reloadOpenThreadRef.current(); },
    });

    return () => {
      cancelled = true;
      if (listRefetchTimer) clearTimeout(listRefetchTimer);
      hub.close();
      // removeChannel, not unsubscribe: unsubscribe() closes the socket topic but leaves
      // the channel object registered on the Supabase client. removeChannel deregisters it
      // as well — and, with no channel left, closes the socket itself, so leaving the inbox
      // really does leave Realtime.
      for (const channel of legacy) void supabase.removeChannel(channel);
    };
  }, [userId, queryClient]);

  // Opening a conversation: whatever is cached is already on screen (see the effect that
  // restores it, above); this reconciles it with the server. It used to trust a cached
  // thread outright, which was only safe while an app-wide channel kept every cached thread
  // patched from every page. Keyed on ids, not objects, so a refreshed list handing back a
  // new object for the same conversation does not read the thread again.
  useEffect(() => {
    if (!selectedConv || !user) return;
    const hasCachedThread = Boolean(
      queryClient.getQueryData<CachedMessageThread>(queryKeys.messages.thread(user.id, selectedConv.id)),
    );
    void fetchMessages({ skeleton: !hasCachedThread });
  }, [selectedConv?.id, user?.id, queryClient]);

  // The list says this conversation has unread messages and it is the one on screen.
  const selectedUnreadCount = selectedConv
    ? conversations.find((conversation) => conversation.id === selectedConv.id)?.unreadCount || 0
    : 0;
  useEffect(() => {
    if (selectedConv && selectedUnreadCount > 0) markThreadRead(selectedConv.id);
  }, [selectedConv?.id, selectedUnreadCount]);

  // The channel above auto-reconnects its own socket after a drop, but whatever was sent
  // during the gap is simply missed — resubscribing does not replay it. Two situations
  // open such a gap, and each re-runs the same two reads this page does when it opens:
  //   - the device was offline and came back;
  //   - the tab was in the background (mobile browsers suspend sockets there) and is
  //     looked at again. Throttled, so flicking between tabs is not a burst of reads.
  // fetchMessages() self-guards on !user/!selectedConv, so it is a no-op with nothing open.
  const reconcileInbox = () => {
    void fetchMessages();
    if (userId) void latestFetchConversations.current(userId, undefined, false);
  };
  useReconnectEffect(reconcileInbox);
  useRefreshOnVisible(reconcileInbox, { enabled: Boolean(userId), minGapMs: 30_000 });

  /**
   * Keeps the newest message in view while the reader is at the end.
   *
   * The suppression flag is a ref, not state, deliberately. This effect depends
   * on `messages`, and a prepend changes `messages` — so a state flag would
   * have to flip back to false afterwards, which would re-run this effect and
   * scroll to the bottom anyway, exactly the jump it is meant to prevent. A ref
   * is set before the prepend and consumed by the very run the prepend causes.
   *
   * Opening a chat always pins to the bottom (instant). After that, only follow
   * when already near the end — otherwise a Realtime/optimistic append yanked
   * readers who had scrolled up (open/scroll thrash).
   */
  useEffect(() => {
    if (suppressAutoScrollRef.current) {
      suppressAutoScrollRef.current = false;
      return;
    }
    const pinToNewest = () => {
      const node = messagesContainerRef.current;
      if (node) {
        node.scrollTop = node.scrollHeight;
        return;
      }
      chatEndRef.current?.scrollIntoView({ behavior: 'auto', block: 'end' });
    };
    if (pinNewestOnOpenRef.current) {
      pinNewestOnOpenRef.current = false;
      pinToNewest();
      // Bubbles may still be measuring; pin again after paint.
      requestAnimationFrame(() => {
        requestAnimationFrame(pinToNewest);
      });
      return;
    }
    const node = messagesContainerRef.current;
    if (!node) return;
    const slack = 48;
    if (node.scrollHeight - node.scrollTop - node.clientHeight > slack) return;
    pinToNewest();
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

    // One `from('direct_messages')` call site only — the audit counts source
    // occurrences. Retry with bare columns if the reactions embed is missing.
    const loadDirect = (select: string) =>
      applyWindow(supabase.from('direct_messages').select(select).or(pairFilter));

    const [adminMsgsRes, directMsgsPrimary] = await Promise.all([
      applyWindow(
        supabase.from('admin_user_messages').select(ADMIN_MESSAGE_COLUMNS).or(pairFilter)
      ),
      loadDirect(DIRECT_MESSAGE_SELECT),
    ]);

    if (adminMsgsRes.error) throw adminMsgsRes.error;
    // Until the reactions migration is applied, PostgREST refuses the embed —
    // fall back to the bare columns so the thread still opens.
    let directMsgsRes = directMsgsPrimary;
    if (directMsgsRes.error) {
      const code = (directMsgsRes.error as { code?: string }).code || '';
      const hint = `${code} ${directMsgsRes.error.message || ''}`.toLowerCase();
      if (hint.includes('direct_message_reactions') || code === 'PGRST200' || code === 'PGRST205' || code === '42P01') {
        directMsgsRes = await loadDirect(DIRECT_MESSAGE_COLUMNS);
      }
    }
    if (directMsgsRes.error) throw directMsgsRes.error;

    // `message` is normalised across the two schemas here, exactly as before:
    // admin rows carry `message`, direct rows carry `content`.
    const adminRows = (adminMsgsRes.data || []).map((m: any) => ({ ...m, type: 'admin' as const, message: m.message }));
    const directRows = (directMsgsRes.data || []).map((m: any) => ({
      ...m,
      type: 'direct' as const,
      message: m.content,
      reactions: groupMessageReactions(m.direct_message_reactions) as MessageReactionGroup[],
    }));

    return mergeMessagePage([adminRows, directRows], MESSAGE_PAGE_SIZE);
  };

  const handleDirectReaction = async (messageId: string, emoji: string) => {
    if (!user?.id || !isMessageReactionEmoji(emoji)) return;
    const message = messagesRef.current.find((item: { id: string }) => item.id === messageId);
    if (!message || message.type !== 'direct') return;
    try {
      await messageApi.reactDirect(messageId, emoji);
      setMessages((current) => current.map((item) => (
        item.id === messageId
          ? { ...item, reactions: withToggledReaction(item.reactions, emoji, user.id) }
          : item
      )));
    } catch (error) {
      addToast(
        describeSocialError(
          error,
          t('groupReactionFailed') || 'Não foi possível reagir.',
          t('accountLockedApi'),
        ),
        'error',
      );
    }
  };

  const fetchMessages = async ({ skeleton }: { skeleton?: boolean } = {}) => {
    if (!user || !selectedConv) return;
    const conversationId = selectedConv.id;
    const stillOpen = () => selectedConvRef.current?.id === conversationId;

    try {
      // Reconciliation must never replace a renderable cached thread with a
      // skeleton. Only a conversation with no usable snapshot is initial load.
      setLoadingMessages(skeleton ?? messages.length === 0);
      const page = await fetchMessagePage(null);
      if (!page) return;
      const fetched = toChronological(page.items);

      // The reader moved to another conversation while this was in the air. Painting it
      // now would show one contact's messages under another's name — so it goes into
      // this conversation's own cache instead, where the next open will find it.
      if (!stillOpen()) {
        queryClient.setQueryData<CachedMessageThread>(
          queryKeys.messages.thread(user.id, conversationId),
          { messages: fetched, cursor: page.nextCursor, hasMore: page.hasMore },
        );
        return;
      }

      // reconcileThread keeps what the newest page cannot contain — a message still being
      // sent, one that arrived over Realtime after the page was read, and older pages the
      // reader already scrolled back through. In that last case the cursor on screen still
      // describes the oldest row shown, so it is left alone.
      //
      // Read from the ref, not from a state updater: the cursor decision below needs the
      // result NOW, and React runs an updater later, during the next render.
      const reconciled = reconcileThread(messagesRef.current, fetched, page.hasMore);
      setMessages(reconciled.messages);
      if (!reconciled.keptOlderHistory) {
        setMessageCursor(page.nextCursor);
        setHasMoreMessages(page.hasMore);
      }

      // Evidence, not assumption: the page just read shows something unread from this contact.
      if (fetched.some((row: any) => row.receiver_id === user.id && row.is_read === false)) {
        markThreadRead(conversationId);
      }
    } catch (err) {
      console.error('Error fetching messages:', err);
    } finally {
      if (stillOpen()) setLoadingMessages(false);
    }
  };

  reloadOpenThreadRef.current = () => { void fetchMessages(); };

  /**
   * Loads the next older page and prepends it.
   *
   * The guard on `loadingOlderMessagesRef` stops a second request while the
   * first is in flight — the duplicate-page bug that a scroll observer would
   * otherwise cause as the top sentinel stays in view during the prepend.
   */
  const loadOlderMessages = async () => {
    if (!messageCursor || loadingOlderMessagesRef.current || !hasMoreMessages) return;

    const container = messagesContainerRef.current;
    // Anchor on distance from the BOTTOM: prepending changes scrollHeight, so
    // restoring the old scrollTop would jump. Bottom distance is invariant
    // under a prepend, which keeps the reader on the message they were looking at.
    const distanceFromBottom = container ? container.scrollHeight - container.scrollTop : 0;

    try {
      loadingOlderMessagesRef.current = true;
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
      loadingOlderMessagesRef.current = false;
      setLoadingOlderMessages(false);
    }
  };
  const loadOlderMessagesRef = useRef(loadOlderMessages);
  loadOlderMessagesRef.current = loadOlderMessages;

  // Older DM pages hydrate as the reader scrolls toward the top of the thread.
  // Listener deps stay on the conversation — rebinding on every messages.length
  // or loadingMessages flip re-armed near-top loads mid-open (list thrash).
  const loadingMessagesRef = useRef(loadingMessages);
  loadingMessagesRef.current = loadingMessages;
  useEffect(() => {
    const node = olderMessagesLoaderRef.current;
    const root = messagesContainerRef.current;
    if (!node || !root || !hasMoreMessages || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries[0]?.isIntersecting || loadingMessagesRef.current) return;
        void loadOlderMessagesRef.current();
      },
      { root, rootMargin: '160px 0px 0px 0px' },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [hasMoreMessages, selectedConv?.id]);

  const deleteConversation = async (convId: string) => {
    if (!user) return;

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

  /** Runs the deletion the reader just confirmed, then closes the dialog. */
  const confirmDeleteConversation = async () => {
    if (pendingDelete === null) return;
    setDeleteBusy(true);
    try {
      await deleteConversation(pendingDelete);
    } finally {
      setDeleteBusy(false);
      setPendingDelete(null);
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
          <div className={cn('imsg imsg-inbox relative z-20 w-full', !isDock && 'border-border md:w-[360px] md:border-r lg:w-[390px]')}>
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
  const conversationQuery = conversationSearch.trim().toLowerCase();
  const visibleConversations = conversations.filter((conv) => {
    if (unreadOnly && !conv.unreadCount) return false;
    return !conversationQuery || conv.name.toLowerCase().includes(conversationQuery) || (conv.lastMessage || '').toLowerCase().includes(conversationQuery);
  });
  const visibleEventChats = eventChats.filter((chat: EventMyChat) => {
    if (unreadOnly) return false;
    return !conversationQuery
      || chat.title.toLowerCase().includes(conversationQuery)
      || (chat.lastMessage || '').toLowerCase().includes(conversationQuery);
  });

  return (
    <div className={cn(
      'imsg mx-auto flex w-full overflow-hidden',
      // The side lines frame the two panes on a computer; on a phone the inbox is the whole
      // screen and a line at each edge is only a stray light bar (the owner, 2026-10-29).
      isDock ? 'h-full' : 'h-[calc(100vh-32px)] max-w-[1440px] border-border md:border-x',
    )}>
      {/* Sidebar — the inbox, drawn as Apple's Messages draws it: a large title, rows with no
          cards, and glass controls floating over the scroll (Editar, filter, and a search pill
          at the bottom) instead of a header bar and a search box in the flow. */}
      <div className={cn(
        'imsg imsg-inbox relative z-20 w-full',
        isDock ? 'border-r-0' : 'border-border md:w-[360px] md:border-r lg:w-[390px]',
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
          {Math.max(conversations.length, inboxEntriesRef.current.length)} {t('conversations')}{unreadOnly ? ` · ${t('imsgFilterUnread')}` : ''}
        </p>

        <div className="imsg-scroll">

          {visibleEventChats.length > 0 && (
            <div className="imsg-section">
              <p className="ui-list-heading px-4 pt-2">{t('evInboxMeetups')}</p>
              {visibleEventChats.map((chat) => (
                <button
                  key={`event-chat-${chat.eventId}`}
                  type="button"
                  className="imsg-row"
                  onClick={() => {
                    if (editMode) return;
                    navigate(chat.path, { state: { name: chat.title, eventChat: true } });
                  }}
                >
                  <span className="imsg-avatar">
                    <AvatarFace name={chat.title} />
                  </span>
                  <span className="imsg-rowbody">
                    <span className="imsg-rowhead">
                      <span className="imsg-name">{chat.title}</span>
                      {chat.lastMessageAt && (
                        <span className="imsg-time">{inboxDate(chat.lastMessageAt, dateLocale, t('imsgYesterday'))}</span>
                      )}
                      <ChevronRight className="imsg-chevron" strokeWidth={2.6} />
                    </span>
                    <span className="imsg-preview">
                      {chat.lastMessage || t('evGroupChat')}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          )}

          {visibleConversations.length === 0 && visibleEventChats.length === 0 ? (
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
                {conv.unreadCount ? (
                  <span className="imsg-unread imsg-unread--count" aria-hidden>
                    {formatUnreadBadgeCount(conv.unreadCount)}
                  </span>
                ) : null}
                {editMode && (
                  <span
                    role="button"
                    tabIndex={0}
                    aria-label={t('delete')}
                    className="imsg-delete"
                    onClick={(event) => { event.stopPropagation(); setPendingDelete(conv.id); }}
                  >
                    <Minus size={16} strokeWidth={3.2} />
                  </span>
                )}
                <span className="imsg-avatar">
                  <AvatarFace src={conv.avatar} name={conv.name} userId={conv.type === 'user' ? conv.id : null} />
                </span>
                <span className="imsg-rowbody">
                  <span className="imsg-rowhead">
                    <span className="imsg-name">{conv.name}</span>
                    {conv.lastMessageTime && (
                      <span className="imsg-time">{inboxDate(conv.lastMessageTime, dateLocale, t('imsgYesterday'))}</span>
                    )}
                    <ChevronRight className="imsg-chevron" strokeWidth={2.6} />
                  </span>
                  <span className="imsg-preview">
                    {messagePreviewText(conv.lastMessage, {
                      forwardedLabel: t('messageForwarded') || 'Encaminhada',
                      postShareLabel: t('sharedPost') || 'Publicação',
                    })}
                  </span>
                </span>
              </button>
            ))
          )}
          {/* Next inbox page hydrates when this marker enters view. */}
          <div ref={inboxLoaderRef} className="px-4 py-2" aria-hidden={!loadingMoreInbox}>
            {loadingMoreInbox ? (
              <div className="flex justify-center py-2">
                <Loader2 className="animate-spin text-muted-foreground" size={18} />
              </div>
            ) : null}
          </div>
          {/* Room for the floating search bar, so the last row can scroll clear of it. */}
          <div aria-hidden style={{ height: 'calc(env(safe-area-inset-bottom) + 96px)' }} />
        </div>

        <div className="imsg-bottombar">
          {showConversationSearch ? (
            <div className="imsg-search imsg-glass imsg-search--expanding">
              <Search />
              <input
                type="text"
                placeholder={t('search')}
                aria-label={t('search')}
                value={conversationSearch}
                autoFocus
                onChange={(event) => setConversationSearch(event.target.value)}
              />
              <button
                type="button"
                className="ui-control shrink-0"
                aria-label={t('close') || 'Close'}
                title={t('close') || 'Close'}
                onClick={() => {
                  setShowConversationSearch(false);
                  setConversationSearch('');
                }}
              >
                <X size={18} />
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="ui-control imsg-glass"
              aria-label={t('search')}
              title={t('search')}
              onClick={() => setShowConversationSearch(true)}
            >
              <Search size={18} />
            </button>
          )}
        </div>
      </div>

      {/* Main Chat Area */}
      <div
        className={cn(
          /* Own canvas colour (imsg), not Layout `bg-background` — that paper peeks
             as a pale strip under the home indicator when the pane is 100dvh-only. */
          'relative h-full flex-1 flex-col',
          isDock
            ? (selectedConv ? 'flex' : 'hidden')
            : selectedConv
              ? 'fixed inset-0 z-[9999] flex min-h-[100dvh] min-h-[100svh] md:relative md:inset-auto md:z-auto md:h-full md:min-h-0'
              : 'hidden md:flex',
        )}
        style={!isDock && selectedConv ? { background: 'var(--imsg-bg)', boxShadow: '0 100px 0 100px var(--imsg-bg)' } : undefined}
      >
        <AnimatePresence mode="wait">
          {selectedConv ? (
            <motion.div 
               key={selectedConv.id}
               ref={setChatFrame}
               initial={{ opacity: 0, x: 20 }}
               animate={{ opacity: 1, x: 0 }}
               exit={{ opacity: 0, x: -20 }}
               className="imsg-chat flex-1 overflow-hidden text-left"
               data-session={chatSession ? 'true' : undefined}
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

                {/* The contact's name and picture open their profile; support has none to open. */}
                <div
                  className="imsg-headavatar"
                  style={selectedConv.type === 'user' ? { cursor: 'pointer' } : undefined}
                  onClick={() => {
                    if (selectedConv.type === 'user') navigate(`/profile/${selectedConv.id}`);
                  }}
                >
                  <AvatarFace src={selectedConv.avatar} name={selectedConv.name} big userId={selectedConv.type === 'user' ? selectedConv.id : null} />
                </div>
                <div
                  className="imsg-headname imsg-glass"
                  data-link={selectedConv.type === 'user'}
                  onClick={() => {
                    if (selectedConv.type === 'user') navigate(`/profile/${selectedConv.id}`);
                  }}
                >
                  <span>{selectedConv.name}</span>
                  <ChevronRight strokeWidth={2.8} />
                </div>
                {chatSession && chatSessionPhase && <SessionChatStrip session={chatSession} phase={chatSessionPhase} />}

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
                        <div
                          ref={olderMessagesLoaderRef}
                          className="flex justify-center pb-4 pt-1"
                          aria-hidden={!loadingOlderMessages}
                        >
                          {loadingOlderMessages ? (
                            <Loader2 className="animate-spin text-muted-foreground" size={18} />
                          ) : (
                            <span className="h-4 w-4" />
                          )}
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
                        const isMediaOnly = Boolean(msg.image_url) && !hasText;
                        const isMenuOpen = activeMessageActionsId === msg.id;
                        const parentMsg = msg.reply_to_id
                          ? messages.find((m: { id: string }) => m.id === msg.reply_to_id)
                          : undefined;
                        const quoteBody = parentMsg?.message?.trim()
                          || (parentMsg?.image_url ? (t('groupImageLabel') || 'Imagem') : (t('groupMessageUnavailable') || 'Mensagem indisponível'));
                        const quotedSenderId = parentMsg?.sender_id || msg.reply_to_id || 'reply';
                        const quotedName = parentMsg
                          ? (parentMsg.sender_id === user?.id
                            ? (t('you') || 'Tu')
                            : (selectedConv?.name || t('groupMessageLabel') || 'Mensagem'))
                          : (t('groupMessageLabel') || 'Mensagem');
                        const quotedColor = chatSenderNameColor(quotedSenderId, lightNameBubble);
                        const clock = msg.created_at ? imsgClock(new Date(msg.created_at), dateLocale) : '';

                        return (
                          <div
                            key={msg.id}
                            data-message-id={msg.id}
                            className={cn(highlightedMessageId === msg.id && 'ring-2 ring-[var(--color-hashtag)] rounded-2xl')}
                          >
                            {showDate && (
                              <div className="imsg-sep">{chatSeparator(msg.created_at, dateLocale, t('imsgToday'))}</div>
                            )}
                            <div
                              className={cn(
                                'imsg-line',
                                isMe ? 'imsg-line--out' : 'imsg-line--in',
                                isMenuOpen && 'imsg-line--focus',
                              )}
                              data-last={isLastInGroup}
                            >
                              <div className="imsg-stack">
                                {/* A story reply: a small thumbnail snapshot of the story's
                                    own photo (see story_preview_url on the migration), not a live join —
                                    it keeps rendering after the story itself expires and is hard-deleted. */}
                                {msg.story_preview_url && (
                                  <button
                                    type="button"
                                    onClick={(event) => {
                                      event.stopPropagation();
                                      // The one story it answers, in the story viewer over this
                                      // conversation (components/StoryOpenHost.tsx).
                                      if (msg.story_id) openStory(msg.story_id);
                                    }}
                                    disabled={!msg.story_id}
                                    className={cn(
                                      "mb-1 flex items-center gap-2 px-2",
                                      isMe ? "flex-row-reverse" : "flex-row",
                                      msg.story_id && "cursor-pointer"
                                    )}
                                  >
                                    <img
                                      src={mediaSrc(msg.story_preview_url)}
                                      alt=""
                                      className="h-14 w-10 shrink-0 rounded-lg object-cover ring-1 ring-border transition-opacity hover:opacity-90"
                                    />
                                    <span className="text-xs font-semibold text-muted-foreground">
                                      {isMe ? t('storyReplySentLabel') : t('storyReplyReceivedLabel')}
                                    </span>
                                  </button>
                                )}
                                <div
                                  className={cn(
                                    'imsg-bubble',
                                    isMe ? 'imsg-bubble--out' : 'imsg-bubble--in',
                                    isMediaOnly && 'imsg-bubble--media',
                                    msg.pending && 'imsg-bubble--pending',
                                    msg.failed && 'imsg-bubble--failed',
                                  )}
                                  /* Focus chrome always shows the real bubble with its curl,
                                     even when this row is mid-run (no idle tail). */
                                  data-tail={isLastInGroup && !isMediaOnly}
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    if ((event.target as HTMLElement).closest('img,button,a')) return;
                                    setActiveMessageActionsId((current) => (current === msg.id ? null : msg.id));
                                  }}
                                >
                                  {msg.reply_to_id && !isMediaOnly && (
                                    <button
                                      type="button"
                                      className="imsg-bubble-reply"
                                      style={{ ['--imsg-reply-accent' as string]: quotedColor }}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        if (!msg.reply_to_id) return;
                                        const el = document.querySelector(`[data-message-id="${msg.reply_to_id}"]`);
                                        if (el) {
                                          el.scrollIntoView({ behavior: 'smooth', block: 'center' });
                                          setHighlightedMessageId(msg.reply_to_id);
                                        }
                                      }}
                                      aria-label={`${quotedName}: ${quoteBody.slice(0, 80)}`}
                                    >
                                      <span className="imsg-bubble-reply__name">{quotedName}</span>
                                      <span className="imsg-bubble-reply__body">
                                        {`${quoteBody.slice(0, 80)}${quoteBody.length > 80 ? '…' : ''}`}
                                      </span>
                                    </button>
                                  )}
                                  {msg.image_url && (
                                    <div className={cn("overflow-hidden rounded-2xl", hasText && "mb-2")}>
                                      <ChatLazyImage
                                        src={msg.image_url}
                                        isOwn={isMe}
                                        maxHeightClass="imsg-lazy-media__full max-h-80"
                                        onOpen={() => openSafeExternalUrl(msg.image_url)}
                                      />
                                    </div>
                                  )}
                                  {hasText && (
                                    <DirectMessageBody
                                      content={msg.message || ''}
                                      isOutgoing={isMe}
                                      forwardedLabel={t('messageForwarded') || 'Encaminhada'}
                                      postShareLabel={t('sharedPost') || 'Publicação'}
                                      postShareTitle={t('openSharedPost') || 'Abrir publicação'}
                                      blogTitleBySlug={blogTitleBySlug}
                                    />
                                  )}

                                  {clock && (
                                    <time className="imsg-bubble-time" dateTime={msg.created_at || undefined}>
                                      <span>{clock}</span>
                                      {isMe && !msg.pending && !msg.failed && (
                                        msg.is_read ? (
                                          <CheckCheck
                                            size={13}
                                            className="imsg-read imsg-read--seen"
                                            aria-label={t('messageVisualized') || 'Visualizado'}
                                          />
                                        ) : (
                                          <Check
                                            size={13}
                                            className="imsg-read"
                                            aria-label={t('messageDelivered') || 'Entregue'}
                                          />
                                        )
                                      )}
                                    </time>
                                  )}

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
                                </div>
                                {Array.isArray(msg.reactions) && msg.reactions.length > 0 && (
                                  <div className={cn('imsg-reactions', isMe ? 'justify-end' : 'justify-start')}>
                                    {msg.reactions.map((reaction: MessageReactionGroup) => (
                                      <button
                                        key={reaction.emoji}
                                        type="button"
                                        disabled={msg.type !== 'direct'}
                                        onClick={(event) => {
                                          event.stopPropagation();
                                          if (msg.type === 'direct') void handleDirectReaction(msg.id, reaction.emoji);
                                        }}
                                        className={cn(user?.id && reaction.users.includes(user.id) && 'imsg-reactions--mine')}
                                      >
                                        <span>{reaction.emoji}</span>
                                        <span>{reaction.count}</span>
                                      </button>
                                    ))}
                                  </div>
                                )}
                                {/* Pending / failed stay beside the bubble. Read ticks sit next to the clock. */}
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

                            {isMenuOpen && chatFrame && (() => {
                              const focusActions: ChatBubbleFocusAction[] = [];
                              /* Replies only where the table has reply_to_id (support). */
                              if (conversationSupportsReplies) {
                                focusActions.push({
                                  key: 'reply',
                                  label: t('replyTitle') || t('reply') || 'Responder',
                                  icon: <Reply size={20} strokeWidth={1.75} />,
                                  onClick: () => {
                                    setReplyingTo(msg);
                                    setActiveMessageActionsId(null);
                                  },
                                });
                              }
                              focusActions.push({
                                key: 'save',
                                label: t('save') || 'Guardar',
                                icon: (
                                  <Bookmark
                                    size={20} strokeWidth={1.75}
                                    fill={savedMessageIds.has(msg.id) ? 'currentColor' : 'none'}
                                  />
                                ),
                                onClick: () => {
                                  void handleToggleSaveMessage(
                                    msg.id,
                                    selectedConv?.type === 'admin' ? 'group' : 'direct',
                                  );
                                  setActiveMessageActionsId(null);
                                },
                              });
                              if ((msg.message || '').trim()) {
                                focusActions.push({
                                  key: 'forward',
                                  label: t('forwardMessage') || 'Encaminhar',
                                  icon: <Reply size={20} strokeWidth={1.75} className="-scale-x-100" />,
                                  onClick: () => {
                                    const raw = (msg.message || '').trim();
                                    setForwardShare({
                                      title: t('messageForwarded') || 'Encaminhada',
                                      body: encodeForwardedMessage(
                                        parseForwardedMessage(raw).body || raw,
                                      ),
                                    });
                                    setActiveMessageActionsId(null);
                                  },
                                });
                                focusActions.push({
                                  key: 'copy',
                                  label: t('copy') || t('copyText') || 'Copiar',
                                  icon: <Copy size={20} strokeWidth={1.75} />,
                                  onClick: () => {
                                    void navigator.clipboard.writeText(msg.message || '');
                                    addToast(t('groupTextCopied') || 'Texto copiado.', 'info');
                                    setActiveMessageActionsId(null);
                                  },
                                });
                              }
                              focusActions.push({
                                key: 'more',
                                label: t('moreOptions') || 'Mais…',
                                icon: <CircleEllipsis size={20} strokeWidth={1.75} />,
                                sepBefore: true,
                                onClick: () => setActiveMessageActionsId(null),
                              });
                              const canReact = msg.type === 'direct' && !msg.pending && !msg.failed;
                              return (
                                <ChatBubbleFocusMenu
                                  messageId={msg.id}
                                  frame={chatFrame}
                                  isOutgoing={isMe}
                                  onClose={() => setActiveMessageActionsId(null)}
                                  optionsLabel={t('moreOptions') || t('messageOptions') || 'Opções'}
                                  reactions={canReact ? MESSAGE_REACTIONS : undefined}
                                  onReact={canReact ? (emoji) => {
                                    void handleDirectReaction(msg.id, emoji);
                                    setActiveMessageActionsId(null);
                                  } : undefined}
                                  onMoreReactions={canReact ? () => setActiveMessageActionsId(null) : undefined}
                                  actions={focusActions}
                                />
                              );
                            })()}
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
                ) : chatSession && chatSessionPhase && !chatSessionOpen(chatSessionPhase) ? (
                  <SessionChatGate session={chatSession} phase={chatSessionPhase} />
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
                <div className="imsg-composerstack">
                  <MentionSuggest
                    open={articleMentions.open}
                    items={articleMentions.items}
                    activeIndex={articleMentions.activeIndex}
                    onPick={(item) => {
                      const next = articleMentions.applyPick(item, newMessage, composerCaret);
                      setNewMessage(next.text);
                      setComposerCaret(next.caret);
                      if (item.kind === 'article' && item.article.title) {
                        setBlogTitleBySlug((prev) => {
                          const nextMap = new Map(prev);
                          nextMap.set(item.article.token.toLowerCase(), item.article.title);
                          return nextMap;
                        });
                      }
                    }}
                    label={t('blogArticles') || 'Artigos'}
                    emptyLabel={t('mentionNoArticle') || 'Nenhum artigo com este nome'}
                    tone="blog"
                  />
                  <div className="imsg-composerrow">
                    <label className="imsg-circle imsg-glass imsg-plus" aria-label={t('addPhoto') || 'Adicionar foto'}>
                      <input type="file" accept="image/*" className="hidden" onChange={handleImageUpload} disabled={uploadingImage} />
                      {uploadingImage ? <Loader2 className="animate-spin" size={18} /> : <Plus size={22} strokeWidth={2.4} />}
                    </label>
                    <div className="imsg-field">
                      <textarea
                        value={newMessage}
                        onChange={(e) => {
                          const value = e.target.value;
                          const caret = e.target.selectionStart ?? value.length;
                          setNewMessage(value);
                          setComposerCaret(caret);
                          articleMentions.refresh(value, caret);
                          e.target.style.height = 'auto';
                          e.target.style.height = e.target.scrollHeight + 'px';
                        }}
                        onSelect={(e) => {
                          const caret = e.currentTarget.selectionStart ?? 0;
                          setComposerCaret(caret);
                          articleMentions.refresh(newMessage, caret);
                        }}
                        onKeyDown={(e) => {
                          if (articleMentions.open && articleMentions.items.length > 0) {
                            if (e.key === 'ArrowDown') {
                              e.preventDefault();
                              articleMentions.setActiveIndex((i) => Math.min(i + 1, articleMentions.items.length - 1));
                              return;
                            }
                            if (e.key === 'ArrowUp') {
                              e.preventDefault();
                              articleMentions.setActiveIndex((i) => Math.max(i - 1, 0));
                              return;
                            }
                            if (e.key === 'Enter' || e.key === 'Tab') {
                              e.preventDefault();
                              const pick = articleMentions.items[articleMentions.activeIndex] ?? articleMentions.items[0];
                              if (pick) {
                                const next = articleMentions.applyPick(pick, newMessage, composerCaret);
                                setNewMessage(next.text);
                                setComposerCaret(next.caret);
                              }
                              return;
                            }
                            if (e.key === 'Escape') {
                              articleMentions.clear();
                              return;
                            }
                          }
                          if (e.key === 'Enter' && !e.shiftKey) {
                            e.preventDefault();
                            handleSendMessage();
                          }
                        }}
                        onBlur={() => articleMentions.clear()}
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
                </div>
                </>
                )}
              </footer>
            </motion.div>
          ) : (
            <div className="h-full flex flex-col items-center justify-center p-8 bg-background relative">
              <UiEmptyState
                className="max-w-sm"
                icon={<MessageSquare size={26} />}
                title={t('welcomeMessages')}
                desc={t('selectConversationLeft')}
              />
            </div>
          )}
        </AnimatePresence>
      </div>
      <AppointmentsModal
        open={showServices}
        onClose={() => setShowServices(false)}
        loading={loadingBookings}
        failed={appointments.isError}
        onRetry={() => void appointments.refetch()}
        bookings={bookings}
        t={t}
      />
      <PaymentModal open={showPaymentModal} onClose={() => setShowPaymentModal(false)} />
      <ConfirmDialog
        open={pendingDelete !== null}
        title={t('deleteConversationTitle')}
        message={t('confirmDeleteWholeConversation')}
        confirmLabel={t('delete')}
        destructive
        busy={deleteBusy}
        onConfirm={() => void confirmDeleteConversation()}
        onCancel={() => setPendingDelete(null)}
      />
      {cropper}
      {selectedConv && (
        <UserActionMenu
          userId={selectedConv.id}
          userName={selectedConv.name}
          open={showUserActions}
          onClose={() => setShowUserActions(false)}
          onDeleteConversation={() => setPendingDelete(selectedConv.id)}
          deleteOnly={selectedConv.type !== 'user'}
        />
      )}
      {createPortal(
        <AnimatePresence>
          {forwardShare && (
            <ShareMenu
              url={siteUrl('/messages')}
              title={forwardShare.title}
              messageBody={forwardShare.body}
              onClose={() => setForwardShare(null)}
            />
          )}
        </AnimatePresence>,
        document.body,
      )}
    </div>
  );
}
