import React, { useState, useRef, useEffect } from 'react';
import { useScrollLock } from '../lib/scrollLock';
import { useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '../lib/queryKeys';
import { recordRecEvent } from '../lib/recommendations/signals';
import { PageHeader } from '../components/ui/PageHeader';
import { Skeleton } from '../components/ui/Skeleton';
import { safeExternalHref } from '../lib/safeUrl';
import { createPortal } from 'react-dom';
import { useParams, useNavigate, useLocation, Link } from 'react-router-dom';
import { ShareMenu } from '../components/ShareMenu';
import { 
  Share2,
  ChevronRight,
  Plus,
  Hash,
  ArrowLeft, 
  MoreVertical, 
  Paperclip, 
  Smile, 
  Mic, 
  Send, 
  Image as ImageIcon, 
  User as UserIcon,
  Trash2,
  Reply,
  Copy,
  X,
  Languages,
  Pin,
  Shield,
  Check,
  CheckCheck,
  Search,
  Loader2,
  Phone,
  Video,
  Users,
  BookOpen,
  CheckCircle,
  Ghost,
  Glasses,
  Pause,
  Play,
  Heart,
  Bookmark,
  Briefcase,
  ArrowUp,
  ArrowDown,
  MessageSquare,
  Cake,
  Maximize2,
  Minimize2,
  Square,
  UserMinus,
  UserX,
  Bell,
  BellOff,
  AlertTriangle,
  Calendar,
  Clock,
  Info,
  ImageOff
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { cn } from '../lib/utils';
import { youtubeIdOf, youtubeThumbnail } from '../lib/youtube';
import { toPlainText } from '../lib/savedItems';
import { YouTubePlayer } from '../components/video/YouTubePlayer';
import { useLanguage } from '../lib/LanguageContext';
import { supabase } from '../lib/supabase';
import { groupMessageApi } from '../lib/socialApi';
import { matchDestinationCountry, getNationalityLabel } from '../lib/communityGeo';
import { flagEmojiToCountryCode } from '../lib/flagEmoji';
import { uploadToR2 } from '../lib/storage';
import { useImageCropper } from '../components/useImageCropper';
import { useToast } from '../lib/ToastContext';
import { useReconnectEffect } from '../lib/networkStatus';
import { useAuth } from '../lib/AuthContext';
import { useRefreshOnVisible } from '../hooks/useRefreshOnVisible';
import { appendInOrder, createSenderNameCache, isUsableRealtimeRow } from '../lib/groupChatRealtime';
import { fetchTopicMessageCounts } from '../lib/groupTopicCountsClient';
import { openConversationChannel } from '../lib/chatHub/transport';
import { groupRowFromEvent } from '../lib/chatHub/rows';
import type { ChatMessageEvent } from '../lib/chatHub/protocol';

/** Unique channel names: a re-subscribe must never be handed the channel still closing. */
let groupChannelSerial = 0;

interface Message {
  id: string;
  senderId: string;
  senderName: string;
  text: string;
  translatedText?: string;
  /** Display-formatted time ("14:32"). Not orderable — see created_at. */
  timestamp: string;
  /** Raw ISO timestamp, kept for cursor pagination. */
  created_at?: string | null;
  type: 'text' | 'image' | 'audio';
  mediaUrl?: string;
  isMe: boolean;
  isAnonymous?: boolean;
  replyTo?: string;
  reactions?: { emoji: string; count: number; users: string[] }[];
  status: 'sent' | 'delivered' | 'read';
  topic_id?: string | null;
}

/**
 * A group photo outlives its own file: the `group-images/` R2 lifecycle rule expires it
 * 30 days after posting, while the message stays in the conversation for as long as its
 * topic does. Without this the bubble would show the browser's broken-image glyph, which
 * reads as a fault rather than as the retention the group was told about.
 */
function ChatImage({ src, onOpen }: { src: string; onOpen: () => void }) {
  const { t } = useLanguage();
  const [expired, setExpired] = useState(false);

  if (expired) {
    return (
      <div className="flex items-center gap-2 rounded-xl border border-border bg-surface-2 px-3 py-2.5 text-sm font-semibold text-muted-foreground">
        <ImageOff size={16} className="shrink-0" />
        <span>{t('groupImageExpired')}</span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={t('mediaAlt')}
      onError={() => setExpired(true)}
      onClick={(event) => {
        event.stopPropagation();
        onOpen();
      }}
      className="block max-h-72 max-w-full cursor-pointer rounded-xl border-0 object-cover shadow-none transition-opacity hover:opacity-90"
    />
  );
}

/**
 * Group history is paged the same way one-to-one history is (see
 * lib/messagePagination.ts for the full rationale). The page size is kept
 * separate from MESSAGE_PAGE_SIZE so a group's much higher message rate can be
 * tuned without touching direct messages.
 */
const GROUP_MESSAGE_PAGE_SIZE = 30;

/** The newest videos the group panel shows (its badge counts all of them). */
const GROUP_VIDEOS_LIMIT = 24;

/** Members listed per page in the "manage members" modal; "Ver mais" asks for the next. */
const MEMBERS_PAGE_SIZE = 50;

interface GroupMessageCursor {
  createdAt: string;
  id: string;
}

interface Topic {
  id: string;
  name: string;
  group_id: string;
  created_by: string;
  created_at: string;
  expires_at: string;
  color?: string;
  description?: string;
  creator_name?: string;
  creator_avatar?: string;
}

const TOPIC_COLORS = [
  '#1d9bf0', '#1a8cd8', '#1681c4', '#1274b0', '#0e679c',
  '#4b5563', '#5f6874', '#737b86', '#818384', '#9a9ca3'
];

const emojis = ['😀', '😂', '😍', '🤔', '👍', '🔥', '❤️', '✨', '🌍', '✈️', '🏠', '💼'];

/**
 * Voice notes. The recorder is asked for a container the device can actually produce (iOS
 * Safari records AAC in MP4; Chrome and Firefox record Opus in WebM or Ogg) and the Blob is
 * labelled with the bare type the recorder REPORTS. Before this, every recording was stamped
 * `audio/ogg; codecs=opus` whatever the bytes were, and the Worker's allow-list — bare media
 * types, matched against the bytes — refused it on every iPhone ("Unsupported file type").
 * Small by construction: ~32 kbps and two minutes at most keeps a note around half a megabyte,
 * under the Worker's 2 MB audio cap, so a chat never carries heavy audio.
 */
const VOICE_NOTE_MAX_SECONDS = 120;
const VOICE_NOTE_BITS_PER_SECOND = 32_000;
const VOICE_NOTE_MAX_BYTES = 2 * 1024 * 1024;
const VOICE_NOTE_CONTAINERS = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/ogg'] as const;
const VOICE_NOTE_EXTENSIONS: Record<string, string> = { 'audio/mp4': 'm4a', 'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mpeg': 'mp3' };

function pickVoiceNoteMimeType(): string | undefined {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') return undefined;
  return VOICE_NOTE_CONTAINERS.find((type) => MediaRecorder.isTypeSupported(type));
}

/** The bare media type of a recording: what the recorder reports, without codec parameters. */
function voiceNoteType(recorder: MediaRecorder, requested: string | undefined): string {
  const reported = (recorder.mimeType || requested || '').split(';')[0].trim().toLowerCase();
  return reported || 'audio/webm';
}

export function ChatGroupPage() {
  const queryClient = useQueryClient();
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { t } = useLanguage();
  const { addToast } = useToast();
  // Who is looking comes from the session the app already holds. This page used to ask the
  // Auth server (`auth.getUser()`, a network round trip) and re-read the profile row every
  // time it loaded a page of messages, switched topic — and once per INCOMING message, for
  // every member with the group open. See appendGroupMessage below.
  const { user: authUser, profile: authProfile } = useAuth();
  const viewerIdRef = useRef<string | null>(authUser?.id ?? null);
  viewerIdRef.current = authUser?.id ?? null;
  // Display names of everyone whose messages this page has loaded. An arriving message
  // from any of them is drawn without a request — see appendGroupMessage.
  const [senderNames] = useState(() => createSenderNameCache(async (senderId) => {
    const { data } = await supabase.from('profiles').select('full_name').eq('id', senderId).maybeSingle();
    return data?.full_name ?? null;
  }));
  const rememberSenderNames = (rows: any[]) => {
    rows.forEach((row) => senderNames.remember(row?.sender_id, row?.sender?.full_name));
  };
  const [messages, setMessages] = useState<Message[]>([]);
  const [inputText, setInputText] = useState('');
  const [isFullChat, setIsFullChat] = useState(false);

  // Full-chat mode holds the platform's counted scroll lock (lib/scrollLock.ts).
  useScrollLock(isFullChat, 'ChatGroupFullChat');
  const [replyingTo, setReplyingTo] = useState<Message | null>(null);
  const [isAnonymous, setIsAnonymous] = useState(false);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [recordingTime, setRecordingTime] = useState(0);
  const [audioBlob, setAudioBlob] = useState<Blob | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  /** Seconds recorded so far, outside React state so the cap can stop the recorder without a stale closure. */
  const recordingSecondsRef = useRef(0);
  const timerRef = useRef<NodeJS.Timeout | null>(null);
  const [isGlobalTranslationActive, setIsGlobalTranslationActive] = useState(false);
  const [showPinnedModal, setShowPinnedModal] = useState(false);
  const [showRulesModal, setShowRulesModal] = useState(false);
  const [showSOSModal, setShowSOSModal] = useState(false);
  const [currentUserId, setCurrentUserId] = useState<string | null>(() => authUser?.id ?? null);
  const [savedMessageIds, setSavedMessageIds] = useState<Set<string>>(new Set());
  const [isMember, setIsMember] = useState<boolean | null>(null);
  const [isJoining, setIsJoining] = useState(false);
  const [showMenu, setShowMenu] = useState(false);
  const [showSearch, setShowSearch] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [showTopicModal, setShowTopicModal] = useState(false);
  const [groupColor, setGroupColor] = useState('#1d9bf0');
  const [groupBannerUrl, setGroupBannerUrl] = useState('');
  const [groupDescription, setGroupDescription] = useState('');
  const [groupCategory, setGroupCategory] = useState('');
  const [activeTab, setActiveTab] = useState<'content' | 'topics'>('topics');
  const [ads, setAds] = useState<any[]>([]);
  const [currentAdIndex, setCurrentAdIndex] = useState(0);
  const [userProfile, setUserProfile] = useState<any>(() => authProfile ?? null);
  const [groupVideos, setGroupVideos] = useState<any[]>([]);
  const [groupVideosTotal, setGroupVideosTotal] = useState(0);
  const [loadingVideos, setLoadingVideos] = useState(false);
  const [selectedVideo, setSelectedVideo] = useState<any>(null);
  const selectedVideoId = youtubeIdOf(selectedVideo?.youtube_url);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  // Pagination state for the active topic's history.
  const [groupMessageCursor, setGroupMessageCursor] = useState<GroupMessageCursor | null>(null);
  const [hasMoreGroupMessages, setHasMoreGroupMessages] = useState(false);
  const [loadingOlderGroupMessages, setLoadingOlderGroupMessages] = useState(false);
  // Consumed by the auto-scroll effect so prepending older history does not
  // yank the reader back down to the newest message.
  const suppressGroupAutoScrollRef = useRef(false);

  const [showShareMenuTopic, setShowShareMenuTopic] = useState<{ url: string, title: string } | null>(null);

  useEffect(() => {
    if (currentUserId && id) {
      checkMembership();
    }
  }, [currentUserId, id]);

  const checkMembership = async () => {
    if (!currentUserId || !id) return;
    try {
      const { data, error } = await supabase
        .from('group_members')
        .select('*')
        .eq('group_id', id)
        .eq('user_id', currentUserId)
        .maybeSingle();
      
      if (error) throw error;
      setIsMember(!!data);
    } catch (err) {
      console.error('Error checking membership:', err);
    }
  };

  const handleJoinGroup = async () => {
    if (!currentUserId || !id) return;
    setIsJoining(true);
    try {
      const { error } = await supabase
        .from('group_members')
        .insert({
          group_id: id,
          user_id: currentUserId
        });
      
      if (error) {
        if (error.message.includes('limite máximo de 20 grupos')) {
          addToast(error.message, 'warning');
        } else {
          throw error;
        }
        return;
      }
      
      setIsMember(true);
      recordRecEvent({ type: 'community_join', kind: 'community', id }, 'communities');
      void queryClient.invalidateQueries({ queryKey: queryKeys.recommendations.all });
      void queryClient.invalidateQueries({ queryKey: ['my-groups', currentUserId] });
    } catch (err) {
      console.error('Error joining group:', err);
      addToast(t('toastErrJoinGroup'), 'error');
    } finally {
      setIsJoining(false);
    }
  };

  const handleLeaveGroup = async () => {
    let userId = currentUserId;
    if (!userId) {
      const { data: { user } } = await supabase.auth.getUser();
      userId = user?.id || null;
    }

    if (!userId || !id) {
      addToast(t('toastErrNoUserOrGroup'), 'error');
      return;
    }

    if (!confirm(t('confirmLeaveThisGroup'))) return;

    try {
      const { error } = await supabase
        .from('group_members')
        .delete()
        .eq('group_id', id)
        .eq('user_id', userId);
      
      if (error) throw error;
      setIsMember(false);
      recordRecEvent({ type: 'community_leave', kind: 'community', id }, 'communities');
      void queryClient.invalidateQueries({ queryKey: queryKeys.recommendations.all });
      void queryClient.invalidateQueries({ queryKey: ['my-groups', userId] });
      setShowMenu(false);
      addToast(t('toastLeftGroup'), 'success');
    } catch (err) {
      console.error('Error leaving group:', err);
      addToast(t('toastErrLeaveGroup'), 'error');
    }
  };

  useEffect(() => {
    if (currentUserId) {
      fetchSavedMessages();
    }
  }, [currentUserId]);

  const fetchSavedMessages = async () => {
    try {
      const { data, error } = await supabase
        .from('saved_items')
        .select('message_id')
        .eq('user_id', currentUserId)
        .eq('item_type', 'message');
      
      if (error) throw error;
      setSavedMessageIds(new Set(data?.map(s => s.message_id) || []));
    } catch (err) {
      console.error('Error fetching saved messages:', err);
    }
  };

  const handleToggleSaveMessage = async (msgId: string) => {
    if (!currentUserId) return;

    try {
      if (savedMessageIds.has(msgId)) {
        const { error } = await supabase
          .from('saved_items')
          .delete()
          .eq('user_id', currentUserId)
          .eq('message_id', msgId)
          .eq('item_type', 'message');
        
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
            user_id: currentUserId,
            message_id: msgId,
            item_type: 'message'
          });
        
        if (error) throw error;
        setSavedMessageIds(prev => new Set(prev).add(msgId));
      }
    } catch (err) {
      console.error('Error toggling save message:', err);
    }
  };
  const [selectedImage, setSelectedImage] = useState<File | null>(null);
  const { requestCrop, cropper } = useImageCropper();
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  // Phase 8 §17: the preview render used to call URL.createObjectURL(selectedImage)
  // directly in JSX — a NEW blob URL on every single render while an image stayed
  // attached (typing in the message box, any other state change), none of them ever
  // revoked. Deriving it here, tied to selectedImage's own identity, creates exactly
  // one URL per attached file and revokes it the moment that file is no longer
  // the attachment (a new file picked, the attachment cleared, or unmount).
  useEffect(() => {
    if (!selectedImage) {
      setImagePreview(null);
      return;
    }
    const url = URL.createObjectURL(selectedImage);
    setImagePreview(url);
    return () => URL.revokeObjectURL(url);
  }, [selectedImage]);
  const [modalImage, setModalImage] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [topics, setTopics] = useState<Topic[]>([]);
  const [topicFilter, setTopicFilter] = useState<'popular' | 'new'>('popular');
  const [topicMessageCounts, setTopicMessageCounts] = useState<Record<string, number>>({});
  const [currentTopicId, setCurrentTopicId] = useState<string | null>(null);
  const [currentTopicColor, setCurrentTopicColor] = useState('#1d9bf0');
  const [showTopicSelector, setShowTopicSelector] = useState(false);
  const [newTopicName, setNewTopicName] = useState('');
  const [selectedColor, setSelectedColor] = useState('#1d9bf0');
  const [isCreatingTopic, setIsCreatingTopic] = useState(false);
  const [isAdmin, setIsAdmin] = useState(() => authUser?.email === 'edximmigration7@gmail.com');
  const [showChatHeaderMenu, setShowChatHeaderMenu] = useState(false);
  const [showDeleteChatModal, setShowDeleteChatModal] = useState(false);
  const [deleteConfirmInput, setDeleteConfirmInput] = useState('');
  const [isDeletingChat, setIsDeletingChat] = useState(false);

  // Topic Deletion states
  const [topicToDelete, setTopicToDelete] = useState<Topic | null>(null);
  const [showDeleteTopicModal, setShowDeleteTopicModal] = useState(false);
  const [deleteTopicConfirmInput, setDeleteTopicConfirmInput] = useState('');
  const [isDeletingTopic, setIsDeletingTopic] = useState(false);

  const [showMembersModal, setShowMembersModal] = useState(false);
  const [groupMembersList, setGroupMembersList] = useState<any[]>([]);
  const [loadingMembers, setLoadingMembers] = useState(false);
  const [loadingMoreMembers, setLoadingMoreMembers] = useState(false);
  const [hasMoreMembers, setHasMoreMembers] = useState(false);
  const [groupCreatorId, setGroupCreatorId] = useState<string | null>(null);
  const [isMuted, setIsMuted] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [groupName, setGroupName] = useState<string>((location.state as { name?: string })?.name || "Comunidade");
  const [groupFlag, setGroupFlag] = useState<string>('');
  const [groupCountryCode, setGroupCountryCode] = useState<string>('');
  const [activeMessageMenuId, setActiveMessageMenuId] = useState<string | null>(null);

  useEffect(() => {
    if (userProfile || !currentUserId) {
      const fetchAds = async () => {
        try {
          const now = new Date().toISOString();
          const { data: allAds } = await supabase
            .from('advertisements')
            .select('*')
            .eq('placement', 'cover')
            .eq('status', 'active')
            .gt('expires_at', now);
          
          if (allAds) {
            const filtered = allAds.filter(ad => {
              if (!userProfile) return true; // Show global ads if no profile
              const continentMatch = !ad.target_continent || ad.target_continent === userProfile.continent;
              const countryMatch = !ad.target_country || ad.target_country === userProfile.country;
              return continentMatch && countryMatch;
            });
            setAds(filtered);
          }
        } catch (error) {
          console.error('Error fetching ads:', error);
        }
      };
      fetchAds();
    }
  }, [userProfile, currentUserId]);

  useEffect(() => {
    if (ads.length > 1) {
      const timer = setInterval(() => {
        setCurrentAdIndex((prev) => (prev + 1) % ads.length);
      }, 10000);
      return () => clearInterval(timer);
    }
  }, [ads]);

  useEffect(() => {
    if (id) {
      fetchGroupName();
    }
  }, [id]);

  const isCreator = isAdmin || Boolean(groupCreatorId && currentUserId && groupCreatorId === currentUserId);

  const fetchGroupName = async () => {
    if (!id) return;
    try {
      const { data, error } = await supabase
        .from('community_groups')
        .select('*')
        .eq('id', id)
        .maybeSingle();
      
      if (error) throw error;
      if (data) {
        const destination = matchDestinationCountry(data.name || '');
        const nationalityLabel = getNationalityLabel(data.country_code);
        const displayName = nationalityLabel || data.name || "Comunidade";
        setGroupName(displayName);
        // Every community_groups row carries its own flag (country flag for
        // nation-based groups, a themed emoji like 🤝/🌍/💻 for the rest) —
        // independent of whether the name-matching above recognized a country,
        // so this doesn't gate on `destination` the way the label above does.
        setGroupFlag(data.flag || destination?.flag || '');
        setGroupCountryCode(data.country_code || destination?.key || '');
        setGroupColor(data.color || '#1d9bf0');
        setGroupBannerUrl(data.banner_url || '');
        setGroupDescription(data.description || '');
        setGroupCategory(data.category || '');
        setGroupCreatorId(data.created_by || null);
      }
    } catch (err) {
      console.error('Error fetching group name:', err);
    }
  };

  /**
   * The members modal's list, MEMBERS_PAGE_SIZE at a time, each member with their name and
   * avatar in the same request (group_members.user_id references profiles).
   *
   * It used to read every member of the group and then every one of their profiles — two
   * unbounded reads, on a list that grows with the group. And the second one asked for
   * `profiles.email`, a column signed-in accounts may not read: the whole request failed, its
   * error went unchecked, and every member was listed as an anonymous "Utilizador".
   */
  const fetchMembersList = async (from = 0) => {
    if (!id) return;
    if (from === 0) setLoadingMembers(true);
    else setLoadingMoreMembers(true);
    try {
      const { data, error } = await supabase
        .from('group_members')
        .select('id, user_id, role, joined_at, profile:profiles!group_members_user_id_fkey(full_name, avatar_url)')
        .eq('group_id', id)
        .order('joined_at', { ascending: true })
        .order('id', { ascending: true })
        .range(from, from + MEMBERS_PAGE_SIZE - 1);

      if (error) throw error;
      const page = data || [];
      setGroupMembersList((current) => {
        if (from === 0) return page;
        const listed = new Set(current.map((member) => member.id));
        return [...current, ...page.filter((member) => !listed.has(member.id))];
      });
      setHasMoreMembers(page.length === MEMBERS_PAGE_SIZE);
    } catch (err) {
      console.error('Error fetching members list:', err);
      addToast(t('toastErrLoadMembers'), 'error');
    } finally {
      setLoadingMembers(false);
      setLoadingMoreMembers(false);
    }
  };

  const handleRemoveMember = async (memberUserId: string, memberName: string) => {
    if (!id) return;
    if (!confirm(`${t('confirmRemoveMemberPrefix')} ${memberName} ${t('confirmRemoveMemberSuffix')}`)) return;
    try {
      const { error } = await supabase
        .from('group_members')
        .delete()
        .eq('group_id', id)
        .eq('user_id', memberUserId);

      if (error) throw error;
      addToast(`${memberName} ${t('memberRemovedSuffix')}`, 'success');
      setGroupMembersList(prev => prev.filter(m => m.user_id !== memberUserId));
    } catch (err) {
      console.error('Error removing member:', err);
      addToast(t('toastErrRemoveMember'), 'error');
    }
  };

  const handleDeleteChat = async () => {
    const allowedWords = ['eliminate', 'eliminar', 'supprimer', 'delete'];
    if (!allowedWords.includes(deleteConfirmInput.trim().toLowerCase())) {
      addToast(t('toastTypeEliminateToConfirm'), 'warning');
      return;
    }

    if (!id) return;
    setIsDeletingChat(true);
    try {
      await supabase.from('messages').delete().eq('group_id', id);
      await supabase.from('group_topics').delete().eq('group_id', id);
      await supabase.from('group_members').delete().eq('group_id', id);
      await supabase.from('post_community_groups').delete().eq('group_id', id);
      
      const { error } = await supabase.from('community_groups').delete().eq('id', id);
      if (error) throw error;

      addToast(t('toastChatDeleted'), 'success');
      setShowDeleteChatModal(false);
      navigate('/community-groups');
    } catch (err: any) {
      console.error('Error deleting chat:', err);
      addToast(t('errDeleteChatPrefix') + (err.message || 'Erro desconhecido'), 'error');
    } finally {
      setIsDeletingChat(false);
    }
  };

  // The viewer and their profile, kept in step with the session (they can arrive a moment
  // after this page mounts, and change on sign-in). No request: AuthContext already has both.
  useEffect(() => {
    setCurrentUserId(authUser?.id || null);
    setIsAdmin(authUser?.email === 'edximmigration7@gmail.com');
  }, [authUser?.id, authUser?.email]);

  useEffect(() => {
    if (authProfile) setUserProfile(authProfile);
  }, [authProfile]);

  // The Realtime handlers below outlive the render that created them. They read "what is
  // true now" from these refs instead of closing over it — which is what lets the channel
  // stay subscribed while the reader moves between topics.
  const currentTopicIdRef = useRef<string | null>(currentTopicId);
  currentTopicIdRef.current = currentTopicId;
  const messagesRef = useRef<Message[]>(messages);
  messagesRef.current = messages;
  const groupLoadersRef = useRef<{
    fetchTopics: () => void | Promise<void>;
    appendGroupMessage: (row: any, payloadWasTruncated: boolean) => void | Promise<void>;
  } | null>(null);

  /**
   * Everything that belongs to the GROUP, for as long as this group is open: its topics,
   * its videos, and its one Realtime channel.
   *
   * This used to live in a single effect keyed on the group AND the topic, so every topic
   * switch re-read the topics (three requests, one of them every message's topic id),
   * re-read the videos, asked the Auth server who the viewer was, re-read the viewer's
   * profile, and tore down and re-joined both channels. None of that changes when the
   * reader opens another topic; only the message list does — see the next effect.
   */
  useEffect(() => {
    if (!id) return;
    fetchTopics();
    fetchGroupVideos();

    const handleGlobalClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (!target.closest('.message-bubble')) {
        setActiveMessageMenuId(null);
      }
    };
    document.addEventListener('click', handleGlobalClick);

    // An arriving message, from either transport: the topic's count, and the bubble when the
    // reader is looking at that topic.
    const onArrival = (row: any, payloadWasTruncated: boolean) => {
      const topicKey = row.topic_id || 'general';
      setTopicMessageCounts(prev => ({
        ...prev,
        [topicKey]: (prev[topicKey] || 0) + 1
      }));
      if (topicKey === (currentTopicIdRef.current || 'general')) {
        // Draws the row the payload already carries — see appendGroupMessage.
        void groupLoadersRef.current?.appendGroupMessage(row, payloadWasTruncated);
      }
    };

    // One channel for the group. Both subscriptions are filtered to it, so the database
    // only authorises this reader for changes that happen in this group. Opened when the
    // chat hub does not serve this reader (today), or beside the hub in its compare stage.
    let legacy: ReturnType<typeof supabase.channel> | null = null;
    const openLegacy = () => {
      if (legacy) return;
      legacy = supabase
        .channel(`group_${id}_${(groupChannelSerial += 1)}`)
        .on('postgres_changes', {
          event: 'INSERT',
          schema: 'public',
          table: 'messages',
          filter: `group_id=eq.${id}`
        }, (payload) => {
          const payloadWasTruncated = Boolean((payload as { errors?: unknown[] | null }).errors?.length);
          onArrival(payload.new, payloadWasTruncated);
        })
        .on('postgres_changes', {
          event: '*',
          schema: 'public',
          table: 'group_topics',
          filter: `group_id=eq.${id}`
        }, () => {
          void groupLoadersRef.current?.fetchTopics();
        })
        .subscribe();
    };

    // The chat hub (lib/chatHub/transport.ts): a WebSocket to a Durable Object shard, fed by the
    // Worker after each accepted send. The ticket route decides per reader whether it serves;
    // "legacy" keeps exactly today's channel, "dual" runs both into the same reducer.
    const viewerId = viewerIdRef.current;
    const hub = viewerId
      ? openConversationChannel({ kind: 'group', groupId: id, viewerId }, {
          onMode: (mode) => { if (mode !== 'hub') openLegacy(); },
          onEvent: (event: ChatMessageEvent) => {
            if (!('anon' in event.from)) senderNames.remember(event.from.id, event.from.name);
            const row = groupRowFromEvent(event);
            onArrival(row, row.__truncated === true);
          },
          onTopics: () => { void groupLoadersRef.current?.fetchTopics(); },
        })
      : null;
    if (!hub) openLegacy();

    return () => {
      hub?.close();
      // removeChannel rather than unsubscribe(): unsubscribe closes the topic
      // but leaves the channel registered on the client, so re-entering a
      // group accumulated dead channel objects.
      if (legacy) void supabase.removeChannel(legacy);
      document.removeEventListener('click', handleGlobalClick);
    };
  }, [id]);

  // The one thing that DOES change with the topic: which messages are on screen.
  useEffect(() => {
    if (id) fetchMessages();
  }, [id, currentTopicId]);

  // The channel above auto-reconnects its own socket after a drop, but a message or topic
  // change during the gap is simply missed — resubscribing does not replay it. Two things
  // open such a gap: the device going offline, and the tab sitting in the background
  // (mobile browsers suspend sockets there). Both catch up the same way: read only what is
  // NEWER than the newest message on screen, so a reader who had scrolled back through the
  // history is not thrown to the bottom for a gap in which nothing was said.
  useReconnectEffect(() => {
    void catchUpGroupMessages();
    void fetchTopics();
  });
  useRefreshOnVisible(() => { void catchUpGroupMessages(); }, { enabled: Boolean(id), minGapMs: 30_000 });

  useEffect(() => {
    if (currentTopicId) {
      if (currentTopicId === 'general') {
        setCurrentTopicColor(groupColor || '#1d9bf0');
      } else {
        const topic = topics.find(t => t.id === currentTopicId);
        setCurrentTopicColor(topic?.color || groupColor || '#1d9bf0');
      }
    } else {
      setCurrentTopicColor(groupColor || '#1d9bf0');
    }
  }, [currentTopicId, topics, groupColor]);

  const [activeTopicCreatorName, setActiveTopicCreatorName] = useState<string>('');

  const fetchTopics = async () => {
    if (!id) return;
    try {
      const { data, error } = await supabase
        .from('group_topics')
        .select('*')
        .eq('group_id', id)
        .is('deleted_at', null)
        .gt('expires_at', new Date().toISOString())
        .order('created_at', { ascending: true });

      if (error) throw error;
      
      let fetchedTopics: Topic[] = data || [];
      if (fetchedTopics.length > 0) {
        const creatorIds = Array.from(new Set(fetchedTopics.map(t => t.created_by).filter(Boolean)));
        if (creatorIds.length > 0) {
          const { data: profilesData } = await supabase
            .from('profiles')
            .select('id, full_name, username, avatar_url')
            .in('id', creatorIds);

          if (profilesData) {
            const profileMap = new Map();
            profilesData.forEach(p => profileMap.set(p.id, p));
            fetchedTopics = fetchedTopics.map(t => {
              const prof = profileMap.get(t.created_by);
              return {
                ...t,
                creator_name: prof?.full_name || prof?.username || undefined,
                creator_avatar: prof?.avatar_url
              };
            });
          }
        }
      }

      setTopics(fetchedTopics);

      // Message counts per topic in this group — counted by the database, one row per
      // topic, instead of by downloading every message's topic id (lib/groupTopicCounts.ts).
      const counts = await fetchTopicMessageCounts(id);
      if (counts) setTopicMessageCounts(counts);
    } catch (err) {
      console.error('Error fetching topics:', err);
    }
  };

  const generalTopic = React.useMemo<Topic>(() => ({
    id: 'general',
    name: 'Geral',
    group_id: id || '',
    created_by: 'system',
    created_at: '2024-01-01T00:00:00.000Z',
    expires_at: '2099-12-31T23:59:59.000Z',
    color: groupColor || '#1d9bf0',
    description: 'Canal principal de discussão e bate-papo geral da comunidade.'
  }), [id, groupColor]);

  const allTopics = React.useMemo(() => {
    return [generalTopic, ...topics];
  }, [generalTopic, topics]);

  const sortedTopics = React.useMemo(() => {
    return [...allTopics].sort((a, b) => {
      if (topicFilter === 'popular') {
        const countA = topicMessageCounts[a.id] || 0;
        const countB = topicMessageCounts[b.id] || 0;
        if (countB !== countA) {
          return countB - countA; // More messages = more popular = higher
        }
        return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
      } else {
        // 'new' tab: newest topics first
        return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
      }
    });
  }, [allTopics, topicMessageCounts, topicFilter]);

  const activeTopic = React.useMemo(() => {
    if (!currentTopicId || currentTopicId === 'general') return generalTopic;
    return topics.find(t => t.id === currentTopicId) || generalTopic;
  }, [currentTopicId, topics, generalTopic]);

  useEffect(() => {
    if (!activeTopic) return;
    if (activeTopic.id === 'general') {
      setActiveTopicCreatorName(t('administrationLabel'));
      return;
    }
    if (activeTopic.creator_name) {
      setActiveTopicCreatorName(activeTopic.creator_name);
      return;
    }
    if (activeTopic.created_by) {
      const fetchCreator = async () => {
        try {
          const { data } = await supabase
            .from('profiles')
            .select('full_name, username')
            .eq('id', activeTopic.created_by)
            .maybeSingle();

          if (data) {
            setActiveTopicCreatorName(data.full_name || data.username || 'Membro da Comunidade');
          } else {
            setActiveTopicCreatorName('Membro da Comunidade');
          }
        } catch {
          setActiveTopicCreatorName('Membro da Comunidade');
        }
      };
      fetchCreator();
    } else {
      setActiveTopicCreatorName('Membro da Comunidade');
    }
  }, [activeTopic]);

  const isTopicCreator = React.useMemo(() => {
    if (!activeTopic || activeTopic.id === 'general') return false;
    if (isAdmin || isCreator) return true;
    return Boolean(currentUserId && activeTopic.created_by && activeTopic.created_by === currentUserId);
  }, [activeTopic, isAdmin, isCreator, currentUserId]);

  /**
   * The group's video panel: the newest GROUP_VIDEOS_LIMIT posts shared to the group that carry
   * a YouTube link, and how many there are in all — one request (the count comes back with the
   * rows). It used to read EVERY post ever shared to the group, with its text and author, on
   * every open of the group, and keep the ones with a video in the browser.
   */
  const fetchGroupVideos = async () => {
    if (!id) return;
    try {
      setLoadingVideos(true);
      // `posts!inner`: the filter on the post's youtube_url below then filters the shared rows
      // themselves, not just the embedded post.
      const { data, error, count } = await supabase
        .from('post_community_groups')
        .select(`
          post_id,
          posts!inner (
            id,
            youtube_url,
            title,
            content,
            author_id,
            business_id,
            author:profiles!posts_author_id_fkey (
              id,
              full_name,
              avatar_url,
              country
            ),
            business:business_profiles!posts_business_id_fkey (
              id,
              business_name,
              logo_url
            )
          )
        `, { count: 'exact' })
        .eq('group_id', id)
        .not('posts.youtube_url', 'is', null)
        .order('created_at', { ascending: false })
        .limit(GROUP_VIDEOS_LIMIT);

      if (error) {
        if (error.code === 'PGRST116' || error.message?.includes('does not exist')) {
          setGroupVideos([]);
          setGroupVideosTotal(0);
          return;
        }
        throw error;
      }

      const videos = (data ?? [])
        .map((item: any) => item.posts)
        .filter((post: any) => post && post.youtube_url);
      setGroupVideos(videos);
      setGroupVideosTotal(count ?? videos.length);
    } catch (err) {
      console.error('Error fetching group videos:', err);
    } finally {
      setLoadingVideos(false);
    }
  };

  /**
   * Maps a raw `messages` row into the shape this page renders.
   *
   * `created_at` is carried through unformatted alongside the display
   * `timestamp` because it is the pagination cursor — the formatted
   * "14:32" string cannot order anything.
   */
  const formatGroupMessage = (msg: any, viewerId: string | undefined): Message => ({
    id: msg.id,
    senderId: msg.sender_id,
    senderName: msg.is_anonymous ? t('anonymous') : (msg.sender?.full_name || 'User'),
    text: msg.text,
    timestamp: new Date(msg.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    created_at: msg.created_at,
    type: msg.type,
    mediaUrl: msg.media_url,
    isMe: msg.sender_id === viewerId,
    isAnonymous: msg.is_anonymous,
    replyTo: msg.reply_to,
    status: 'read' as 'sent' | 'delivered' | 'read',
    topic_id: msg.topic_id
  });

  /**
   * Builds the topic-scoped query. Columns are listed explicitly instead of
   * `*` for a reason specific to this table: `messages.text_search` is a
   * tsvector maintained for search, never read by this UI, and `select('*')`
   * was transferring it for every row of every load.
   */
  const activeTopicQuery = () => {
    const query = supabase
      .from('messages')
      .select(`
        id, sender_id, text, created_at, type, media_url, is_anonymous, reply_to, topic_id,
        sender:profiles(full_name)
      `)
      .eq('group_id', id!);

    return currentTopicId && currentTopicId !== 'general'
      ? query.eq('topic_id', currentTopicId)
      : query.is('topic_id', null);
  };

  const groupMessagesQuery = (cursor: GroupMessageCursor | null) => {
    let query = activeTopicQuery();

    if (cursor) {
      query = query.or(
        `created_at.lt.${cursor.createdAt},and(created_at.eq.${cursor.createdAt},id.lt.${cursor.id})`
      );
    }

    // Newest first so the limit takes the most recent page, then reversed for
    // rendering. `nullsFirst: false` keeps rows with a null created_at (the
    // column is nullable) at the far/oldest end rather than at the top.
    return query
      .order('created_at', { ascending: false, nullsFirst: false })
      .order('id', { ascending: false })
      .limit(GROUP_MESSAGE_PAGE_SIZE);
  };

  /**
   * Loads the newest page of the active topic.
   *
   * Was: every message the topic had ever received, ordered ascending with no
   * limit — and re-run in full on every incoming realtime message.
   */
  const fetchMessages = async () => {
    if (!id) return;
    try {
      const { data, error } = await groupMessagesQuery(null);
      if (error) throw error;

      const rows = data || [];
      rememberSenderNames(rows);

      // Reverse the newest-first page into the chronological order rendered.
      const formattedMessages = rows
        .slice()
        .reverse()
        .map((msg: any) => formatGroupMessage(msg, viewerIdRef.current));

      setMessages(formattedMessages);
      const oldest = rows[rows.length - 1] as any;
      setGroupMessageCursor(
        rows.length === GROUP_MESSAGE_PAGE_SIZE && oldest?.created_at
          ? { createdAt: oldest.created_at, id: oldest.id }
          : null
      );
      setHasMoreGroupMessages(rows.length === GROUP_MESSAGE_PAGE_SIZE);
    } catch (err) {
      console.error('Error fetching messages:', err);
    }
  };

  /** Prepends the next older page, holding the reader's scroll position. */
  const loadOlderGroupMessages = async () => {
    if (!groupMessageCursor || loadingOlderGroupMessages || !hasMoreGroupMessages) return;

    const container = scrollRef.current;
    // Distance from the bottom is invariant under a prepend; scrollTop is not.
    const distanceFromBottom = container ? container.scrollHeight - container.scrollTop : 0;

    try {
      setLoadingOlderGroupMessages(true);
      const { data, error } = await groupMessagesQuery(groupMessageCursor);
      if (error) throw error;

      const rows = data || [];
      rememberSenderNames(rows);
      const older = rows.slice().reverse().map((msg: any) => formatGroupMessage(msg, viewerIdRef.current));

      suppressGroupAutoScrollRef.current = true;
      setMessages((previous) => {
        const known = new Set(previous.map((m) => m.id));
        const additions = older.filter((m) => !known.has(m.id));
        return additions.length ? [...additions, ...previous] : previous;
      });

      const oldest = rows[rows.length - 1] as any;
      setGroupMessageCursor(
        rows.length === GROUP_MESSAGE_PAGE_SIZE && oldest?.created_at
          ? { createdAt: oldest.created_at, id: oldest.id }
          : null
      );
      setHasMoreGroupMessages(rows.length === GROUP_MESSAGE_PAGE_SIZE);

      requestAnimationFrame(() => {
        const node = scrollRef.current;
        if (node) node.scrollTop = node.scrollHeight - distanceFromBottom;
      });
    } catch (err) {
      console.error('Error loading older group messages:', err);
    } finally {
      setLoadingOlderGroupMessages(false);
    }
  };

  /**
   * Appends a single realtime message — normally without asking the server anything.
   *
   * The INSERT payload carries the whole row. The one thing it lacks is the sender's
   * display name, which comes from the cache of everyone already seen in this chat
   * (lib/groupChatRealtime.ts): free for a member whose messages are on screen, one small
   * request — once — for someone speaking for the first time.
   *
   * This used to re-read the row by id AND ask the Auth server who the viewer was, for
   * every arriving message, in every member's browser: one message into a busy room was
   * two requests times the number of people in it. (Before that it re-read the whole
   * topic.) The re-read survives only as the fallback for a payload Realtime had to
   * truncate.
   */
  const appendGroupMessage = async (row: any, payloadWasTruncated: boolean) => {
    try {
      let source: any;
      if (payloadWasTruncated || !isUsableRealtimeRow(row)) {
        if (!row?.id) return;
        const { data, error } = await supabase
          .from('messages')
          .select(`
            id, sender_id, text, created_at, type, media_url, is_anonymous, reply_to, topic_id,
            sender:profiles(full_name)
          `)
          .eq('id', row.id)
          .maybeSingle();

        if (error || !data) return;
        rememberSenderNames([data]);
        source = data;
      } else {
        // An anonymous message is drawn without a name, so there is nothing to look up.
        const fullName = row.is_anonymous ? null : await senderNames.resolve(row.sender_id);
        source = { ...row, sender: { full_name: fullName } };
      }

      const formatted = formatGroupMessage(source, viewerIdRef.current);
      setMessages((previous) => appendInOrder(previous, formatted));
    } catch (err) {
      console.error('Error appending realtime group message:', err);
    }
  };

  /**
   * Reads only what is newer than the newest message on screen and appends it.
   *
   * For the moments Realtime could not have delivered (see the reconnect/visibility hooks
   * above). Usually returns nothing. If a whole page or more was missed, stitching is not
   * worth it: the topic is simply re-read from its newest page.
   */
  const catchUpGroupMessages = async () => {
    if (!id) return;
    const newestOnScreen = [...messagesRef.current].reverse().find((message) => message.created_at);
    if (!newestOnScreen?.created_at) {
      void fetchMessages();
      return;
    }
    try {
      const { data, error } = await activeTopicQuery()
        .gt('created_at', newestOnScreen.created_at)
        .order('created_at', { ascending: true })
        .order('id', { ascending: true })
        .limit(GROUP_MESSAGE_PAGE_SIZE);
      if (error) throw error;

      const rows = data || [];
      if (rows.length === 0) return;
      if (rows.length >= GROUP_MESSAGE_PAGE_SIZE) {
        void fetchMessages();
        return;
      }
      rememberSenderNames(rows);
      const arrived = rows.map((msg: any) => formatGroupMessage(msg, viewerIdRef.current));
      setMessages((previous) => arrived.reduce((list, message) => appendInOrder(list, message), previous));
    } catch (err) {
      console.error('Error catching up group messages:', err);
    }
  };

  // Hands the Realtime handlers (subscribed once per group, above) this render's versions.
  groupLoadersRef.current = { fetchTopics, appendGroupMessage };

  const handleCreateTopic = async () => {
    if (!newTopicName.trim() || !id) return;

    let userId = currentUserId;
    if (!userId) {
      const { data: { user } } = await supabase.auth.getUser();
      userId = user?.id || null;
      if (userId) setCurrentUserId(userId);
    }

    if (!userId) {
      addToast(t('toastSessionExpired'), 'warning');
      return;
    }

    setIsCreatingTopic(true);
    try {
      // A topic lives a year; the photos inside it only a month (the `group-images/`
      // lifecycle rule). The pg_cron job `delete-expired-topics` removes the topic once
      // this passes, and `messages.topic_id` cascades, so this date is what decides how
      // long the conversation itself is kept.
      const expiresAt = new Date();
      expiresAt.setFullYear(expiresAt.getFullYear() + 1);

      const topicData = {
        group_id: id,
        name: newTopicName.trim(),
        created_by: userId,
        expires_at: expiresAt.toISOString(),
        color: selectedColor
      };

      const { data, error } = await supabase
        .from('group_topics')
        .insert(topicData)
        .select()
        .single();

      if (error) {
        // Fallback if color column doesn't exist yet
        if (error.code === '42703') { // undefined_column
          const { color, ...fallbackTopicData } = topicData;
          const { data: fallbackData, error: fallbackError } = await supabase
            .from('group_topics')
            .insert(fallbackTopicData)
            .select()
            .single();
          
          if (fallbackError) throw fallbackError;
          
          setNewTopicName('');
          setShowTopicSelector(false);
          setCurrentTopicId(fallbackData.id);
          await fetchTopics();
          return;
        }
        throw error;
      }

      setNewTopicName('');
      setShowTopicSelector(false);
      setCurrentTopicId(data.id);
      await fetchTopics();
    } catch (err: any) {
      console.error('Error creating topic:', err);
      addToast(`Erro ao criar tema: ${err.message || 'Verifique sua conexão'}`, 'error');
    } finally {
      setIsCreatingTopic(false);
    }
  };

  const handleConfirmDeleteTopic = async () => {
    if (!topicToDelete || topicToDelete.id === 'general') return;
    const allowedWords = ['eliminate', 'eliminar', 'supprimer', 'delete'];
    if (!allowedWords.includes(deleteTopicConfirmInput.trim().toLowerCase())) {
      addToast(t('toastTypeEliminateToConfirm'), 'warning');
      return;
    }

    setIsDeletingTopic(true);
    try {
      // 1. Delete messages belonging to this topic
      await supabase
        .from('messages')
        .delete()
        .eq('topic_id', topicToDelete.id);

      // 2. Delete topic from group_topics
      const { error } = await supabase
        .from('group_topics')
        .delete()
        .eq('id', topicToDelete.id);

      if (error) {
        // Fallback to soft delete
        await supabase
          .from('group_topics')
          .update({ deleted_at: new Date().toISOString() })
          .eq('id', topicToDelete.id);
      }

      addToast(`Tema "${topicToDelete.name}" eliminado com sucesso.`, 'success');
      if (currentTopicId === topicToDelete.id) {
        setCurrentTopicId(null);
      }
      setShowDeleteTopicModal(false);
      setTopicToDelete(null);
      setDeleteTopicConfirmInput('');
      await fetchTopics();
    } catch (err: any) {
      console.error('Error deleting topic:', err);
      addToast(t('errDeleteTopicPrefix') + (err.message || 'Erro desconhecido'), 'error');
    } finally {
      setIsDeletingTopic(false);
    }
  };

  const handleSendMessage = async () => {
    if ((!inputText.trim() && !selectedImage) || !id) return;

    let userId = currentUserId;
    if (!userId) {
      const { data: { user } } = await supabase.auth.getUser();
      userId = user?.id || null;
      if (userId) setCurrentUserId(userId);
    }

    if (!userId) {
      addToast(t('toastSessionExpired'), 'warning');
      return;
    }

    setIsUploading(true);
    try {
      let mediaUrl = undefined;

      if (selectedImage) {
        // `group-images`, not the old `message-images`: that prefix carries the R2
        // lifecycle rule that expires a group photo 30 days after it was posted. The
        // message itself stays — only the picture goes, which is why the bubble has to
        // survive its media 404ing (see the expired-image fallback in the render).
        const { url: publicUrl } = await uploadToR2('group-images', selectedImage);
        mediaUrl = publicUrl;
      }

      await groupMessageApi.send({
        groupId: id!,
        topicId: (currentTopicId && currentTopicId !== 'general') ? currentTopicId : null,
        type: mediaUrl ? 'image' : 'text',
        text: inputText.trim(),
        mediaUrl,
        isAnonymous,
        replyTo: replyingTo?.id,
      });

      setInputText('');
      setReplyingTo(null);
      clearSelectedImage();
    } catch (err: any) {
      console.error('Error sending message:', err);
      addToast(`Erro ao enviar mensagem: ${err.message || 'Verifique suas permissões'}`, 'error');
    } finally {
      setIsUploading(false);
    }
  };

  const handleImageSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    
    setSelectedImage(file);
    const reader = new FileReader();
    reader.onloadend = () => {
      setImagePreview(reader.result as string);
    };
    reader.readAsDataURL(file);
  };

  const clearSelectedImage = () => {
    setSelectedImage(null);
    setImagePreview(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const toggleGlobalTranslation = () => {
    setIsGlobalTranslationActive(!isGlobalTranslationActive);
  };

  useEffect(() => {
    // Skipped for the one render caused by prepending older history —
    // loadOlderGroupMessages restores the offset itself. A ref rather than
    // state, so clearing it cannot re-trigger this effect and undo the skip.
    if (suppressGroupAutoScrollRef.current) {
      suppressGroupAutoScrollRef.current = false;
      return;
    }
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages]);

  const handleDeleteMessage = async (messageId: string) => {
    try {
      const { error } = await supabase
        .from('messages')
        .delete()
        .eq('id', messageId);
      
      if (error) throw error;
      setMessages(messages.filter(m => m.id !== messageId));
    } catch (err) {
      console.error('Error deleting message:', err);
    }
  };

  const startRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = pickVoiceNoteMimeType();
      const recorder = new MediaRecorder(stream, {
        ...(mimeType ? { mimeType } : {}),
        audioBitsPerSecond: VOICE_NOTE_BITS_PER_SECOND,
      });
      mediaRecorderRef.current = recorder;
      const chunks: BlobPart[] = [];

      recorder.ondataavailable = (e) => { if (e.data.size > 0) chunks.push(e.data); };
      recorder.onstop = () => {
        const blob = new Blob(chunks, { type: voiceNoteType(recorder, mimeType) });
        setAudioBlob(blob);
        setAudioUrl(URL.createObjectURL(blob));
      };

      recorder.start();
      setIsRecording(true);
      setIsPaused(false);
      setRecordingTime(0);
      recordingSecondsRef.current = 0;
      timerRef.current = setInterval(tickRecording, 1000);
    } catch (err) {
      console.error('Error starting recording:', err);
      addToast(t('toastErrMicrophone'), 'error');
    }
  };

  const pauseRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      mediaRecorderRef.current.pause();
      setIsPaused(true);
      if (timerRef.current) clearInterval(timerRef.current);
    }
  };

  const resumeRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'paused') {
      mediaRecorderRef.current.resume();
      setIsPaused(false);
      timerRef.current = setInterval(tickRecording, 1000);
    }
  };

  const stopRecording = () => {
    const recorder = mediaRecorderRef.current;
    if (recorder) {
      // `stop()` on a recorder that already stopped (the two-minute cap and a tap can race) throws.
      if (recorder.state !== 'inactive') recorder.stop();
      recorder.stream.getTracks().forEach(track => track.stop());
      setIsRecording(false);
      setIsPaused(false);
      if (timerRef.current) clearInterval(timerRef.current);
    }
  };

  /** One second of recording; the cap stops the recorder so a note can never grow past the limit. */
  function tickRecording() {
    recordingSecondsRef.current += 1;
    setRecordingTime(recordingSecondsRef.current);
    if (recordingSecondsRef.current >= VOICE_NOTE_MAX_SECONDS) stopRecording();
  }

  const deleteRecording = () => {
    // Shared cleanup for both "cancel" and "sent successfully" (handleSendAudio
    // calls this too) — without revoking here, every recorded voice note ever
    // previewed in this session's chat leaked its blob URL (Phase 8 §17).
    setAudioUrl((current) => {
      if (current) URL.revokeObjectURL(current);
      return null;
    });
    setAudioBlob(null);
    setRecordingTime(0);
  };

  const formatTime = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  const handleSendAudio = async () => {
    if (!audioBlob || !id) return;

    let userId = currentUserId;
    if (!userId) {
      const { data: { user } } = await supabase.auth.getUser();
      userId = user?.id || null;
      if (userId) setCurrentUserId(userId);
    }

    if (!userId) return;

    if (audioBlob.size > VOICE_NOTE_MAX_BYTES) {
      addToast(`${t('errSendAudioPrefix')} ${t('voiceNoteTooLarge')}`, 'error');
      return;
    }

    setIsUploading(true);
    try {
      const extension = VOICE_NOTE_EXTENSIONS[audioBlob.type] ?? 'webm';
      const { url: publicUrl } = await uploadToR2('audios', audioBlob, { filename: `audio.${extension}` });

      await groupMessageApi.send({
        groupId: id!,
        topicId: (currentTopicId && currentTopicId !== 'general') ? currentTopicId : null,
        type: 'audio',
        isAnonymous: false, // Audio cannot be anonymous as per user request
        replyTo: replyingTo?.id,
        mediaUrl: publicUrl,
      });

      deleteRecording();
      setReplyingTo(null);
    } catch (err: any) {
      console.error('Error sending audio:', err);
      addToast(`${t('errSendAudioPrefix')} ${err.message}`, 'error');
    } finally {
      setIsUploading(false);
    }
  };

  const handleReportMessage = async (message: Message) => {
    if (!confirm(t('confirmReportMessage'))) return;

    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      const { error } = await supabase
        .from('reports')
        .insert({
          message_id: message.id,
          reporter_id: user.id,
          reported_user_id: message.senderId,
          reason: 'Denúncia de usuário',
          status: 'pending'
        });

      if (error) throw error;
      addToast(t('toastMessageReported'), 'success');
    } catch (err) {
      console.error('Error reporting message:', err);
      addToast(t('toastErrReportMessage'), 'error');
    }
  };
  const handleReaction = (messageId: string, emoji: string) => {
    setMessages(currentMessages => currentMessages.map(m => {
      if (m.id === messageId) {
        const reactions = m.reactions || [];
        const existing = reactions.find(r => r.emoji === emoji);

        if (existing) {
          if (existing.users.includes('me')) {
            return {
              ...m,
              reactions: reactions.map(r => r.emoji === emoji ? { ...r, count: r.count - 1, users: r.users.filter(u => u !== 'me') } : r).filter(r => r.count > 0)
            };
          }
        }

        const selectedByMe = reactions.filter(r => r.users.includes('me'));
        let nextReactions = reactions;

        if (selectedByMe.length >= 2) {
          const oldestEmoji = selectedByMe[0].emoji;
          nextReactions = nextReactions
            .map(r => r.emoji === oldestEmoji
              ? { ...r, count: r.count - 1, users: r.users.filter(u => u !== 'me') }
              : r)
            .filter(r => r.count > 0);
        }

        const targetReaction = nextReactions.find(r => r.emoji === emoji);
        return {
          ...m,
          reactions: targetReaction
            ? nextReactions.map(r => r.emoji === emoji
              ? { ...r, count: r.count + 1, users: [...r.users, 'me'] }
              : r)
            : [...nextReactions, { emoji, count: 1, users: ['me'] }]
        };
      }
      return m;
    }));
  };

  const getVariant = (hex: string, opacity: number) => {
    try {
      const r = parseInt(hex.slice(1, 3), 16);
      const g = parseInt(hex.slice(3, 5), 16);
      const b = parseInt(hex.slice(5, 7), 16);
      return `rgba(${r}, ${g}, ${b}, ${opacity})`;
    } catch (e) {
      return hex;
    }
  };

  const filteredMessages = messages.filter(msg => 
    msg.text.toLowerCase().includes(searchQuery.toLowerCase()) ||
    msg.senderName.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div className="flex flex-col min-h-[calc(100vh-32px)] bg-background text-foreground overflow-y-auto overflow-x-hidden">
      {/* The reference bar. The banner below keeps its own group identity (avatar, name,
          share/join, tabs) as page content — this strip is only the back control and the
          title, so the floating one that used to sit on the banner itself is gone; two
          "back"s on one screen was the thing being fixed. */}
      <div className="max-w-7xl mx-auto w-full px-1 sm:px-4">
        <PageHeader backTo="/community" title={groupName || t('discussionTopicsHeader') || 'Grupo'} />
      </div>
      {/* Reddit Style Header */}
      <div className="relative bg-transparent">
        {/* Centered Banner Wrapper */}
        <div className="max-w-7xl mx-auto px-1 sm:px-4 pt-4">
          {/* Banner Area */}
          <div 
            className="h-32 md:h-48 w-full transition-colors duration-500 relative rounded-lg overflow-hidden"
            style={{ backgroundColor: currentTopicId ? getVariant(currentTopicColor, 0.2) : (groupColor || '#1d9bf0') }}
          >
            {ads.length > 0 ? (
              <AnimatePresence mode="wait">
                <motion.div
                  key={currentAdIndex}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 1 }}
                  className="w-full h-full relative"
                >
                  {ads[currentAdIndex].type === 'image' ? (
                    <img 
                      src={ads[currentAdIndex].image_url} 
                      alt={t('adAlt')} 
                      className="w-full h-full object-cover"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center bg-surface-2 text-center p-4">
                      <h2 className="text-sm md:text-2xl font-semibold text-foreground mb-1 tracking-tighter line-clamp-1">{ads[currentAdIndex].title}</h2>
                      <p className="max-w-2xl text-muted-foreground text-xs md:text-xs font-medium mb-2 leading-relaxed line-clamp-1 md:line-clamp-2">{ads[currentAdIndex].content}</p>
                      <div className="flex flex-wrap justify-center gap-2">
                         {ads[currentAdIndex].code_ref && (
                          <button
                            onClick={() => navigate(`/profile-redirect/${ads[currentAdIndex].code_ref}`)}
                            className="bg-surface border border-border text-foreground px-3 py-1 md:px-6 md:py-2 rounded-lg font-semibold text-xs md:text-sm hover:bg-background transition-all flex items-center gap-1"
                          >
                            ID: {ads[currentAdIndex].code_ref}
                          </button>
                        )}
                        {ads[currentAdIndex].link_url && (
                          <a 
                            href={safeExternalHref(ads[currentAdIndex].link_url)}
                            target="_blank" 
                            rel="noopener noreferrer"
                            className="bg-cta text-cta-foreground px-3 py-1 md:px-6 md:py-2 rounded-lg font-bold text-xs md:text-sm hover:bg-cta-hover transition-all border border-cta"
                          >
                            {t('visitSite')}
                          </a>
                        )}
                      </div>
                    </div>
                  )}
                  <div className="absolute top-2 right-2 bg-black/40 backdrop-blur-md text-xs font-semibold tracking-[0.2em] text-white/40 px-2 py-0.5 rounded-full border border-white/5 z-10">
                    {t('sponsored')}
                  </div>
                </motion.div>
              </AnimatePresence>
            ) : groupBannerUrl ? (
              <img src={groupBannerUrl} alt="" className="w-full h-full object-cover" />
            ) : (
              <div 
                className="w-full h-full opacity-40 md:opacity-60"
                style={{ backgroundImage: 'linear-gradient(45deg, rgba(0,0,0,0.1) 25%, transparent 25%, transparent 50%, rgba(0,0,0,0.1) 50%, rgba(0,0,0,0.1) 75%, transparent 75%, transparent)' , backgroundSize: '40px 40px' }}
              />
            )}
          </div>
        </div>

        {/* Community Info Section */}
        <div className="max-w-7xl mx-auto px-1 sm:px-4 pb-4">
          <div className="flex items-start gap-4 -mt-4 md:-mt-10">
            <div className="relative group">
              <div
                className="w-20 h-20 rounded-full border-4 border-surface flex items-center justify-center text-accent-foreground text-3xl font-bold overflow-hidden bg-accent shrink-0"
                style={{ backgroundColor: groupColor || '#1d9bf0' }}
              >
                {(() => {
                  const code = groupCountryCode.toLowerCase() || flagEmojiToCountryCode(groupFlag);
                  return code ? (
                    <img
                      src={`https://flagcdn.com/w160/${code}.png`}
                      alt=""
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    groupFlag || groupName?.charAt(0)
                  );
                })()}
              </div>
            </div>
            
            <div className="flex-1 pt-6 md:pt-12">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                  <h1 className="text-base font-semibold tracking-tighter text-foreground">
                    {groupName}
                  </h1>
                </div>

                <div className="flex items-center gap-2">
                  <button className="flex h-8 w-8 items-center justify-center rounded-full border border-border bg-surface-2 text-foreground transition-all hover:bg-foreground/10">
                    <Share2 size={15} />
                  </button>
                  <button 
                    onClick={handleJoinGroup}
                    disabled={isJoining || isMember === true}
                    className={cn(
                      "flex h-8 items-center justify-center rounded-full border px-4 text-xs font-semibold transition-all active:scale-95",
                      isMember === true 
                        ? "bg-surface-2 border-border text-muted-foreground cursor-default"
                        : "text-black font-bold hover:opacity-90"
                    )}
                    style={isMember !== true ? { backgroundColor: groupColor || '#1d9bf0', borderColor: groupColor || '#1d9bf0' } : {}}
                  >
                    {isJoining ? <Loader2 className="animate-spin" size={14} /> : (isMember === true ? 'Aderido' : 'Participar')}
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Navigation Tabs */}
          <div className="flex items-center gap-8 mt-6 border-b border-border overflow-x-auto scrollbar-hide">
             <button 
               onClick={() => {
                 setActiveTab('topics');
                 setCurrentTopicId(null);
               }}
               className={cn(
                 "flex items-center gap-2 pb-3 border-b-2 font-semibold text-sm md:text-xs shrink-0 transition-all",
                 activeTab === 'topics' ? "" : "border-transparent text-muted-foreground hover:text-foreground"
               )}
               style={activeTab === 'topics' ? { borderColor: groupColor, color: groupColor } : {}}
             >
               <Hash size={16} /> {t('discussionTopicsHeader')}
             </button>
             <button 
               onClick={() => {
                 setActiveTab('content');
                 setCurrentTopicId(null);
               }}
               className={cn(
                 "flex items-center gap-2 pb-3 border-b-2 font-semibold text-sm md:text-xs shrink-0 transition-all",
                 activeTab === 'content' ? "" : "border-transparent text-muted-foreground hover:text-foreground"
               )}
               style={activeTab === 'content' ? { borderColor: groupColor, color: groupColor } : {}}
             >
               <Video size={16} /> {t('contentHeader')}
             </button>
          </div>
        </div>
      </div>

        {/* Main Content Grid */}
        <div className="max-w-7xl mx-auto px-1 sm:px-4 py-4 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Column: Topics or Chat */}
          <div className="lg:col-span-8 space-y-4">
            {!currentTopicId ? (
              activeTab === 'topics' ? (
                <>
                  {/* Topic Feed / List — one bordered container with hairline
                      dividers rather than separate bordered cards with gaps, so
                      the rows read as a single organised list. */}
                  <div>
                    {sortedTopics.length === 0 ? (
                      <div className="text-center py-12 bg-surface rounded-sm border border-border">
                        <Hash className="mx-auto text-muted-foreground mb-2" size={32} />
                        <p className="text-muted-foreground text-xs font-bold">{t('noTopicOpenYet')}</p>
                      </div>
                    ) : (
                      <div className="bg-surface border border-border rounded-sm overflow-hidden divide-y divide-border">
                      {sortedTopics.map((topic) => {
                        const count = topicMessageCounts[topic.id] || 0;
                        const isActive = currentTopicId === topic.id;
                        return (
                          <motion.div
                            key={topic.id}
                            initial={{ opacity: 0, y: 10 }}
                            animate={{ opacity: 1, y: 0 }}
                            onClick={() => {
                              setCurrentTopicId(topic.id);
                            }}
                            className={cn(
                              "p-4 hover:bg-surface-2 transition-colors cursor-pointer group relative overflow-hidden",
                              isActive && "bg-surface-2"
                            )}
                          >
                            <div className="flex items-start justify-between gap-4">
                              <div className="flex-1 space-y-2">
                                <div className="flex items-center justify-between gap-2">
                                  <div className="flex items-center gap-2.5">
                                    <div className="w-2.5 h-2.5 rounded-full bg-accent shrink-0" />
                                    <h2 className="text-base font-semibold text-foreground group-hover:text-accent transition-colors">
                                      {topic.name}
                                    </h2>
                                  </div>
                                  <div className="flex items-center gap-2 shrink-0">
                                    <span className="flex items-center gap-1.5 px-3 py-1 rounded-full text-sm font-bold text-accent bg-accent/10 border border-accent/20">
                                      <MessageSquare size={13} />
                                      {count} {count === 1 ? 'mensagem' : 'mensagens'}
                                    </span>
                                    {topic.id !== 'general' && (isAdmin || (currentUserId && topic.created_by === currentUserId)) && (
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setTopicToDelete(topic);
                                          setDeleteTopicConfirmInput('');
                                          setShowDeleteTopicModal(true);
                                        }}
                                        className="p-1.5 bg-foreground/5 hover:bg-foreground/10 text-muted-foreground hover:text-foreground border border-border rounded-sm transition-all"
                                        title={t('deleteTopic')}
                                      >
                                        <Trash2 size={13} />
                                      </button>
                                    )}
                                  </div>
                                </div>
                                <p className="text-xs text-muted-foreground line-clamp-2 pl-5 leading-relaxed">
                                  {topic.description || 'Discussão aberta sobre este tema na comunidade.'}
                                </p>
                                <div className="flex items-center gap-2 text-sm text-muted-foreground pl-5 pt-0.5">
                                  <span>{t('createdBy')} <strong className="text-foreground font-semibold">{topic.creator_name || (topic.id === 'general' ? t('administrationLabel') : 'Membro')}</strong></span>
                                  <span>•</span>
                                  <span>{topic.created_at ? new Date(topic.created_at).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' }) : ''}</span>
                                </div>
                              </div>
                            </div>
                          </motion.div>
                        );
                      })}
                      </div>
                    )}
                  </div>
                </>
              ) : (
                /* Community Content / Videos View */
                <div className="bg-surface border border-border rounded-xl p-4 min-h-[400px]">
                  <div className="flex items-center justify-between mb-4 pb-3 border-b border-border">
                    <div className="flex items-center gap-2.5">
                      <div className="w-7 h-7 rounded-lg bg-accent/10 border border-accent/20 flex items-center justify-center text-accent">
                        <Video size={16} />
                      </div>
                      <div>
                        <h2 className="text-xs md:text-sm font-semibold text-foreground">{t('communityVideos')}</h2>
                        <p className="text-xs text-muted-foreground font-bold">{t('multimediaFromExperts')}</p>
                      </div>
                    </div>
                    <span className="text-sm font-semibold text-accent bg-accent/10 px-2.5 py-0.5 rounded-full border border-accent/20">
                      {groupVideosTotal} {groupVideosTotal === 1 ? 'Vídeo' : 'Vídeos'}
                    </span>
                  </div>

                  {groupVideos.length === 0 ? (
                    <div className="text-center py-12 bg-surface-2 rounded-xl border border-border">
                      <Video className="mx-auto text-muted-foreground mb-2" size={32} />
                      <p className="text-muted-foreground text-xs font-semibold">{t('noVideosInCommunity')}</p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      {groupVideos.map((video) => {
                        const videoId = youtubeIdOf(video.youtube_url);
                        if (!videoId) return null;
                        const thumbnailUrl = youtubeThumbnail(videoId, 'hq');

                        return (
                          <div 
                            key={video.id}
                            onClick={() => setSelectedVideo(video)}
                            className="bg-surface border border-border rounded-xl overflow-hidden hover:border-accent/50 transition-all cursor-pointer group flex flex-col"
                          >
                            <div className="aspect-video w-full bg-black relative overflow-hidden">
                              <img 
                                src={thumbnailUrl} 
                                alt={video.title || 'Vídeo'} 
                                loading="lazy"
                                decoding="async"
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300 opacity-80 group-hover:opacity-100"
                              />
                              <div className="absolute inset-0 bg-black/30 group-hover:bg-foreground/10 transition-colors flex items-center justify-center">
                                <div className="w-10 h-10 rounded-full bg-accent text-accent-foreground flex items-center justify-center group-hover:scale-110 transition-transform">
                                  <Play size={18} fill="currentColor" className="ml-0.5" />
                                </div>
                              </div>
                            </div>
                            <div className="p-3 flex-1 flex flex-col justify-between space-y-1.5">
                              <h3 className="font-bold text-xs text-foreground group-hover:text-accent transition-colors line-clamp-2 tracking-wide">
                                {video.title || 'Vídeo da Comunidade'}
                              </h3>
                              {video.description && (
                                <p className="text-sm text-muted-foreground line-clamp-2">
                                  {video.description}
                                </p>
                              )}
                              <div className="pt-2 flex items-center justify-between border-t border-border text-xs text-muted-foreground font-bold">
                                <span>{video.business?.business_name || video.author?.full_name || 'Especialista'}</span>
                                <span className="text-accent font-semibold">{t('watch')}</span>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )
            ) : (
              /* Topic Chat View */
              <div 
                className={cn(
                  isFullChat && "fixed inset-0 md:top-8 md:bottom-0 md:left-56 lg:left-64 md:right-0 z-[90] flex justify-center px-0 md:px-4 bg-black/60 backdrop-blur-xs transition-all duration-300"
                )}
                onClick={isFullChat ? () => setIsFullChat(false) : undefined}
              >
                <div 
                  onClick={(e) => e.stopPropagation()}
                  className={cn(
                    "bg-surface border border-border overflow-hidden flex flex-col relative transition-all duration-300 w-full",
                    isFullChat
                      ? "max-w-5xl h-[100dvh] md:h-[calc(100vh-32px)] rounded-none md:rounded-t-xl border-b-0"
                      : "rounded-xl h-[70vh]"
                  )}
                >
                {/* Chat Header */}
                {/* dark:border-transparent: header and body are both pure black in dark
                    mode now, so this divider is dropped there (see PageHeader.tsx for
                    the same reasoning); light mode keeps it. */}
                {/* Only isFullChat needs the safe-area growth: that's the mode where the
                    panel above is `fixed inset-0` on mobile and this header sits flush
                    against the screen's physical top edge/notch. The compact modal
                    variant isn't pinned to the screen edge, so it has nothing to clear. */}
                <header className={cn(
                  "border-b border-border dark:border-transparent bg-surface/95 dark:bg-background/95 flex items-center px-4 gap-3 backdrop-blur-md sticky top-0 z-10",
                  isFullChat
                    ? "h-[calc(3.5rem+env(safe-area-inset-top))] pt-[env(safe-area-inset-top)] md:h-14 md:pt-0"
                    : "h-14"
                )}>
                  <button 
                    onClick={() => {
                        setCurrentTopicId(null);
                        setIsFullChat(false);
                        setShowSearch(false);
                        setSearchQuery('');
                    }}
                    className="p-1.5 hover:bg-foreground/10 rounded-full transition-all text-muted-foreground hover:text-foreground shrink-0"
                    title={t('backToTopics')}
                  >
                    <ArrowLeft size={20} />
                  </button>

                  {showSearch ? (
                    <div className="flex-1 flex items-center gap-2 bg-background border border-border rounded-xl px-3 py-1.5 transition-all">
                      <Search size={16} className="text-accent shrink-0" />
                      <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder={t('searchMessagesInTopicPlaceholder')}
                        className="bg-transparent text-xs text-foreground placeholder:text-muted-foreground focus:outline-none w-full font-medium"
                        autoFocus
                      />
                      {searchQuery && (
                        <span className="text-sm font-bold text-muted-foreground bg-surface-2 px-1.5 py-0.5 rounded shrink-0">
                          {filteredMessages.length}
                        </span>
                      )}
                      {searchQuery && (
                        <button 
                          onClick={() => setSearchQuery('')}
                          className="text-muted-foreground hover:text-foreground p-0.5 rounded-full hover:bg-foreground/10 transition-colors shrink-0"
                          title={t('clearSearch')}
                        >
                          <X size={14} />
                        </button>
                      )}
                      <button 
                        onClick={() => {
                          setShowSearch(false);
                          setSearchQuery('');
                        }}
                        className="text-xs font-bold text-muted-foreground hover:text-foreground px-2 py-1 hover:bg-foreground/10 rounded-lg transition-colors shrink-0"
                      >
                        {t('close')}
                      </button>
                    </div>
                  ) : (
                    <>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 text-foreground">
                          <Hash size={16} />
                          <h3 className="font-semibold truncate text-sm md:text-xs">
                            {allTopics.find(t => t.id === currentTopicId)?.name}
                          </h3>
                        </div>
                      </div>
                      <div className="flex items-center gap-1">
                        <button 
                          onClick={() => setIsFullChat(!isFullChat)}
                          className="p-2 hover:bg-foreground/10 rounded-xl text-foreground transition-all active:scale-95"
                          title={isFullChat ? "Restaurar" : "Expandir"}
                        >
                          {isFullChat ? <Minimize2 size={20} /> : <Maximize2 size={20} />}
                        </button>
                        <button 
                          onClick={() => setShowSearch(true)} 
                          className="p-2 hover:bg-accent/15 rounded-full text-foreground transition-all active:scale-95"
                          title={t('searchMessages')}
                        >
                          <Search size={20} />
                        </button>
                        <div className="relative">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              setActiveMessageMenuId(null);
                              setShowChatHeaderMenu((open) => !open);
                            }}
                            className="relative z-10 p-2 hover:bg-foreground/10 rounded-full text-foreground transition-all active:scale-95"
                            title={t('moreOptions')}
                          >
                            <MoreVertical size={20} />
                          </button>
                          {showChatHeaderMenu && createPortal((
                              <div
                                className="fixed inset-0 z-[10000] flex flex-col justify-end sm:items-center sm:justify-center"
                                onClick={() => setShowChatHeaderMenu(false)}
                              >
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
                                  aria-label={t('moreOptions')}
                                  onClick={(e) => e.stopPropagation()}
                                  className="ui-liquid-dialog ui-liquid-dialog--sheet relative flex max-h-[82vh] w-full flex-col overflow-hidden text-foreground sm:max-w-lg"
                                >
                                  {/* The platform's sheet head. The topic's name is what a member wrote,
                                      so it keeps its own case. */}
                                  <div className="ui-sheet-head">
                                    <h3 className="flex max-w-full items-center justify-center gap-2">
                                        <Info size={15} className="shrink-0" />
                                        <span className="truncate">{t('topicInfoHash')}{activeTopic.name}</span>
                                    </h3>
                                    <button
                                      type="button"
                                      onClick={() => setShowChatHeaderMenu(false)}
                                      className="ui-control"
                                      aria-label={t('close')}
                                    >
                                      <X size={18} />
                                    </button>
                                  </div>

                                  <div className="border-b border-border px-4 py-3">
                                    <div className="space-y-1.5 text-xs">
                                      <div className="flex items-center justify-between gap-2 text-foreground">
                                        <span className="text-sm text-muted-foreground flex items-center gap-1 shrink-0">
                                          <UserIcon size={12} className="text-muted-foreground" />
                                          {t('createdByLabel')}
                                        </span>
                                        <button
                                          type="button"
                                          onClick={() => {
                                            if (activeTopic.created_by) {
                                              setShowChatHeaderMenu(false);
                                              navigate(`/profile/${activeTopic.created_by}`);
                                            }
                                          }}
                                          className={cn(
                                            "font-bold text-foreground truncate max-w-[160px] text-right transition-colors",
                                            activeTopic.created_by ? "hover:text-accent hover:underline cursor-pointer" : "cursor-default"
                                          )}
                                          title={activeTopicCreatorName || 'Membro da Comunidade'}
                                        >
                                          {activeTopicCreatorName || 'Membro da Comunidade'}
                                        </button>
                                      </div>

                                      <div className="flex items-center justify-between gap-2 text-foreground">
                                        <span className="text-sm text-muted-foreground flex items-center gap-1 shrink-0">
                                          <Calendar size={12} className="text-muted-foreground" />
                                          {t('createdOnLabel')}
                                        </span>
                                        <span className="font-semibold text-foreground text-sm">
                                          {activeTopic.created_at ? new Date(activeTopic.created_at).toLocaleDateString('pt-BR', {
                                            day: '2-digit',
                                            month: '2-digit',
                                            year: 'numeric'
                                          }) + ' às ' + new Date(activeTopic.created_at).toLocaleTimeString('pt-BR', {
                                            hour: '2-digit',
                                            minute: '2-digit'
                                          }) : '01/01/2024'}
                                        </span>
                                      </div>
                                    </div>
                                  </div>

                                  <button
                                    onClick={() => {
                                      setShowChatHeaderMenu(false);
                                      setShowRulesModal(true);
                                    }}
                                    className="w-full px-4 py-2.5 text-left text-xs font-bold hover:bg-foreground/10 flex items-center gap-2.5 transition-colors"
                                  >
                                    <Shield size={16} className="text-accent" />
                                    {t('viewGroupRules')}
                                  </button>

                                  <button
                                    onClick={() => {
                                      setShowChatHeaderMenu(false);
                                      setShowSearch(true);
                                    }}
                                    className="w-full px-4 py-2.5 text-left text-xs font-bold hover:bg-foreground/10 flex items-center gap-2.5 transition-colors"
                                  >
                                    <Search size={16} className="text-accent" />
                                    {t('searchMessages')}
                                  </button>

                                  <button
                                    onClick={() => {
                                      setShowChatHeaderMenu(false);
                                      setIsMuted(!isMuted);
                                      addToast(isMuted ? 'Notificações ativadas' : 'Notificações silenciadas', 'info');
                                    }}
                                    className="w-full px-4 py-2.5 text-left text-xs font-bold hover:bg-foreground/10 flex items-center gap-2.5 transition-colors"
                                  >
                                    {isMuted ? <Bell size={16} className="text-accent" /> : <BellOff size={16} className="text-accent" />}
                                    {isMuted ? 'Ativar Notificações' : 'Silenciar Notificações'}
                                  </button>

                                  {/* Topic Deletion ONLY for Topic Creator / Admin */}
                                  {activeTopic.id !== 'general' && (isAdmin || (currentUserId && activeTopic.created_by === currentUserId)) && (
                                    <>
                                      <div className="my-1 border-t border-border" />
                                      <button
                                        onClick={() => {
                                          setShowChatHeaderMenu(false);
                                          setTopicToDelete(activeTopic);
                                          setDeleteTopicConfirmInput('');
                                          setShowDeleteTopicModal(true);
                                        }}
                                        className="w-full px-4 py-2.5 text-left text-xs font-bold hover:bg-surface-2 flex items-center gap-2.5 text-muted-foreground hover:text-foreground transition-colors"
                                      >
                                        <Trash2 size={16} />
                                        {t('deleteTopic')}
                                      </button>
                                    </>
                                  )}

                                  {/* Member Management ONLY for Topic Creator / Group Creator / Admin */}
                                  {((activeTopic.id === 'general' && (isCreator || isAdmin)) || (activeTopic.id !== 'general' && (isAdmin || (currentUserId && activeTopic.created_by === currentUserId)))) && (
                                    <>
                                      <div className="my-1 border-t border-border" />
                                      <button
                                        onClick={() => {
                                          setShowChatHeaderMenu(false);
                                          void fetchMembersList(0);
                                          setShowMembersModal(true);
                                        }}
                                        className="w-full px-4 py-2.5 text-left text-xs font-bold hover:bg-surface-2 flex items-center gap-2.5 text-foreground transition-colors"
                                      >
                                        <Users size={16} />
                                        {t('manageMembers')}
                                      </button>
                                    </>
                                  )}

                                  {isMember && !isCreator && (
                                    <>
                                      <div className="my-1 border-t border-border" />
                                      <button
                                        onClick={() => {
                                          setShowChatHeaderMenu(false);
                                          handleLeaveGroup();
                                        }}
                                        className="w-full px-4 py-2.5 text-left text-xs font-bold hover:bg-surface-2 flex items-center gap-2.5 text-muted-foreground hover:text-foreground transition-colors"
                                      >
                                        <UserMinus size={16} />
                                        {t('leaveGroupBtn')}
                                      </button>
                                    </>
                                  )}
                                </motion.div>
                              </div>
                          ), document.body)}
                        </div>
                      </div>
                    </>
                  )}
                </header>

                {/* Messages Area (Moved from below) */}
                <div 
                  className="flex-1 overflow-y-auto px-3 py-4 sm:px-4 space-y-2.5 custom-scrollbar relative bg-background"
                  style={{
                    backgroundColor: currentTopicColor
                      ? `color-mix(in srgb, ${currentTopicColor} 5%, var(--theme-background))`
                      : 'var(--theme-background)'
                  }}
                  ref={scrollRef}
                >
                  {/* Older history is paged in on demand; only offered when the
                      newest page filled, and hidden while a search is filtering
                      the list (which searches what is loaded, not the server). */}
                  {hasMoreGroupMessages && !searchQuery && (
                    <div className="flex justify-center pb-2">
                      <button
                        type="button"
                        onClick={loadOlderGroupMessages}
                        disabled={loadingOlderGroupMessages}
                        className="rounded-full bg-surface-2 px-4 py-1.5 text-xs font-semibold text-muted-foreground ring-1 ring-border transition-opacity hover:opacity-80 disabled:opacity-50"
                      >
                        {loadingOlderGroupMessages
                          ? (t('loading') || 'A carregar...')
                          : (t('loadOlderMessages') || 'Carregar mensagens anteriores')}
                      </button>
                    </div>
                  )}
                  {/* Messages get rendered here */}
                  {filteredMessages.length === 0 ? (
                    <div className="flex flex-col items-center justify-center h-full text-center p-8 space-y-4 opacity-50">
                      <div className="w-16 h-16 rounded-full bg-surface-2 flex items-center justify-center">
                        <MessageSquare size={32} />
                      </div>
                      <p className="text-sm">
                        {searchQuery 
                          ? `Nenhuma mensagem encontrada para "${searchQuery}".`
                          : "Ainda não há mensagens neste tema. Seja o primeiro a falar!"}
                      </p>
                    </div>
                  ) : (
                    filteredMessages.map((msg) => {
                      const isOwner = msg.isMe || (Boolean(currentUserId) && msg.senderId === currentUserId);
                      const canDelete = isOwner || isCreator || isAdmin;
                      const isMenuOpen = activeMessageMenuId === msg.id;

                      return (
                        <div 
                          key={msg.id} 
                          className={cn(
                            "flex flex-col max-w-[82%] sm:max-w-[72%] transition-all group/msg relative",
                            msg.isMe ? "ml-auto items-end" : "mr-auto items-start",
                            msg.reactions && msg.reactions.length > 0 && "mb-2.5"
                          )}
                        >
                          {!msg.isMe && (
                            <span className="mb-1 ml-2 flex items-center gap-1 text-[11px] leading-4 font-medium text-muted-foreground">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (msg.senderId && !msg.isAnonymous) {
                                    navigate(`/profile/${msg.senderId}`);
                                  }
                                }}
                                className={cn(
                                  "transition-colors text-left font-semibold",
                                  !msg.isAnonymous && msg.senderId
                                    ? "hover:text-accent hover:underline cursor-pointer"
                                    : "cursor-default"
                                )}
                                title={!msg.isAnonymous && msg.senderId ? `Ver perfil de ${msg.senderName}` : undefined}
                              >
                                {msg.senderName}
                              </button>
                              <span>• {msg.timestamp}</span>
                            </span>
                          )}

                          {/* Message Bubble + Action Trigger Container */}
                          <div className="relative flex items-center gap-1 group/bubble max-w-full">
                            {/* Option button on left for my messages */}
                            {msg.isMe && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setActiveMessageMenuId(isMenuOpen ? null : msg.id);
                                }}
                                className="opacity-0 group-hover/msg:opacity-100 focus:opacity-100 p-1.5 rounded-full hover:bg-foreground/10 text-muted-foreground hover:text-foreground transition-opacity shrink-0"
                                title={t('messageOptions')}
                              >
                                <MoreVertical size={14} />
                              </button>
                            )}

                            {/* Message Bubble */}
                            <div 
                              onClick={() => setActiveMessageMenuId(isMenuOpen ? null : msg.id)}
                              className={cn(
                                "relative max-w-full cursor-pointer break-words text-sm leading-5 transition-colors",
                                msg.mediaUrl && msg.type !== 'audio'
                                  ? "bg-transparent p-0"
                                  : msg.isMe
                                    ? "rounded-[18px] rounded-br-md bg-cta px-3.5 py-2 text-cta-foreground font-bold"
                                    : "rounded-[18px] rounded-bl-md border border-border bg-surface-2 px-3.5 py-2 text-foreground"
                              )}
                            >
                              {/* Quoted Replying Preview inside bubble */}
                              {msg.replyTo && (() => {
                                const parentMsg = messages.find(m => m.id === msg.replyTo);
                                return (
                                  <div className={cn(
                                    "mb-2 p-1.5 px-2.5 rounded-lg border-l-2 text-sm",
                                    msg.isMe ? "bg-black/15 border-black/50 text-black/90 font-medium" : "bg-background border-accent text-foreground"
                                  )}>
                                    <p className="font-bold truncate">
                                      {parentMsg ? parentMsg.senderName : 'Mensagem'}
                                    </p>
                                    <p className="truncate opacity-80">
                                      {parentMsg ? (parentMsg.text || (parentMsg.type === 'audio' ? t('catAudio') : '📷 Imagem')) : 'Conteúdo indisponível'}
                                    </p>
                                  </div>
                                );
                              })()}

                              {/* Body Content */}
                              {msg.type === 'audio' && msg.mediaUrl ? (
                                <div className="flex flex-col gap-1 min-w-[200px]">
                                  <audio src={msg.mediaUrl} controls className="w-full max-w-[260px] h-10 rounded-lg" />
                                  {msg.text && <p className="mt-1">{msg.text}</p>}
                                </div>
                              ) : msg.mediaUrl ? (
                                <div className="space-y-1.5">
                                  <ChatImage
                                    src={msg.mediaUrl}
                                    onOpen={() => setModalImage(msg.mediaUrl || null)}
                                  />
                                  {msg.text && (
                                    <p className={cn(
                                      "w-fit max-w-full rounded-[18px] px-3.5 py-2",
                                      msg.isMe
                                        ? "ml-auto rounded-br-md bg-cta text-cta-foreground font-bold"
                                        : "rounded-bl-md border border-border bg-surface-2 text-foreground"
                                    )}>{msg.text}</p>
                                  )}
                                </div>
                              ) : (
                                msg.text
                              )}

                            </div>

                            {/* Reactions sit outside the message bubble, like Instagram DMs. */}
                            {msg.reactions && msg.reactions.length > 0 && (
                              <div className={cn(
                                "absolute -bottom-3 z-10 flex h-6 items-center gap-0.5 rounded-full border border-border bg-surface px-1.5 shadow-sm",
                                msg.isMe ? "right-2" : "left-2"
                              )}>
                                {msg.reactions.map((r, idx) => (
                                  <button
                                    key={idx}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleReaction(msg.id, r.emoji);
                                    }}
                                    className={cn(
                                      "inline-flex h-5 items-center gap-0.5 rounded-full border-0 bg-transparent px-0.5 text-[13px] leading-none shadow-none transition-transform hover:scale-105 active:scale-95",
                                      r.users.includes('me') ? "font-semibold text-foreground" : "text-muted-foreground"
                                    )}
                                  >
                                    <span>{r.emoji}</span>
                                    <span className="text-[11px] font-semibold text-muted-foreground">{r.count}</span>
                                  </button>
                                ))}
                              </div>
                            )}

                            {/* Option button on right for other people's messages */}
                            {!msg.isMe && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setActiveMessageMenuId(isMenuOpen ? null : msg.id);
                                }}
                                className="opacity-0 group-hover/msg:opacity-100 focus:opacity-100 p-1.5 rounded-full hover:bg-foreground/10 text-muted-foreground hover:text-foreground transition-opacity shrink-0"
                                title={t('messageOptions')}
                              >
                                <MoreVertical size={14} />
                              </button>
                            )}

                            {/* Message options use the same responsive sheet as post comments. */}
                            {isMenuOpen && createPortal(
                              <div
                                className="fixed inset-0 z-[10000] flex flex-col justify-end sm:items-center sm:justify-center"
                                onClick={() => setActiveMessageMenuId(null)}
                              >
                                <motion.div
                                  initial={{ opacity: 0 }}
                                  animate={{ opacity: 1 }}
                                  className="absolute inset-0 bg-black/10 backdrop-blur-md dark:bg-black/45"
                                />
                                <motion.div
                                  initial={{ y: '100%' }}
                                  animate={{ y: 0 }}
                                  transition={{ type: 'spring', damping: 28, stiffness: 320 }}
                                  role="dialog"
                                  aria-modal="true"
                                  aria-label={t('messageOptions')}
                                  onClick={(e) => e.stopPropagation()}
                                  className="message-bubble ui-liquid-dialog ui-liquid-dialog--sheet relative flex w-full flex-col overflow-hidden text-foreground sm:max-w-lg"
                                >
                                  <div className="ui-sheet-head">
                                    <h3 className="ui-section-label">{t('messageOptions')}</h3>
                                    <button
                                      type="button"
                                      onClick={() => setActiveMessageMenuId(null)}
                                      className="ui-control"
                                      aria-label={t('close')}
                                    >
                                      <X size={18} />
                                    </button>
                                  </div>

                                  <div className="p-2 text-sm">
                                {/* Quick Emoji Reactions */}
                                <div className="mb-2 flex items-center justify-around gap-1 rounded-sm bg-surface-2 p-2">
                                  {['👍', '❤️', '😂', '🔥', '😮', '🙏'].map((emoji) => (
                                    <button
                                      key={emoji}
                                      onClick={() => {
                                        handleReaction(msg.id, emoji);
                                        setActiveMessageMenuId(null);
                                      }}
                                      className="rounded-sm p-2 text-lg transition-transform hover:bg-foreground/20 active:scale-125"
                                    >
                                      {emoji}
                                    </button>
                                  ))}
                                </div>

                                {/* Responder / Reply */}
                                <button
                                  onClick={() => {
                                    setReplyingTo(msg);
                                    setActiveMessageMenuId(null);
                                  }}
                                  className="flex w-full items-center gap-3 rounded-sm px-3 py-2.5 text-left font-medium transition-colors hover:bg-surface-2"
                                >
                                  <Reply size={15} className="text-accent" />
                                  <span>{t('reply')}</span>
                                </button>

                                {/* Copiar texto */}
                                {msg.text && (
                                  <button
                                    onClick={() => {
                                      navigator.clipboard.writeText(msg.text);
                                      addToast('Texto copiado!', 'info');
                                      setActiveMessageMenuId(null);
                                    }}
                                    className="flex w-full items-center gap-3 rounded-sm px-3 py-2.5 text-left font-medium transition-colors hover:bg-surface-2"
                                  >
                                    <Copy size={15} className="text-muted-foreground" />
                                    <span>{t('copyText')}</span>
                                  </button>
                                )}

                                {/* Denunciar (para mensagens de outros) */}
                                {!isOwner && (
                                  <button
                                    onClick={() => {
                                      handleReportMessage(msg);
                                      setActiveMessageMenuId(null);
                                    }}
                                    className="flex w-full items-center gap-3 rounded-sm px-3 py-2.5 text-left font-medium text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground"
                                  >
                                    <AlertTriangle size={15} />
                                    <span>{t('report')}</span>
                                  </button>
                                )}

                                {/* Excluir mensagem (para dono ou admin/criador do grupo) */}
                                {canDelete && (
                                  <button
                                    onClick={() => {
                                      handleDeleteMessage(msg.id);
                                      setActiveMessageMenuId(null);
                                    }}
                                    className="flex w-full items-center gap-3 rounded-sm border-t border-border px-3 py-2.5 text-left font-medium text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground"
                                  >
                                    <Trash2 size={15} />
                                    <span>{t('deleteMessage')}</span>
                                  </button>
                                )}
                                  </div>
                                </motion.div>
                              </div>,
                              document.body
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Input Area (Integrated) */}
                <div 
                  className="border-t border-border bg-surface p-2.5 sm:p-3"
                  style={{
                    backgroundColor: currentTopicColor
                      ? `color-mix(in srgb, ${currentTopicColor} 5%, var(--theme-surface))`
                      : 'var(--theme-surface)'
                  }}
                >
                  {/* Replying-To preview banner */}
                  {replyingTo && (
                    <div className="mb-2 p-2 bg-surface-2 rounded-xl border border-border flex items-center justify-between text-xs text-foreground">
                      <div className="flex items-center gap-2 min-w-0 pr-2">
                        <Reply size={14} className="text-accent shrink-0" />
                        <div className="min-w-0">
                          <span className="font-bold text-accent">Respondendo a {replyingTo.senderName}:</span>
                          <p className="text-muted-foreground truncate text-sm">{replyingTo.text || (replyingTo.type === 'audio' ? t('catAudio') : '📷 Imagem')}</p>
                        </div>
                      </div>
                      <button 
                        onClick={() => setReplyingTo(null)}
                        className="p-1 hover:bg-foreground/10 rounded-full text-muted-foreground hover:text-foreground transition-colors"
                        title={t('cancelReply')}
                      >
                        <X size={14} />
                      </button>
                    </div>
                  )}

                  {/* Selected image preview */}
                  {imagePreview && (
                    <div className="mb-2 relative inline-block">
                      <img
                        src={imagePreview}
                        alt={t('previewAlt')}
                        className="h-16 w-16 rounded-lg border-0 object-cover shadow-none"
                      />
                      <button 
                        onClick={() => setSelectedImage(null)}
                        className="absolute -top-1.5 -right-1.5 bg-cta text-cta-foreground rounded-full p-0.5 hover:bg-cta-hover transition-colors"
                      >
                        <X size={12} />
                      </button>
                    </div>
                  )}

                  {/* Audio Ready Preview State */}
                  {audioUrl ? (
                    <div className="flex items-center gap-3 bg-surface-2 rounded-xl p-2.5 border border-border">
                      <button 
                        onClick={deleteRecording}
                        className="p-2 text-muted-foreground hover:text-foreground hover:bg-foreground/10 rounded-full transition-colors"
                        title={t('deleteRecording')}
                      >
                        <Trash2 size={18} />
                      </button>
                      
                      <div className="flex-1 flex items-center gap-2">
                        <audio src={audioUrl} controls className="w-full h-8 max-w-[260px]" />
                      </div>

                      <button
                        onClick={handleSendAudio}
                        disabled={isUploading}
                        className="p-2.5 bg-cta hover:bg-cta-hover disabled:opacity-50 text-cta-foreground font-bold rounded-full transition-all active:scale-90 flex items-center justify-center shrink-0"
                        title={t('sendAudio')}
                      >
                        {isUploading ? <Loader2 size={18} className="animate-spin" /> : <Send size={18} />}
                      </button>
                    </div>
                  ) : isRecording ? (
                    /* Active Audio Recording State */
                    <div className="flex items-center justify-between gap-3 bg-surface-2 rounded-xl p-2.5 border border-border">
                      <div className="flex items-center gap-2 pl-2">
                        <div className="w-3 h-3 rounded-full bg-accent animate-pulse" />
                        <span className="text-xs font-mono font-bold text-foreground">
                          {formatTime(recordingTime)}
                        </span>
                      </div>

                      <div className="flex items-center gap-2">
                        {isPaused ? (
                          <button 
                            onClick={resumeRecording} 
                            className="p-2 bg-background hover:bg-foreground/10 text-foreground rounded-full transition-colors"
                            title={t('resume')}
                          >
                            <Play size={18} />
                          </button>
                        ) : (
                          <button 
                            onClick={pauseRecording} 
                            className="p-2 bg-background hover:bg-foreground/10 text-foreground rounded-full transition-colors"
                            title={t('pause')}
                          >
                            <Pause size={18} />
                          </button>
                        )}

                        <button 
                          onClick={stopRecording}
                          className="p-2 bg-accent/15 hover:bg-accent/25 text-accent rounded-full transition-colors"
                          title={t('finishAndListen')}
                        >
                          <Square size={18} />
                        </button>

                        <button 
                          onClick={() => {
                            stopRecording();
                            deleteRecording();
                          }}
                          className="p-2 text-muted-foreground hover:text-foreground hover:bg-foreground/10 rounded-full transition-colors"
                          title={t('cancel')}
                        >
                          <Trash2 size={18} />
                        </button>
                      </div>
                    </div>
                  ) : (
                    /* Standard Input Bar with Mic button */
                    <div
                      className="relative flex items-center gap-2 rounded-full bg-input px-3 py-1.5 ring-1 ring-border transition-colors focus-within:ring-accent"
                    >
                      <input 
                        type="file" 
                        ref={fileInputRef} 
                        onChange={async (e) => {
                          const picked = e.target.files?.[0];
                          e.target.value = '';
                          if (!picked) return;
                          // Group chat renders attachments at their own shape, so this is
                          // 'original' mode: reframe and trim, nothing forced away.
                          const cropped = await requestCrop(picked, 'chatImage');
                          if (cropped) setSelectedImage(cropped);
                        }}
                        className="hidden" 
                        accept="image/*" 
                      />
                      <button 
                        onClick={() => fileInputRef.current?.click()}
                        className="p-1.5 hover:bg-foreground/10 rounded-full text-muted-foreground transition-colors"
                        title={t('attachImage')}
                      >
                        <Paperclip size={18} />
                      </button>

                      <input 
                        type="text" 
                        placeholder={t('commentPlaceholder')}
                        className="chat-message-input min-w-0 flex-1 appearance-none border-0 p-0 text-sm text-foreground outline-none placeholder:text-muted-foreground focus:border-0 focus:outline-none focus:ring-0"
                        style={{ background: 'transparent', boxShadow: 'none' }}
                        value={inputText}
                        onChange={(e) => setInputText(e.target.value)}
                        onKeyPress={(e) => e.key === 'Enter' && handleSendMessage()}
                      />

                      <button 
                        onClick={() => setIsAnonymous(!isAnonymous)}
                        className={cn("p-1.5 rounded-full transition-all", isAnonymous ? "bg-cta text-cta-foreground" : "text-muted-foreground hover:bg-foreground/10")}
                        title={t('commentAnonymously')}
                      >
                        <Ghost size={18} />
                      </button>

                      {/* Microphone Button to record voice message */}
                      <button 
                        onClick={startRecording}
                        className="p-1.5 text-muted-foreground hover:text-foreground hover:bg-foreground/10 rounded-full transition-colors"
                        title={t('recordAudioMessage')}
                      >
                        <Mic size={18} />
                      </button>

                      <button 
                        onClick={handleSendMessage}
                        disabled={!inputText.trim() && !selectedImage}
                        className="p-1.5 bg-cta hover:bg-cta-hover disabled:opacity-50 disabled:bg-surface-2 text-cta-foreground rounded-full transition-all active:scale-90"
                        title={t('sendMessageTitle')}
                      >
                        {isUploading ? <Loader2 size={18} className="animate-spin" /> : <Send size={18} />}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
          </div>

          {/* Right Column: Community Sidebar */}
          <aside className="lg:col-span-4 space-y-4 sticky top-4">
            {/* About Community Card */}
            <div className="bg-surface border border-border rounded-sm overflow-hidden">
              <div className="h-8" style={{ backgroundColor: groupColor || '#1d9bf0' }} />
              <div className="p-3">
                <div className="flex items-center gap-3 mb-3">
                  <div
                    className="w-10 h-10 rounded-sm flex items-center justify-center text-black font-bold text-xl border-2 border-surface"
                    style={{ backgroundColor: groupColor || '#1d9bf0' }}
                  >
                    <Users size={20} />
                  </div>
                  <span className="text-sm font-semibold text-foreground">{t('aboutTheCommunity')}</span>
                </div>

                <p className="text-xs text-muted-foreground mb-4 leading-relaxed">
                  {t('communityPurposeDesc')}
                </p>

                <div className="grid grid-cols-2 gap-4 mb-4 border-t border-border pt-4">
                  <div>
                    <p className="text-sm font-semibold text-foreground">5.2k</p>
                    <p className="text-sm text-muted-foreground">{t('members')}</p>
                  </div>
                  <div>
                    <div className="flex items-center gap-1.5">
                      <div className="w-1.5 h-1.5 bg-accent rounded-full" />
                      <p className="text-sm font-semibold text-foreground">142</p>
                    </div>
                    <p className="text-sm text-muted-foreground">{t('online')}</p>
                  </div>
                </div>

                <div className="flex items-center gap-2 mb-4 text-sm text-muted-foreground font-semibold border-t border-border pt-4">
                  <Cake size={14} />
                  <span>{t('createdOn')} 15 Jan 2024</span>
                </div>

                <div className="space-y-2">
                  <button
                    onClick={() => setShowTopicSelector(true)}
                    className="w-full py-2 text-black rounded-sm font-bold text-xs transition-all active:scale-95 flex items-center justify-center gap-2 hover:opacity-90"
                    style={{ backgroundColor: groupColor || '#1d9bf0' }}
                  >
                    {t('startDiscussion')}
                  </button>
                  <button
                    onClick={() => setShowRulesModal(true)}
                    className="w-full py-2 border rounded-sm font-semibold text-xs transition-all hover:bg-foreground/5 active:scale-95"
                    style={{ borderColor: groupColor || '#1d9bf0', color: groupColor || '#1d9bf0' }}
                  >{t('viewRules')}</button>
                </div>
              </div>
            </div>
          </aside>
        </div>

        {/* Join Overlay (Moved bottom center for a cleaner look when not member) */}
        {isMember === false && (
          <div 
            className="fixed bottom-0 left-0 right-0 z-50 py-3 px-6 flex items-center justify-between animate-in slide-in-from-bottom duration-500"
            style={{ backgroundColor: groupColor || '#1d9bf0' }}
          >
            <div className="flex items-center gap-4">
              <div className="hidden md:flex w-10 h-10 bg-black/10 rounded-full items-center justify-center text-black">
                <Users size={20} />
              </div>
              <div className="text-black">
                <p className="font-semibold text-xs">{t('joinOurCommunity')}</p>
                <p className="text-sm opacity-80 font-bold">{t('signUpToComment')}</p>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <button 
                onClick={() => navigate('/community')}
                className="px-6 py-2 border border-black/30 text-black rounded-full font-bold text-sm hover:bg-black/10 transition-all"
              >
                {t('back')}
              </button>
              <button 
                onClick={handleJoinGroup}
                className="px-8 py-2 bg-surface text-foreground rounded-full font-bold text-sm hover:bg-surface-2 transition-all active:scale-95 border border-border"
              >
                {t('joinCommunity')}
              </button>
            </div>
          </div>
        )}

      {/* Dynamic Topic Selector Modal (Overlay) */}
      <AnimatePresence>
        {showTopicSelector && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm">
            <motion.div 
              initial={{ opacity: 0, scale: 0.9, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9, y: 20 }}
              className="ui-liquid-dialog w-full max-w-md p-6 text-foreground flex flex-col max-h-[85vh]"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between mb-6">
                <h4 className="ui-section-label">
                  {t('groupTopics')}
                </h4>
                <button onClick={() => setShowTopicSelector(false)} className="text-muted-foreground hover:text-foreground p-2 bg-surface-2 rounded-full transition-colors">
                  <X size={24} />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto space-y-3 mb-6 pr-1 custom-scrollbar scroll-smooth">
                <button 
                  onClick={() => {
                    setCurrentTopicId('general');
                    setShowTopicSelector(false);
                  }}
                  className={cn(
                    "w-full text-left p-2 rounded-2xl transition-all flex items-center justify-between border-[3px]",
                    currentTopicId === 'general' ? "text-black font-bold scale-[1.02] border-transparent" : "bg-surface-2 text-foreground hover:bg-foreground/10 border-transparent"
                  )}
                  style={{ backgroundColor: currentTopicId === 'general' ? groupColor : undefined }}
                >
                  <div className="flex items-center gap-3">
                    <div className="w-7 h-7 rounded-lg bg-foreground/10 flex items-center justify-center">
                      <Hash size={16} />
                    </div>
                    <span className="font-bold text-sm">{t('generalLabel')}</span>
                  </div>
                  {currentTopicId === 'general' && <Check size={16} />}
                </button>

                {topics.map((topic) => (
                  <div key={topic.id} className="relative group/topic">
                    <button 
                      onClick={() => {
                        setCurrentTopicId(topic.id);
                        setShowTopicSelector(false);
                      }}
                      className={cn(
                        "w-full text-left p-2 rounded-2xl transition-all flex items-center justify-between pr-12 border-[3px]",
                        currentTopicId === topic.id ? "text-black font-bold scale-[1.02]" : "bg-surface-2 text-foreground hover:bg-foreground/10"
                      )}
                      style={{ 
                        backgroundColor: currentTopicId === topic.id ? groupColor : undefined,
                        borderColor: currentTopicId === topic.id ? 'transparent' : groupColor
                      }}
                    >
                      <div className="flex items-center gap-3">
                        <div className="w-7 h-7 rounded-lg bg-foreground/10 flex items-center justify-center">
                          <Hash size={16} style={{ color: currentTopicId === topic.id ? 'black' : groupColor }} />
                        </div>
                        <span className="truncate font-bold text-sm">{topic.name}</span>
                      </div>
                      {currentTopicId === topic.id && <Check size={16} />}
                    </button>
                    {(topic.created_by === currentUserId || isAdmin) && (
                      <button 
                        onClick={(e) => {
                          e.stopPropagation();
                          setTopicToDelete(topic);
                          setDeleteTopicConfirmInput('');
                          setShowDeleteTopicModal(true);
                        }}
                        className="absolute right-3 top-1/2 -translate-y-1/2 p-2 text-muted-foreground hover:text-foreground opacity-0 group-hover/topic:opacity-100 transition-opacity bg-background/80 rounded-full"
                        title={t('deleteTopic')}
                      >
                        <Trash2 size={16} />
                      </button>
                    )}
                  </div>
                ))}
              </div>

              <div className="pt-6 border-t border-border">
                <p className="text-xs text-muted-foreground mb-3 font-semibold tracking-[0.2em]">{t('createNewTopic')}</p>
                
                <div className="flex flex-wrap gap-2 mb-4 max-h-24 overflow-y-auto p-1 custom-scrollbar">
                  {TOPIC_COLORS.map(color => (
                    <button
                      key={color}
                      onClick={() => setSelectedColor(color)}
                      className={cn(
                        "w-7 h-7 rounded-full border-2 transition-transform active:scale-90",
                        selectedColor === color ? "border-foreground scale-110" : "border-transparent"
                      )}
                      style={{ backgroundColor: color }}
                    />
                  ))}
                </div>

                <div className="flex gap-3">
                  <input 
                    type="text" 
                    placeholder={t('topicNamePlaceholder')}
                    className="flex-1 bg-input border-2 border-border text-foreground placeholder:text-muted-foreground outline-none rounded-xl px-4 py-3 text-sm focus:border-accent transition-colors"
                    value={newTopicName}
                    onChange={(e) => setNewTopicName(e.target.value)}
                    onKeyPress={(e) => e.key === 'Enter' && handleCreateTopic()}
                  />
                  <button 
                    onClick={handleCreateTopic}
                    disabled={!newTopicName.trim() || isCreatingTopic}
                    className="text-black font-bold p-3 rounded-xl disabled:opacity-50 disabled:cursor-not-allowed transition-all active:scale-95"
                    style={{ backgroundColor: selectedColor }}
                  >
                    {isCreatingTopic ? (
                      <div className="w-6 h-6 border-2 border-black border-t-transparent rounded-full animate-spin" />
                    ) : (
                      <Plus size={24} />
                    )}
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* AnimatePresence must wrap the motion child from inside the portal;
          wrapping the createPortal() call itself makes AnimatePresence unable
          to see the portaled content, so it never renders. */}
      {createPortal(
        <AnimatePresence>
          {showShareMenuTopic && (
            <ShareMenu
              url={showShareMenuTopic.url}
              title={showShareMenuTopic.title}
              onClose={() => setShowShareMenuTopic(null)}
            />
          )}
        </AnimatePresence>,
        document.body
      )}

      {/* Video Detail Modal */}
      <AnimatePresence>
        {selectedVideo && (
          <div 
            className="fixed inset-0 z-[300] flex items-center justify-center p-4 bg-black/90 backdrop-blur-md"
            onClick={() => setSelectedVideo(null)}
          >
            <motion.div 
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="ui-liquid-dialog w-full max-w-4xl overflow-hidden relative"
              onClick={(e) => e.stopPropagation()}
            >
              <button 
                onClick={() => setSelectedVideo(null)}
                className="absolute top-4 right-4 z-50 p-2 bg-black/40 hover:bg-black/60 rounded-full text-white transition-all"
              >
                <X size={24} />
              </button>

              {selectedVideoId ? (
                <YouTubePlayer
                  videoId={selectedVideoId}
                  title={selectedVideo.title || t('video') || 'Vídeo'}
                  autoplay
                  className="rounded-none"
                />
              ) : (
                <div className="aspect-video w-full bg-black" />
              )}

              <div className="p-6">
                <div className="flex items-center justify-between mb-4">
                  <div className="flex items-center gap-3">
                    <div className="w-12 h-12 rounded-xl overflow-hidden bg-surface-2 flex-shrink-0 border border-border">
                      {selectedVideo.business?.logo_url || selectedVideo.author?.avatar_url ? (
                        <img 
                          src={selectedVideo.business?.logo_url || selectedVideo.author?.avatar_url} 
                          alt="" 
                          className="w-full h-full object-cover" 
                          referrerPolicy="no-referrer"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center bg-accent text-accent-foreground font-bold text-xl">
                          {(selectedVideo.business?.business_name || selectedVideo.author?.full_name || '?').charAt(0)}
                        </div>
                      )}
                    </div>
                    <div>
                      {selectedVideo.business ? (
                        <Link 
                          to={`/specialists/${selectedVideo.business.id}`}
                          className="text-sm font-semibold text-foreground hover:text-accent transition-all flex items-center gap-1.5"
                        >
                          {selectedVideo.business.business_name}
                          <CheckCircle size={12} className="text-accent fill-accent" />
                        </Link>
                      ) : (
                        <Link 
                          to={`/profile/${selectedVideo.author_id}`}
                          className="text-sm font-semibold text-foreground hover:text-accent transition-all"
                        >
                          {selectedVideo.author?.full_name || t('userSingular')}
                        </Link>
                      )}
                      <p className="text-sm font-semibold text-muted-foreground mt-0.5">
                        {selectedVideo.author?.country || 'Comunidade'} especialistas
                      </p>
                    </div>
                  </div>
                </div>

                <div className="space-y-4">
                   <h3 className="text-xl font-semibold text-foreground tracking-tight">{selectedVideo.title}</h3>
                   <div className="max-h-[150px] overflow-y-auto custom-scrollbar">
                     <p className="text-sm text-muted-foreground leading-relaxed whitespace-pre-line">
                       {toPlainText(selectedVideo.content, 4000) || 'Este post não possui descrição adicional.'}
                     </p>
                   </div>
                </div>

              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Rules Modal */}
      <AnimatePresence>
        {showRulesModal && (
          <div 
            className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
            onClick={() => setShowRulesModal(false)}
          >
            <motion.div 
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="ui-liquid-dialog w-full max-w-lg p-6 flex flex-col max-h-[85vh] relative"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between pb-4 border-b border-border mb-6">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-accent/10 border border-accent/20 flex items-center justify-center text-accent">
                    <Shield size={22} />
                  </div>
                  <div>
                    <h3 className="ui-section-label">{t('communityRules')}</h3>
                    <p className="text-sm text-muted-foreground font-bold">{t('guidelinesGoodConduct')}</p>
                  </div>
                </div>
                <button 
                  onClick={() => setShowRulesModal(false)}
                  className="p-2 text-muted-foreground hover:text-foreground hover:bg-foreground/10 rounded-full transition-colors"
                >
                  <X size={20} />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto space-y-4 pr-1 custom-scrollbar">
                <div className="p-4 bg-surface-2 rounded-xl border border-border space-y-1">
                  <div className="flex items-center gap-2 text-accent font-bold text-xs">
                    <span className="w-5 h-5 rounded-full bg-accent text-accent-foreground flex items-center justify-center text-sm font-bold">1</span>
                    <span>{t('mutualRespect')}</span>
                  </div>
                  <p className="text-xs text-muted-foreground leading-relaxed pl-7">
                    {t('ruleRespectBody')}
                  </p>
                </div>

                <div className="p-4 bg-surface-2 rounded-xl border border-border space-y-1">
                  <div className="flex items-center gap-2 text-accent font-bold text-xs">
                    <span className="w-5 h-5 rounded-full bg-accent text-accent-foreground flex items-center justify-center text-sm font-bold">2</span>
                    <span>{t('noSpamSelfPromotion')}</span>
                  </div>
                  <p className="text-xs text-muted-foreground leading-relaxed pl-7">
                    {t('ruleSpamBody')}
                  </p>
                </div>

                <div className="p-4 bg-surface-2 rounded-xl border border-border space-y-1">
                  <div className="flex items-center gap-2 text-accent font-bold text-xs">
                    <span className="w-5 h-5 rounded-full bg-accent text-accent-foreground flex items-center justify-center text-sm font-bold">3</span>
                    <span>{t('helpAndSharing')}</span>
                  </div>
                  <p className="text-xs text-muted-foreground leading-relaxed pl-7">
                    {t('ruleHelpBody')}
                  </p>
                </div>

                <div className="p-4 bg-surface-2 rounded-xl border border-border space-y-1">
                  <div className="flex items-center gap-2 text-accent font-bold text-xs">
                    <span className="w-5 h-5 rounded-full bg-accent text-accent-foreground flex items-center justify-center text-sm font-bold">4</span>
                    <span>{t('relevantTopics')}</span>
                  </div>
                  <p className="text-xs text-muted-foreground leading-relaxed pl-7">
                    {t('ruleRelevantBody')}
                  </p>
                </div>
              </div>

              <div className="pt-4 border-t border-border mt-6 flex justify-end">
                <button 
                  onClick={() => setShowRulesModal(false)}
                  className="px-6 py-2.5 bg-cta hover:bg-cta-hover text-cta-foreground font-bold text-xs rounded-xl transition-all active:scale-95"
                >
                  {t('understood')}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Message Image Modal Lightbox */}
      <AnimatePresence>
        {modalImage && (
          <div 
            className="fixed inset-0 z-[300] bg-black/90 backdrop-blur-md flex items-center justify-center p-4"
            onClick={() => setModalImage(null)}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9 }}
              className="relative max-w-5xl max-h-[90vh] flex flex-col items-center justify-center"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                onClick={() => setModalImage(null)}
                className="absolute -top-12 right-0 p-2 bg-white/10 hover:bg-foreground/20 text-foreground rounded-full transition-all cursor-pointer"
                title={t('close')}
              >
                <X size={20} />
              </button>
              <img
                src={modalImage}
                alt={t('fullSizeImage')}
                className="max-w-full max-h-[85vh] object-contain rounded-xl border border-white/10"
              />
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Delete Chat Modal */}
      <AnimatePresence>
        {showDeleteChatModal && (
          <div 
            className="fixed inset-0 z-[300] bg-black/80 backdrop-blur-md flex items-center justify-center p-4"
            onClick={() => setShowDeleteChatModal(false)}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="ui-liquid-dialog w-full max-w-md p-6 relative text-foreground"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                onClick={() => setShowDeleteChatModal(false)}
                className="absolute top-4 right-4 text-muted-foreground hover:text-foreground p-1 rounded-lg hover:bg-foreground/10"
              >
                <X size={20} />
              </button>

              <div className="flex items-center gap-3 mb-4">
                <div className="w-12 h-12 rounded-xl bg-accent/10 border border-accent/20 flex items-center justify-center text-accent">
                  <AlertTriangle size={24} />
                </div>
                <div>
                  <h3 className="font-semibold text-base text-foreground">{t('deleteChatPermanently')}</h3>
                  <p className="text-xs text-muted-foreground font-medium">{t('irreversibleAction')}</p>
                </div>
              </div>

              <p className="text-xs text-muted-foreground mb-4 leading-relaxed">
                {t('confirmDeleteChatQ')} <strong className="text-foreground">{groupName}</strong>{t('deleteChatConsequence')}
              </p>

              <div className="bg-surface-2 border border-border rounded-xl p-3.5 mb-5 space-y-2">
                <label className="block text-sm font-bold text-foreground">
                  {t('toConfirmDeletionType')} <span className="font-semibold">Eliminate</span> ({t('orWord')} <span className="font-semibold">Eliminar</span> / <span className="font-semibold">Delete</span>):
                </label>
                <input
                  type="text"
                  value={deleteConfirmInput}
                  onChange={(e) => setDeleteConfirmInput(e.target.value)}
                  placeholder="Eliminar"
                  className="w-full px-3 py-2 bg-input border border-border rounded-lg text-sm text-foreground font-mono focus:outline-none focus:border-accent transition-colors"
                  autoFocus
                />
              </div>

              <div className="flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setShowDeleteChatModal(false)}
                  className="px-4 py-2.5 rounded-xl border border-border text-xs font-bold text-foreground hover:bg-foreground/5 transition-all"
                >
                  {t('cancel')}
                </button>
                <button
                  type="button"
                  disabled={!['eliminate', 'eliminar', 'supprimer', 'delete'].includes(deleteConfirmInput.trim().toLowerCase()) || isDeletingChat}
                  onClick={handleDeleteChat}
                  className="px-5 py-2.5 rounded-xl bg-cta hover:bg-cta-hover disabled:opacity-40 disabled:cursor-not-allowed text-cta-foreground text-xs font-bold flex items-center gap-2 transition-all active:scale-95"
                >
                  {isDeletingChat ? (
                    <>
                      <Loader2 size={16} className="animate-spin" />
                      {t('deleting')}
                    </>
                  ) : (
                    <>
                      <Trash2 size={16} />
                      {t('confirmDeletion')}
                    </>
                  )}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Delete Topic Modal */}
      <AnimatePresence>
        {showDeleteTopicModal && topicToDelete && (
          <div 
            className="fixed inset-0 z-[300] bg-black/80 backdrop-blur-md flex items-center justify-center p-4"
            onClick={() => {
              setShowDeleteTopicModal(false);
              setTopicToDelete(null);
            }}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="ui-liquid-dialog w-full max-w-md p-6 relative text-foreground"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                onClick={() => {
                  setShowDeleteTopicModal(false);
                  setTopicToDelete(null);
                }}
                className="absolute top-4 right-4 text-muted-foreground hover:text-foreground p-1 rounded-lg hover:bg-foreground/10 transition-colors"
              >
                <X size={20} />
              </button>

              <div className="flex items-center gap-3 mb-4">
                <div className="w-12 h-12 rounded-xl bg-accent/10 border border-accent/20 flex items-center justify-center text-accent shrink-0">
                  <AlertTriangle size={24} />
                </div>
                <div>
                  <h3 className="font-semibold text-base text-foreground">{t('deleteTopicPermanently')}</h3>
                  <p className="text-xs text-muted-foreground font-medium">{t('irreversibleAction')}</p>
                </div>
              </div>

              <p className="text-xs text-muted-foreground mb-4 leading-relaxed">
                {t('confirmDeleteTopicQ')} <strong className="text-foreground">{topicToDelete.name}</strong>{t('deleteTopicConsequence')}
              </p>

              <div className="bg-surface-2 border border-border rounded-xl p-3.5 mb-5 space-y-2">
                <label className="block text-sm font-bold text-foreground">
                  {t('toConfirmDeletionType')} <span className="font-semibold">Eliminate</span> ({t('orWord')} <span className="font-semibold">Eliminar</span> / <span className="font-semibold">Delete</span>):
                </label>
                <input
                  type="text"
                  value={deleteTopicConfirmInput}
                  onChange={(e) => setDeleteTopicConfirmInput(e.target.value)}
                  placeholder="Eliminar"
                  className="w-full px-3 py-2 bg-input border border-border rounded-lg text-sm text-foreground font-mono focus:outline-none focus:border-accent transition-colors"
                  autoFocus
                />
              </div>

              <div className="flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setShowDeleteTopicModal(false);
                    setTopicToDelete(null);
                  }}
                  className="px-4 py-2.5 rounded-xl border border-border text-xs font-bold text-foreground hover:bg-foreground/5 transition-all"
                >
                  {t('cancel')}
                </button>
                <button
                  type="button"
                  disabled={!['eliminate', 'eliminar', 'supprimer', 'delete'].includes(deleteTopicConfirmInput.trim().toLowerCase()) || isDeletingTopic}
                  onClick={handleConfirmDeleteTopic}
                  className="px-5 py-2.5 rounded-xl bg-cta hover:bg-cta-hover disabled:opacity-40 disabled:cursor-not-allowed text-cta-foreground text-xs font-bold flex items-center gap-2 transition-all active:scale-95"
                >
                  {isDeletingTopic ? (
                    <>
                      <Loader2 size={16} className="animate-spin" />
                      {t('deleting')}
                    </>
                  ) : (
                    <>
                      <Trash2 size={16} />
                      {t('confirmDeletion')}
                    </>
                  )}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Manage Members Modal */}
      <AnimatePresence>
        {showMembersModal && (
          <div 
            className="fixed inset-0 z-[300] bg-black/80 backdrop-blur-md flex items-center justify-center p-4"
            onClick={() => setShowMembersModal(false)}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="ui-liquid-dialog w-full max-w-lg p-6 relative text-foreground flex flex-col max-h-[80vh]"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between border-b border-border pb-4 mb-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-accent/10 border border-accent/20 flex items-center justify-center text-accent">
                    <Users size={20} />
                  </div>
                  <div>
                    <h3 className="ui-section-label">{t('chatMembers')}</h3>
                    <p className="text-xs text-muted-foreground">{t('manageAndRemoveParticipants')}</p>
                  </div>
                </div>
                <button
                  onClick={() => setShowMembersModal(false)}
                  className="text-muted-foreground hover:text-foreground p-1 rounded-lg hover:bg-foreground/10"
                >
                  <X size={20} />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto space-y-3 pr-1 custom-scrollbar">
                {loadingMembers ? (
                  // Rows in the member row's own shape: avatar, name, "member since", button.
                  <div className="space-y-3" aria-busy="true" aria-label={t('loadingMembers')}>
                    {Array.from({ length: 4 }, (_, index) => (
                      <div key={index} className="flex items-center justify-between gap-3 p-3 bg-surface-2 rounded-xl border border-border">
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          <Skeleton className="w-9 h-9 shrink-0 rounded-full" />
                          <div className="min-w-0 flex-1 space-y-1.5">
                            <Skeleton className="h-3 w-32" />
                            <Skeleton className="h-3.5 w-40" />
                          </div>
                        </div>
                        <Skeleton className="h-8 w-20 rounded-lg" />
                      </div>
                    ))}
                  </div>
                ) : groupMembersList.length === 0 ? (
                  <div className="text-center py-12 text-muted-foreground text-xs font-medium">
                    {t('noOtherMemberFound')}
                  </div>
                ) : (
                  groupMembersList.map((member) => {
                    const profile = member.profile || {};
                    const memberName = profile.full_name || 'Membro';
                    const memberUserId = member.user_id;
                    const isOwner = memberUserId === groupCreatorId;

                    return (
                      <div 
                        key={member.id || memberUserId}
                        className="flex items-center justify-between p-3 bg-surface-2 hover:bg-foreground/10 rounded-xl border border-border transition-all"
                      >
                        <div 
                          className="flex items-center gap-3 min-w-0 cursor-pointer group/member"
                          onClick={() => {
                            if (memberUserId) {
                              setShowMembersModal(false);
                              navigate(`/profile/${memberUserId}`);
                            }
                          }}
                        >
                          <div className="w-9 h-9 rounded-full bg-accent/20 border border-accent/30 flex items-center justify-center text-accent font-bold text-xs flex-shrink-0 overflow-hidden group-hover/member:border-accent transition-colors">
                            {profile.avatar_url ? (
                              <img src={profile.avatar_url} alt={memberName} className="w-full h-full object-cover" />
                            ) : (
                              memberName.charAt(0).toUpperCase()
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="font-bold text-xs text-foreground truncate flex items-center gap-1.5 group-hover/member:text-accent transition-colors">
                              {memberName}
                              {isOwner && (
                                <span className="px-1.5 py-0.5 bg-accent/20 text-accent text-xs font-semibold rounded">
                                  {t('creator')}
                                </span>
                              )}
                            </div>
                            <div className="text-sm text-muted-foreground truncate">
                              {`Membro desde ${new Date(member.joined_at || Date.now()).toLocaleDateString()}`}
                            </div>
                          </div>
                        </div>

                        {!isOwner && memberUserId !== currentUserId && (
                          <button
                            onClick={() => handleRemoveMember(memberUserId, memberName)}
                            className="px-3 py-1.5 bg-surface hover:bg-foreground/10 text-muted-foreground hover:text-foreground border border-border rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 active:scale-95"
                            title={t('removeMemberFromGroup')}
                          >
                            <UserX size={14} />
                            {t('remove')}
                          </button>
                        )}
                      </div>
                    );
                  })
                )}
                {/* The next page starts after the members listed now — so a member removed
                    from this list moves the offset with it, and nobody is skipped. */}
                {!loadingMembers && hasMoreMembers && (
                  <button
                    type="button"
                    onClick={() => void fetchMembersList(groupMembersList.length)}
                    disabled={loadingMoreMembers}
                    className="ui-pill ui-pill--keep-label w-full"
                  >
                    {loadingMoreMembers && <Loader2 size={14} className="animate-spin shrink-0" />}
                    {t('seeMore') || 'Ver mais'}
                  </button>
                )}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
      {cropper}
    </div>
  );
}
