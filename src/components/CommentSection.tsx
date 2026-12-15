import React, { useState, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { openSafeExternalUrl } from '../lib/openSafeExternalUrl';
import { supabase } from '../lib/supabase';
import { commentApi, socialApi, describeSocialNotice } from '../lib/socialApi';
import { fetchStoryComments } from '../lib/storyCommentsClient';
import { freshAccessToken } from '../lib/freshAccessToken';
import { Session } from '@supabase/supabase-js';
import { Link } from 'react-router-dom';
import { Send, Heart, HeartCrack, X, Loader2, Mic } from 'lucide-react';
import { motion } from 'motion/react';
import { Avatar } from './Avatar';
import { MentionSuggest, type MentionSuggestItem } from './MentionSuggest';
import { RichTextBody } from './RichTextBody';
import { CommentSkeleton } from './ui/Skeleton';
import { useLanguage } from '../lib/LanguageContext';
import { useAuth } from '../lib/AuthContext';
import { useToast } from '../lib/ToastContext';
import { cn, formatRelativeTime } from '../lib/utils';
import { formatCount } from '../lib/formatCount';
import { QUICK_REACTIONS } from '../lib/quickReactions';
import { useVoiceNoteRecorder } from '../hooks/useVoiceNoteRecorder';
import { uploadVoiceNote } from '../lib/voiceNote';
import { VoiceNoteComposer } from './voice/VoiceNoteComposer';
import { VoiceNotePlayer } from './voice/VoiceNotePlayer';
import {
  applyMentionAtCaret,
  filterMentionCandidates,
  mentionHandle,
  mentionNotificationPath,
  mentionQueryAtCaret,
  resolveMentionIds,
  type MentionCandidate,
} from '../lib/commentMentions';
import {
  applyBlogMentionAtCaret,
  blogMentionQueryAtCaret,
  searchBlogMentionCandidates,
  resolveBlogMentionRefs,
  type BlogMentionCandidate,
} from '../lib/blogMentions';
import { loadMentionCandidates, mentionCandidateMap } from '../lib/mentionCandidates';
import {
  COMMENT_PAGE_SIZE,
  commentFromRow,
  flattenCommentNodes,
  mergeCommentPage,
  sortCommentNodes,
  type CommentBlogMention,
  type CommentMention,
  type CommentNode,
  type CommentRowInput,
} from '../lib/commentThread';

function CommentBody({
  content,
  mentions,
  blogMentions,
  onClose,
}: {
  content: string;
  mentions?: CommentMention[];
  blogMentions?: CommentBlogMention[];
  onClose: () => void;
}) {
  return (
    <p className="ui-row-title break-words whitespace-pre-wrap font-normal">
      <RichTextBody
        text={content}
        mentions={mentions}
        blogMentions={blogMentions}
        onMentionClick={onClose}
      />
    </p>
  );
}

/**
 * Set only on a comment this tab itself just submitted, before the server
 * has confirmed it. Never written by a page fetch — a row read back from
 * the database is by definition no longer pending. Never persisted: this is
 * local render-only state on an in-memory tree, not a query result.
 */
type Comment = CommentNode;

interface CommentSectionProps {
  postId: string;
  session: Session | null;
  onClose: () => void;
  /**
   * Which entity the thread hangs off. 'short' and 'story' stay on public.comments and target
   * their own nullable column (short_id / story_id) instead of post_id. The UI is identical —
   * 'story' only differs in HOW it reads the thread (see fetchComments below).
   */
  resourceType?: 'post' | 'short' | 'story';
  /** Lets the post card keep its own comment count in step the moment an add/delete lands, without waiting on a refetch. */
  onCommentCountChange?: (delta: number) => void;
  /** Optional per-story thread selector. Only the selected thread is fetched. */
  threadOptions?: Array<{ id: string; label: string }>;
  activeThreadId?: string;
  onThreadSelect?: (id: string) => void;
  /**
   * Draw the sheet in the platform's liquid-glass material instead of the opaque card
   * fill. For surfaces that sit over video, where a solid panel reads as a lid dropped on
   * the frame. Off everywhere else, so no existing caller changes.
   */
  glass?: boolean;
  /** From a mention notification (`?comment=`). Seed + scroll + brief highlight. */
  focusCommentId?: string | null;
}


// Total node count of a reply subtree — parent_id cascades ON DELETE, so
// deleting a comment with replies removes all of them too, and the count
// decrement handed up to the post card must match that.
function countCommentTree(nodes: Comment[]): number {
  return nodes.reduce((sum, n) => sum + 1 + countCommentTree(n.replies || []), 0);
}

// A conversation stays visually shallow even when people reply to
// another reply. Preserve the real parent_id relationships in the database,
// but present every descendant in one tidy reply rail under the root comment.
function flattenCommentTree(nodes: Comment[]): Comment[] {
  return nodes.flatMap((node) => [node, ...flattenCommentTree(node.replies || [])]);
}

// Removes `id` from the (possibly nested) comment tree without mutating it,
// returning the new tree plus how many nodes came out (the comment itself
// plus every reply under it).
function removeCommentFromTree(nodes: Comment[], id: string): { next: Comment[]; removed: number } {
  let removed = 0;
  const next: Comment[] = [];
  for (const node of nodes) {
    if (node.id === id) {
      removed += 1 + countCommentTree(node.replies || []);
      continue;
    }
    if (node.replies && node.replies.length > 0) {
      const nested = removeCommentFromTree(node.replies, id);
      removed += nested.removed;
      next.push(nested.removed > 0 ? { ...node, replies: nested.next } : node);
    } else {
      next.push(node);
    }
  }
  return { next, removed };
}

// Applies `updater` to the single node matching `id`, anywhere in the tree,
// without mutating anything above or beside it.
function updateCommentInTree(nodes: Comment[], id: string, updater: (c: Comment) => Comment): Comment[] {
  return nodes.map((n) => {
    if (n.id === id) return updater(n);
    if (n.replies && n.replies.length > 0) return { ...n, replies: updateCommentInTree(n.replies, id, updater) };
    return n;
  });
}

/**
 * What a comment row needs from the sheet that owns it, handed down by context so that
 * CommentItem lives at module scope. Declared inside CommentSection it was a NEW component
 * type on every render, so every row — and an open reply field with the iOS keyboard on
 * it — was torn down and rebuilt whenever the sheet or the card around it re-rendered (a
 * keystroke, a like, the Shorts caption timer). A tap that landed in that moment hit a node
 * that no longer existed and iOS dropped it; the reply keyboard closed after every key.
 */
type LanguageApi = ReturnType<typeof useLanguage>;
interface CommentRowContext {
  session: Session | null;
  t: LanguageApi['t'];
  language: LanguageApi['language'];
  expandedReplies: Set<string>;
  setExpandedReplies: React.Dispatch<React.SetStateAction<Set<string>>>;
  replyingTo: string | null;
  setReplyingTo: (id: string | null) => void;
  replyText: string;
  setReplyText: (text: string) => void;
  onSubmit: (parentId: string | null, content: string, mediaUrl?: string | null) => unknown;
  voice: ReturnType<typeof useVoiceNoteRecorder>;
  audioUploading: boolean;
  onSendReplyAudio: (parentId: string) => void;
  /** Empty send → reveal mic (group-chat pattern); second empty send starts recording. */
  audioReady: boolean;
  onReplySend: (parentId: string) => void;
  onDelete: (commentId: string) => unknown;
  onToggleLike: (comment: Comment) => unknown;
  onToggleDislike: (comment: Comment) => unknown;
  onTranslate: (text: string) => void;
  onClose: () => void;
  mentionSuggest: MentionSuggestItem[];
  mentionActive: number;
  mentionField: 'compose' | 'reply' | null;
  mentionEmptyLabel: string;
  pickMention: (item: MentionSuggestItem) => void;
  refreshMentionSuggest: (text: string, caret: number, field: 'compose' | 'reply') => void;
  setReplyCaret: (n: number) => void;
  setMentionActive: React.Dispatch<React.SetStateAction<number>>;
  clearMentionSuggest: () => void;
  highlightedCommentId: string | null;
}

const CommentRowsContext = React.createContext<CommentRowContext | null>(null);

const CommentItem: React.FC<{ comment: Comment; isReply?: boolean }> = ({ comment, isReply = false }) => {
  const row = React.useContext(CommentRowsContext);
  if (!row) return null;
  const {
    session, t, language, expandedReplies, setExpandedReplies, replyingTo, setReplyingTo,
    replyText, setReplyText, onSubmit, voice, audioUploading, onSendReplyAudio,
    audioReady, onReplySend,
    onDelete, onToggleLike, onToggleDislike, onTranslate, onClose,
    mentionSuggest, mentionActive, mentionField, mentionEmptyLabel, pickMention, refreshMentionSuggest,
    setReplyCaret, setMentionActive, clearMentionSuggest, highlightedCommentId,
  } = row;
  const showReplyAudio = audioReady && !replyText.trim();
  const voiceLabels = {
    deleteRecording: t('deleteRecording') || 'Eliminar',
    sendAudio: t('sendAudio') || t('send') || 'Enviar',
    resume: t('resume') || 'Continuar',
    pause: t('pause') || 'Pausa',
    finishAndListen: t('finishAndListen') || 'Terminar',
    cancel: t('cancel') || 'Cancelar',
    recordAudio: t('recordAudioMessage') || 'Gravar áudio',
  };
  const replyVoiceActive = replyingTo === comment.id && !!(voice.audioUrl || voice.isRecording);
  const flattenedReplies = isReply ? [] : flattenCommentTree(comment.replies || []);
  const replyCount = flattenedReplies.length;
  const expanded = expandedReplies.has(comment.id);
  const avatarSize = isReply ? 'h-7 w-7' : 'h-8 w-8';
  const railWidth = isReply ? 'w-7' : 'w-8';

  return (
    // A list inside a card is rows: the sheet is the only frame and a hairline
    // (`divide-y` on the list) separates threads. The list's own 14px padding is the
    // inset, so the first and last thread add none.
    <div
      data-comment-id={comment.id}
      className={cn(
        isReply ? 'py-2' : 'py-[14px] first:pt-0 last:pb-0',
        comment.pending && 'opacity-60',
        highlightedCommentId === comment.id && 'rounded-[var(--ui-radius)] ring-2 ring-accent ring-offset-2 ring-offset-background',
      )}
    >
      {/* Name sits on the same row as the avatar (bold + clickable). */}
      <div className={cn('flex items-center', isReply ? 'gap-2.5' : 'gap-3')}>
        <div className={cn('shrink-0 overflow-hidden rounded-full border border-border bg-surface-2', avatarSize)}>
          <Avatar src={comment.author.avatar_url} userId={comment.author_id} className="h-full w-full" />
        </div>
        <Link
          to={`/profile/${comment.author_id}`}
          onClick={onClose}
          className="comment-author-name min-w-0 flex-1 truncate hover:underline"
        >
          {comment.author.full_name}
        </Link>
      </div>

      <div className={cn('mt-1 flex', isReply ? 'gap-2.5' : 'gap-3')}>
        {/* Reactions under the avatar column. */}
        <div className={cn('flex shrink-0 flex-col items-center gap-1', railWidth)}>
          {!comment.pending && (
            <>
              <button
                type="button"
                onClick={() => onToggleLike(comment)}
                aria-pressed={comment.isLiked}
                aria-label={t('like') || 'Gostar'}
                className="inline-flex items-center justify-center text-muted-foreground transition-colors hover:text-foreground"
              >
                <Heart
                  size={isReply ? 14 : 16}
                  className={cn('transition-colors', comment.isLiked && 'fill-current text-error')}
                />
              </button>
              {comment.likes_count > 0 && (
                <span className="text-xs font-normal tabular-nums leading-none text-muted-foreground">
                  {formatCount(comment.likes_count, language)}
                </span>
              )}
              <button
                type="button"
                onClick={() => onToggleDislike(comment)}
                aria-pressed={comment.isDisliked}
                aria-label={t('dislike') || 'Não gostar'}
                className="inline-flex items-center justify-center text-muted-foreground transition-colors hover:text-foreground"
              >
                <HeartCrack
                  size={isReply ? 14 : 16}
                  className={cn('transition-colors', comment.isDisliked && 'fill-current text-error')}
                />
              </button>
              {comment.dislikes_count > 0 && (
                <span className="text-xs font-normal tabular-nums leading-none text-muted-foreground">
                  {formatCount(comment.dislikes_count, language)}
                </span>
              )}
            </>
          )}
        </div>
        {/* min-w-0: without it, a flex child won't shrink below its content's
            intrinsic width — a long unbroken string (or just deep nesting)
            was pushing the sheet wider than its column and getting clipped. */}
        <div className="min-w-0 flex-1">
          {comment.media_url ? (
            <div className="space-y-1.5">
              <VoiceNotePlayer src={comment.media_url} aria-label={t('catAudio') || 'Áudio'} />
              {comment.content.trim() ? (
                <CommentBody content={comment.content} mentions={comment.mentions} blogMentions={comment.blogMentions} onClose={onClose} />
              ) : null}
            </div>
          ) : (
            <CommentBody content={comment.content} mentions={comment.mentions} blogMentions={comment.blogMentions} onClose={onClose} />
          )}
          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="text-xs font-medium text-muted-foreground">
              {comment.pending
                ? (t('sending') || 'A enviar...')
                : formatRelativeTime(comment.created_at, language)}
            </span>
            {/* Replying to or deleting a row the server hasn't confirmed yet
                has no id to act on server-side in any meaningful sense —
                hidden rather than offered and silently failing. */}
            {!comment.pending && (
              <>
                <button
                  onClick={() => { setReplyingTo(comment.id); setReplyText(''); }}
                  className="text-xs font-semibold text-muted-foreground transition-colors hover:text-foreground"
                >
                  {t('reply')}
                </button>
                {comment.content.trim() ? (
                <button
                  onClick={() => onTranslate(comment.content)}
                  className="text-xs font-semibold text-muted-foreground transition-colors hover:text-foreground"
                >
                  {t('viewTranslation')}
                </button>
                ) : null}
                {session?.user.id === comment.author_id && (
                  <button
                    onClick={() => onDelete(comment.id)}
                    className="text-xs font-semibold text-muted-foreground transition-colors hover:text-foreground"
                  >
                    {t('delete')}
                  </button>
                )}
              </>
            )}
          </div>

          {/* Same compose row as the sheet foot — input + send / voice — without the avatar. */}
          {replyingTo === comment.id && (
            <div className="relative mt-2.5">
              {replyVoiceActive ? (
                <VoiceNoteComposer
                  recorder={voice}
                  isUploading={audioUploading}
                  activeOnly
                  onSend={() => onSendReplyAudio(comment.id)}
                  labels={voiceLabels}
                />
              ) : (
                <>
              <MentionSuggest
                open={mentionField === 'reply'}
                items={mentionSuggest}
                activeIndex={mentionActive}
                onPick={pickMention}
                label={t('mentionSomeone') || 'Mencionar'}
                emptyLabel={mentionEmptyLabel}
              />
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={replyText}
                  onChange={(e) => {
                    const value = e.target.value;
                    const caret = e.target.selectionStart ?? value.length;
                    setReplyText(value);
                    setReplyCaret(caret);
                    refreshMentionSuggest(value, caret, 'reply');
                  }}
                  onSelect={(e) => {
                    const caret = e.currentTarget.selectionStart ?? 0;
                    setReplyCaret(caret);
                    refreshMentionSuggest(replyText, caret, 'reply');
                  }}
                  onBlur={() => clearMentionSuggest()}
                  placeholder={t('writeReply')}
                  className="ui-input min-w-0 flex-1"
                  onKeyDown={(e) => {
                    if (mentionField === 'reply' && mentionSuggest.length > 0) {
                      if (e.key === 'ArrowDown') {
                        e.preventDefault();
                        setMentionActive((i) => Math.min(i + 1, mentionSuggest.length - 1));
                        return;
                      }
                      if (e.key === 'ArrowUp') {
                        e.preventDefault();
                        setMentionActive((i) => Math.max(i - 1, 0));
                        return;
                      }
                      if (e.key === 'Enter' || e.key === 'Tab') {
                        e.preventDefault();
                        pickMention(mentionSuggest[mentionActive] ?? mentionSuggest[0]);
                        return;
                      }
                      if (e.key === 'Escape') {
                        e.preventDefault();
                        clearMentionSuggest();
                        return;
                      }
                    }
                    if (e.key === 'Enter') onSubmit(comment.id, replyText);
                  }}
                  autoFocus
                />
                <button
                  type="button"
                  onClick={() => onReplySend(comment.id)}
                  aria-label={showReplyAudio ? (t('recordAudioMessage') || t('send')) : t('send')}
                  title={showReplyAudio ? (t('recordAudioMessage') || t('send')) : t('send')}
                  className="ui-control ui-control--primary"
                >
                  {showReplyAudio ? <Mic size={18} /> : <Send size={18} />}
                </button>
                <button
                  onClick={() => { setReplyingTo(null); setReplyText(''); clearMentionSuggest(); voice.deleteRecording(); }}
                  aria-label={t('cancel')}
                  className="ui-control"
                >
                  <X size={18} />
                </button>
              </div>
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {!isReply && replyCount > 0 && !expanded && (
        <button
          onClick={() => setExpandedReplies((prev) => new Set(prev).add(comment.id))}
          className="ml-11 mt-2 flex items-center gap-2 text-xs font-semibold text-muted-foreground transition-colors hover:text-foreground"
        >
          <span className="h-px w-6 bg-border" />
          {t('viewMoreReplies')} {replyCount} {replyCount === 1 ? t('replySingular') : t('repliesPlural')}
        </button>
      )}

      {!isReply && replyCount > 0 && expanded && (
        <motion.div
          initial={{ opacity: 0, y: -4 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.18, ease: 'easeOut' }}
          className="ml-10 mt-1"
        >
          {flattenedReplies.map((reply) => (
            <CommentItem key={reply.id} comment={reply} isReply />
          ))}
          <button
            onClick={() => setExpandedReplies((prev) => { const next = new Set(prev); next.delete(comment.id); return next; })}
            className="ml-9 mt-1 flex items-center gap-2 text-xs font-semibold text-muted-foreground transition-colors hover:text-foreground"
          >
            <span className="h-px w-6 bg-border" />
            {t('hideReplies')}
          </button>
        </motion.div>
      )}
    </div>
  );
};

export const CommentSection: React.FC<CommentSectionProps> = ({ postId, session, onClose, resourceType = 'post', onCommentCountChange, threadOptions, activeThreadId, onThreadSelect, glass = false, focusCommentId = null }) => {
  const [comments, setComments] = useState<Comment[]>([]);
  const [newComment, setNewComment] = useState('');
  const [replyText, setReplyText] = useState('');
  const [replyingTo, setReplyingTo] = useState<string | null>(null);
  const [expandedReplies, setExpandedReplies] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [highlightedCommentId, setHighlightedCommentId] = useState<string | null>(null);
  const focusDoneRef = useRef<string | null>(null);
  const focusInFlightRef = useRef(false);
  const { t, language } = useLanguage();
  const { profile } = useAuth();
  const { addToast } = useToast();
  const voice = useVoiceNoteRecorder({
    onMicrophoneError: () => addToast(t('toastErrMicrophone'), 'error'),
  });
  const [audioUploading, setAudioUploading] = useState(false);
  // Same as group chat: empty send reveals the mic under the send position; text brings send back.
  const [audioReady, setAudioReady] = useState(false);
  const fetchRequestRef = useRef(0);
  const offsetRef = useRef(0);
  const hasMoreRef = useRef(true);
  const storyBufferRef = useRef<CommentRowInput[] | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const loadingMoreRef = useRef(false);
  // Shorts reuse this table outright: public.comments gained a nullable short_id
  // alongside post_id (the same polymorphic shape reports/saved_items already use), so
  // threading, comment_likes and this whole sheet work unchanged. Only the target column
  // differs.
  const commentsTable = 'comments';
  const commentLikesTable = 'comment_likes';
  const commentDislikesTable = 'comment_dislikes';
  const commentMentionsTable = 'comment_mentions';
  const resourceColumn = resourceType === 'short'
    ? 'short_id'
    : resourceType === 'story'
      ? 'story_id'
      : 'post_id';

  const [mentionCandidates, setMentionCandidates] = useState<MentionCandidate[]>([]);
  const [mentionSuggest, setMentionSuggest] = useState<MentionSuggestItem[]>([]);
  const [mentionActive, setMentionActive] = useState(0);
  const [mentionField, setMentionField] = useState<'compose' | 'reply' | null>(null);
  const [composeCaret, setComposeCaret] = useState(0);
  const [replyCaret, setReplyCaret] = useState(0);
  const composeHasPayload = newComment.trim().length > 0;
  const replyHasPayload = replyText.trim().length > 0;
  const showComposeAudio = audioReady && !composeHasPayload;
  useEffect(() => {
    if (composeHasPayload || replyHasPayload) setAudioReady(false);
  }, [composeHasPayload, replyHasPayload]);
  useEffect(() => {
    // Opening or closing a reply row drops the reveal so the foot send stays text-first.
    setAudioReady(false);
  }, [replyingTo]);
  const mentionByUsername = React.useMemo(
    () => mentionCandidateMap(mentionCandidates),
    [mentionCandidates],
  );
  const blogMentionCacheRef = useRef<Map<string, BlogMentionCandidate>>(new Map());
  const mentionSuggestSerialRef = useRef(0);

  useEffect(() => {
    const viewerId = session?.user?.id;
    if (!viewerId) {
      setMentionCandidates([]);
      return;
    }
    let cancelled = false;
    loadMentionCandidates(viewerId).then((rows) => {
      if (!cancelled) setMentionCandidates(rows);
    });
    return () => { cancelled = true; };
  }, [session?.user?.id]);

  const refreshMentionSuggest = useCallback(
    (text: string, caret: number, field: 'compose' | 'reply') => {
      const at = mentionQueryAtCaret(text, caret);
      const amp = blogMentionQueryAtCaret(text, caret);
      if (!at && !amp) {
        setMentionField(null);
        setMentionSuggest([]);
        return;
      }
      setMentionField(field);
      setMentionActive(0);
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

  // Candidates often arrive after the reader already typed `@` — re-filter so the picker appears.
  useEffect(() => {
    if (mentionField === 'compose') {
      refreshMentionSuggest(newComment, composeCaret, 'compose');
    } else if (mentionField === 'reply') {
      refreshMentionSuggest(replyText, replyCaret, 'reply');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the graph cache lands
  }, [mentionCandidates, refreshMentionSuggest]);

  const pickMention = useCallback((item: MentionSuggestItem) => {
    const apply = (text: string, caret: number) => {
      if (item.kind === 'person') return applyMentionAtCaret(text, caret, item.person.username);
      blogMentionCacheRef.current.set(item.article.token.toLowerCase(), item.article);
      return applyBlogMentionAtCaret(text, caret, item.article.token);
    };
    if (mentionField === 'compose') {
      const next = apply(newComment, composeCaret);
      setNewComment(next.text);
      setComposeCaret(next.caret);
      setMentionField(null);
      setMentionSuggest([]);
      return;
    }
    if (mentionField === 'reply') {
      const next = apply(replyText, replyCaret);
      setReplyText(next.text);
      setReplyCaret(next.caret);
      setMentionField(null);
      setMentionSuggest([]);
    }
  }, [mentionField, newComment, composeCaret, replyText, replyCaret]);

  const loadPage = useCallback(async (requestId: number, mode: 'reset' | 'more') => {
    if (mode === 'more') {
      if (loadingMoreRef.current || !hasMoreRef.current) return;
      loadingMoreRef.current = true;
      setLoadingMore(true);
    } else {
      offsetRef.current = 0;
      storyBufferRef.current = null;
      hasMoreRef.current = true;
      setHasMore(true);
      setLoading(true);
    }

    try {
      const offset = offsetRef.current;
      let pageRows: CommentRowInput[] = [];

      if (resourceType === 'story') {
        // Cached Worker returns the full thread; we still page the sheet so the
        // UI only nests/renders COMMENT_PAGE_SIZE rows at a time as the reader scrolls.
        if (!storyBufferRef.current) {
          const token = session ? await freshAccessToken(session.user.id) : null;
          const rows = token ? await fetchStoryComments(postId, token) : null;
          const mapped = (rows ?? []).map((r) => ({
            id: r.id,
            post_id: postId,
            author_id: r.author_id,
            parent_id: r.parent_id,
            content: r.content,
            media_url: r.media_url ?? null,
            created_at: r.created_at,
            likes_count: r.likes_count,
            dislikes_count: (r as { dislikes_count?: number }).dislikes_count ?? 0,
            full_name: r.full_name,
            avatar_url: r.avatar_url,
          }));
          // Newest first so page-0 is the top of the sheet (own-on-top applied at nest time).
          mapped.sort((a, b) => {
            const byTime = b.created_at.localeCompare(a.created_at);
            return byTime !== 0 ? byTime : b.id.localeCompare(a.id);
          });
          storyBufferRef.current = mapped;
        }
        pageRows = storyBufferRef.current.slice(offset, offset + COMMENT_PAGE_SIZE);
      } else {
        // Disambiguate author→profiles: comment_mentions also links comments↔profiles
        // (many-to-many), so a bare `profiles(...)` embed returns PostgREST 300 (PGRST201)
        // and the sheet shows empty.
        const authorEmbed = 'author:profiles!comments_author_id_fkey(full_name, avatar_url)';
        const { data, error } = await (supabase as any)
          .from(commentsTable)
          .select(`*, ${authorEmbed}`)
          .eq(resourceColumn, postId)
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
          .range(offset, offset + COMMENT_PAGE_SIZE - 1);

        if (error) throw error;
        pageRows = (data || []) as CommentRowInput[];
      }

      if (fetchRequestRef.current !== requestId) return;

      let likedIds = new Set<string>();
      let dislikedIds = new Set<string>();
      if (session && pageRows.length > 0) {
        const ids = pageRows.map((c) => c.id);
        const [{ data: myLikes }, { data: myDislikes }] = await Promise.all([
          (supabase as any)
            .from(commentLikesTable)
            .select('comment_id')
            .eq('author_id', session.user.id)
            .in('comment_id', ids),
          (supabase as any)
            .from(commentDislikesTable)
            .select('comment_id')
            .eq('author_id', session.user.id)
            .in('comment_id', ids),
        ]);
        if (fetchRequestRef.current !== requestId) return;
        likedIds = new Set((myLikes || []).map((l: { comment_id: string }) => l.comment_id));
        dislikedIds = new Set((myDislikes || []).map((l: { comment_id: string }) => l.comment_id));
      }

      const mentionsByComment = new Map<string, CommentMention[]>();
      const blogMentionsByComment = new Map<string, CommentBlogMention[]>();
      if (pageRows.length > 0) {
        const commentIds = pageRows.map((c) => c.id);
        try {
          const mentionProfileEmbed = 'profile:profiles!comment_mentions_mentioned_user_id_fkey(username, full_name)';
          const { data: mentionRows, error: mentionError } = await (supabase as any)
            .from(commentMentionsTable)
            .select(`comment_id, mentioned_user_id, ${mentionProfileEmbed}`)
            .in('comment_id', commentIds);
          if (fetchRequestRef.current !== requestId) return;
          if (mentionError) {
            console.error('Error fetching comment mentions:', mentionError);
          } else {
            for (const row of mentionRows || []) {
              const handle = mentionHandle({
                id: String(row.mentioned_user_id || ''),
                username: row?.profile?.username,
                fullName: row?.profile?.full_name,
              });
              if (!handle) continue;
              const list = mentionsByComment.get(row.comment_id) || [];
              list.push({ userId: row.mentioned_user_id, username: handle });
              mentionsByComment.set(row.comment_id, list);
            }
          }
        } catch (mentionErr) {
          // Mentions are decorative links — never blank the thread if this follow-up fails.
          console.error('Error fetching comment mentions:', mentionErr);
        }
        try {
          const blogTable = 'comment_blog_mentions';
          const blogEmbed = 'article:blog_posts!comment_blog_mentions_article_id_fkey(title, slug)';
          const { data: blogRows, error: blogError } = await (supabase as any)
            .from(blogTable)
            .select(`comment_id, article_id, ${blogEmbed}`)
            .in('comment_id', commentIds);
          if (fetchRequestRef.current !== requestId) return;
          if (blogError) {
            console.error('Error fetching comment blog mentions:', blogError);
          } else {
            for (const row of blogRows || []) {
              const article = Array.isArray(row.article) ? row.article[0] : row.article;
              const slug = String(article?.slug || '').trim();
              if (!slug) continue;
              const list = blogMentionsByComment.get(row.comment_id) || [];
              list.push({
                articleId: row.article_id,
                slug,
                title: String(article?.title || slug),
              });
              blogMentionsByComment.set(row.comment_id, list);
            }
          }
        } catch (blogErr) {
          console.error('Error fetching comment blog mentions:', blogErr);
        }
      }

      const pageNodes = pageRows.map((row) => {
        const node = commentFromRow(row, postId, likedIds, dislikedIds);
        node.mentions = mentionsByComment.get(row.id) || [];
        node.blogMentions = blogMentionsByComment.get(row.id) || [];
        return node;
      });
      offsetRef.current = offset + pageRows.length;
      const more = pageRows.length === COMMENT_PAGE_SIZE;
      hasMoreRef.current = more;
      setHasMore(more);
      const viewerId = session?.user?.id ?? null;
      setComments((prev) => (
        mode === 'reset'
          ? mergeCommentPage([], pageNodes, viewerId)
          : mergeCommentPage(prev, pageNodes, viewerId)
      ));
    } catch (err) {
      console.error('Error fetching comments:', err);
      if (mode === 'reset' && fetchRequestRef.current === requestId) setComments([]);
    } finally {
      if (fetchRequestRef.current === requestId) {
        if (mode === 'more') {
          loadingMoreRef.current = false;
          setLoadingMore(false);
        } else {
          setLoading(false);
          loadingMoreRef.current = false;
          setLoadingMore(false);
        }
        // One quiet continue after flags clear if the sentinel is still in the
        // sheet — without remounting the observer on loading / length flips.
        if (hasMoreRef.current) {
          requestAnimationFrame(() => {
            const root = listRef.current;
            const sentinel = sentinelRef.current;
            if (!root || !sentinel || !hasMoreRef.current || loadingMoreRef.current) return;
            const sRect = sentinel.getBoundingClientRect();
            const rRect = root.getBoundingClientRect();
            if (sRect.top < rRect.bottom + 160) void loadPage(fetchRequestRef.current, 'more');
          });
        }
      }
    }
  }, [commentDislikesTable, commentLikesTable, commentMentionsTable, commentsTable, postId, resourceColumn, resourceType, session]);

  useEffect(() => {
    const requestId = ++fetchRequestRef.current;
    focusDoneRef.current = null;
    focusInFlightRef.current = false;
    setHighlightedCommentId(null);
    setComments([]);
    void loadPage(requestId, 'reset');
    return () => {
      if (fetchRequestRef.current === requestId) fetchRequestRef.current += 1;
    };
    // Only re-fetch when the thread identity changes — not when session object identity shifts.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- loadPage tracks session for likes; remount on post/type/focus is enough
  }, [postId, resourceType, focusCommentId]);

  // Mention notification deep link: seed the target comment (and its parent) then highlight.
  useEffect(() => {
    if (loading || !focusCommentId || focusDoneRef.current === focusCommentId || focusInFlightRef.current) return;
    const requestId = fetchRequestRef.current;
    const viewerId = session?.user?.id ?? null;
    const flat = flattenCommentNodes(comments);
    const existing = flat.find((n) => n.id === focusCommentId);

    const finish = (parentId: string | null) => {
      focusInFlightRef.current = false;
      if (parentId) setExpandedReplies((prev) => new Set(prev).add(parentId));
      focusDoneRef.current = focusCommentId;
      setHighlightedCommentId(focusCommentId);
    };

    if (existing) {
      finish(existing.parent_id);
      return;
    }

    if (resourceType === 'story') {
      // Full thread is buffered; keep paging until the id appears, or give up quietly.
      if (!hasMore) finish(null);
      return;
    }

    const authorEmbed = 'author:profiles!comments_author_id_fkey(full_name, avatar_url)';

    focusInFlightRef.current = true;
    void (async () => {
      try {
        const { data, error } = await (supabase as any)
          .from(commentsTable)
          .select(`*, ${authorEmbed}`)
          .eq('id', focusCommentId)
          .eq(resourceColumn, postId)
          .maybeSingle();
        if (fetchRequestRef.current !== requestId || error || !data) {
          focusInFlightRef.current = false;
          return;
        }
        const rows: CommentRowInput[] = [data as CommentRowInput];
        if (data.parent_id) {
          const { data: parent } = await (supabase as any)
            .from(commentsTable)
            .select(`*, ${authorEmbed}`)
            .eq('id', data.parent_id)
            .eq(resourceColumn, postId)
            .maybeSingle();
          if (fetchRequestRef.current !== requestId) {
            focusInFlightRef.current = false;
            return;
          }
          if (parent) rows.unshift(parent as CommentRowInput);
        }
        let likedIds = new Set<string>();
        let dislikedIds = new Set<string>();
        if (session) {
          const ids = rows.map((r) => r.id);
          const [{ data: myLikes }, { data: myDislikes }] = await Promise.all([
            (supabase as any).from(commentLikesTable).select('comment_id').eq('author_id', session.user.id).in('comment_id', ids),
            (supabase as any).from(commentDislikesTable).select('comment_id').eq('author_id', session.user.id).in('comment_id', ids),
          ]);
          if (fetchRequestRef.current !== requestId) {
            focusInFlightRef.current = false;
            return;
          }
          likedIds = new Set((myLikes || []).map((l: { comment_id: string }) => l.comment_id));
          dislikedIds = new Set((myDislikes || []).map((l: { comment_id: string }) => l.comment_id));
        }
        const seed = rows.map((row) => commentFromRow(row, postId, likedIds, dislikedIds));
        setComments((prev) => mergeCommentPage(prev, seed, viewerId));
        finish((data as CommentRowInput).parent_id);
      } catch {
        focusInFlightRef.current = false;
      }
    })();
  }, [
    loading, focusCommentId, comments, hasMore, session, commentsTable,
    commentLikesTable, commentDislikesTable, resourceColumn, resourceType, postId,
  ]);

  // Scroll the mentioned comment into view once — not on every comments identity
  // growth (that re-smooth-scrolled while pages loaded and shook the sheet).
  useEffect(() => {
    if (!highlightedCommentId || loading) return;
    const root = listRef.current;
    if (!root) return;
    const node = root.querySelector(`[data-comment-id="${highlightedCommentId}"]`);
    if (!(node instanceof HTMLElement)) return;
    node.scrollIntoView({ block: 'center', behavior: 'auto' });
    const clear = window.setTimeout(() => setHighlightedCommentId(null), 3200);
    return () => window.clearTimeout(clear);
  }, [highlightedCommentId, loading]);

  // Next page when the durable list sentinel enters the sheet's scrollport.
  // Do not rebind on comments.length, loading, or loadingMore — that remounted
  // the observer after every page / head settle and chained loads on open.
  // The sentinel must stay mounted during the skeleton so this effect can
  // observe on first paint (hasMore stays true after page-0).
  const loadPageRef = useRef(loadPage);
  loadPageRef.current = loadPage;
  const loadingHeadRef = useRef(loading);
  loadingHeadRef.current = loading;
  useEffect(() => {
    const root = listRef.current;
    const sentinel = sentinelRef.current;
    if (!root || !sentinel || !hasMore) return;
    if (typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        if (loadingHeadRef.current || loadingMoreRef.current) return;
        void loadPageRef.current(fetchRequestRef.current, 'more');
      },
      { root, rootMargin: '160px' },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasMore, postId]);

  /**
   * Hybrid create: the comment appears the instant it's submitted, and the
   * server stays authoritative underneath it.
   *
   * The temp id IS the real id, not a placeholder swapped out later:
   * `comments.id` defaults server-side but accepts a client-supplied UUID on
   * insert (verified against the generated Insert type), so the row this tab
   * shows immediately and the row Postgres ends up storing are the same row.
   * Reconciliation is then just "clear the pending flag" via the tree's
   * existing updateCommentInTree helper — no separate merge-by-different-id
   * step, and nothing to get out of sync.
   *
   * Rollback and reconciliation both go through setComments' FUNCTIONAL form,
   * not the `comments` closure variable: the optimistic insert above already
   * changed the tree by the time either one runs, and reading the stale
   * closure (as this used to, before this hybrid version existed) would
   * silently find nothing to remove.
   *
   * Was a full fetchComments() re-read of the entire thread on every
   * successful submit — this reconciles the one row instead.
   */
  const handleSubmit = async (parentId: string | null, content: string, mediaUrl?: string | null) => {
    if (!session) return;
    const trimmed = content.trim();
    if (!trimmed && !mediaUrl) return;

    const tempId = crypto.randomUUID();
    const mentionIds = resolveMentionIds(trimmed, mentionByUsername);
    const optimisticMentions: CommentMention[] = mentionIds
      .map((id) => {
        const hit = mentionCandidates.find((c) => c.id === id);
        return hit ? { userId: hit.id, username: hit.username } : null;
      })
      .filter((m): m is CommentMention => Boolean(m));
    const optimisticBlogMentions: CommentBlogMention[] = resolveBlogMentionRefs(
      trimmed,
      blogMentionCacheRef.current,
    ).map((m) => ({ articleId: m.articleId, slug: m.slug, title: m.title }));
    const blogArticleIds = optimisticBlogMentions.map((m) => m.articleId);

    const optimisticComment: Comment = {
      id: tempId,
      post_id: postId,
      author_id: session.user.id,
      parent_id: parentId,
      content: trimmed,
      media_url: mediaUrl ?? null,
      created_at: new Date().toISOString(),
      likes_count: 0,
      dislikes_count: 0,
      isLiked: false,
      isDisliked: false,
      mentions: optimisticMentions,
      blogMentions: optimisticBlogMentions,
      author: {
        full_name: session.user.user_metadata?.full_name || t('userSingular') || '',
        avatar_url: profile?.avatar_url || '',
      },
      replies: [],
      pending: true,
    };

    const viewerId = session.user.id;
    setComments((prev) =>
      parentId
        ? updateCommentInTree(prev, parentId, (c) => ({
            ...c,
            replies: sortCommentNodes([optimisticComment, ...(c.replies || [])], viewerId),
          }))
        : sortCommentNodes([optimisticComment, ...prev], viewerId)
    );
    onCommentCountChange?.(1);

    setMentionField(null);
    setMentionSuggest([]);
    if (parentId) {
      setReplyText('');
      setReplyingTo(null);
      setExpandedReplies((prev) => new Set(prev).add(parentId));
    } else {
      setNewComment('');
    }

    try {
      const data = resourceType === 'short'
        ? await commentApi.createOnShort(tempId, postId, parentId, trimmed, mediaUrl ?? undefined)
        : resourceType === 'story'
          ? await commentApi.createOnStory(tempId, postId, parentId, trimmed, mediaUrl ?? undefined)
          : await commentApi.createOnPost(tempId, postId, parentId, trimmed, mediaUrl ?? undefined);

      setComments((prev) =>
        updateCommentInTree(prev, tempId, (c) => ({
          ...c,
          pending: false,
          created_at: data?.created_at ?? c.created_at,
        }))
      );

      // Mentions are a cheap follow-up: graph-capped RPC, never blocks the comment body.
      if (mentionIds.length > 0) {
        void (supabase as any).rpc('register_comment_mentions', {
          p_comment_id: tempId,
          p_mentioned_ids: mentionIds,
          p_link_path: mentionNotificationPath(resourceType, postId, tempId),
          p_journey: false,
        }).then(({ error }: { error: unknown }) => {
          if (error) console.error('Error registering comment mentions:', error);
        });
      }
      if (blogArticleIds.length > 0) {
        void (supabase as any).rpc('register_comment_blog_mentions', {
          p_comment_id: tempId,
          p_article_ids: blogArticleIds,
          p_journey: false,
        }).then(({ error }: { error: unknown }) => {
          if (error) console.error('Error registering comment blog mentions:', error);
        });
      }
    } catch (err) {
      console.error('Error posting comment:', err);
      setComments((prev) => {
        const { next, removed } = removeCommentFromTree(prev, tempId);
        if (removed > 0) onCommentCountChange?.(-removed);
        return next;
      });
      // Preserve what was typed so nothing is silently lost.
      if (parentId) {
        setReplyingTo(parentId);
        setReplyText(trimmed);
      } else {
        setNewComment(trimmed);
      }
      {
        const notice = describeSocialNotice(
          err,
          t('errorGeneric') || 'Não foi possível publicar o comentário. Tente novamente.',
          t('accountLockedApi'),
        );
        addToast(notice.message, 'error', undefined, notice.title);
      }
    }
  };

  const handleDelete = async (commentId: string) => {
    if (!session) return;

    // Optimistic: spliced out of local state before the request resolves, so
    // the comment (and any replies under it) disappears the moment it's
    // clicked rather than after a round trip + refetch of every comment.
    const prevComments = comments;
    const { next, removed } = removeCommentFromTree(comments, commentId);
    setComments(next);
    if (removed > 0) onCommentCountChange?.(-removed);

    try {
      await commentApi.deleteOnPostOrShort(commentId);
    } catch (err) {
      console.error('Error deleting comment:', err);
      // Delete didn't actually happen server-side — put it back.
      setComments(prevComments);
      if (removed > 0) onCommentCountChange?.(removed);
    }
  };

  const handleToggleLike = async (comment: Comment) => {
    if (!session) return;
    const wasLiked = comment.isLiked;
    const wasDisliked = comment.isDisliked;
    const prevLikes = comment.likes_count;
    const prevDislikes = comment.dislikes_count;
    const nextLiked = !wasLiked;

    setComments((prev) =>
      updateCommentInTree(prev, comment.id, (c) => ({
        ...c,
        isLiked: nextLiked,
        likes_count: Math.max(0, c.likes_count + (nextLiked ? 1 : -1)),
        // Like and dislike are mutually exclusive — the Worker clears the other row.
        isDisliked: nextLiked ? false : c.isDisliked,
        dislikes_count: nextLiked && wasDisliked ? Math.max(0, c.dislikes_count - 1) : c.dislikes_count,
      }))
    );

    try {
      await socialApi.commentLike(comment.id, nextLiked);
    } catch (err) {
      console.error('Error toggling comment like:', err);
      setComments((prev) =>
        updateCommentInTree(prev, comment.id, (c) => ({
          ...c,
          isLiked: wasLiked,
          likes_count: prevLikes,
          isDisliked: wasDisliked,
          dislikes_count: prevDislikes,
        }))
      );
      const notice = describeSocialNotice(
        err,
        t('errorGeneric') || 'Não foi possível actualizar a reação. Tente novamente.',
        t('accountLockedApi'),
      );
      addToast(notice.message, 'error', undefined, notice.title);
    }
  };

  const handleToggleDislike = async (comment: Comment) => {
    if (!session) return;
    const wasDisliked = comment.isDisliked;
    const wasLiked = comment.isLiked;
    const prevLikes = comment.likes_count;
    const prevDislikes = comment.dislikes_count;
    const nextDisliked = !wasDisliked;

    setComments((prev) =>
      updateCommentInTree(prev, comment.id, (c) => ({
        ...c,
        isDisliked: nextDisliked,
        dislikes_count: Math.max(0, c.dislikes_count + (nextDisliked ? 1 : -1)),
        isLiked: nextDisliked ? false : c.isLiked,
        likes_count: nextDisliked && wasLiked ? Math.max(0, c.likes_count - 1) : c.likes_count,
      }))
    );

    try {
      await socialApi.commentDislike(comment.id, nextDisliked);
    } catch (err) {
      console.error('Error toggling comment dislike:', err);
      setComments((prev) =>
        updateCommentInTree(prev, comment.id, (c) => ({
          ...c,
          isDisliked: wasDisliked,
          dislikes_count: prevDislikes,
          isLiked: wasLiked,
          likes_count: prevLikes,
        }))
      );
      const notice = describeSocialNotice(
        err,
        t('errorGeneric') || 'Não foi possível actualizar a reação. Tente novamente.',
        t('accountLockedApi'),
      );
      addToast(notice.message, 'error', undefined, notice.title);
    }
  };

  const handleTranslateComment = (text: string) => {
    const encoded = encodeURIComponent(text.replace(/<[^>]*>/g, ''));
    openSafeExternalUrl(`https://translate.google.com/?sl=auto&tl=${language}&text=${encoded}&op=translate`);
  };

  // Emoji goes into whichever box is active: the open reply row if replying,
  // otherwise the main compose box at the bottom.
  const insertEmoji = (emoji: string) => {
    if (replyingTo) setReplyText((prev) => prev + emoji);
    else setNewComment((prev) => prev + emoji);
  };

  const clearMentionSuggest = useCallback(() => {
    setMentionField(null);
    setMentionSuggest([]);
  }, []);

  const sendVoiceComment = async (parentId: string | null) => {
    if (!voice.audioBlob || audioUploading) return;
    setAudioUploading(true);
    try {
      const { url } = await uploadVoiceNote(voice.audioBlob);
      voice.deleteRecording();
      setAudioReady(false);
      await handleSubmit(parentId, parentId ? replyText : newComment, url);
    } catch (err: any) {
      const tooLarge = err?.message === 'VOICE_NOTE_TOO_LARGE';
      addToast(
        tooLarge
          ? `${t('errSendAudioPrefix')} ${t('voiceNoteTooLarge')}`
          : (t('errorGeneric') || 'Não foi possível enviar o áudio.'),
        'error',
      );
    } finally {
      setAudioUploading(false);
    }
  };

  const onComposeSend = () => {
    if (composeHasPayload) {
      void handleSubmit(null, newComment);
      return;
    }
    if (!audioReady) {
      setAudioReady(true);
      return;
    }
    void voice.startRecording();
  };

  const onReplySend = (parentId: string) => {
    if (replyHasPayload) {
      void handleSubmit(parentId, replyText);
      return;
    }
    if (!audioReady) {
      setAudioReady(true);
      return;
    }
    void voice.startRecording();
  };

  const mentionEmptyLabel = t('mentionNoMatch') || 'Nenhuma pessoa ou artigo com este nome';

  const rowContext: CommentRowContext = {
    session, t, language, expandedReplies, setExpandedReplies, replyingTo, setReplyingTo,
    replyText, setReplyText, onSubmit: handleSubmit,
    voice, audioUploading, onSendReplyAudio: (parentId) => { void sendVoiceComment(parentId); },
    audioReady, onReplySend,
    onDelete: handleDelete,
    onToggleLike: handleToggleLike, onToggleDislike: handleToggleDislike,
    onTranslate: handleTranslateComment, onClose,
    mentionSuggest, mentionActive, mentionField, mentionEmptyLabel, pickMention, refreshMentionSuggest,
    setReplyCaret, setMentionActive, clearMentionSuggest, highlightedCommentId,
  };

  // Always on document.body: Shorts (and any transform/overflow host) must not nest
  // this fixed sheet — vertical pans would hit the snap feed instead of the list.
  const sheet = (
    <CommentRowsContext.Provider value={rowContext}>
      <div className="fixed inset-0 z-[10000] flex flex-col justify-end sm:items-center sm:justify-center" onClick={onClose}>
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="media-frost-scrim absolute inset-0"
        />
        {/* Sheet: profile liquid glass + always-dark ink/avatars (media-frost-panel), same as
            Paths — readable in Claro / Escuro / Mono / Pink over the feed or Short. */}
        <motion.div
          initial={{ y: "100%" }}
          animate={{ y: 0 }}
          exit={{ y: "100%" }}
          transition={{ type: 'spring', damping: 28, stiffness: 320 }}
          onClick={(e) => e.stopPropagation()}
          role="dialog"
          aria-modal="true"
          aria-label={t('comments')}
          className="ui-card ui-card--flush ui-card--sheet ui-liquid-dialog ui-liquid-dialog--sheet ui-liquid--dark media-frost-panel relative flex w-full flex-col overflow-hidden sm:max-w-lg"
          style={{ height: 'min(82vh, 720px)', maxHeight: 'min(82vh, 720px)' }}
        >
          <div className="ui-sheet-head">
            <h3 className="ui-section-label">{t('comments')}</h3>
            <button
              onClick={onClose}
              aria-label={t('close')}
              className="ui-control ui-control--liquid"
            >
              <X size={18} />
            </button>
          </div>

          {threadOptions && threadOptions.length > 1 && onThreadSelect && (
            <div className="flex shrink-0 items-center gap-2 overflow-x-auto border-b border-border px-[14px] pb-2 scrollbar-hide" role="tablist" aria-label={t('stories')}>
              {threadOptions.map((option) => {
                const selected = (activeThreadId ?? postId) === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    aria-label={`${t('stories')} ${option.label}`}
                    onClick={() => onThreadSelect(option.id)}
                    className={cn(
                      "grid h-7 min-w-7 shrink-0 place-items-center rounded-full border px-2 text-xs font-bold transition-colors",
                      selected
                        ? "border-accent bg-accent text-black"
                        : "border-border bg-surface-2 text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
          )}

          {/* The list's own 14px is the sheet's inset: the card owns its padding once.
              Pages of comments arrive as this scroller nears the sentinel — never the whole thread at once.
              overscroll-contain keeps the pan on this scrollport (not the Shorts snap feed under it).
              The sentinel is durable (Notifications loaderRef pattern): [hasMore, postId] must
              observe it on first paint, before page-0 lands — mounting it only after loading
              left the observer never attached while hasMore stayed true (400+ threads stuck). */}
          <div
            ref={listRef}
            className="min-h-0 flex-1 overflow-y-auto overscroll-contain scrollbar-hide p-[14px]"
            style={{ WebkitOverflowScrolling: 'touch', touchAction: 'pan-y' }}
          >
            {loading ? (
              <CommentSkeleton />
            ) : comments.length > 0 ? (
              <div className="divide-y divide-border">
                {comments.map((comment) => (
                  <CommentItem key={comment.id} comment={comment} />
                ))}
              </div>
            ) : (
              <p className="ui-row-desc py-10 text-center">
                {t('noComments')}
              </p>
            )}
            <div ref={sentinelRef} data-comment-sentinel className="h-px w-full" aria-hidden="true" />
            {loadingMore && (
              <div className="flex justify-center py-3" role="status" aria-label={t('loading') || 'A carregar'}>
                <Loader2 size={16} className="animate-spin text-muted-foreground" />
              </div>
            )}
          </div>

          <div className="shrink-0 border-t border-border">
            <div className="flex items-center justify-center gap-1 overflow-x-auto scrollbar-hide px-[14px] pt-[10px]">
              {QUICK_REACTIONS.map((emoji) => (
                <button
                  key={emoji}
                  onClick={() => insertEmoji(emoji)}
                  className="ui-control shrink-0 text-lg"
                >
                  {emoji}
                </button>
              ))}
            </div>
            <div className="relative px-[14px] pb-[max(14px,env(safe-area-inset-bottom))] pt-[10px]">
              {/* While a reply row owns the shared recorder, keep the foot text-only. */}
              {!replyingTo && (voice.audioUrl || voice.isRecording) ? (
                <VoiceNoteComposer
                  recorder={voice}
                  isUploading={audioUploading}
                  activeOnly
                  onSend={() => { void sendVoiceComment(null); }}
                  labels={{
                    deleteRecording: t('deleteRecording') || 'Eliminar',
                    sendAudio: t('sendAudio') || t('send') || 'Enviar',
                    resume: t('resume') || 'Continuar',
                    pause: t('pause') || 'Pausa',
                    finishAndListen: t('finishAndListen') || 'Terminar',
                    cancel: t('cancel') || 'Cancelar',
                    recordAudio: t('recordAudioMessage') || 'Gravar áudio',
                  }}
                />
              ) : (
                <>
              <MentionSuggest
                open={mentionField === 'compose'}
                items={mentionSuggest}
                activeIndex={mentionActive}
                onPick={pickMention}
                label={t('mentionSomeone') || 'Mencionar'}
                emptyLabel={mentionEmptyLabel}
              />
              <div className="flex items-center gap-2">
                {/* Composer has no viewer avatar — only the field + send (owner, 2026-12-15). */}
                <input
                  type="text"
                  value={newComment}
                  onChange={(e) => {
                    const value = e.target.value;
                    const caret = e.target.selectionStart ?? value.length;
                    setNewComment(value);
                    setComposeCaret(caret);
                    refreshMentionSuggest(value, caret, 'compose');
                  }}
                  onSelect={(e) => {
                    const caret = e.currentTarget.selectionStart ?? 0;
                    setComposeCaret(caret);
                    refreshMentionSuggest(newComment, caret, 'compose');
                  }}
                  onBlur={() => clearMentionSuggest()}
                  placeholder={t('writeComment')}
                  className="ui-input min-w-0 flex-1"
                  onKeyDown={(e) => {
                    if (mentionField === 'compose' && mentionSuggest.length > 0) {
                      if (e.key === 'ArrowDown') {
                        e.preventDefault();
                        setMentionActive((i) => Math.min(i + 1, mentionSuggest.length - 1));
                        return;
                      }
                      if (e.key === 'ArrowUp') {
                        e.preventDefault();
                        setMentionActive((i) => Math.max(i - 1, 0));
                        return;
                      }
                      if (e.key === 'Enter' || e.key === 'Tab') {
                        e.preventDefault();
                        pickMention(mentionSuggest[mentionActive] ?? mentionSuggest[0]);
                        return;
                      }
                      if (e.key === 'Escape') {
                        e.preventDefault();
                        clearMentionSuggest();
                        return;
                      }
                    }
                    if (e.key === 'Enter') handleSubmit(null, newComment);
                  }}
                />
                <button
                  type="button"
                  onClick={onComposeSend}
                  disabled={audioUploading}
                  aria-label={showComposeAudio ? (t('recordAudioMessage') || t('send')) : t('send')}
                  title={showComposeAudio ? (t('recordAudioMessage') || t('send')) : t('send')}
                  className="ui-control ui-control--primary disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {audioUploading
                    ? <Loader2 size={18} className="animate-spin" />
                    : showComposeAudio
                      ? <Mic size={18} />
                      : <Send size={18} />}
                </button>
              </div>
                </>
              )}
            </div>
          </div>
        </motion.div>
      </div>
    </CommentRowsContext.Provider>
  );

  if (typeof document === 'undefined') return sheet;
  return createPortal(sheet, document.body);
};
