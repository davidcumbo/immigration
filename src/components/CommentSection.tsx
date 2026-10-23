import React, { useState, useEffect, useRef } from 'react';
import { openSafeExternalUrl } from '../lib/openSafeExternalUrl';
import { supabase } from '../lib/supabase';
import { commentApi, socialApi, describeSocialError } from '../lib/socialApi';
import { fetchStoryComments } from '../lib/storyCommentsClient';
import { freshAccessToken } from '../lib/freshAccessToken';
import { Session } from '@supabase/supabase-js';
import { Send, Heart, X } from 'lucide-react';
import { motion } from 'motion/react';
import { Avatar } from './Avatar';
import { CommentSkeleton } from './ui/Skeleton';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { cn, formatRelativeTime } from '../lib/utils';
import { QUICK_REACTIONS } from '../lib/quickReactions';

interface Comment {
  id: string;
  post_id: string;
  author_id: string;
  parent_id: string | null;
  content: string;
  created_at: string;
  likes_count: number;
  isLiked: boolean;
  author: {
    full_name: string;
    avatar_url: string;
  };
  replies?: Comment[];
  /**
   * Set only on a comment this tab itself just submitted, before the server
   * has confirmed it. Never written by fetchComments — a row read back from
   * the database is by definition no longer pending. Never persisted: this is
   * local render-only state on an in-memory tree, not a query result.
   */
  pending?: boolean;
}

interface CommentSectionProps {
  postId: string;
  session: Session | null;
  onClose: () => void;
  /**
   * Which entity the thread hangs off. 'journey' swaps to the journey-specific social
   * tables; 'short' and 'story' stay on public.comments and target their own nullable
   * column (short_id / story_id) instead of post_id. The UI is identical for all four —
   * 'story' only differs in HOW it reads the thread (see fetchComments below).
   */
  resourceType?: 'post' | 'journey' | 'short' | 'story';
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
}


// Total node count of a reply subtree — parent_id cascades ON DELETE, so
// deleting a comment with replies removes all of them too, and the count
// decrement handed up to the post card must match that.
function countCommentTree(nodes: Comment[]): number {
  return nodes.reduce((sum, n) => sum + 1 + countCommentTree(n.replies || []), 0);
}

// Instagram keeps a conversation visually shallow even when people reply to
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
  onSubmit: (parentId: string | null, content: string) => unknown;
  onDelete: (commentId: string) => unknown;
  onToggleLike: (comment: Comment) => unknown;
  onTranslate: (text: string) => void;
}

const CommentRowsContext = React.createContext<CommentRowContext | null>(null);

const CommentItem: React.FC<{ comment: Comment; isReply?: boolean }> = ({ comment, isReply = false }) => {
  const row = React.useContext(CommentRowsContext);
  if (!row) return null;
  const {
    session, t, language, expandedReplies, setExpandedReplies, replyingTo, setReplyingTo,
    replyText, setReplyText, onSubmit, onDelete, onToggleLike, onTranslate,
  } = row;
  const flattenedReplies = isReply ? [] : flattenCommentTree(comment.replies || []);
  const replyCount = flattenedReplies.length;
  const expanded = expandedReplies.has(comment.id);

  return (
    // A list inside a card is rows: the sheet is the only frame and a hairline
    // (`divide-y` on the list) separates threads. The list's own 14px padding is the
    // inset, so the first and last thread add none.
    <div className={cn(isReply ? "py-2" : "py-[14px] first:pt-0 last:pb-0", comment.pending && "opacity-60")}>
      <div className={cn("flex", isReply ? "gap-2.5" : "gap-3")}>
        <div
          className={cn(
            "shrink-0 overflow-hidden rounded-full border border-border bg-surface-2",
            isReply ? "h-7 w-7" : "h-8 w-8"
          )}
        >
          <Avatar src={comment.author.avatar_url} className="w-full h-full" />
        </div>
        {/* min-w-0: without it, a flex child won't shrink below its content's
            intrinsic width — a long unbroken string (or just deep nesting)
            was pushing the sheet wider than its column and getting clipped. */}
        <div className="flex-1 min-w-0">
          {/* What the reader wrote is content, so it is the 15px/500 row title and is
              never uppercased; only the author's name inside it is heavier. */}
          <p className="ui-row-title break-words whitespace-pre-wrap">
            {/* A real space, not a margin: with only a margin the name and the first
                word are one unbreakable run, so a comment that opens with a long link
                pushed the name's own words onto separate lines ("Janeth" / "Bekombe
                https://…"). */}
            <span className="font-semibold">{comment.author.full_name}</span>{' '}
            {comment.content}
          </p>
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
                <button
                  onClick={() => onTranslate(comment.content)}
                  className="text-xs font-semibold text-muted-foreground transition-colors hover:text-foreground"
                >
                  {t('viewTranslation')}
                </button>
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

          {replyingTo === comment.id && (
            <div className="mt-2.5 flex items-center gap-2">
              <input
                type="text"
                value={replyText}
                onChange={(e) => setReplyText(e.target.value)}
                placeholder={t('writeReply')}
                className="ui-input min-w-0 flex-1"
                onKeyDown={(e) => e.key === 'Enter' && onSubmit(comment.id, replyText)}
                autoFocus
              />
              <button
                onClick={() => onSubmit(comment.id, replyText)}
                disabled={!replyText.trim()}
                aria-label={t('send')}
                className="ui-control ui-control--primary disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Send size={18} />
              </button>
              <button
                onClick={() => { setReplyingTo(null); setReplyText(''); }}
                aria-label={t('cancel')}
                className="ui-control"
              >
                <X size={18} />
              </button>
            </div>
          )}

        </div>

        {/* The same 38px icon-and-count control the post's own action bar uses. */}
        <button
          onClick={() => onToggleLike(comment)}
          aria-pressed={comment.isLiked}
          aria-label={t('like') || 'Gostar'}
          className="-mt-2 inline-flex h-[38px] shrink-0 items-center gap-1.5 self-start rounded-full px-2 text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground"
        >
          <Heart size={18} className={cn("transition-colors", comment.isLiked && "fill-accent text-accent")} />
          {comment.likes_count > 0 && (
            <span className="text-[13px] font-semibold tabular-nums">{comment.likes_count}</span>
          )}
        </button>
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

export const CommentSection: React.FC<CommentSectionProps> = ({ postId, session, onClose, resourceType = 'post', onCommentCountChange, threadOptions, activeThreadId, onThreadSelect, glass = false }) => {
  const [comments, setComments] = useState<Comment[]>([]);
  const [newComment, setNewComment] = useState('');
  const [replyText, setReplyText] = useState('');
  const [replyingTo, setReplyingTo] = useState<string | null>(null);
  const [expandedReplies, setExpandedReplies] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const { t, language } = useLanguage();
  const { addToast } = useToast();
  const fetchRequestRef = useRef(0);
  const isJourney = resourceType === 'journey';
  // Shorts reuse this table outright: public.comments gained a nullable short_id
  // alongside post_id (the same polymorphic shape reports/saved_items already use), so
  // threading, comment_likes and this whole sheet work unchanged. Only the target column
  // differs.
  const commentsTable = isJourney ? 'turismo_journey_comments' : 'comments';
  const commentLikesTable = isJourney ? 'turismo_journey_comment_likes' : 'comment_likes';
  const resourceColumn = isJourney
    ? 'journey_id'
    : resourceType === 'short'
      ? 'short_id'
      : resourceType === 'story'
        ? 'story_id'
        : 'post_id';

  useEffect(() => {
    const requestId = ++fetchRequestRef.current;
    setComments([]);
    setLoading(true);
    void fetchComments(requestId);
    return () => {
      if (fetchRequestRef.current === requestId) fetchRequestRef.current += 1;
    };
  }, [postId, resourceType]);

  const fetchComments = async (requestId: number) => {
    try {
      setLoading(true);
      let commentRows: any[];

      if (resourceType === 'story') {
        // The one thread read through the cached Worker route instead of a direct
        // Supabase select — see storyCommentsClient.ts's header for why a story's
        // comments specifically are worth fronting with a cache. No session, no
        // comments: story reads have never had an anonymous grant. The token is the one
        // supabase-js holds now (lib/freshAccessToken.ts), not React state's expired copy.
        const token = session ? await freshAccessToken(session.user.id) : null;
        const rows = token ? await fetchStoryComments(postId, token) : null;
        commentRows = (rows ?? []).map((r) => ({
          id: r.id,
          post_id: postId,
          author_id: r.author_id,
          parent_id: r.parent_id,
          content: r.content,
          created_at: r.created_at,
          likes_count: r.likes_count,
          author: { full_name: r.full_name ?? '', avatar_url: r.avatar_url ?? '' },
        }));
      } else {
        const { data, error } = await (supabase as any)
          .from(commentsTable)
          .select(`
            *,
            author:profiles(full_name, avatar_url)
          `)
          .eq(resourceColumn, postId)
          .order('created_at', { ascending: true });

        if (error) throw error;
        commentRows = data || [];
      }

      // Batched "did I like this comment?" — one query for the whole thread
      // instead of one per comment, same pattern the feed uses for post likes.
      let likedIds = new Set<string>();
      if (session && commentRows.length > 0) {
        const { data: myLikes } = await (supabase as any)
          .from(commentLikesTable)
          .select('comment_id')
          .eq('author_id', session.user.id)
          .in('comment_id', commentRows.map((c: any) => c.id));
        likedIds = new Set((myLikes || []).map((l: any) => l.comment_id));
      }

      // Organizar comentários em árvore (aninhados)
      const commentMap = new Map<string, Comment>();
      const rootComments: Comment[] = [];

      commentRows.forEach((comment: any) => {
        const c: Comment = { ...comment, likes_count: comment.likes_count || 0, isLiked: likedIds.has(comment.id), replies: [] };
        commentMap.set(c.id, c);
      });

      commentRows.forEach((comment: any) => {
        const c = commentMap.get(comment.id)!;
        if (c.parent_id && commentMap.has(c.parent_id)) {
          commentMap.get(c.parent_id)!.replies!.push(c);
        } else {
          rootComments.push(c);
        }
      });

      if (fetchRequestRef.current === requestId) setComments(rootComments);
    } catch (err) {
      console.error('Error fetching comments:', err);
    } finally {
      if (fetchRequestRef.current === requestId) setLoading(false);
    }
  };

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
  const handleSubmit = async (parentId: string | null, content: string) => {
    if (!session || !content.trim()) return;

    const tempId = crypto.randomUUID();
    const optimisticComment: Comment = {
      id: tempId,
      post_id: postId,
      author_id: session.user.id,
      parent_id: parentId,
      content,
      created_at: new Date().toISOString(),
      likes_count: 0,
      isLiked: false,
      author: {
        full_name: session.user.user_metadata?.full_name || t('userSingular') || '',
        avatar_url: session.user.user_metadata?.avatar_url || '',
      },
      replies: [],
      pending: true,
    };

    setComments((prev) =>
      parentId
        ? updateCommentInTree(prev, parentId, (c) => ({ ...c, replies: [...(c.replies || []), optimisticComment] }))
        : [...prev, optimisticComment]
    );
    onCommentCountChange?.(1);

    if (parentId) {
      setReplyText('');
      setReplyingTo(null);
      setExpandedReplies((prev) => new Set(prev).add(parentId));
    } else {
      setNewComment('');
    }

    try {
      const data = isJourney
        ? await commentApi.createOnJourney(tempId, postId, parentId, content)
        : resourceType === 'short'
          ? await commentApi.createOnShort(tempId, postId, parentId, content)
          : resourceType === 'story'
            ? await commentApi.createOnStory(tempId, postId, parentId, content)
            : await commentApi.createOnPost(tempId, postId, parentId, content);

      setComments((prev) =>
        updateCommentInTree(prev, tempId, (c) => ({
          ...c,
          pending: false,
          created_at: data?.created_at ?? c.created_at,
        }))
      );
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
        setReplyText(content);
      } else {
        setNewComment(content);
      }
      addToast(
        describeSocialError(err, t('errorGeneric') || 'Não foi possível publicar o comentário. Tente novamente.', t('accountLockedApi')),
        'error',
      );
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
      if (isJourney) await commentApi.deleteOnJourney(commentId);
      else await commentApi.deleteOnPostOrShort(commentId);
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
    const prevCount = comment.likes_count;

    setComments((prev) =>
      updateCommentInTree(prev, comment.id, (c) => ({
        ...c,
        isLiked: !wasLiked,
        likes_count: Math.max(0, c.likes_count + (wasLiked ? -1 : 1)),
      }))
    );

    try {
      if (isJourney) await socialApi.journeyCommentLike(comment.id, !wasLiked);
      else await socialApi.commentLike(comment.id, !wasLiked);
    } catch (err) {
      console.error('Error toggling comment like:', err);
      setComments((prev) =>
        updateCommentInTree(prev, comment.id, (c) => ({ ...c, isLiked: wasLiked, likes_count: prevCount }))
      );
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

  const rowContext: CommentRowContext = {
    session, t, language, expandedReplies, setExpandedReplies, replyingTo, setReplyingTo,
    replyText, setReplyText, onSubmit: handleSubmit, onDelete: handleDelete,
    onToggleLike: handleToggleLike, onTranslate: handleTranslateComment,
  };

  return (
    <CommentRowsContext.Provider value={rowContext}>
      <div className="fixed inset-0 z-[10000] flex flex-col justify-end sm:items-center sm:justify-center" onClick={onClose}>
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="absolute inset-0 bg-black/70 backdrop-blur-sm"
        />
        {/* The sheet is the platform's liquid card (`ui-liquid-dialog`, surface.css) for every
            caller now — the owner asked for all modals in liquid, the comments first: the
            card's 14px radius, the liquid material, the contour on the true edge, top corners
            only on a phone where it meets the screen edge (`--sheet`). The dimmed page behind
            is the sibling above, so the glass sees it. */}
        <motion.div
          initial={{ y: "100%" }}
          animate={{ y: 0 }}
          exit={{ y: "100%" }}
          transition={{ type: 'spring', damping: 28, stiffness: 320 }}
          onClick={(e) => e.stopPropagation()}
          role="dialog"
          aria-modal="true"
          aria-label={t('comments')}
          className="ui-card ui-card--flush ui-card--sheet ui-liquid-dialog ui-liquid-dialog--sheet relative flex w-full flex-col sm:max-w-lg"
          style={{ height: 'min(82vh, 720px)' }}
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

          {/* The list's own 14px is the sheet's inset: the card owns its padding once. */}
          <div className="flex-1 min-h-0 overflow-y-auto scrollbar-hide p-[14px]">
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
          </div>

          <div className="shrink-0 border-t border-border">
            <div className="flex items-center gap-1 overflow-x-auto scrollbar-hide px-[14px] pt-[10px]">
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
            <div className="flex items-center gap-2 px-[14px] pb-[max(14px,env(safe-area-inset-bottom))] pt-[10px]">
              <div className="h-8 w-8 shrink-0 overflow-hidden rounded-full border border-border bg-surface-2">
                <Avatar src={session?.user.user_metadata.avatar_url} className="w-full h-full" />
              </div>
              <input
                type="text"
                value={newComment}
                onChange={(e) => setNewComment(e.target.value)}
                placeholder={t('writeComment')}
                className="ui-input min-w-0 flex-1"
                onKeyDown={(e) => e.key === 'Enter' && handleSubmit(null, newComment)}
              />
              <button
                onClick={() => handleSubmit(null, newComment)}
                disabled={!newComment.trim()}
                aria-label={t('send')}
                className="ui-control ui-control--primary disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Send size={18} />
              </button>
            </div>
          </div>
        </motion.div>
      </div>
    </CommentRowsContext.Provider>
  );
};
