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
  Plus,
  Hash,
  ArrowLeft,
  MoreHorizontal,
  MoreVertical,
  Paperclip,
  Mic,
  Send,
  User as UserIcon,
  Trash2,
  Reply,
  Copy,
  X,
  Shield,
  Check,
  Search,
  Loader2,
  Video,
  Users,
  CheckCircle,
  Ghost,
  Pause,
  Play,
  MessageSquare,
  Cake,
  Maximize2,
  Minimize2,
  Square,
  UserMinus,
  UserX,
  AlertTriangle,
  Calendar,
  Info,
  ImageOff,
  Lock,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { cn, formatRelativeTime } from '../lib/utils';
import { youtubeIdOf } from '../lib/youtube';
import { toPlainText } from '../lib/savedItems';
import { YouTubePlayer } from '../components/video/YouTubePlayer';
import { VIDEO_GRID, VideoCard, VideoCardSkeleton } from '../components/video/VideoCard';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { useLanguage } from '../lib/LanguageContext';
import { supabase } from '../lib/supabase';
import { groupMessageApi } from '../lib/socialApi';
import { getNationalityLabel } from '../lib/communityGeo';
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
  /** Display-formatted time ("14:32"). Not orderable — see created_at. */
  timestamp: string;
  /** Raw ISO timestamp, kept for cursor pagination. */
  created_at?: string | null;
  type: 'text' | 'image' | 'audio';
  mediaUrl?: string;
  isMe: boolean;
  isAnonymous?: boolean;
  replyTo?: string;
  topic_id?: string | null;
}

/**
 * An action that waits for the reader's "yes" (components/ui/ConfirmDialog) — one at a time,
 * so the page holds one dialog, not one per action.
 */
type PendingConfirm =
  | { kind: 'leave' }
  | { kind: 'deleteTopic'; topic: { id: string; name: string } }
  | { kind: 'deleteMessage'; message: Message }
  | { kind: 'reportMessage'; message: Message }
  | { kind: 'removeMember'; userId: string; name: string };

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

/** The newest videos the group's Conteúdo tab shows. */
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
  const { t, language } = useLanguage();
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
  const [isRecording, setIsRecording] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [recordingTime, setRecordingTime] = useState(0);
  const [audioBlob, setAudioBlob] = useState<Blob | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  /** Seconds recorded so far, outside React state so the cap can stop the recorder without a stale closure. */
  const recordingSecondsRef = useRef(0);
  const timerRef = useRef<NodeJS.Timeout | null>(null);
  const [showRulesModal, setShowRulesModal] = useState(false);
  const [currentUserId, setCurrentUserId] = useState<string | null>(() => authUser?.id ?? null);
  const [isMember, setIsMember] = useState<boolean | null>(null);
  const [isJoining, setIsJoining] = useState(false);
  // The group's own menu (rules, members, leave), opened from the header.
  const [showGroupMenu, setShowGroupMenu] = useState(false);
  const [shareTarget, setShareTarget] = useState<{ url: string; title: string } | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [showSearch, setShowSearch] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [groupColor, setGroupColor] = useState('#1d9bf0');
  const [groupBannerUrl, setGroupBannerUrl] = useState('');
  const [groupDescription, setGroupDescription] = useState('');
  // Real figures from the group's own row: members_count is kept by a trigger on
  // group_members (community_members_count_trigger); created_at is when the group began.
  const [groupMembersCount, setGroupMembersCount] = useState<number | null>(null);
  const [groupCreatedAt, setGroupCreatedAt] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'content' | 'topics'>('topics');
  const [ads, setAds] = useState<any[]>([]);
  const [currentAdIndex, setCurrentAdIndex] = useState(0);
  const [userProfile, setUserProfile] = useState<any>(() => authProfile ?? null);
  const [groupVideos, setGroupVideos] = useState<any[]>([]);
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
      // Unknown is not "member": the page offers the way in rather than waiting forever.
      setIsMember(false);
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
      setGroupMembersCount((count) => (count === null ? count : count + 1));
      recordRecEvent({ type: 'community_join', kind: 'community', id }, 'communities');
      void queryClient.invalidateQueries({ queryKey: queryKeys.recommendations.all });
      void queryClient.invalidateQueries({ queryKey: ['my-groups', currentUserId] });
      void queryClient.invalidateQueries({ queryKey: queryKeys.community.myGroups(currentUserId) });
    } catch (err) {
      console.error('Error joining group:', err);
      addToast(t('toastErrJoinGroup'), 'error');
    } finally {
      setIsJoining(false);
    }
  };

  const handleLeaveGroup = async () => {
    if (!currentUserId || !id) {
      addToast(t('toastErrNoUserOrGroup'), 'error');
      return;
    }
    try {
      const { error } = await supabase
        .from('group_members')
        .delete()
        .eq('group_id', id)
        .eq('user_id', currentUserId);

      if (error) throw error;
      setIsMember(false);
      setGroupMembersCount((count) => (count === null ? count : Math.max(0, count - 1)));
      // Back to the topic list: a topic's conversation is for members only.
      setCurrentTopicId(null);
      setIsFullChat(false);
      recordRecEvent({ type: 'community_leave', kind: 'community', id }, 'communities');
      void queryClient.invalidateQueries({ queryKey: queryKeys.recommendations.all });
      void queryClient.invalidateQueries({ queryKey: ['my-groups', currentUserId] });
      void queryClient.invalidateQueries({ queryKey: queryKeys.community.myGroups(currentUserId) });
      addToast(t('toastLeftGroup'), 'success');
    } catch (err) {
      console.error('Error leaving group:', err);
      addToast(t('toastErrLeaveGroup'), 'error');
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
  const [topicMessageCounts, setTopicMessageCounts] = useState<Record<string, number>>({});
  const [currentTopicId, setCurrentTopicId] = useState<string | null>(null);
  const [currentTopicColor, setCurrentTopicColor] = useState('#1d9bf0');
  const [showTopicSelector, setShowTopicSelector] = useState(false);
  const [newTopicName, setNewTopicName] = useState('');
  const [selectedColor, setSelectedColor] = useState('#1d9bf0');
  const [isCreatingTopic, setIsCreatingTopic] = useState(false);
  // The platform's admin, as every other screen reads it (profiles.role); the database decides
  // with is_admin() whatever the screen offers.
  const isAdmin = authProfile?.role === 'admin';
  const [showChatHeaderMenu, setShowChatHeaderMenu] = useState(false);

  const [showMembersModal, setShowMembersModal] = useState(false);
  const [groupMembersList, setGroupMembersList] = useState<any[]>([]);
  const [loadingMembers, setLoadingMembers] = useState(false);
  const [loadingMoreMembers, setLoadingMoreMembers] = useState(false);
  const [hasMoreMembers, setHasMoreMembers] = useState(false);
  const [groupCreatorId, setGroupCreatorId] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [groupName, setGroupName] = useState<string>((location.state as { name?: string })?.name || t('community') || 'Comunidade');
  const [groupFlag, setGroupFlag] = useState<string>('');
  // The flag image that could not be fetched — keyed by its country, so the next group still tries its own.
  const [failedFlagCode, setFailedFlagCode] = useState<string | null>(null);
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
        const nationalityLabel = getNationalityLabel(data.country_code);
        // The group's own name, whole, as the table has it ("Angolanos em Portugal") — the
        // nationality alone ("Angolanos") only for a row that has no name.
        const displayName = data.name || nationalityLabel || t('community') || 'Comunidade';
        setGroupName(displayName);
        // The group's own flag and nothing else (the owner, 2026-10-09: "a bandeira verdadeira,
        // não uma coisa inventada"): 🇦🇴 for "Angolanos em Portugal", a themed emoji like
        // 🤝/🌍/💻 for the rest. Never borrowed — not from the country the name ends in
        // (Portugal's flag is not the Angolans' flag), and not from country_code, which a themed
        // group carries only as where it was seeded ("Comunidade Global CPLP" → br).
        setGroupFlag(data.flag || '');
        setGroupColor(data.color || '#1d9bf0');
        setGroupBannerUrl(data.banner_url || '');
        setGroupDescription(data.description || '');
        setGroupMembersCount(typeof data.members_count === 'number' ? data.members_count : null);
        setGroupCreatedAt(data.created_at || null);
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

  /**
   * Removes another member. Only the platform admin may (policy group_members_delete_by_admin);
   * `.select()` returns the rows the database actually deleted, so a refusal is said as one
   * instead of being reported as a success.
   */
  const handleRemoveMember = async (memberUserId: string, memberName: string) => {
    if (!id) return;
    try {
      const { data, error } = await supabase
        .from('group_members')
        .delete()
        .eq('group_id', id)
        .eq('user_id', memberUserId)
        .select('id');

      if (error) throw error;
      if (!data?.length) {
        addToast(t('groupActionNotAllowed') || 'Não tem permissão para fazer isto.', 'error');
        return;
      }
      addToast(`${memberName} ${t('memberRemovedSuffix')}`, 'success');
      setGroupMembersList(prev => prev.filter(m => m.user_id !== memberUserId));
      setGroupMembersCount((count) => (count === null ? count : Math.max(0, count - 1)));
    } catch (err) {
      console.error('Error removing member:', err);
      addToast(t('toastErrRemoveMember'), 'error');
    }
  };

  // The viewer and their profile, kept in step with the session (they can arrive a moment
  // after this page mounts, and change on sign-in). No request: AuthContext already has both.
  useEffect(() => {
    setCurrentUserId(authUser?.id || null);
  }, [authUser?.id]);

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

  // The group's own channel (messages with no topic). It has no row, so no author or date of
  // its own: the list shows the administration as its author and never a made-up date.
  const generalTopic = React.useMemo<Topic>(() => ({
    id: 'general',
    name: t('generalLabel') || 'Geral',
    group_id: id || '',
    created_by: 'system',
    created_at: '',
    expires_at: '',
    color: groupColor || '#1d9bf0',
    description: t('generalTopicDescription') || 'O canal principal do grupo, para conversas de todos os temas.'
  }), [id, groupColor, t]);

  const allTopics = React.useMemo(() => {
    return [generalTopic, ...topics];
  }, [generalTopic, topics]);

  // The general channel first, then the liveliest topics (most messages), newest on a tie.
  const sortedTopics = React.useMemo(() => {
    return [generalTopic, ...[...topics].sort((a, b) => {
      const byCount = (topicMessageCounts[b.id] || 0) - (topicMessageCounts[a.id] || 0);
      return byCount || new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    })];
  }, [generalTopic, topics, topicMessageCounts]);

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

          setActiveTopicCreatorName(data?.full_name || data?.username || t('groupMemberFallback') || 'Membro');
        } catch {
          setActiveTopicCreatorName(t('groupMemberFallback') || 'Membro');
        }
      };
      fetchCreator();
    } else {
      setActiveTopicCreatorName(t('groupMemberFallback') || 'Membro');
    }
  }, [activeTopic]);

  const isTopicCreator = React.useMemo(() => {
    if (!activeTopic || activeTopic.id === 'general') return false;
    if (isAdmin || isCreator) return true;
    return Boolean(currentUserId && activeTopic.created_by && activeTopic.created_by === currentUserId);
  }, [activeTopic, isAdmin, isCreator, currentUserId]);

  /**
   * The group's video panel: the newest GROUP_VIDEOS_LIMIT posts shared to the group that carry
   * a YouTube link — one request. It used to read EVERY post ever shared to the group, with its
   * text and author, on every open of the group, and keep the ones with a video in the browser.
   */
  const fetchGroupVideos = async () => {
    if (!id) return;
    try {
      setLoadingVideos(true);
      // `posts!inner`: the filter on the post's youtube_url below then filters the shared rows
      // themselves, not just the embedded post.
      const { data, error } = await supabase
        .from('post_community_groups')
        .select(`
          post_id,
          posts!inner (
            id,
            youtube_url,
            title,
            content,
            created_at,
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
              logo_url,
              public_id
            )
          )
        `)
        .eq('group_id', id)
        .not('posts.youtube_url', 'is', null)
        .order('created_at', { ascending: false })
        .limit(GROUP_VIDEOS_LIMIT);

      if (error) {
        if (error.code === 'PGRST116' || error.message?.includes('does not exist')) {
          setGroupVideos([]);
          return;
        }
        throw error;
      }

      const videos = (data ?? [])
        .map((item: any) => item.posts)
        .filter((post: any) => post && post.youtube_url);
      setGroupVideos(videos);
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
    senderName: msg.is_anonymous ? t('anonymous') : (msg.sender?.full_name || t('groupMemberFallback') || 'Membro'),
    text: msg.text,
    timestamp: new Date(msg.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    created_at: msg.created_at,
    type: msg.type,
    mediaUrl: msg.media_url,
    isMe: msg.sender_id === viewerId,
    isAnonymous: msg.is_anonymous,
    replyTo: msg.reply_to,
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
      if (error) throw error;

      setNewTopicName('');
      setShowTopicSelector(false);
      setCurrentTopicId(data.id);
      await fetchTopics();
    } catch (err) {
      console.error('Error creating topic:', err);
      addToast(t('groupTopicCreateFailed') || 'Não foi possível criar o tema. Tente de novo.', 'error');
    } finally {
      setIsCreatingTopic(false);
    }
  };

  /**
   * Deletes a topic: its author or the admin (policy group_topics_delete_author_or_admin). Its
   * messages go with it — messages.topic_id cascades — so one delete is the whole operation, and
   * `.select()` says whether the database did it.
   */
  const handleDeleteTopic = async (topic: { id: string; name: string }) => {
    if (topic.id === 'general') return;
    try {
      const { data, error } = await supabase
        .from('group_topics')
        .delete()
        .eq('id', topic.id)
        .select('id');
      if (error) throw error;
      if (!data?.length) {
        addToast(t('groupActionNotAllowed') || 'Não tem permissão para fazer isto.', 'error');
        return;
      }
      addToast(t('groupTopicDeleted') || 'Tema eliminado.', 'success');
      if (currentTopicId === topic.id) setCurrentTopicId(null);
      await fetchTopics();
    } catch (err) {
      console.error('Error deleting topic:', err);
      addToast(t('groupTopicDeleteFailed') || 'Não foi possível eliminar o tema. Tente de novo.', 'error');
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
    } catch (err) {
      console.error('Error sending message:', err);
      addToast(t('groupMessageSendFailed') || 'Não foi possível enviar a mensagem. Tente de novo.', 'error');
    } finally {
      setIsUploading(false);
    }
  };

  const clearSelectedImage = () => {
    setSelectedImage(null);
    setImagePreview(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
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

  /**
   * Deletes a message: its sender, or the admin for any group message (policies
   * messages_delete_authenticated, messages_delete_group_message_by_admin). The bubble goes only
   * when the database confirms the delete.
   */
  const handleDeleteMessage = async (messageId: string) => {
    try {
      const { data, error } = await supabase
        .from('messages')
        .delete()
        .eq('id', messageId)
        .select('id');
      if (error) throw error;
      if (!data?.length) {
        addToast(t('groupActionNotAllowed') || 'Não tem permissão para fazer isto.', 'error');
        return;
      }
      setMessages((current) => current.filter(m => m.id !== messageId));
      setTopicMessageCounts((counts) => {
        const key = currentTopicId || 'general';
        return { ...counts, [key]: Math.max(0, (counts[key] || 0) - 1) };
      });
    } catch (err) {
      console.error('Error deleting message:', err);
      addToast(t('groupMessageDeleteFailed') || 'Não foi possível eliminar a mensagem. Tente de novo.', 'error');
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
    if (!currentUserId) return;
    try {
      const { error } = await supabase
        .from('reports')
        .insert({
          message_id: message.id,
          reporter_id: currentUserId,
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
  /** Runs the action the reader just confirmed in the dialog, then closes it. */
  const runConfirmed = async () => {
    if (!pendingConfirm) return;
    setConfirmBusy(true);
    try {
      switch (pendingConfirm.kind) {
        case 'leave': await handleLeaveGroup(); break;
        case 'deleteTopic': await handleDeleteTopic(pendingConfirm.topic); break;
        case 'deleteMessage': await handleDeleteMessage(pendingConfirm.message.id); break;
        case 'reportMessage': await handleReportMessage(pendingConfirm.message); break;
        case 'removeMember': await handleRemoveMember(pendingConfirm.userId, pendingConfirm.name); break;
      }
    } finally {
      setConfirmBusy(false);
      setPendingConfirm(null);
    }
  };

  /** The dialog's words for the pending action. */
  const confirmCopy = (pending: PendingConfirm): { title: string; message: string; confirm: string; destructive: boolean } => {
    switch (pending.kind) {
      case 'leave':
        return { title: t('groupLeaveTitle') || 'Sair do grupo?', message: t('groupLeaveBody') || 'Deixa de ver as conversas dos temas. Pode voltar a participar quando quiser.', confirm: t('leaveGroupBtn') || 'Sair do grupo', destructive: true };
      case 'deleteTopic':
        return { title: t('groupDeleteTopicTitle') || 'Eliminar o tema?', message: (t('groupDeleteTopicBody') || 'O tema "{name}" e todas as suas mensagens são apagados para todos. Não é possível desfazer.').replace('{name}', pending.topic.name), confirm: t('delete') || 'Eliminar', destructive: true };
      case 'deleteMessage':
        return { title: t('groupDeleteMessageTitle') || 'Eliminar a mensagem?', message: t('groupDeleteMessageBody') || 'A mensagem é apagada para todos no grupo. Não é possível desfazer.', confirm: t('delete') || 'Eliminar', destructive: true };
      case 'reportMessage':
        return { title: t('groupReportMessageTitle') || 'Denunciar a mensagem?', message: t('groupReportMessageBody') || 'A equipa da plataforma revê a mensagem. Quem a escreveu não sabe quem a denunciou.', confirm: t('report') || 'Denunciar', destructive: false };
      case 'removeMember':
        return { title: (t('groupRemoveMemberTitle') || 'Remover {name}?').replace('{name}', pending.name), message: t('groupRemoveMemberBody') || 'A pessoa deixa de ser membro do grupo e de ver as conversas dos temas.', confirm: t('remove') || 'Remover', destructive: true };
    }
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
        {/* Centered Banner Wrapper — close under the page bar (the owner, 2026-10-09): the bar's
            own 18px margin less 8px, instead of that margin plus another 16px. */}
        <div className="max-w-7xl mx-auto px-1 sm:px-4 -mt-2">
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
              {/* The group's flag fills the whole avatar (the owner, 2026-10-09): the real flag of
                  the country its flag emoji names — the same picture the group lists, search and
                  suggestions show — as ONE small image: flagcdn 160px wide, or 320px on a phone's
                  denser screen (a 3:2 flag covering the 72px circle is 107px tall at 160px, soft
                  at 2x and 3x); the browser fetches one of the two, never both. A themed group
                  (🌍, 🤝) has no country flag and shows its own emoji as large as the circle; so
                  does a flag that cannot be fetched. Only a group with neither shows its initial —
                  never the browser's broken-image glyph. */}
              <div
                className="w-20 h-20 rounded-full border-4 border-surface flex items-center justify-center text-accent-foreground text-3xl font-bold overflow-hidden bg-accent shrink-0"
                style={{ backgroundColor: groupColor || '#1d9bf0' }}
                data-testid="group-avatar"
              >
                {(() => {
                  const code = flagEmojiToCountryCode(groupFlag);
                  if (code && code !== failedFlagCode) {
                    return (
                      <img
                        src={`https://flagcdn.com/w160/${code}.png`}
                        srcSet={`https://flagcdn.com/w320/${code}.png 2x`}
                        alt=""
                        decoding="async"
                        draggable={false}
                        onError={() => setFailedFlagCode(code)}
                        className="h-full w-full object-cover"
                      />
                    );
                  }
                  if (groupFlag) {
                    return <span className="block scale-[1.45] text-[56px] leading-none" aria-hidden="true">{groupFlag}</span>;
                  }
                  return groupName?.charAt(0);
                })()}
              </div>
            </div>
            
            <div className="flex-1 min-w-0 pt-6 md:pt-12">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 md:gap-4">
                <div className="min-w-0">
                  <h1 className="text-base font-semibold tracking-tighter text-foreground">
                    {groupName}
                  </h1>
                  {/* The group's real figures: members (kept by a trigger), topics (the
                      general channel and the open ones). */}
                  <p className="mb-0 mt-0.5 text-xs font-semibold text-muted-foreground" data-testid="group-stats">
                    {groupMembersCount !== null && (
                      <>{(groupMembersCount === 1 ? t('groupMembersOne') : t('groupMembersMany')).replace('{count}', groupMembersCount.toLocaleString(language))} · </>
                    )}
                    {(allTopics.length === 1 ? t('groupTopicsOne') : t('groupTopicsMany')).replace('{count}', String(allTopics.length))}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShareTarget({ url: `${window.location.origin}/chat-group/${id}`, title: groupName })}
                    aria-label={t('groupShare') || 'Partilhar o grupo'}
                    title={t('groupShare') || 'Partilhar o grupo'}
                    className="flex h-8 w-8 items-center justify-center rounded-full border border-border bg-surface-2 text-foreground transition-all hover:bg-foreground/10"
                  >
                    <Share2 size={15} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowGroupMenu(true)}
                    aria-label={t('groupOptions') || 'Opções do grupo'}
                    title={t('groupOptions') || 'Opções do grupo'}
                    aria-haspopup="dialog"
                    className="flex h-8 w-8 items-center justify-center rounded-full border border-border bg-surface-2 text-foreground transition-all hover:bg-foreground/10"
                  >
                    <MoreHorizontal size={16} />
                  </button>
                  {isMember === true ? (
                    <span className="flex h-8 items-center justify-center gap-1.5 rounded-full border border-border bg-surface-2 px-4 text-xs font-semibold text-muted-foreground">
                      <Check size={14} aria-hidden="true" />
                      {t('groupJoined') || 'Aderido'}
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={handleJoinGroup}
                      disabled={isJoining || isMember === null}
                      className="flex h-8 items-center justify-center rounded-full border px-4 text-xs font-bold text-black transition-all hover:opacity-90 active:scale-95 disabled:opacity-60"
                      style={{ backgroundColor: groupColor || '#1d9bf0', borderColor: groupColor || '#1d9bf0' }}
                    >
                      {isJoining ? <Loader2 className="animate-spin" size={14} /> : (t('groupJoin') || 'Participar')}
                    </button>
                  )}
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
                  {/* A member opens a topic from here, not only from the sidebar (which a phone
                      shows last, far below the list). */}
                  {isMember === true && (
                    <div className="mb-3 flex justify-end">
                      <button
                        type="button"
                        onClick={() => setShowTopicSelector(true)}
                        className="ui-pill ui-pill--primary ui-pill--keep-label"
                      >
                        <Plus size={15} className="shrink-0" />
                        {t('groupNewTopic') || 'Novo tema'}
                      </button>
                    </div>
                  )}
                  {/* One bordered list with hairline dividers: the group's own channel first, then
                      the topics, liveliest first. Each row says what is real about it — who
                      opened it, when, and how many messages it holds. */}
                  <div className="bg-surface border border-border rounded-sm overflow-hidden divide-y divide-border" data-testid="group-topics">
                    {sortedTopics.map((topic) => {
                      const count = topicMessageCounts[topic.id] || 0;
                      const isGeneral = topic.id === 'general';
                      const canDeleteTopic = !isGeneral && (isAdmin || (currentUserId && topic.created_by === currentUserId));
                      return (
                        <div
                          key={topic.id}
                          role="button"
                          tabIndex={0}
                          onClick={() => setCurrentTopicId(topic.id)}
                          onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setCurrentTopicId(topic.id); } }}
                          className="group flex cursor-pointer items-start gap-3 p-4 transition-colors hover:bg-surface-2"
                        >
                          <span className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: topic.color || groupColor || '#1d9bf0' }} aria-hidden="true" />
                          <div className="min-w-0 flex-1">
                            <h2 className="mb-0 truncate text-base font-semibold text-foreground transition-colors group-hover:text-accent">
                              {topic.name}
                            </h2>
                            {isGeneral && topic.description && (
                              <div className="mt-0.5 line-clamp-2 text-xs leading-relaxed text-muted-foreground">{topic.description}</div>
                            )}
                            {/* One line — who opened it, when, how many messages — the name giving way
                                first on a narrow screen, so no separator is ever left at a line's end. */}
                            <div className="mt-1 flex min-w-0 items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                              <span className="truncate text-foreground" title={`${t('createdBy')} ${isGeneral ? t('administrationLabel') : (topic.creator_name || t('groupMemberFallback'))}`}>
                                {isGeneral ? t('administrationLabel') : (topic.creator_name || t('groupMemberFallback') || 'Membro')}
                              </span>
                              {!isGeneral && topic.created_at && (
                                <><span aria-hidden="true">·</span><span className="shrink-0">{formatRelativeTime(topic.created_at, language)}</span></>
                              )}
                              <span aria-hidden="true">·</span>
                              <span className="inline-flex shrink-0 items-center gap-1">
                                <MessageSquare size={12} aria-hidden="true" />
                                {(count === 1 ? t('groupMessagesOne') : t('groupMessagesMany')).replace('{count}', count.toLocaleString(language))}
                              </span>
                            </div>
                          </div>
                          {canDeleteTopic && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setPendingConfirm({ kind: 'deleteTopic', topic: { id: topic.id, name: topic.name } });
                              }}
                              className="shrink-0 rounded-full p-2 text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground"
                              title={t('deleteTopic')}
                              aria-label={`${t('deleteTopic')}: ${topic.name}`}
                            >
                              <Trash2 size={15} />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </>
              ) : (
                /* Community Content / Videos View — the videos alone, on the page itself: no
                   outlined card, heading, icon or count around them (the owner, 2026-10-09). */
                <div className="min-h-[400px] px-1 sm:px-0">
                  {/* The same cards as the feed's Vídeos tab (components/video/VideoCard), two
                      columns on every screen — the owner, 2026-10-09: "nos grupos devem aparecer
                      também assim". A tap plays the video in the panel below, so the reader stays
                      in the group's Conteúdo tab. */}
                  {loadingVideos && groupVideos.length === 0 ? (
                    <div className={VIDEO_GRID}>
                      {Array.from({ length: 4 }, (_, i) => <VideoCardSkeleton key={i} />)}
                    </div>
                  ) : groupVideos.length === 0 ? (
                    <p className="py-12 text-center text-sm font-semibold text-muted-foreground">{t('noVideosInCommunity')}</p>
                  ) : (
                    <div className={VIDEO_GRID}>
                      {groupVideos.map((video) => {
                        const videoId = youtubeIdOf(video.youtube_url);
                        if (!videoId) return null;
                        const business = video.business;
                        return (
                          <VideoCard
                            key={video.id}
                            videoId={videoId}
                            title={video.title?.trim() || t('video') || 'Vídeo'}
                            authorName={business?.business_name || video.author?.full_name || t('anonymous') || 'Anónimo'}
                            authorPath={business ? '/specialists/' + (business.public_id || business.id) : '/profile/' + video.author_id}
                            avatarUrl={business?.logo_url || video.author?.avatar_url || ''}
                            createdAt={video.created_at ?? null}
                            tap={{ onOpen: () => setSelectedVideo(video) }}
                          />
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
                          title={isFullChat ? (t('groupChatRestore') || 'Restaurar') : (t('groupChatExpand') || 'Expandir')}
                          aria-label={isFullChat ? (t('groupChatRestore') || 'Restaurar') : (t('groupChatExpand') || 'Expandir')}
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
                                          title={activeTopicCreatorName}
                                        >
                                          {activeTopicCreatorName}
                                        </button>
                                      </div>

                                      {activeTopic.created_at && (
                                        <div className="flex items-center justify-between gap-2 text-foreground">
                                          <span className="text-sm text-muted-foreground flex items-center gap-1 shrink-0">
                                            <Calendar size={12} className="text-muted-foreground" />
                                            {t('createdOnLabel')}
                                          </span>
                                          <span className="font-semibold text-foreground text-sm">
                                            {new Date(activeTopic.created_at).toLocaleString(language, { dateStyle: 'medium', timeStyle: 'short' })}
                                          </span>
                                        </div>
                                      )}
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

                                  {/* Topic Deletion ONLY for Topic Creator / Admin */}
                                  {activeTopic.id !== 'general' && (isAdmin || (currentUserId && activeTopic.created_by === currentUserId)) && (
                                    <>
                                      <div className="my-1 border-t border-border" />
                                      <button
                                        onClick={() => {
                                          setShowChatHeaderMenu(false);
                                          setPendingConfirm({ kind: 'deleteTopic', topic: { id: activeTopic.id, name: activeTopic.name } });
                                        }}
                                        className="w-full px-4 py-2.5 text-left text-xs font-bold hover:bg-surface-2 flex items-center gap-2.5 text-muted-foreground hover:text-foreground transition-colors"
                                      >
                                        <Trash2 size={16} />
                                        {t('deleteTopic')}
                                      </button>
                                    </>
                                  )}

                                  {/* Membership is the group's, not a topic's: only the platform admin manages it
                                      (policy group_members_delete_by_admin). */}
                                  {isCreator && (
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
                                          setPendingConfirm({ kind: 'leave' });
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
                  {/* A topic's conversation is for the group's members — the database shows its
                      messages to nobody else (messages_select_authenticated). A visitor is told
                      so, with the way in, instead of an "empty" chat. */}
                  {isMember === false ? (
                    <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center" data-testid="group-members-only">
                      <span className="flex h-14 w-14 items-center justify-center rounded-full bg-surface-2 text-muted-foreground">
                        <Lock size={24} aria-hidden="true" />
                      </span>
                      <p className="mb-0 text-sm font-semibold text-foreground">{t('groupMembersOnlyTitle') || 'As conversas são só para membros'}</p>
                      <p className="mb-0 max-w-xs text-xs text-muted-foreground">{t('groupMembersOnlyBody') || 'Participe no grupo para ler os temas e escrever.'}</p>
                      <button
                        type="button"
                        onClick={handleJoinGroup}
                        disabled={isJoining}
                        className="ui-pill ui-pill--primary ui-pill--keep-label mt-1 disabled:opacity-60"
                      >
                        {isJoining ? <Loader2 size={14} className="animate-spin" /> : (t('groupJoin') || 'Participar')}
                      </button>
                    </div>
                  ) : (<>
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
                    <div className="flex flex-col items-center justify-center h-full text-center p-8 space-y-4 opacity-60">
                      <div className="w-16 h-16 rounded-full bg-surface-2 flex items-center justify-center">
                        <MessageSquare size={32} />
                      </div>
                      <p className="text-sm">
                        {searchQuery
                          ? (t('groupSearchNoResults') || 'Nenhuma mensagem encontrada para "{query}".').replace('{query}', searchQuery)
                          : (t('groupTopicEmpty') || 'Ainda não há mensagens neste tema. Escreva a primeira.')}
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
                            msg.isMe ? "ml-auto items-end" : "mr-auto items-start"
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
                                title={!msg.isAnonymous && msg.senderId ? (t('groupViewProfileOf') || 'Ver o perfil de {name}').replace('{name}', msg.senderName) : undefined}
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
                                      {parentMsg ? parentMsg.senderName : (t('groupMessageLabel') || 'Mensagem')}
                                    </p>
                                    <p className="truncate opacity-80">
                                      {parentMsg ? (parentMsg.text || (parentMsg.type === 'audio' ? t('catAudio') : `📷 ${t('groupImageLabel') || 'Imagem'}`)) : (t('groupMessageUnavailable') || 'Mensagem indisponível')}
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
                                      void navigator.clipboard.writeText(msg.text);
                                      addToast(t('groupTextCopied') || 'Texto copiado.', 'info');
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
                                      setActiveMessageMenuId(null);
                                      setPendingConfirm({ kind: 'reportMessage', message: msg });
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
                                      setActiveMessageMenuId(null);
                                      setPendingConfirm({ kind: 'deleteMessage', message: msg });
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
                  </>)}
                </div>

                {/* Input Area (Integrated) — members only (see the messages area above). */}
                {isMember !== false && (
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
                          <span className="font-bold text-accent">{(t('groupReplyingTo') || 'A responder a {name}').replace('{name}', replyingTo.senderName)}</span>
                          <p className="text-muted-foreground truncate text-sm">{replyingTo.text || (replyingTo.type === 'audio' ? t('catAudio') : `📷 ${t('groupImageLabel') || 'Imagem'}`)}</p>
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
                        onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); void handleSendMessage(); } }}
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
                )}
              </div>
            </div>
          )}
          </div>

          {/* Right Column: the group's card — on a computer only; a phone has the same figures
              under the group's name and the same actions in the header's menu. Everything in it
              is the group's own: its description, members (kept by a trigger), topics, and the
              day it began. */}
          <aside className="hidden lg:block lg:col-span-4 space-y-4 sticky top-4" data-testid="group-about">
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
                  {groupDescription || t('communityPurposeDesc')}
                </p>

                <div className="grid grid-cols-2 gap-4 mb-4 border-t border-border pt-4">
                  <div>
                    <p className="mb-0 text-sm font-semibold text-foreground">{groupMembersCount === null ? '—' : groupMembersCount.toLocaleString(language)}</p>
                    <p className="mb-0 text-sm text-muted-foreground">{t('members')}</p>
                  </div>
                  <div>
                    <p className="mb-0 text-sm font-semibold text-foreground">{allTopics.length.toLocaleString(language)}</p>
                    <p className="mb-0 text-sm text-muted-foreground">{t('groupTopicsLabel') || 'temas'}</p>
                  </div>
                </div>

                {groupCreatedAt && (
                  <div className="flex items-center gap-2 mb-4 text-sm text-muted-foreground font-semibold border-t border-border pt-4">
                    <Cake size={14} />
                    <span>{t('createdOn')} {new Date(groupCreatedAt).toLocaleDateString(language, { day: 'numeric', month: 'short', year: 'numeric' })}</span>
                  </div>
                )}

                <div className="space-y-2">
                  {isMember === true ? (
                    <button
                      type="button"
                      onClick={() => setShowTopicSelector(true)}
                      className="w-full py-2 text-black rounded-sm font-bold text-xs transition-all active:scale-95 flex items-center justify-center gap-2 hover:opacity-90"
                      style={{ backgroundColor: groupColor || '#1d9bf0' }}
                    >
                      <Plus size={14} />
                      {t('groupNewTopic') || 'Novo tema'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handleJoinGroup}
                      disabled={isJoining || isMember === null}
                      className="w-full py-2 text-black rounded-sm font-bold text-xs transition-all active:scale-95 flex items-center justify-center gap-2 hover:opacity-90 disabled:opacity-60"
                      style={{ backgroundColor: groupColor || '#1d9bf0' }}
                    >
                      {isJoining ? <Loader2 size={14} className="animate-spin" /> : (t('groupJoin') || 'Participar')}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowRulesModal(true)}
                    className="w-full py-2 border rounded-sm font-semibold text-xs transition-all hover:bg-foreground/5 active:scale-95"
                    style={{ borderColor: groupColor || '#1d9bf0', color: groupColor || '#1d9bf0' }}
                  >{t('viewRules')}</button>
                </div>
              </div>
            </div>
          </aside>
        </div>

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
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setPendingConfirm({ kind: 'deleteTopic', topic: { id: topic.id, name: topic.name } });
                        }}
                        className="absolute right-3 top-1/2 -translate-y-1/2 p-2 text-muted-foreground hover:text-foreground opacity-0 group-hover/topic:opacity-100 focus:opacity-100 transition-opacity bg-background/80 rounded-full"
                        title={t('deleteTopic')}
                        aria-label={`${t('deleteTopic')}: ${topic.name}`}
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
                    onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); void handleCreateTopic(); } }}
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
          {shareTarget && (
            <ShareMenu
              url={shareTarget.url}
              title={shareTarget.title}
              onClose={() => setShareTarget(null)}
            />
          )}
        </AnimatePresence>,
        document.body
      )}

      {/* The group's menu: its rules for everyone, its members for the admin, and leaving
          for a member — the same sheet as the topic's own menu. */}
      {showGroupMenu && createPortal(
        <div
          className="fixed inset-0 z-[10000] flex flex-col justify-end sm:items-center sm:justify-center"
          onClick={() => setShowGroupMenu(false)}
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
            aria-label={t('groupOptions') || 'Opções do grupo'}
            onClick={(e) => e.stopPropagation()}
            className="ui-liquid-dialog ui-liquid-dialog--sheet relative flex w-full flex-col overflow-hidden text-foreground sm:max-w-lg"
            data-testid="group-menu"
          >
            <div className="ui-sheet-head">
              <h3 className="ui-section-label truncate">{groupName}</h3>
              <button type="button" onClick={() => setShowGroupMenu(false)} className="ui-control" aria-label={t('close')}>
                <X size={18} />
              </button>
            </div>
            <div className="divide-y divide-border pb-[env(safe-area-inset-bottom)]">
              <button
                type="button"
                onClick={() => { setShowGroupMenu(false); setShowRulesModal(true); }}
                className="ui-row w-full text-left transition-colors hover:bg-surface-2"
              >
                <span className="flex items-center gap-2.5 ui-row-title"><Shield size={16} className="text-accent" />{t('viewGroupRules')}</span>
              </button>
              {isCreator && (
                <button
                  type="button"
                  onClick={() => { setShowGroupMenu(false); void fetchMembersList(0); setShowMembersModal(true); }}
                  className="ui-row w-full text-left transition-colors hover:bg-surface-2"
                >
                  <span className="flex items-center gap-2.5 ui-row-title"><Users size={16} />{t('manageMembers')}</span>
                </button>
              )}
              {isMember === true && !isCreator && (
                <button
                  type="button"
                  onClick={() => { setShowGroupMenu(false); setPendingConfirm({ kind: 'leave' }); }}
                  className="ui-row w-full text-left transition-colors hover:bg-surface-2"
                >
                  <span className="flex items-center gap-2.5 ui-row-title"><UserMinus size={16} />{t('leaveGroupBtn')}</span>
                </button>
              )}
            </div>
          </motion.div>
        </div>,
        document.body
      )}

      {pendingConfirm && (() => {
        const copy = confirmCopy(pendingConfirm);
        return (
          <ConfirmDialog
            open
            title={copy.title}
            message={copy.message}
            confirmLabel={copy.confirm}
            destructive={copy.destructive}
            busy={confirmBusy}
            onConfirm={() => void runConfirmed()}
            onCancel={() => setPendingConfirm(null)}
          />
        );
      })()}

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
                type="button"
                onClick={() => setSelectedVideo(null)}
                aria-label={t('close')}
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
                      {selectedVideo.created_at && (
                        <p className="mb-0 text-sm font-semibold text-muted-foreground mt-0.5">
                          {formatRelativeTime(selectedVideo.created_at, language)}
                        </p>
                      )}
                    </div>
                  </div>
                </div>

                <div className="space-y-4">
                   <h3 className="text-xl font-semibold text-foreground tracking-tight">{selectedVideo.title}</h3>
                   <div className="max-h-[150px] overflow-y-auto custom-scrollbar">
                     <p className="text-sm text-muted-foreground leading-relaxed whitespace-pre-line">
                       {toPlainText(selectedVideo.content, 4000)}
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
                    const memberName = profile.full_name || t('groupMemberFallback') || 'Membro';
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
                              {member.joined_at && (t('groupMemberSince') || 'Membro desde {date}').replace('{date}', new Date(member.joined_at).toLocaleDateString(language, { day: 'numeric', month: 'short', year: 'numeric' }))}
                            </div>
                          </div>
                        </div>

                        {!isOwner && memberUserId !== currentUserId && (
                          <button
                            onClick={() => setPendingConfirm({ kind: 'removeMember', userId: memberUserId, name: memberName })}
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
