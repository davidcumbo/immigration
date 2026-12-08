import React, { useState, useRef, useEffect, useLayoutEffect, useCallback, useMemo } from 'react';
import { useScrollLock } from '../lib/scrollLock';
import { useSectionScreen } from '../hooks/useSectionScreen';
import { GROUP_SCREENS, GROUP_SECTIONS, visibleGroupScreen, type GroupScreen } from '../lib/groupScreens';
import { useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '../lib/queryKeys';
import { recordRecEvent } from '../lib/recommendations/signals';
import { PageHeader } from '../components/ui/PageHeader';
import { Modal } from '../components/ui/Modal';
import { Switch } from '../components/ui/Switch';
import { SearchField } from '../components/ui/PageFilters';
import { UiPage, UiShell, UiSegmented } from '../components/ui/Surface';
import { GroupAboutCard, GroupInfoScreen, GroupMembersScreen, GroupRow, GroupRulesScreen } from '../components/chatgroup/GroupScreens';
import { GroupContentComment } from '../components/chatgroup/GroupContentComment';
import { createPortal } from 'react-dom';
import { enterShortsImmersive, leaveShortsImmersive } from '../lib/shortsImmersive';
import '../components/market/market.css';
import '../components/organization/organization.css';
import './topicChatSkin.css';
import { parseHex, TOPIC_COLORS, topicListFill, topicPalette, topicSkinStyle } from '../lib/topicPalette';
import { livePinnedTopic, topicIdFromSearch } from '../lib/pinnedTopic';
import { saveOwnPreferences } from '../lib/ownPreferences';
import { fetchGroupStories, GROUP_STORIES_LIMIT, type GroupCoverStory } from '../lib/groupStoriesClient';
import { filterActiveStories } from '../lib/storyExpiry';
import { openStory } from '../lib/storyOpen';

/** Expanded chat covers the screen, the way an open Short does, instead of sitting under the site header. */
function FullChatFrame({ full, children }: { full: boolean; children: React.ReactNode }) {
  if (full && typeof document !== 'undefined') return createPortal(children, document.body);
  return children;
}
import { useParams, useNavigate, useLocation, Link } from 'react-router-dom';
import { ShareMenu } from '../components/ShareMenu';
import { encodeForwardedMessage, parseForwardedMessage } from '../lib/messageShareLinks';
import {
  Share2,
  Plus,
  ArrowLeft,
  MoreHorizontal,
  MoreVertical,
  Info,
  Paperclip,
  Mic,
  Send,
  Trash2,
  Reply,
  Forward,
  Copy,
  X,
  Shield,
  Search,
  Bell,
  Loader2,
  Users,
  Ghost,
  Pause,
  Play,
  MessageSquare,
  Square,
  AlertTriangle,
  ImageOff,
  Lock,
  ChevronRight,
  UserPlus,
  Pin,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { cn, formatRelativeTime } from '../lib/utils';
import { externalVideoIdOf } from '../lib/externalVideo';
import { toPlainText } from '../lib/savedItems';
import { ExternalVideoPlayer } from '../components/video/ExternalVideoPlayer';
import { VIDEO_GRID, VideoCard, VideoCardSkeleton } from '../components/video/VideoCard';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { useLanguage } from '../lib/LanguageContext';
import { formatCount } from '../lib/formatCount';
import { supabase } from '../lib/supabase';
import { groupMessageApi } from '../lib/socialApi';
import { getNationalityLabel } from '../lib/communityGeo';
import { communityGroupDisplayName } from '../lib/communityGroupLabel';
import { flagEmojiToCountryCode } from '../lib/flagEmoji';
import { uploadToR2 } from '../lib/storage';
import { useImageCropper } from '../components/useImageCropper';
import { useToast } from '../lib/ToastContext';
import { useReconnectEffect } from '../lib/networkStatus';
import { useAuth } from '../lib/AuthContext';
import { useRefreshOnVisible } from '../hooks/useRefreshOnVisible';
import { groupBroadcastTopic, openInsertChannel } from '../lib/chatBroadcast';
import { appendInOrder, createSenderNameCache, isUsableRealtimeRow } from '../lib/groupChatRealtime';
import { fetchTopicMessageCounts } from '../lib/groupTopicCountsClient';
import { openConversationChannel } from '../lib/chatHub/transport';
import { groupRowFromEvent } from '../lib/chatHub/rows';
import type { ChatMessageEvent } from '../lib/chatHub/protocol';
import { mediaSrc, siteUrl } from '../lib/platform';
import { useScreenBack } from '../hooks/useGoBack';
import { requestUserMedia } from '../lib/permissionAsk';
import { guideSignal } from '../guide/core';
import { Avatar } from '../components/Avatar';
import { MentionSuggest, type MentionSuggestItem } from '../components/MentionSuggest';
import { RichTextBody } from '../components/RichTextBody';
import { MESSAGE_REACTIONS } from '../lib/quickReactions';
import {
  applyMentionAtCaret,
  filterMentionCandidates,
  mentionHandle,
  mentionsForDisplay,
  messageIdFromSearch,
  messageMentionNotificationPath,
  mentionQueryAtCaret,
  resolveMentionIds,
  resolveMentionRefs,
  type CommentMentionRef,
  type MentionCandidate,
} from '../lib/commentMentions';
import {
  applyBlogMentionAtCaret,
  blogMentionQueryAtCaret,
  blogMentionsForDisplay,
  resolveBlogMentionRefs,
  searchBlogMentionCandidates,
  type BlogMentionCandidate,
  type BlogMentionRef,
} from '../lib/blogMentions';
import { loadGroupMentionCandidates } from '../lib/groupMentionCandidates';
import { mentionCandidateMap } from '../lib/mentionCandidates';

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
  senderAvatar?: string | null;
  reactions?: { emoji: string; count: number; users: string[] }[];
  mentions?: CommentMentionRef[];
  blogMentions?: BlogMentionRef[];
}

function groupMessageReactions(rows: { emoji?: string; user_id?: string }[] | null | undefined) {
  const grouped = new Map<string, string[]>();
  for (const row of rows ?? []) {
    if (!row?.emoji || !row.user_id) continue;
    const users = grouped.get(row.emoji) ?? [];
    users.push(row.user_id);
    grouped.set(row.emoji, users);
  }
  return [...grouped.entries()].map(([emoji, users]) => ({ emoji, count: users.length, users }));
}

function withToggledReaction(reactions: Message['reactions'], emoji: string, userId: string) {
  const mine = (reactions ?? []).filter((reaction) => reaction.users.includes(userId));
  const drop = (list: NonNullable<Message['reactions']>, target: string) => list.flatMap((reaction) => {
    if (reaction.emoji !== target) return [reaction];
    const users = reaction.users.filter((id) => id !== userId);
    return users.length ? [{ ...reaction, users, count: users.length }] : [];
  });
  let next = (reactions ?? []).map((reaction) => ({ ...reaction, users: [...reaction.users] }));
  if (mine.some((reaction) => reaction.emoji === emoji)) return drop(next, emoji);
  if (mine.length >= 2) next = drop(next, mine[0].emoji);
  const existing = next.find((reaction) => reaction.emoji === emoji);
  if (existing) {
    existing.users.push(userId);
    existing.count = existing.users.length;
    return next;
  }
  return [...next, { emoji, count: 1, users: [userId] }];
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
      src={mediaSrc(src)}
      alt={t('mediaAlt')}
      onError={() => setExpired(true)}
      onPointerDown={(event) => event.stopPropagation()}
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

/** One page of member posts for the group's Conteúdo tab. The database caps this at 24. */
const GROUP_CONTENT_PAGE = 12;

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
  const { user: authUser, profile: authProfile, refreshProfile } = useAuth();
  const viewerIdRef = useRef<string | null>(authUser?.id ?? null);
  viewerIdRef.current = authUser?.id ?? null;
  // Display names of everyone whose messages this page has loaded. An arriving message
  // from any of them is drawn without a request — see appendGroupMessage.
  const senderAvatars = useRef(new Map<string, string | null>());
  const [senderNames] = useState(() => createSenderNameCache(async (senderId) => {
    const { data } = await supabase.from('profiles').select('full_name, avatar_url').eq('id', senderId).maybeSingle();
    senderAvatars.current.set(senderId, data?.avatar_url ?? null);
    return data?.full_name ?? null;
  }));
  const rememberSenderNames = (rows: any[]) => {
    rows.forEach((row) => {
      senderNames.remember(row?.sender_id, row?.sender?.full_name);
      if (row?.sender_id && row?.sender && 'avatar_url' in row.sender) {
        senderAvatars.current.set(row.sender_id, row.sender.avatar_url ?? null);
      }
    });
  };
  const [messages, setMessages] = useState<Message[]>([]);
  const [inputText, setInputText] = useState('');
  const [mentionCandidates, setMentionCandidates] = useState<MentionCandidate[]>([]);
  const [mentionSuggest, setMentionSuggest] = useState<MentionSuggestItem[]>([]);
  const [mentionActive, setMentionActive] = useState(false);
  const [mentionIndex, setMentionIndex] = useState(0);
  /** Mentions for a just-sent id when Realtime appends before the optimistic patch. */
  const pendingMessageMentionsRef = useRef<Map<string, CommentMentionRef[]>>(new Map());
  const pendingBlogMentionsRef = useRef<Map<string, BlogMentionRef[]>>(new Map());
  const blogMentionCacheRef = useRef<Map<string, BlogMentionCandidate>>(new Map());
  const mentionSuggestSerialRef = useRef(0);
  const [composerCaret, setComposerCaret] = useState(0);
  const focusMessageId = messageIdFromSearch(
    new URLSearchParams(location.search).get('message'),
  );
  const [highlightedMessageId, setHighlightedMessageId] = useState<string | null>(focusMessageId);
  const mentionByUsername = useMemo(
    () => mentionCandidateMap(mentionCandidates),
    [mentionCandidates],
  );

  // The group's information, members and rules are screens of this page (?section=): the topic's conversation stays
  // mounted under them, so what was typed, loaded and scrolled is still there on Back.
  const [section, openSection] = useSectionScreen(GROUP_SECTIONS);
  const screenBack = useScreenBack();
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
  /** False once the page is gone: a microphone granted after that is released at once (startRecording). */
  const pageMountedRef = useRef(false);
  // Leaving the page releases the microphone. A note that was being recorded, or paused, when the
  // member navigated away otherwise kept the tracks live — the browser's recording indicator stayed
  // on — and the timer kept ticking for a page that no longer exists. The stop handler is detached
  // first, so stopping here makes no new blob URL that nothing would ever revoke.
  useEffect(() => {
    pageMountedRef.current = true;
    return () => {
      pageMountedRef.current = false;
      if (timerRef.current) clearInterval(timerRef.current);
      timerRef.current = null;
      const recorder = mediaRecorderRef.current;
      mediaRecorderRef.current = null;
      if (!recorder) return;
      recorder.ondataavailable = null;
      recorder.onstop = null;
      if (recorder.state !== 'inactive') recorder.stop();
      recorder.stream.getTracks().forEach((track) => track.stop());
    };
  }, []);
  // The preview's blob URL is released as soon as it is no longer the one shown: replaced, cleared
  // by delete or send, or left behind with the page.
  useEffect(() => {
    if (!audioUrl) return;
    return () => URL.revokeObjectURL(audioUrl);
  }, [audioUrl]);
  const [currentUserId, setCurrentUserId] = useState<string | null>(() => authUser?.id ?? null);
  const [isMember, setIsMember] = useState<boolean | null>(null);
  const [groupOptionsOpen, setGroupOptionsOpen] = useState(false);
  const [groupNotify, setGroupNotify] = useState(true);
  const [savingGroupNotify, setSavingGroupNotify] = useState(false);
  const [isJoining, setIsJoining] = useState(false);
  const [shareTarget, setShareTarget] = useState<{ url: string; title: string; messageBody?: string } | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [showSearch, setShowSearch] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [showGroupFind, setShowGroupFind] = useState(false);
  const [groupFind, setGroupFind] = useState('');
  const groupNameRef = useRef<HTMLHeadingElement>(null);
  const [nameUnderBar, setNameUnderBar] = useState(false);
  const [groupColor, setGroupColor] = useState('#1d9bf0');
  const [groupBannerUrl, setGroupBannerUrl] = useState('');
  const [groupDescription, setGroupDescription] = useState('');
  // Real figures from the group's own row: members_count is kept by a trigger on
  // group_members (community_members_count_trigger); created_at is when the group began.
  const [groupMembersCount, setGroupMembersCount] = useState<number | null>(null);
  const [groupCreatedAt, setGroupCreatedAt] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'content' | 'topics'>('topics');
  const [groupContent, setGroupContent] = useState<any[]>([]);
  const [loadingContent, setLoadingContent] = useState(false);
  const [contentGroupId, setContentGroupId] = useState<string | null>(null);
  const [groupContentCursor, setGroupContentCursor] = useState<{ at: string; id: string } | null>(null);
  const [groupContentHasMore, setGroupContentHasMore] = useState(false);
  const [commentAdjust, setCommentAdjust] = useState<Record<string, number>>({});
  // Cover fila: live turismo stories by current members (Worker → group_stories_page), deferred.
  const [coverStories, setCoverStories] = useState<GroupCoverStory[]>([]);
  const groupIdRef = useRef(id);
  groupIdRef.current = id;
  const liveCoverStories = useMemo(() => filterActiveStories(coverStories), [coverStories]);
  const coverHasStories = liveCoverStories.length > 0;
  const [selectedVideo, setSelectedVideo] = useState<any>(null);
  const selectedVideoId = externalVideoIdOf(selectedVideo?.youtube_url);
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
      setGroupNotify(data?.notifications !== false);
    } catch (err) {
      console.error('Error checking membership:', err);
      // Unknown is not "member": the page offers the way in rather than waiting forever.
      setIsMember(false);
      setGroupNotify(true);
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
      setGroupNotify(true);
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
      setGroupNotify(true);
      setGroupMembersCount((count) => (count === null ? count : Math.max(0, count - 1)));
      // Back to the topic list: a topic's conversation is for members only.
      setCurrentTopicId(null);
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
  // An empty send becomes the audio button, under the send position. Text or a photo brings send back.
  const [audioReady, setAudioReady] = useState(false);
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
  const composerHasPayload = inputText.trim().length > 0 || selectedImage !== null;
  const showAudio = audioReady && !composerHasPayload;
  useEffect(() => {
    if (composerHasPayload) setAudioReady(false);
  }, [composerHasPayload]);
  const [modalImage, setModalImage] = useState<string | null>(null);
  const [chatFrame, setChatFrame] = useState<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!modalImage) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setModalImage(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [modalImage]);
  const [isUploading, setIsUploading] = useState(false);
  const [topics, setTopics] = useState<Topic[]>([]);
  const [topicMessageCounts, setTopicMessageCounts] = useState<Record<string, number>>({});
  const openedTopic = topicIdFromSearch(new URLSearchParams(location.search).get('topic'));
  const [currentTopicId, setCurrentTopicId] = useState<string | null>(openedTopic);
  const [currentTopicColor, setCurrentTopicColor] = useState('#1d9bf0');
  const [showTopicSelector, setShowTopicSelector] = useState(false);
  const [newTopicName, setNewTopicName] = useState('');
  const [selectedColor, setSelectedColor] = useState('#1d9bf0');
  const [isCreatingTopic, setIsCreatingTopic] = useState(false);
  const [pinBusy, setPinBusy] = useState(false);
  const [pinError, setPinError] = useState('');
  // A profile pin opens this topic immediately. A later visit with another ?topic= does the same.
  useEffect(() => {
    if (openedTopic) setCurrentTopicId(openedTopic);
  }, [openedTopic]);
  // The platform's admin, as every other screen reads it (profiles.role); the database decides
  // with is_admin() whatever the screen offers.
  const isAdmin = authProfile?.role === 'admin';
  const [showChatHeaderMenu, setShowChatHeaderMenu] = useState(false);

  const [groupMembersList, setGroupMembersList] = useState<any[]>([]);
  // True until the member list is read: its screen asks for it the moment it opens, so it never shows "no members" first.
  const [loadingMembers, setLoadingMembers] = useState(true);
  const [loadingMoreMembers, setLoadingMoreMembers] = useState(false);
  const [hasMoreMembers, setHasMoreMembers] = useState(false);
  const [groupCreatorId, setGroupCreatorId] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);

  useLayoutEffect(() => {
    const field = composerRef.current;
    if (!field) return;
    if (!inputText) {
      field.style.height = '';
      return;
    }
    field.style.height = '0px';
    field.style.height = `${Math.min(field.scrollHeight, 96)}px`;
  }, [inputText]);

  const [groupName, setGroupName] = useState<string>((location.state as { name?: string })?.name || t('community') || 'Comunidade');
  const [groupFlag, setGroupFlag] = useState<string>('');
  // The flag image that could not be fetched — keyed by its country, so the next group still tries its own.
  const [failedFlagCode, setFailedFlagCode] = useState<string | null>(null);
  const [activeMessageMenuId, setActiveMessageMenuId] = useState<string | null>(null);
  /** Hidden "CHAT DE EVENTO" shell — topics only in Messages; never a community hub. */
  const [isEventChatShell, setIsEventChatShell] = useState(
    () => Boolean((location.state as { eventChat?: boolean } | null)?.eventChat),
  );
  const eventChatTitle = (location.state as { name?: string } | null)?.name || '';

  useEffect(() => {
    if (id) {
      fetchGroupName();
    }
  }, [id]);

  // Shell without a topic must never show the community page — send the reader to Messages.
  useEffect(() => {
    if (!isEventChatShell) return;
    if (openedTopic) return;
    navigate('/messages', { replace: true });
  }, [isEventChatShell, openedTopic, navigate]);

  const isCreator = isAdmin || Boolean(groupCreatorId && currentUserId && groupCreatorId === currentUserId);
  const screen = visibleGroupScreen(section, isCreator);
  // A topic opens straight onto the whole screen. The lock and the status bar let go while a
  // screen of this page is open, because that screen is a page to scroll.
  const topicChatOpen = currentTopicId !== null && screen === null;
  useScrollLock(topicChatOpen, 'ChatGroupFullChat');
  // On a computer the open chat is the group cover: the same left edge and the
  // same width. The values live in the element's style, so a later render cannot
  // drop them. On a phone the chat is the screen.
  const [coverBox, setCoverBox] = useState<{ left: number; width: number } | null>(null);
  useLayoutEffect(() => {
    if (!topicChatOpen) return;
    let frame = 0;
    const apply = () => {
      const cover = document.querySelector<HTMLElement>('.org-cover');
      const phone = window.matchMedia('(max-width: 767px)').matches;
      const rect = cover?.getBoundingClientRect();
      if (!rect || phone || rect.width < 1) {
        setCoverBox((current) => (current === null ? current : null));
      } else {
        const left = Math.round(rect.left);
        const width = Math.round(rect.width);
        setCoverBox((current) => (current && current.left === left && current.width === width ? current : { left, width }));
      }
      frame = requestAnimationFrame(apply);
    };
    frame = requestAnimationFrame(apply);
    return () => {
      cancelAnimationFrame(frame);
      setCoverBox(null);
    };
  }, [topicChatOpen]);
  useEffect(() => {
    if (!topicChatOpen) setModalImage(null);
  }, [topicChatOpen]);
  useEffect(() => {
    if (!topicChatOpen) return;
    enterShortsImmersive();
    return () => leaveShortsImmersive();
  }, [topicChatOpen]);
  // The strip under a phone's viewport is the page canvas, white in the light
  // theme. Paint that canvas with the topic colour while the chat is open.
  useEffect(() => {
    if (!topicChatOpen) return;
    const bg = topicSkinStyle(currentTopicColor)['--topic-bg'];
    const root = document.documentElement;
    const previousRoot = root.style.backgroundColor;
    const previousBody = document.body.style.backgroundColor;
    root.style.backgroundColor = bg;
    document.body.style.backgroundColor = bg;
    return () => {
      root.style.backgroundColor = previousRoot;
      document.body.style.backgroundColor = previousBody;
    };
  }, [topicChatOpen, currentTopicColor]);

  // Opening a screen hides the page, topic and all (display: none). Chromium keeps a hidden scroller's offset; an
  // engine that forgets it gets the conversation's place back here, on Back.
  const hiddenChatScroll = useRef<number | null>(null);
  const openScreen = (next: GroupScreen | null) => {
    if (next !== null && screen === null) hiddenChatScroll.current = scrollRef.current?.scrollTop ?? null;
    openSection(next);
  };
  useLayoutEffect(() => {
    const node = scrollRef.current;
    if (screen === null && node && hiddenChatScroll.current !== null) node.scrollTop = hiddenChatScroll.current;
  }, [screen]);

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
        const shell = (data as { system_key?: string | null }).system_key === 'event_chat';
        setIsEventChatShell(shell);
        if (shell) {
          // Never surface the shell's internal name in the chrome — the topic title is the meetup.
          setGroupName(eventChatTitle || t('evGroupChat') || 'Chat do grupo');
          setGroupFlag('');
          setGroupColor(data.color || '#1d9bf0');
          setGroupBannerUrl('');
          setGroupDescription('');
          setGroupMembersCount(typeof data.members_count === 'number' ? data.members_count : null);
          setGroupCreatedAt(data.created_at || null);
          setGroupCreatorId(data.created_by || null);
          return;
        }
        const nationalityLabel = getNationalityLabel(data.country_code, language);
        // Localized title from codes + i18n; nationality alone only when the row has no name.
        const displayName = data.name
          ? communityGroupDisplayName(data, language, t)
          : (nationalityLabel || t('community') || 'Comunidade');
        setGroupName(displayName);
        // The group's own flag and nothing else (the owner, 2026-10-09: "a bandeira verdadeira,
        // não uma coisa inventada"): the Angolan flag for "Angolanos em Portugal", a themed emoji
        // (a handshake, a globe, a laptop) for the rest. Never borrowed — not from the country the name ends in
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

  const leaveEventChat = () => {
    navigate('/messages', { replace: true });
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

  // The member list is read as its screen opens — from the menu, from a link, or on a reload of it.
  useEffect(() => {
    if (screen === 'members') void fetchMembersList(0);
  }, [screen, id]);

  // The viewer and their profile, kept in step with the session (they can arrive a moment
  // after this page mounts, and change on sign-in). No request: AuthContext already has both.
  useEffect(() => {
    setCurrentUserId(authUser?.id || null);
  }, [authUser?.id]);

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
    reloadNewest: () => void | Promise<void>;
  } | null>(null);

  /**
   * Everything that belongs to the GROUP, for as long as this group is open: its topics
   * and its one Realtime channel. Member posts wait until Conteúdo is opened.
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

    // Topics still arrive as postgres_changes: a topic is not a message, and the
    // product already refreshes the list on any change. New messages are a private
    // Broadcast of that one group. Opened when the chat hub does not serve this
    // reader, or beside the hub in its compare stage.
    let cancelled = false;
    let opening = false;
    let topicsChannel: ReturnType<typeof supabase.channel> | null = null;
    let messageChannel: Awaited<ReturnType<typeof openInsertChannel>> | null = null;
    const openLegacy = () => {
      if (opening) return;
      opening = true;
      topicsChannel = supabase
        .channel(`group_topics_${id}_${(groupChannelSerial += 1)}`)
        .on('postgres_changes', {
          event: '*',
          schema: 'public',
          table: 'group_topics',
          filter: `group_id=eq.${id}`
        }, () => {
          void groupLoadersRef.current?.fetchTopics();
        })
        .subscribe();
      void openInsertChannel(groupBroadcastTopic(id), (row) => {
        onArrival(row, !isUsableRealtimeRow(row));
      }).then((channel) => {
        if (cancelled) {
          void supabase.removeChannel(channel);
          return;
        }
        messageChannel = channel;
      });
    };

    // The chat hub (lib/chatHub/transport.ts): a WebSocket to a Durable Object shard, fed by the
    // Worker after each accepted send. The ticket route decides per reader whether it serves;
    // "legacy" keeps exactly today's channel, "dual" runs both into the same reducer.
    const viewerId = viewerIdRef.current;
    const hub = viewerId
      ? openConversationChannel({ kind: 'group', groupId: id, viewerId }, {
          onMode: (mode) => { if (mode !== 'hub') openLegacy(); },
          onEvent: (event: ChatMessageEvent) => {
            if (!('anon' in event.from) && senderAvatars.current.has(event.from.id)) {
              senderNames.remember(event.from.id, event.from.name);
            }
            const row = groupRowFromEvent(event);
            onArrival(row, row.__truncated === true);
          },
          onTopics: () => { void groupLoadersRef.current?.fetchTopics(); },
          onResync: () => { void groupLoadersRef.current?.reloadNewest(); },
        })
      : null;
    if (!hub) openLegacy();

    return () => {
      cancelled = true;
      hub?.close();
      // removeChannel rather than unsubscribe(): unsubscribe closes the topic
      // but leaves the channel registered on the client, so re-entering a
      // group accumulated dead channel objects.
      if (topicsChannel) void supabase.removeChannel(topicsChannel);
      if (messageChannel) void supabase.removeChannel(messageChannel);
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
        setCurrentTopicColor('#000000');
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
    color: '#000000',
    description: t('generalTopicDescription') || 'O canal principal do grupo, para conversas de todos os temas.'
  }), [id, t]);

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

  const shownTopics = React.useMemo(() => {
    const query = groupFind.trim().toLowerCase();
    if (!showGroupFind || !query) return sortedTopics;
    return sortedTopics.filter((topic) =>
      topic.name.toLowerCase().includes(query) || (topic.description || '').toLowerCase().includes(query));
  }, [sortedTopics, showGroupFind, groupFind]);

  const activeTopic = React.useMemo(() => {
    if (!currentTopicId || currentTopicId === 'general') return generalTopic;
    return topics.find(t => t.id === currentTopicId) || {
      id: currentTopicId,
      name: '',
      group_id: id || '',
      created_by: '',
      created_at: '',
      expires_at: '',
      color: '#000000',
    };
  }, [currentTopicId, topics, generalTopic]);

  const pinnedCard = livePinnedTopic(authProfile?.pinned_topic);
  const thisChatPinned = activeTopic.id === 'general'
    ? Boolean(pinnedCard?.general && pinnedCard.group_id === id)
    : pinnedCard?.id === activeTopic.id;
  const pinLabel = thisChatPinned
    ? (t('unpinTopic') || 'Retirar do perfil')
    : (t('pinTopic') || 'Fixar no perfil');

  const pinThisChat = () => {
    if (pinBusy || !currentUserId || !id || isMember !== true) return;
    setPinBusy(true);
    setPinError('');
    const patch = thisChatPinned
      ? { pinned_topic_id: null, pinned_group_chat_id: null }
      : activeTopic.id === 'general'
        ? { pinned_topic_id: null, pinned_group_chat_id: id }
        : { pinned_topic_id: activeTopic.id, pinned_group_chat_id: null };
    void saveOwnPreferences(patch)
      .then(async (error) => {
        if (error) {
          setPinError(t('pinTopicFailed') || 'Não foi possível fixar este tema.');
          return;
        }
        await refreshProfile();
        setShowChatHeaderMenu(false);
        if (!thisChatPinned) addToast('O Tema foi fixado no perfil.', 'success');
      })
      .finally(() => setPinBusy(false));
  };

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
   * Cover fila: live ready stories by people who belong to this group. Deferred so opening
   * the group (topics, membership, chat) is never blocked. Opens through the shared story
   * host — this page does not mount the heavy viewer.
   */
  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    setCoverStories([]);
    const load = () => {
      void (async () => {
        const rows = await fetchGroupStories(id, GROUP_STORIES_LIMIT);
        if (cancelled || groupIdRef.current !== id) return;
        setCoverStories(rows);
      })();
    };
    const idle = typeof window !== 'undefined' && 'requestIdleCallback' in window
      ? window.requestIdleCallback(load, { timeout: 1800 })
      : null;
    const timer = idle == null ? window.setTimeout(load, 250) : null;
    return () => {
      cancelled = true;
      if (idle != null && 'cancelIdleCallback' in window) window.cancelIdleCallback(idle);
      if (timer != null) window.clearTimeout(timer);
    };
  }, [id]);

  /**
   * Conteúdo: one page of approved posts by people who belong to this group (a user or a
   * specialist — both publish as themselves). Nothing is copied onto the group. The first
   * page runs only after the tab is opened; "Ver mais" asks for the next page.
   */
  const loadGroupContent = async (cursor: { at: string; id: string } | null) => {
    if (!id) return;
    const groupId = id;
    setLoadingContent(true);
    try {
      const { data, error } = await (supabase as any).rpc('group_content_page', {
        p_group_id: groupId,
        p_before: cursor?.at ?? null,
        p_before_id: cursor?.id ?? null,
        p_limit: GROUP_CONTENT_PAGE,
      });
      if (error) throw error;
      if (groupIdRef.current !== groupId) return;
      const rows = Array.isArray(data) ? data : [];
      setGroupContent((prev) => (cursor ? [...prev, ...rows] : rows));
      const last = rows[rows.length - 1];
      setGroupContentCursor(last?.created_at && last?.id ? { at: last.created_at, id: last.id } : cursor);
      setGroupContentHasMore(rows.length >= GROUP_CONTENT_PAGE);
      if (!cursor) setContentGroupId(groupId);
    } catch (err) {
      console.error('Error fetching group content:', err);
      if (groupIdRef.current === groupId && !cursor) {
        setGroupContent([]);
        setContentGroupId(groupId);
      }
    } finally {
      if (groupIdRef.current === groupId) setLoadingContent(false);
    }
  };

  useEffect(() => {
    if (activeTab !== 'content' || !id || contentGroupId === id) return;
    void loadGroupContent(null);
  }, [activeTab, id, contentGroupId]);

  // The cover is fixed to the viewport. Pin its box to the column, and keep a spacer
  // the same height so the mast starts under the picture.
  useLayoutEffect(() => {
    if (screen !== null) return undefined;
    const shell = document.querySelector<HTMLElement>('.ui-shell:has(> .group-cover-lock)');
    const lock = shell?.querySelector<HTMLElement>('.group-cover-lock');
    const spacer = shell?.querySelector<HTMLElement>('.group-cover-spacer');
    if (!shell || !lock || !spacer) return undefined;
    const apply = () => {
      const rect = shell.getBoundingClientRect();
      if (rect.width < 1) return;
      shell.style.setProperty('--group-cover-left', `${Math.round(rect.left)}px`);
      shell.style.setProperty('--group-cover-width', `${Math.round(rect.width)}px`);
      spacer.style.height = `${lock.offsetHeight}px`;
    };
    apply();
    const observer = new ResizeObserver(apply);
    observer.observe(shell);
    observer.observe(lock);
    const main = shell.closest('main');
    if (main) observer.observe(main);
    window.addEventListener('resize', apply);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', apply);
    };
  }, [screen]);

  // The name lives in the mast until that line goes under the stuck cover. Then the cover
  // frosts and the same name is drawn on it.
  useEffect(() => {
    const target = groupNameRef.current;
    if (!target || typeof IntersectionObserver === 'undefined') return undefined;
    const under = Math.round(document.querySelector<HTMLElement>('.group-cover-lock')?.offsetHeight ?? 86);
    const observer = new IntersectionObserver(
      ([entry]) => setNameUnderBar(!entry.isIntersecting && entry.boundingClientRect.top < under),
      { rootMargin: `-${under}px 0px 0px 0px` },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [id, screen, coverHasStories]);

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
    topic_id: msg.topic_id,
    senderAvatar: msg.is_anonymous ? null : (msg.sender?.avatar_url ?? null),
    reactions: groupMessageReactions(msg.message_reactions),
    mentions: msg.mentions,
    blogMentions: msg.blogMentions,
  });

  const attachMessageMentions = async (rows: Message[]): Promise<Message[]> => {
    const ids = rows.map((m) => m.id).filter(Boolean);
    if (!ids.length) return rows;
    let next = rows;
    try {
      const { data, error } = await (supabase as any)
        .from('message_mentions')
        .select(
          'message_id, mentioned_user_id, profile:profiles!message_mentions_mentioned_user_id_fkey(username, full_name)',
        )
        .in('message_id', ids);
      if (error) {
        console.error('Error fetching message mentions:', error);
      } else {
        const byMessage = new Map<string, CommentMentionRef[]>();
        for (const row of data || []) {
          const handle = mentionHandle({
            id: String(row.mentioned_user_id || ''),
            username: row?.profile?.username,
            fullName: row?.profile?.full_name,
          });
          if (!handle) continue;
          const list = byMessage.get(row.message_id) || [];
          list.push({ userId: row.mentioned_user_id, username: handle });
          byMessage.set(row.message_id, list);
        }
        next = next.map((m) => ({ ...m, mentions: byMessage.get(m.id) || m.mentions || [] }));
      }
    } catch (err) {
      console.error('Error attaching message mentions:', err);
    }
    try {
      const { data, error } = await (supabase as any)
        .from('message_blog_mentions')
        .select(
          'message_id, article_id, article:blog_posts!message_blog_mentions_article_id_fkey(title, slug)',
        )
        .in('message_id', ids);
      if (error) {
        console.error('Error fetching message blog mentions:', error);
        return next;
      }
      const byMessage = new Map<string, BlogMentionRef[]>();
      for (const row of data || []) {
        const article = Array.isArray(row.article) ? row.article[0] : row.article;
        const slug = String(article?.slug || '').trim();
        if (!slug) continue;
        const list = byMessage.get(row.message_id) || [];
        list.push({
          articleId: row.article_id,
          slug,
          title: String(article?.title || slug),
        });
        byMessage.set(row.message_id, list);
      }
      return next.map((m) => ({ ...m, blogMentions: byMessage.get(m.id) || m.blogMentions || [] }));
    } catch (err) {
      console.error('Error attaching message blog mentions:', err);
      return next;
    }
  };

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
        sender:profiles!messages_sender_id_fkey(full_name, avatar_url),
        message_reactions(emoji, user_id)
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
      const formattedMessages = await attachMessageMentions(
        rows
          .slice()
          .reverse()
          .map((msg: any) => formatGroupMessage(msg, viewerIdRef.current)),
      );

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
      const older = await attachMessageMentions(
        rows.slice().reverse().map((msg: any) => formatGroupMessage(msg, viewerIdRef.current)),
      );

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
            sender:profiles!messages_sender_id_fkey(full_name, avatar_url),
            message_reactions(emoji, user_id)
          `)
          .eq('id', row.id)
          .maybeSingle();

        if (error || !data) return;
        rememberSenderNames([data]);
        source = data;
      } else {
        // An anonymous message is drawn without a name, so there is nothing to look up.
        const fullName = row.is_anonymous ? null : await senderNames.resolve(row.sender_id);
        source = {
          ...row,
          sender: row.is_anonymous ? null : {
            full_name: fullName,
            avatar_url: senderAvatars.current.get(row.sender_id) ?? null,
          },
        };
      }

      let [formatted] = await attachMessageMentions([
        formatGroupMessage(source, viewerIdRef.current),
      ]);
      const pending = pendingMessageMentionsRef.current.get(formatted.id);
      if (pending?.length && !(formatted.mentions && formatted.mentions.length > 0)) {
        formatted = { ...formatted, mentions: pending };
        pendingMessageMentionsRef.current.delete(formatted.id);
      }
      const pendingBlog = pendingBlogMentionsRef.current.get(formatted.id);
      if (pendingBlog?.length && !(formatted.blogMentions && formatted.blogMentions.length > 0)) {
        formatted = { ...formatted, blogMentions: pendingBlog };
        pendingBlogMentionsRef.current.delete(formatted.id);
      }
      setMessages((previous) => {
        const existing = previous.find((m) => m.id === formatted.id);
        // Keep optimistic @ / & paint if Realtime arrived without mention rows yet.
        if (
          (existing?.mentions?.length && !(formatted.mentions && formatted.mentions.length > 0))
          || (existing?.blogMentions?.length && !(formatted.blogMentions && formatted.blogMentions.length > 0))
        ) {
          return previous;
        }
        if (
          existing
          && (
            (formatted.mentions && formatted.mentions.length > 0 && !(existing.mentions?.length))
            || (formatted.blogMentions && formatted.blogMentions.length > 0 && !(existing.blogMentions?.length))
          )
        ) {
          return previous.map((m) => (
            m.id === formatted.id
              ? {
                  ...m,
                  mentions: formatted.mentions?.length ? formatted.mentions : m.mentions,
                  blogMentions: formatted.blogMentions?.length ? formatted.blogMentions : m.blogMentions,
                }
              : m
          ));
        }
        return appendInOrder(previous, formatted);
      });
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
      const arrived = await attachMessageMentions(
        rows.map((msg: any) => formatGroupMessage(msg, viewerIdRef.current)),
      );
      setMessages((previous) => arrived.reduce((list, message) => appendInOrder(list, message), previous));
    } catch (err) {
      console.error('Error catching up group messages:', err);
    }
  };

  // Hands the Realtime handlers (subscribed once per group, above) this render's versions.
  groupLoadersRef.current = { fetchTopics, appendGroupMessage, reloadNewest: fetchMessages };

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
        color: parseHex(selectedColor) ? selectedColor : TOPIC_COLORS[0]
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
      guideSignal('group-topic-created');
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

  const refreshMentionSuggest = useCallback(
    (text: string, caret: number) => {
      const at = mentionQueryAtCaret(text, caret);
      const amp = blogMentionQueryAtCaret(text, caret);
      if (!at && !amp) {
        setMentionActive(false);
        setMentionSuggest([]);
        return;
      }
      setMentionActive(true);
      setMentionIndex(0);
      const serial = ++mentionSuggestSerialRef.current;

      if (amp && !at) {
        setMentionSuggest([]);
        void searchBlogMentionCandidates(amp.query).then((rows) => {
          if (serial !== mentionSuggestSerialRef.current) return;
          for (const row of rows) blogMentionCacheRef.current.set(row.token.toLowerCase(), row);
          setMentionSuggest(rows.map((article) => ({ kind: 'article' as const, article })));
        });
        return;
      }

      const people = filterMentionCandidates(mentionCandidates, at?.query || '').map(
        (person) => ({ kind: 'person' as const, person }),
      );
      setMentionSuggest(people);
      const q = (at?.query || '').trim();
      if (q.length >= 2) {
        void searchBlogMentionCandidates(q).then((rows) => {
          if (serial !== mentionSuggestSerialRef.current) return;
          for (const row of rows) blogMentionCacheRef.current.set(row.token.toLowerCase(), row);
          setMentionSuggest([
            ...people,
            ...rows.map((article) => ({ kind: 'article' as const, article })),
          ]);
        });
      }
    },
    [mentionCandidates],
  );

  const clearMentionSuggest = useCallback(() => {
    setMentionActive(false);
    setMentionSuggest([]);
  }, []);

  const pickMention = useCallback(
    (item: MentionSuggestItem) => {
      const next = item.kind === 'person'
        ? applyMentionAtCaret(inputText, composerCaret, item.person.username)
        : (
            blogMentionCacheRef.current.set(item.article.token.toLowerCase(), item.article),
            applyBlogMentionAtCaret(inputText, composerCaret, item.article.token)
          );
      setInputText(next.text);
      setComposerCaret(next.caret);
      clearMentionSuggest();
      requestAnimationFrame(() => {
        const field = composerRef.current;
        if (!field) return;
        field.focus();
        field.setSelectionRange(next.caret, next.caret);
      });
    },
    [clearMentionSuggest, composerCaret, inputText],
  );

  useEffect(() => {
    if (!id || !currentUserId || isMember !== true) {
      setMentionCandidates([]);
      return;
    }
    const topicScope =
      currentTopicId && currentTopicId !== 'general' ? currentTopicId : null;
    let cancelled = false;
    void loadGroupMentionCandidates(id, currentUserId, topicScope).then((rows) => {
      if (!cancelled) setMentionCandidates(rows);
    });
    return () => {
      cancelled = true;
    };
  }, [id, currentUserId, isMember, currentTopicId]);

  useEffect(() => {
    if (!highlightedMessageId || !messages.some((m) => m.id === highlightedMessageId)) return;
    const node = document.querySelector(`[data-message-id="${highlightedMessageId}"]`);
    if (node instanceof HTMLElement) {
      node.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
    const timer = window.setTimeout(() => setHighlightedMessageId(null), 2600);
    return () => window.clearTimeout(timer);
  }, [highlightedMessageId, messages]);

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

    const text = inputText.trim();
    const optimisticMentions: CommentMentionRef[] = !isAnonymous
      ? resolveMentionRefs(text, mentionByUsername)
      : [];
    const mentionIds = optimisticMentions.map((m) => m.userId);
    const optimisticBlogMentions: BlogMentionRef[] = !isAnonymous
      ? resolveBlogMentionRefs(text, blogMentionCacheRef.current)
      : [];
    const blogArticleIds = optimisticBlogMentions.map((m) => m.articleId);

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

      const result = await groupMessageApi.send({
        groupId: id!,
        topicId: (currentTopicId && currentTopicId !== 'general') ? currentTopicId : null,
        type: mediaUrl ? 'image' : 'text',
        text,
        mediaUrl,
        isAnonymous,
        replyTo: replyingTo?.id,
      });

      if (mentionIds.length > 0 && result?.id) {
        pendingMessageMentionsRef.current.set(result.id, optimisticMentions);
        void (supabase as any).rpc('register_message_mentions', {
          p_message_id: result.id,
          p_mentioned_ids: mentionIds,
          p_link_path: messageMentionNotificationPath(id!, result.id),
        }).then(({ error }: { error: unknown }) => {
          if (error) console.error('Error registering message mentions:', error);
        });
      }
      if (blogArticleIds.length > 0 && result?.id) {
        pendingBlogMentionsRef.current.set(result.id, optimisticBlogMentions);
        void (supabase as any).rpc('register_message_blog_mentions', {
          p_message_id: result.id,
          p_article_ids: blogArticleIds,
        }).then(({ error }: { error: unknown }) => {
          if (error) console.error('Error registering message blog mentions:', error);
        });
      }

      // Realtime usually appends the row; seed @ / & paint now (or stash for append).
      if (result?.id && (optimisticMentions.length > 0 || optimisticBlogMentions.length > 0)) {
        setMessages((previous) => {
          if (!previous.some((m) => m.id === result.id)) {
            if (optimisticMentions.length) pendingMessageMentionsRef.current.set(result.id, optimisticMentions);
            if (optimisticBlogMentions.length) pendingBlogMentionsRef.current.set(result.id, optimisticBlogMentions);
            return previous;
          }
          pendingMessageMentionsRef.current.delete(result.id);
          pendingBlogMentionsRef.current.delete(result.id);
          return previous.map((m) => (
            m.id === result.id
              ? {
                  ...m,
                  mentions: optimisticMentions.length ? optimisticMentions : m.mentions,
                  blogMentions: optimisticBlogMentions.length ? optimisticBlogMentions : m.blogMentions,
                }
              : m
          ));
        });
      }

      setInputText('');
      setReplyingTo(null);
      clearSelectedImage();
      clearMentionSuggest();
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

  // One older page when the reader reaches the top. A short thread that fits
  // on screen never scrolls, so it does not keep asking. After a page arrives
  // the view stays on the same messages, and the next page waits for another
  // trip to the top.
  useEffect(() => {
    const node = scrollRef.current;
    if (!node) return;
    let armed = true;
    const onScroll = () => {
      if (node.scrollTop > 120) {
        armed = true;
        return;
      }
      if (!armed || node.scrollTop > 48) return;
      if (node.scrollHeight <= node.clientHeight + 8) return;
      armed = false;
      void loadOlderGroupMessages();
    };
    node.addEventListener('scroll', onScroll, { passive: true });
    return () => node.removeEventListener('scroll', onScroll);
  }, [id, currentTopicId, messages.length, hasMoreGroupMessages]);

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
    let stream: MediaStream | null = null;
    try {
      stream = await requestUserMedia({ audio: true });
      // The permission prompt can outlive the page; a microphone granted after the member left is not kept open.
      if (!pageMountedRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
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
      // A recorder that could not start must not leave the microphone it was given open.
      stream?.getTracks().forEach((track) => track.stop());
      console.error('Error starting recording:', err);
      addToast(t('toastErrMicrophone'), 'error');
    }
  };

  const onComposerSend = () => {
    if (composerHasPayload) {
      handleSendMessage();
      return;
    }
    if (!audioReady) {
      setAudioReady(true);
      return;
    }
    void startRecording();
  };

  const handleReaction = async (messageId: string, emoji: string) => {
    const userId = currentUserId;
    if (!userId || !MESSAGE_REACTIONS.includes(emoji as typeof MESSAGE_REACTIONS[number])) return;
    const message = messages.find((item) => item.id === messageId);
    if (!message) return;
    const mine = (message.reactions ?? []).filter((reaction) => reaction.users.includes(userId));
    const already = mine.some((reaction) => reaction.emoji === emoji);
    if (already) {
      const { error } = await supabase.from('message_reactions').delete().eq('message_id', messageId).eq('user_id', userId).eq('emoji', emoji);
      if (error) {
        addToast(t('groupReactionFailed') || 'Não foi possível reagir.', 'error');
        return;
      }
    } else {
      if (mine.length >= 2) {
        const { error } = await supabase.from('message_reactions').delete().eq('message_id', messageId).eq('user_id', userId).eq('emoji', mine[0].emoji);
        if (error) {
          addToast(t('groupReactionFailed') || 'Não foi possível reagir.', 'error');
          return;
        }
      }
      const { error } = await supabase.from('message_reactions').insert({ message_id: messageId, user_id: userId, emoji });
      if (error) {
        addToast(t('groupReactionFailed') || 'Não foi possível reagir.', 'error');
        return;
      }
    }
    setMessages((current) => current.map((item) => (
      item.id === messageId ? { ...item, reactions: withToggledReaction(item.reactions, emoji, userId) } : item
    )));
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
    // calls this too). Clearing the URL revokes it: the effect that owns the
    // preview's blob URL releases it whenever it stops being the one shown
    // (Phase 8 §17 — every previewed voice note used to leak its blob URL).
    setAudioUrl(null);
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

  /**
   * The group's picture, filling its circle (the owner, 2026-10-09: "a bandeira verdadeira, não uma coisa inventada"): the
   * real flag of the country its flag emoji names — the same picture the group lists, search and suggestions show — as
   * ONE small image: flagcdn 160px wide, or 320px on a phone's denser screen (a 3:2 flag covering the 72px circle is 107px
   * tall at 160px, soft at 2x and 3x); the browser fetches one of the two, never both. A themed group (a globe, a
   * handshake) has no country flag and shows its own emoji as large as the circle; so does a flag that cannot be fetched.
   * Only a group with neither shows its initial — never the browser's broken-image glyph. `emojiClass` sizes the emoji
   * for the circle it fills.
   */
  const groupAvatarFace = (emojiClass: string) => {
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
      return <span className={cn('block leading-none', emojiClass)} aria-hidden="true">{groupFlag}</span>;
    }
    return groupName?.charAt(0);
  };

  const shareGroup = () => setShareTarget({ url: siteUrl(`/chat-group/${id}`), title: groupName });

  const setGroupNotifications = async (next: boolean) => {
    if (!currentUserId || !id || isMember !== true || savingGroupNotify) return;
    const previous = groupNotify;
    setGroupNotify(next);
    setSavingGroupNotify(true);
    const { error } = await (supabase as any).rpc('set_group_notifications', { p_group_id: id, p_on: next });
    setSavingGroupNotify(false);
    if (error) {
      setGroupNotify(previous);
      addToast(t('groupActionNotAllowed'), 'error');
    }
  };

  return (
    <>
      {/* The group's information, members and rules: screens of this page, as Settings has its own. The page below
          stays mounted under them (hidden), so the topic's conversation is as it was on Back. */}
      {screen !== null && (
        <UiPage>
          <UiShell className="settings-shell pb-16">
            <PageHeader showOnMobile onBack={() => screenBack(() => openScreen(null))} title={t(GROUP_SCREENS[screen].labelKey)} />
            {screen === 'info' && (
              <GroupInfoScreen
                avatar={groupAvatarFace('fs-28')}
                color={groupColor || '#1d9bf0'}
                name={groupName}
                membersCount={groupMembersCount}
                topicsCount={allTopics.length}
                description={groupDescription || t('communityPurposeDesc')}
                createdAt={groupCreatedAt}
                canManageMembers={isCreator}
                canLeave={isMember === true && !isCreator}
                onOpenMembers={() => openScreen('members')}
                onOpenRules={() => openScreen('rules')}
                onShare={shareGroup}
                onLeave={() => setPendingConfirm({ kind: 'leave' })}
              />
            )}
            {screen === 'members' && (
              <GroupMembersScreen
                members={groupMembersList}
                loading={loadingMembers}
                loadingMore={loadingMoreMembers}
                hasMore={hasMoreMembers}
                creatorId={groupCreatorId}
                viewerId={currentUserId}
                onOpenProfile={(userId) => navigate(`/profile/${userId}`)}
                onRemove={(userId, name) => setPendingConfirm({ kind: 'removeMember', userId, name })}
                onMore={() => void fetchMembersList(groupMembersList.length)}
              />
            )}
            {screen === 'rules' && <GroupRulesScreen />}
          </UiShell>
        </UiPage>
      )}

    <div className={screen !== null ? 'hidden' : 'flex flex-col min-h-[calc(100vh-32px)] bg-background text-foreground'}>
      <UiShell wide>
      {/* The cover and its controls stay put. The name joins them only once the mast name has scrolled under. */}
      <div className="group-cover-lock">
      <PageHeader
        className={cn('market-bar org-bar group-bar', !nameUnderBar && !showGroupFind && 'org-bar--quiet')}
        {...(isEventChatShell
          ? { onBack: leaveEventChat }
          : { backTo: '/community' })}
        titleAs="p"
        title={showGroupFind ? (
          <SearchField
            variant="filled"
            value={groupFind}
            onValueChange={setGroupFind}
            placeholder={t('groupFindPlaceholder')}
            aria-label={t('groupFindTopics')}
            autoFocus
            inlineActions={false}
            wrapperClassName="w-full min-w-0 md:w-full"
          />
        ) : (groupName || t('discussionTopicsHeader') || 'Grupo').replace(/^r\//i, '')}
        right={showGroupFind ? (
          groupFind.trim() ? (
            <button
              type="button"
              className="ui-control"
              aria-label={t('groupFindTopics')}
              title={t('groupFindTopics')}
              onClick={() => {
                const active = document.activeElement;
                if (active instanceof HTMLElement) active.blur();
              }}
            >
              <Search size={18} />
            </button>
          ) : (
            <button
              type="button"
              className="ui-control"
              aria-label={t('close')}
              onClick={() => { setShowGroupFind(false); setGroupFind(''); }}
            >
              <X size={18} />
            </button>
          )
        ) : isEventChatShell ? null : (
          <>
            <button
              type="button"
              className="ui-control"
              aria-pressed={showGroupFind}
              aria-label={t('groupFindTopics')}
              onClick={() => setShowGroupFind(true)}
            >
              <Search size={18} />
            </button>
            <span className="group-bar-pair">
              <button
                type="button"
                className="ui-control"
                aria-label={t('groupNewTopic') || 'Novo tema'}
                onClick={() => { if (isMember === true) setShowTopicSelector(true); else void handleJoinGroup(); }}
              >
                <Plus size={18} />
              </button>
              <button
                type="button"
                className="ui-control"
                aria-expanded={groupOptionsOpen}
                aria-label={t('groupOptions') || 'Opções do grupo'}
                onClick={() => setGroupOptionsOpen(true)}
              >
                <MoreHorizontal size={18} />
              </button>
            </span>
          </>
        )}
      />
      <div
        className={cn('org-cover group-cover', nameUnderBar && 'group-cover--dim')}
        style={{ backgroundColor: currentTopicId ? getVariant(currentTopicColor, 0.2) : (groupColor || '#1d9bf0') }}
      >
        {groupBannerUrl ? (
          <img src={mediaSrc(groupBannerUrl)} alt="" />
        ) : (
          <div
            className="h-full w-full opacity-40"
            style={{ backgroundImage: 'linear-gradient(45deg, rgba(0,0,0,0.1) 25%, transparent 25%, transparent 50%, rgba(0,0,0,0.1) 50%, rgba(0,0,0,0.1) 75%, transparent 75%, transparent)', backgroundSize: '40px 40px' }}
          />
        )}
      </div>
      {coverHasStories && (
        <div
          className="group-cover-fila"
          role="list"
          aria-label={t('groupCoverStories') || 'Stories from members'}
        >
          {liveCoverStories.map((story) => (
            <button
              key={story.id}
              type="button"
              role="listitem"
              className="group-cover-fila-item"
              onClick={() => openStory(story.id)}
              aria-label={story.full_name || t('storyAlt') || 'Story'}
            >
              <img
                src={mediaSrc(story.media_url)}
                alt=""
                className="group-cover-fila-media"
                loading="lazy"
                decoding="async"
                referrerPolicy="no-referrer"
              />
              {story.media_type === 'video' && (
                <span className="group-cover-fila-play" aria-hidden="true">
                  <Play size={10} fill="currentColor" />
                </span>
              )}
            </button>
          ))}
        </div>
      )}
      </div>
      <div className={cn('group-cover-spacer', coverHasStories && 'group-cover-spacer--fila')} aria-hidden="true" />
      <div className="group-mast">
        <div className="group-mast-row">
          <div
            className="group-mast-avatar"
            style={{ backgroundColor: groupColor || '#1d9bf0' }}
            data-testid="group-avatar"
          >
            {groupAvatarFace('group-mast-face')}
          </div>
          <div className="group-mast-id">
            <h1 ref={groupNameRef} className="group-mast-name">{groupName.replace(/^r\//i, '')}</h1>
            <p className="group-mast-stats" data-testid="group-stats">
              {groupMembersCount !== null && (
                <>{(groupMembersCount === 1 ? t('groupMembersOne') : t('groupMembersMany')).replace('{count}', formatCount(groupMembersCount, language))} · </>
              )}
              {(allTopics.length === 1 ? t('groupTopicsOne') : t('groupTopicsMany')).replace('{count}', String(allTopics.length))}
            </p>
          </div>
        </div>
        <p className="group-mast-desc">{groupDescription || t('communityPurposeDesc')}</p>
        <div className="group-mast-links">
          <button type="button" onClick={() => openScreen('info')}>{t('groupSeeInfo')}</button>
          <button type="button" onClick={() => openScreen('rules')}>{t('groupRulesLink')}</button>
          {isMember === true ? (
            <button type="button" className="group-joined" data-guide="group-member" onClick={() => openScreen('info')}>
              {t('groupJoined') || 'Aderido'}
            </button>
          ) : (
            <button
              type="button"
              onClick={handleJoinGroup}
              disabled={isJoining || isMember === null}
              data-guide="group-join"
              className="group-join"
            >
              {isJoining ? <Loader2 className="animate-spin" size={14} /> : (t('groupJoin') || 'Participar')}
            </button>
          )}
        </div>
        <UiSegmented<'topics' | 'content'>
          options={['topics', 'content']}
          value={activeTab}
          onChange={(tab) => {
            setActiveTab(tab);
            setCurrentTopicId(null);
          }}
          renderLabel={(tab) => (tab === 'topics' ? t('discussionTopicsHeader') : t('contentHeader'))}
          className="ui-segmented--fill group-mast-switch"
        />
      </div>

        {/* Main Content Grid */}
        <div className="py-4 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Column: Topics or Chat */}
          <div className="lg:col-span-8 space-y-4">
            {!currentTopicId ? (
              activeTab === 'topics' ? (
                <>
                  {/* One card of rows: a member's way to a new topic first (a member opens a topic from here, not
                      only from the sidebar, which a phone shows last), then the group's own channel and the topics,
                      liveliest first. Each row says what is real about it — who opened it, when, and how many
                      messages it holds. */}
                  <div className="ui-card" data-testid="group-topics">
                    {isMember === true && !isEventChatShell && (
                      <GroupRow icon={Plus} accent label={t('groupNewTopic') || 'Novo tema'} onClick={() => setShowTopicSelector(true)} guide="group-new-topic" />
                    )}
                    {shownTopics.map((topic) => {
                      const count = topicMessageCounts[topic.id] || 0;
                      const isGeneral = topic.id === 'general';
                      const fill = topicListFill(topic.color || (isGeneral ? '#000000' : groupColor || '#1d9bf0'));
                      return (
                        <div
                          key={topic.id}
                          role="button"
                          tabIndex={0}
                          onClick={() => setCurrentTopicId(topic.id)}
                          onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setCurrentTopicId(topic.id); } }}
                          className="topic-list-card ui-list-row cursor-pointer"
                          style={{ backgroundColor: fill.background, color: fill.color, borderTopColor: fill.background }}
                        >
                          <span className="ui-list-main">
                            <span className="ui-list-title">{topic.name}</span>
                            {isGeneral && topic.description && (
                              <span className="ui-list-desc line-clamp-2">{topic.description}</span>
                            )}
                            {/* One line — who opened it, when, how many messages — the name giving way
                                first on a narrow screen, so no separator is ever left at a line's end. */}
                            <span className="ui-list-desc flex min-w-0 items-center gap-1.5">
                              <span className="truncate" title={`${t('createdBy')} ${isGeneral ? t('administrationLabel') : (topic.creator_name || t('groupMemberFallback'))}`}>
                                {isGeneral ? t('administrationLabel') : (topic.creator_name || t('groupMemberFallback') || 'Membro')}
                              </span>
                              {!isGeneral && topic.created_at && (
                                <><span aria-hidden="true">·</span><span className="shrink-0">{formatRelativeTime(topic.created_at, language)}</span></>
                              )}
                              <span aria-hidden="true">·</span>
                              <span className="inline-flex shrink-0 items-center gap-1">
                                <MessageSquare size={12} aria-hidden="true" />
                                {(count === 1 ? t('groupMessagesOne') : t('groupMessagesMany')).replace('{count}', formatCount(count, language))}
                              </span>
                            </span>
                          </span>
                          <ChevronRight className="ui-list-chevron" aria-hidden="true" />
                        </div>
                      );
                    })}
                  </div>
                </>
              ) : (
                /* Conteúdo: posts of the group's members, one page at a time. A video still plays
                   here; any other post opens on its own page. */
                <div className="min-h-[400px] px-1 sm:px-0">
                  {(contentGroupId !== id || (loadingContent && groupContent.length === 0)) ? (
                    <div className={VIDEO_GRID}>
                      {Array.from({ length: 4 }, (_, i) => <VideoCardSkeleton key={i} />)}
                    </div>
                  ) : groupContent.length === 0 ? (
                    <p className="py-12 text-center text-sm font-semibold text-muted-foreground">{t('groupContentEmpty')}</p>
                  ) : (
                    <div className="flex flex-col gap-4">
                      {groupContent.map((post) => {
                        const videoId = externalVideoIdOf(post.youtube_url);
                        const comment = (
                          <GroupContentComment
                            postId={post.id}
                            count={Math.max(0, (Number(post.comments_count) || 0) + (commentAdjust[post.id] || 0))}
                            avatarUrl={authProfile?.avatar_url}
                            onPosted={() => setCommentAdjust((prev) => ({ ...prev, [post.id]: (prev[post.id] || 0) + 1 }))}
                          />
                        );
                        if (videoId) {
                          return (
                            <div key={post.id} className="ui-card p-3">
                              <VideoCard
                                videoId={videoId}
                                title={post.title?.trim() || t('video') || 'Vídeo'}
                                authorName={post.author_name || t('anonymous') || 'Anónimo'}
                                authorPath={'/profile/' + post.author_id}
                                authorId={post.author_id}
                                avatarUrl={post.author_avatar || ''}
                                createdAt={post.created_at ?? null}
                                tap={{ onOpen: () => setSelectedVideo({
                                  ...post,
                                  author: { full_name: post.author_name, avatar_url: post.author_avatar },
                                }) }}
                              />
                              <div className="mt-3 border-t border-border pt-3">{comment}</div>
                            </div>
                          );
                        }
                        const words = toPlainText(post.title || post.content || '', 280);
                        return (
                          <div key={post.id} className="ui-card">
                            <Link to={`/post/${post.id}`} className="block p-3">
                              <span className="flex min-w-0 items-center gap-2">
                                {post.author_avatar ? (
                                  <img src={mediaSrc(post.author_avatar)} alt="" className="h-9 w-9 shrink-0 rounded-full object-cover" />
                                ) : (
                                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-surface-2 text-sm font-bold">
                                    {(post.author_name || '?').charAt(0)}
                                  </span>
                                )}
                                <span className="min-w-0">
                                  <span className="block truncate text-sm font-bold">{post.author_name || t('anonymous') || 'Anónimo'}</span>
                                  {post.created_at && (
                                    <span className="block text-xs font-medium text-muted-foreground">{formatRelativeTime(post.created_at, language)}</span>
                                  )}
                                </span>
                              </span>
                              {words && <p className="mt-2 line-clamp-3 text-sm font-medium">{words}</p>}
                              {post.image_url && (
                                <img src={mediaSrc(post.image_url)} alt="" className="mt-2 max-h-56 w-full rounded-xl object-cover" loading="lazy" />
                              )}
                            </Link>
                            {comment}
                          </div>
                        );
                      })}
                      {groupContentHasMore && (
                        <button
                          type="button"
                          className="ui-pill mx-auto"
                          disabled={loadingContent}
                          onClick={() => void loadGroupContent(groupContentCursor)}
                        >
                          {loadingContent ? <Loader2 size={16} className="animate-spin" /> : (t('groupContentMore'))}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )
            ) : (
              /* Topic Chat View */
              <FullChatFrame full={screen === null}>
              <div
                ref={setChatFrame}
                className={cn(
                  'topic-skin fixed z-[120] flex flex-col overscroll-none',
                  coverBox ? 'top-0 bottom-0' : 'inset-0 w-full'
                )}
                style={{
                  ...topicSkinStyle(currentTopicColor),
                  ...(coverBox ? { left: coverBox.left, width: coverBox.width, right: 'auto', maxWidth: coverBox.width } : {}),
                }}
              >
                <div className="flex h-full min-h-0 w-full flex-1 flex-col overflow-hidden">
                {/* The same bar as an organization's page: Back, the name centred, the actions on the right. */}
                <header className={cn('ui-bar market-bar org-bar', showSearch && 'ui-bar--search-open')}>
                  <div className={cn('ui-bar-side', showSearch && 'ui-bar-side--fit')}>
                  <button
                    type="button"
                    onClick={() => {
                        if (isEventChatShell) {
                          leaveEventChat();
                          return;
                        }
                        setCurrentTopicId(null);
                        setShowSearch(false);
                        setSearchQuery('');
                        if (new URLSearchParams(location.search).has('topic')) {
                          const params = new URLSearchParams(location.search);
                          params.delete('topic');
                          const next = params.toString();
                          navigate(next ? `/chat-group/${id}?${next}` : `/chat-group/${id}`, { replace: true });
                        }
                    }}
                    className="ui-control"
                    aria-label={isEventChatShell ? (t('back') || 'Voltar') : t('backToTopics')}
                    title={isEventChatShell ? (t('back') || 'Voltar') : t('backToTopics')}
                  >
                    <ArrowLeft size={20} />
                  </button>
                  </div>

                  {showSearch ? (
                    <div className="ui-bar-search relative flex min-w-0 flex-1 items-center">
                      <SearchField
                        variant="filled"
                        value={searchQuery}
                        onValueChange={setSearchQuery}
                        placeholder={t('searchMessagesInTopicPlaceholder')}
                        aria-label={t('searchMessages')}
                        autoFocus
                        inlineActions={false}
                        wrapperClassName="w-full min-w-0 flex-1"
                      />
                    </div>
                  ) : (
                    <h1>{activeTopic.name || (t('topic') || 'Tema')}</h1>
                  )}
                  <div className={cn('ui-bar-side', showSearch && 'ui-bar-side--fit')}>
                  {showSearch ? (
                    searchQuery.trim() ? (
                      <button
                        type="button"
                        onClick={() => {
                          const active = document.activeElement;
                          if (active instanceof HTMLElement) active.blur();
                        }}
                        className="ui-control"
                        aria-label={t('searchMessages')}
                        title={searchQuery.trim() ? `${filteredMessages.length}` : t('searchMessages')}
                      >
                        <Search size={18} />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setShowSearch(false);
                          setSearchQuery('');
                        }}
                        className="ui-control"
                        aria-label={t('close')}
                        title={t('close')}
                      >
                        <X size={18} />
                      </button>
                    )
                  ) : (
                    <>
                        {isMember === true && (
                          <button
                            type="button"
                            onClick={pinThisChat}
                            disabled={pinBusy}
                            className="ui-control"
                            aria-pressed={thisChatPinned}
                            aria-label={pinLabel}
                            title={pinLabel}
                          >
                            <Pin size={20} fill={thisChatPinned ? 'currentColor' : 'none'} />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setShowSearch(true)}
                          className="ui-control"
                          aria-label={t('searchMessages')}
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
                            className="ui-control relative z-10"
                            aria-label={t('moreOptions')}
                            title={t('moreOptions')}
                          >
                            <MoreVertical size={20} />
                          </button>
                          {showChatHeaderMenu && chatFrame && createPortal((
                              <div
                                className="topic-sheet absolute inset-0 z-[40] flex flex-col justify-end"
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
                                  className="ui-liquid-dialog ui-liquid-dialog--sheet relative flex max-h-[82vh] w-full flex-col overflow-hidden text-foreground"
                                >
                                  {/* The platform's sheet head. The topic's name is what a member wrote,
                                      so it keeps its own case. */}
                                  <div className="ui-sheet-head">
                                    <h3 className="max-w-full truncate">{t('topicInfoHash')}{activeTopic.name}</h3>
                                    <button
                                      type="button"
                                      onClick={() => setShowChatHeaderMenu(false)}
                                      className="ui-control"
                                      aria-label={t('close')}
                                    >
                                      <X size={18} />
                                    </button>
                                  </div>

                                  {/* The topic, then what a member does about it — as rows, the group's own
                                      actions last. */}
                                  <div className="max-h-[70vh] overflow-y-auto pb-[env(safe-area-inset-bottom)]">
                                    <GroupRow
                                      label={t('createdBy')}
                                      value={activeTopicCreatorName}
                                      onClick={activeTopic.created_by ? () => {
                                        setShowChatHeaderMenu(false);
                                        navigate(`/profile/${activeTopic.created_by}`);
                                      } : undefined}
                                    />
                                    {activeTopic.created_at && (
                                      <GroupRow
                                        label={t('topicCreatedOn')}
                                        value={new Date(activeTopic.created_at).toLocaleString(language, { dateStyle: 'medium', timeStyle: 'short' })}
                                      />
                                    )}
                                    <GroupRow
                                      icon={Shield}
                                      label={t('viewGroupRules')}
                                      onClick={() => {
                                        setShowChatHeaderMenu(false);
                                        openScreen('rules');
                                      }}
                                    />
                                    <GroupRow
                                      icon={Search}
                                      label={t('searchMessages')}
                                      onClick={() => {
                                        setShowChatHeaderMenu(false);
                                        setShowSearch(true);
                                      }}
                                    />
                                    {isMember === true && (
                                      <GroupRow
                                        icon={Pin}
                                        label={pinLabel}
                                        disabled={pinBusy}
                                        onClick={pinThisChat}
                                      />
                                    )}
                                    {pinError && (
                                      <p className="text-error px-4 py-2 text-sm font-semibold">{pinError}</p>
                                    )}

                                    {/* Topic Deletion ONLY for Topic Creator / Admin */}
                                    {activeTopic.id !== 'general' && (isAdmin || (currentUserId && activeTopic.created_by === currentUserId)) && (
                                      <GroupRow
                                        icon={Trash2}
                                        label={t('deleteTopic')}
                                        onClick={() => {
                                          setShowChatHeaderMenu(false);
                                          setPendingConfirm({ kind: 'deleteTopic', topic: { id: activeTopic.id, name: activeTopic.name } });
                                        }}
                                      />
                                    )}

                                    {/* Membership is the group's, not a topic's: only the platform admin manages it
                                        (policy group_members_delete_by_admin). */}
                                    {isCreator && (
                                      <GroupRow
                                        icon={Users}
                                        label={t('manageMembers')}
                                        onClick={() => {
                                          setShowChatHeaderMenu(false);
                                          openScreen('members');
                                        }}
                                      />
                                    )}
                                  </div>
                                </motion.div>
                              </div>
                          ), chatFrame)}
                        </div>
                    </>
                  )}
                  </div>
                </header>
                {pinError && (
                  <p className="text-error pointer-events-none absolute left-4 right-4 z-[6] text-sm font-semibold" style={{ top: 'calc(env(safe-area-inset-top) + 52px)' }}>{pinError}</p>
                )}

                {/* Messages Area (Moved from below) */}
                <div 
                  className="topic-messages flex-1 min-h-0 select-none overflow-y-auto px-3 py-4 space-y-2.5 custom-scrollbar relative"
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
                          data-message-id={msg.id}
                          className={cn(
                            'flex max-w-[82%] items-end gap-2',
                            msg.isMe ? 'ml-auto flex-row-reverse' : 'mr-auto',
                            highlightedMessageId === msg.id && 'ring-2 ring-[var(--color-hashtag)] rounded-2xl',
                          )}
                        >
                          <button
                            type="button"
                            className="mb-1 h-8 w-8 shrink-0 overflow-hidden rounded-full"
                            disabled={!msg.senderId || msg.isAnonymous}
                            onClick={() => {
                              if (msg.senderId && !msg.isAnonymous) navigate(`/profile/${msg.senderId}`);
                            }}
                            aria-label={msg.senderName}
                          >
                            <Avatar src={msg.isAnonymous ? null : msg.senderAvatar} alt="" userId={msg.isAnonymous ? null : msg.senderId} className="h-8 w-8 rounded-full" />
                          </button>
                          <div className={cn('group/msg relative flex min-w-0 flex-col', msg.isMe ? 'items-end' : 'items-start')}>
                          {!msg.isMe && (
                            <span className="topic-muted mb-1 ml-2 flex items-center gap-1 text-xs leading-4 font-medium">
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
                                className="p-1.5 rounded-full text-foreground hover:bg-foreground/10 shrink-0"
                                title={t('messageOptions')}
                                aria-label={t('messageOptions')}
                              >
                                <MoreVertical size={14} />
                              </button>
                            )}

                            {/* Message Bubble */}
                            <div
                              onClick={(event) => {
                                if ((event.target as HTMLElement).closest('img')) return;
                                setActiveMessageMenuId(isMenuOpen ? null : msg.id);
                              }}
                              className={cn(
                                "relative max-w-full cursor-pointer break-words text-sm leading-5 transition-colors",
                                msg.mediaUrl && msg.type !== 'audio'
                                  ? "bg-transparent p-0"
                                  : msg.isMe
                                    ? "topic-own rounded-[18px] rounded-br-md px-3.5 py-2 font-bold"
                                    : cn(
                                        "topic-card rounded-[18px] rounded-bl-md px-3.5 py-2",
                                        /* Audio already has player chrome — no second stroke on the bubble. */
                                        msg.type !== 'audio' && "border",
                                      )
                              )}
                            >
                              {/* Quoted Replying Preview inside bubble */}
                              {msg.replyTo && (() => {
                                const parentMsg = messages.find(m => m.id === msg.replyTo);
                                return (
                                  <div className="topic-quote">
                                    <p className="font-bold truncate">
                                      {parentMsg ? parentMsg.senderName : (t('groupMessageLabel') || 'Mensagem')}
                                    </p>
                                    <p className="truncate opacity-80">
                                      {parentMsg ? (parentMsg.text || (parentMsg.type === 'audio' ? t('catAudio') : t('groupImageLabel') || 'Imagem')) : (t('groupMessageUnavailable') || 'Mensagem indisponível')}
                                    </p>
                                  </div>
                                );
                              })()}

                              {/* Body Content — @mentions + pink #hashtags */}
                              {msg.type === 'audio' && msg.mediaUrl ? (
                                <div className="flex flex-col gap-1 min-w-[200px]">
                                  <audio src={mediaSrc(msg.mediaUrl)} controls className="w-full max-w-[260px] h-10 rounded-lg" />
                                  {msg.text && (
                                    <p className="topic-message-text mt-1">
                                      <RichTextBody
                                        text={msg.text}
                                        mentions={mentionsForDisplay(msg.text, msg.mentions, mentionByUsername)} blogMentions={blogMentionsForDisplay(msg.text, msg.blogMentions, blogMentionCacheRef.current)}
                                      />
                                    </p>
                                  )}
                                </div>
                              ) : msg.mediaUrl ? (
                                <div className="space-y-1.5">
                                  <ChatImage
                                    src={msg.mediaUrl}
                                    onOpen={() => {
                                      setActiveMessageMenuId(null);
                                      setModalImage(msg.mediaUrl || null);
                                    }}
                                  />
                                  {msg.text && (
                                    <p className={cn(
                                      "w-fit max-w-full rounded-[18px] px-3.5 py-2",
                                      msg.isMe
                                        ? "topic-own ml-auto rounded-br-md font-bold"
                                        : "topic-card rounded-bl-md border"
                                    )}>
                                      <span className="topic-message-text">
                                        <RichTextBody
                                          text={msg.text}
                                          mentions={mentionsForDisplay(msg.text, msg.mentions, mentionByUsername)} blogMentions={blogMentionsForDisplay(msg.text, msg.blogMentions, blogMentionCacheRef.current)}
                                        />
                                      </span>
                                    </p>
                                  )}
                                </div>
                              ) : (
                                <span className="topic-message-text">
                                  <RichTextBody
                                    text={msg.text}
                                    mentions={mentionsForDisplay(msg.text, msg.mentions, mentionByUsername)} blogMentions={blogMentionsForDisplay(msg.text, msg.blogMentions, blogMentionCacheRef.current)}
                                  />
                                </span>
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
                                className="p-1.5 rounded-full text-foreground hover:bg-foreground/10 shrink-0"
                                title={t('messageOptions')}
                                aria-label={t('messageOptions')}
                              >
                                <MoreVertical size={14} />
                              </button>
                            )}

                            {/* Message options use the same responsive sheet as post comments. */}
                            {isMenuOpen && chatFrame && createPortal(
                              <div
                                className="topic-sheet absolute inset-0 z-[40] flex flex-col justify-end"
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
                                  className="message-bubble ui-liquid-dialog ui-liquid-dialog--sheet relative flex w-full flex-col overflow-hidden text-foreground"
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
                                <div className="mb-2 flex items-center justify-around gap-1 rounded-sm bg-surface-2 p-2">
                                  {MESSAGE_REACTIONS.map((emoji) => (
                                    <button
                                      key={emoji}
                                      type="button"
                                      onClick={() => {
                                        void handleReaction(msg.id, emoji);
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

                                {/* Encaminhar / partilhar — with the existing options, not instead of them. */}
                                {msg.text?.trim() && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const raw = msg.text.trim();
                                      setShareTarget({
                                        url: siteUrl(`/chat-group/${id}`),
                                        title: t('messageForwarded') || 'Encaminhada',
                                        messageBody: encodeForwardedMessage(
                                          parseForwardedMessage(raw).body || raw,
                                        ),
                                      });
                                      setActiveMessageMenuId(null);
                                    }}
                                    className="flex w-full items-center gap-3 rounded-sm px-3 py-2.5 text-left font-medium transition-colors hover:bg-surface-2"
                                  >
                                    <Forward size={15} className="text-muted-foreground" />
                                    <span>{t('forwardMessage') || 'Encaminhar'}</span>
                                  </button>
                                )}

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
                              chatFrame
                            )}
                          </div>
                          {msg.reactions && msg.reactions.length > 0 && (
                            <div className={cn('topic-reactions', msg.isMe ? 'justify-end' : 'justify-start')}>
                              {msg.reactions.map((reaction) => (
                                <button
                                  key={reaction.emoji}
                                  type="button"
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    void handleReaction(msg.id, reaction.emoji);
                                  }}
                                  className={cn(currentUserId && reaction.users.includes(currentUserId) && 'topic-reactions-mine')}
                                >
                                  <span>{reaction.emoji}</span>
                                  <span>{reaction.count}</span>
                                </button>
                              ))}
                            </div>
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
                  className="topic-composer"
                >
                  {/* Replying-To preview banner */}
                  {replyingTo && (
                    <div className="topic-reply">
                      <div className="flex min-w-0 items-center gap-2 pr-2">
                        <Reply size={14} className="shrink-0" />
                        <div className="min-w-0">
                          <span className="font-bold">{(t('groupReplyingTo') || 'A responder a {name}').replace('{name}', replyingTo.senderName)}</span>
                          <p className="truncate text-sm">{replyingTo.text || (replyingTo.type === 'audio' ? t('catAudio') : t('groupImageLabel') || 'Imagem')}</p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setReplyingTo(null)}
                        className="rounded-full p-1"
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
                        src={mediaSrc(imagePreview)}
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
                        <audio src={mediaSrc(audioUrl)} controls className="w-full h-8 max-w-[260px]" />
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
                      className="topic-input ui-liquid relative flex items-end gap-2"
                      data-audio={showAudio ? 'true' : undefined}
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

                      <div className="min-w-0 flex-1">
                        <MentionSuggest
                          open={mentionActive}
                          items={mentionSuggest}
                          activeIndex={mentionIndex}
                          onPick={pickMention}
                          label={t('mentionSuggestLabel') || 'Mencionar'}
                          emptyLabel={t('mentionNoMatch') || 'Nenhuma pessoa ou artigo com este nome'}
                        />
                        <textarea
                          ref={composerRef}
                          rows={1}
                          enterKeyHint="enter"
                          placeholder={t('topicSayPlaceholder')}
                          className="chat-message-input min-w-0 w-full appearance-none border-0 bg-transparent p-0 text-sm outline-none focus:border-0 focus:outline-none focus:ring-0"
                          style={{ backgroundColor: 'transparent', backgroundImage: 'linear-gradient(transparent, transparent)', color: '#ffffff', boxShadow: 'none' }}
                          value={inputText}
                          onChange={(e) => {
                            const value = e.target.value;
                            const caret = e.target.selectionStart ?? value.length;
                            setInputText(value);
                            setComposerCaret(caret);
                            refreshMentionSuggest(value, caret);
                          }}
                          onClick={(e) => {
                            const caret = (e.target as HTMLTextAreaElement).selectionStart ?? 0;
                            setComposerCaret(caret);
                            refreshMentionSuggest(inputText, caret);
                          }}
                          onKeyUp={(e) => {
                            const caret = (e.target as HTMLTextAreaElement).selectionStart ?? 0;
                            setComposerCaret(caret);
                            refreshMentionSuggest(inputText, caret);
                          }}
                          onKeyDown={(e) => {
                            if (!mentionActive || mentionSuggest.length === 0) return;
                            if (e.key === 'ArrowDown') {
                              e.preventDefault();
                              setMentionIndex((i) => (i + 1) % mentionSuggest.length);
                            } else if (e.key === 'ArrowUp') {
                              e.preventDefault();
                              setMentionIndex((i) => (i - 1 + mentionSuggest.length) % mentionSuggest.length);
                            } else if (e.key === 'Enter' || e.key === 'Tab') {
                              e.preventDefault();
                              pickMention(mentionSuggest[mentionIndex] ?? mentionSuggest[0]);
                            } else if (e.key === 'Escape') {
                              e.preventDefault();
                              clearMentionSuggest();
                            }
                          }}
                          onBlur={() => clearMentionSuggest()}
                        />
                      </div>

                      <button 
                        onClick={() => {
                          if (!isAnonymous) addToast('O modo anonimo ativado.', 'success');
                          setIsAnonymous(!isAnonymous);
                        }}
                        className={cn("p-1.5 rounded-full transition-all", isAnonymous ? "bg-cta text-cta-foreground" : "text-muted-foreground hover:bg-foreground/10")}
                        title={t('commentAnonymously')}
                      >
                        <Ghost size={18} />
                      </button>

                      <div className="topic-actions">
                        <button
                          type="button"
                          onClick={onComposerSend}
                          disabled={isUploading}
                          className={cn(
                            'p-1.5 rounded-full transition-all active:scale-90',
                            showAudio ? 'topic-audio' : 'topic-send hover:opacity-90'
                          )}
                          title={showAudio ? t('recordAudioMessage') : t('sendMessageTitle')}
                          aria-label={showAudio ? t('recordAudioMessage') : t('sendMessageTitle')}
                        >
                          {isUploading ? <Loader2 size={18} className="animate-spin" /> : showAudio ? <Mic size={18} /> : <Send size={18} />}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
                )}
              </div>
              {modalImage && (
                <div
                  className="topic-photo"
                  role="dialog"
                  aria-modal="true"
                  aria-label={t('fullSizeImage')}
                  onClick={() => setModalImage(null)}
                >
                  <button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation();
                      setModalImage(null);
                    }}
                    className="ui-control"
                    style={{ top: 'max(10px, env(safe-area-inset-top))' }}
                    aria-label={t('close')}
                    title={t('close')}
                  >
                    <X size={20} />
                  </button>
                  <img
                    src={mediaSrc(modalImage)}
                    alt={t('fullSizeImage')}
                    onClick={(event) => event.stopPropagation()}
                  />
                </div>
              )}
            </div>
              </FullChatFrame>
          )}
          </div>

          {/* Right Column: the group's card — on a computer only; a phone has the same information on the screen the
              group's options control opens. Everything in it is the group's own: its description, members (kept by a trigger),
              topics, and the day it began. */}
          <aside className="hidden lg:block lg:col-span-4 sticky top-4" data-testid="group-about">
            <div className="ui-list-page !pt-0">
              <section>
                <h2 className="ui-list-heading">{t('aboutTheCommunity')}</h2>
                <GroupAboutCard membersCount={groupMembersCount} topicsCount={allTopics.length} createdAt={groupCreatedAt}>
                  {groupDescription || t('communityPurposeDesc')}
                </GroupAboutCard>
              </section>
              <div className="ui-card">
                {isEventChatShell ? null : isMember === true ? (
                  <GroupRow icon={Plus} accent label={t('groupNewTopic') || 'Novo tema'} onClick={() => setShowTopicSelector(true)} />
                ) : (
                  <GroupRow
                    icon={UserPlus}
                    accent
                    label={isJoining ? <Loader2 size={16} className="animate-spin" /> : (t('groupJoin') || 'Participar')}
                    onClick={handleJoinGroup}
                    disabled={isJoining || isMember === null}
                  />
                )}
                {!isEventChatShell && (
                  <GroupRow icon={Shield} label={t('viewRules')} onClick={() => openScreen('rules')} />
                )}
              </div>
            </div>
          </aside>
        </div>
      </UiShell>

      {/* Dynamic Topic Selector Modal (Overlay) */}
      <AnimatePresence>
        {showTopicSelector && (
          <div className="fixed inset-0 z-[140] flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.9, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9, y: 20 }}
              className="ui-liquid-dialog w-full max-w-md text-foreground flex flex-col max-h-[85vh] overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="ui-sheet-head">
                <h3 className="ui-section-label">{t('createNewTopic')}</h3>
                <button type="button" onClick={() => setShowTopicSelector(false)} className="ui-control" aria-label={t('close')}>
                  <X size={18} />
                </button>
              </div>

              <div className="shrink-0 space-y-4 p-4">
                <div>
                  <div className="mb-2 flex items-center justify-between gap-3">
                    <p className="ui-field-label ui-field-label--inline">{t('createNewTopic')}</p>
                    <label className="inline-flex items-center gap-2 text-sm font-semibold">
                      <input
                        type="color"
                        value={parseHex(selectedColor) ? selectedColor : TOPIC_COLORS[0]}
                        onChange={(event) => setSelectedColor(event.target.value)}
                        aria-label={t('createNewTopic')}
                        className="h-8 w-8 cursor-pointer border-0 bg-transparent p-0"
                      />
                    </label>
                  </div>
                  <div className="grid grid-cols-8 gap-2 max-h-44 overflow-y-auto p-1 custom-scrollbar" role="group" aria-label={t('createNewTopic')}>
                    {TOPIC_COLORS.map(color => (
                      <button
                        key={color}
                        type="button"
                        onClick={() => setSelectedColor(color)}
                        aria-pressed={selectedColor === color}
                        aria-label={color}
                        className={cn(
                          "h-7 w-7 rounded-full border-2 transition-transform active:scale-90",
                          selectedColor === color ? "border-foreground scale-110" : "border-transparent"
                        )}
                        style={{ backgroundColor: color }}
                      />
                    ))}
                  </div>
                </div>

                <div className="flex gap-3">
                  <input
                    type="text"
                    placeholder={t('topicNamePlaceholder')}
                    aria-label={t('topicNamePlaceholder')}
                    data-guide="group-topic-name"
                    className="ui-input min-w-0 flex-1"
                    value={newTopicName}
                    onChange={(e) => setNewTopicName(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); void handleCreateTopic(); } }}
                  />
                  <button
                    type="button"
                    onClick={handleCreateTopic}
                    disabled={!newTopicName.trim() || isCreatingTopic}
                    className="ui-control disabled:opacity-50"
                    style={{ backgroundColor: topicPalette(selectedColor).own, color: topicPalette(selectedColor).ownText }}
                    aria-label={t('createNewTopic')}
                  >
                    {isCreatingTopic ? <Loader2 size={18} className="animate-spin" /> : <Plus size={20} />}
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
      {groupOptionsOpen && (
        <Modal title={t('groupOptions') || 'Opções do grupo'} onClose={() => setGroupOptionsOpen(false)} flush>
          <div className="ui-card" data-testid="group-options">
            <GroupRow
              icon={Info}
              label={t('groupSeeInfo')}
              onClick={() => { setGroupOptionsOpen(false); openScreen('info'); }}
            />
            <GroupRow
              icon={Share2}
              label={t('groupShare') || 'Partilhar o grupo'}
              onClick={() => { setGroupOptionsOpen(false); shareGroup(); }}
            />
            <GroupRow
              icon={Bell}
              label={t('groupNotifications')}
              value={(
                <Switch
                  checked={groupNotify}
                  disabled={isMember !== true || savingGroupNotify}
                  label={t('groupNotifications')}
                  onChange={(next) => void setGroupNotifications(next)}
                />
              )}
            />
          </div>
        </Modal>
      )}

      {createPortal(
        <AnimatePresence>
          {shareTarget && (
            <ShareMenu
              url={shareTarget.url}
              title={shareTarget.title}
              messageBody={shareTarget.messageBody}
              onClose={() => setShareTarget(null)}
            />
          )}
        </AnimatePresence>,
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
                <ExternalVideoPlayer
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
                      {selectedVideo.author?.avatar_url ? (
                        <img
                          src={mediaSrc(selectedVideo.author.avatar_url)}
                          alt=""
                          className="w-full h-full object-cover"
                          referrerPolicy="no-referrer"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center bg-accent text-accent-foreground font-bold text-xl">
                          {(selectedVideo.author?.full_name || '?').charAt(0)}
                        </div>
                      )}
                    </div>
                    <div>
                      <Link
                        to={`/profile/${selectedVideo.author_id}`}
                        className="text-sm font-semibold text-foreground hover:text-accent transition-all"
                      >
                        {selectedVideo.author?.full_name || t('userSingular')}
                      </Link>
                      {selectedVideo.created_at && (
                        <p className="mb-0 text-sm font-semibold text-muted-foreground mt-0.5">
                          {formatRelativeTime(selectedVideo.created_at, language)}
                        </p>
                      )}
                    </div>
                  </div>
                </div>

                <div className="space-y-4">
                   <p className="ui-row-title">{selectedVideo.title}</p>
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

      {cropper}
    </div>
    </>
  );
}
