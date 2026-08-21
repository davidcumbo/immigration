import React, { useState, useEffect } from 'react';
import { supabase } from '../lib/supabase';
import { Session } from '@supabase/supabase-js';
import { Send, Heart, X } from 'lucide-react';
import { motion } from 'motion/react';
import { Avatar } from './Avatar';
import { useLanguage } from '../lib/LanguageContext';
import { cn, formatRelativeTime } from '../lib/utils';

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
}

interface CommentSectionProps {
  postId: string;
  session: Session | null;
  onClose: () => void;
  /** Uses the journey-specific social tables while keeping the same comment-sheet UI. */
  resourceType?: 'post' | 'journey';
  /** Lets the post card keep its own comment count in step the moment an add/delete lands, without waiting on a refetch. */
  onCommentCountChange?: (delta: number) => void;
}

// Beyond this, deeper replies stop indenting further and render flush with
// this level instead of continuing to eat into the sheet's width.
const MAX_INDENT_DEPTH = 4;

const QUICK_REACTIONS = ['❤️', '🙌', '🔥', '👏', '😢', '😍', '😮', '😂'];

// Total node count of a reply subtree — parent_id cascades ON DELETE, so
// deleting a comment with replies removes all of them too, and the count
// decrement handed up to the post card must match that.
function countCommentTree(nodes: Comment[]): number {
  return nodes.reduce((sum, n) => sum + 1 + countCommentTree(n.replies || []), 0);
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

export const CommentSection: React.FC<CommentSectionProps> = ({ postId, session, onClose, resourceType = 'post', onCommentCountChange }) => {
  const [comments, setComments] = useState<Comment[]>([]);
  const [newComment, setNewComment] = useState('');
  const [replyText, setReplyText] = useState('');
  const [replyingTo, setReplyingTo] = useState<string | null>(null);
  const [expandedReplies, setExpandedReplies] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const { t, language } = useLanguage();
  const isJourney = resourceType === 'journey';
  const commentsTable = isJourney ? 'turismo_journey_comments' : 'comments';
  const commentLikesTable = isJourney ? 'turismo_journey_comment_likes' : 'comment_likes';
  const resourceColumn = isJourney ? 'journey_id' : 'post_id';

  useEffect(() => {
    fetchComments();
  }, [postId, resourceType]);

  const fetchComments = async () => {
    try {
      setLoading(true);
      const { data, error } = await (supabase as any)
        .from(commentsTable)
        .select(`
          *,
          author:profiles(full_name, avatar_url)
        `)
        .eq(resourceColumn, postId)
        .order('created_at', { ascending: true });

      if (error) throw error;
      const commentRows = data || [];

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

      setComments(rootComments);
    } catch (err) {
      console.error('Error fetching comments:', err);
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (parentId: string | null, content: string) => {
    if (!session || !content.trim()) return;

    try {
      const { error } = await (supabase as any)
        .from(commentsTable)
        .insert({
          [resourceColumn]: postId,
          author_id: session.user.id,
          parent_id: parentId,
          content,
        });

      if (error) throw error;

      if (parentId) {
        setReplyText('');
        setReplyingTo(null);
        setExpandedReplies((prev) => new Set(prev).add(parentId));
      } else {
        setNewComment('');
      }
      onCommentCountChange?.(1);
      fetchComments();
    } catch (err) {
      console.error('Error posting comment:', err);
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
      const { error } = await (supabase as any)
        .from(commentsTable)
        .delete()
        .eq('id', commentId)
        .eq('author_id', session.user.id);

      if (error) throw error;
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
      if (wasLiked) {
        const { error } = await (supabase as any)
          .from(commentLikesTable)
          .delete()
          .eq('comment_id', comment.id)
          .eq('author_id', session.user.id);
        if (error) throw error;
      } else {
        const { error } = await (supabase as any)
          .from(commentLikesTable)
          .insert({ comment_id: comment.id, author_id: session.user.id });
        if (error) {
          if (error.code === '23505') return; // already liked — optimistic state is already correct
          throw error;
        }
      }
    } catch (err) {
      console.error('Error toggling comment like:', err);
      setComments((prev) =>
        updateCommentInTree(prev, comment.id, (c) => ({ ...c, isLiked: wasLiked, likes_count: prevCount }))
      );
    }
  };

  const handleTranslateComment = (text: string) => {
    const encoded = encodeURIComponent(text.replace(/<[^>]*>/g, ''));
    window.open(`https://translate.google.com/?sl=auto&tl=${language}&text=${encoded}&op=translate`, '_blank', 'noopener,noreferrer');
  };

  // Emoji goes into whichever box is active: the open reply row if replying,
  // otherwise the main compose box at the bottom.
  const insertEmoji = (emoji: string) => {
    if (replyingTo) setReplyText((prev) => prev + emoji);
    else setNewComment((prev) => prev + emoji);
  };

  const CommentItem: React.FC<{ comment: Comment; depth?: number }> = ({ comment, depth = 0 }) => {
    const replyCount = comment.replies?.length || 0;
    const expanded = expandedReplies.has(comment.id);

    return (
      <div className={cn("py-3", depth > 0 && depth <= MAX_INDENT_DEPTH && "ml-9 pl-3 border-l border-border")}>
        <div className="flex gap-3">
          <div className="w-8 h-8 rounded-full overflow-hidden border border-border bg-surface-2 shrink-0">
            <Avatar src={comment.author.avatar_url} className="w-full h-full" />
          </div>
          {/* min-w-0: without it, a flex child won't shrink below its content's
              intrinsic width — a long unbroken string (or just deep nesting)
              was pushing the sheet wider than its column and getting clipped. */}
          <div className="flex-1 min-w-0">
            <p className="text-sm text-foreground leading-snug break-words whitespace-pre-wrap">
              <span className="font-semibold mr-1.5">{comment.author.full_name}</span>
              {comment.content}
            </p>
            <div className="flex items-center gap-3 mt-1.5">
              <span className="text-xs font-semibold text-muted-foreground">
                {formatRelativeTime(comment.created_at, language)}
              </span>
              <button
                onClick={() => { setReplyingTo(comment.id); setReplyText(''); }}
                className="text-xs font-semibold text-muted-foreground hover:text-foreground transition-colors"
              >
                {t('reply')}
              </button>
              <button
                onClick={() => handleTranslateComment(comment.content)}
                className="text-xs font-semibold text-muted-foreground hover:text-foreground transition-colors"
              >
                {t('viewTranslation')}
              </button>
              {session?.user.id === comment.author_id && (
                <button
                  onClick={() => handleDelete(comment.id)}
                  className="text-xs font-semibold text-muted-foreground hover:text-accent transition-colors"
                >
                  {t('delete')}
                </button>
              )}
            </div>

            {replyingTo === comment.id && (
              <div className="mt-2.5 flex gap-2">
                <input
                  type="text"
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  placeholder={t('writeReply')}
                  className="flex-1 bg-surface-2 border border-border rounded-full px-4 py-1.5 text-xs focus:outline-none focus:border-accent/50 transition-all text-foreground placeholder-muted-foreground/60 font-semibold"
                  onKeyDown={(e) => e.key === 'Enter' && handleSubmit(comment.id, replyText)}
                  autoFocus
                />
                <button
                  onClick={() => handleSubmit(comment.id, replyText)}
                  disabled={!replyText.trim()}
                  className="p-2 bg-accent text-accent-foreground border border-accent rounded-full hover:opacity-90 transition-all disabled:opacity-50 disabled:cursor-not-allowed shrink-0"
                >
                  <Send size={14} />
                </button>
                <button
                  onClick={() => { setReplyingTo(null); setReplyText(''); }}
                  className="text-xs font-semibold text-muted-foreground hover:text-foreground transition-colors shrink-0"
                >
                  {t('cancel')}
                </button>
              </div>
            )}

            {replyCount > 0 && !expanded && (
              <button
                onClick={() => setExpandedReplies((prev) => new Set(prev).add(comment.id))}
                className="flex items-center gap-2 mt-2.5 text-xs font-semibold text-muted-foreground hover:text-foreground transition-colors"
              >
                <span className="w-6 h-px bg-border" />
                {t('viewMoreReplies')} {replyCount} {replyCount === 1 ? t('replySingular') : t('repliesPlural')}
              </button>
            )}

            {replyCount > 0 && expanded && (
              <>
                <div className="mt-1">
                  {comment.replies!.map((reply) => (
                    <CommentItem key={reply.id} comment={reply} depth={depth + 1} />
                  ))}
                </div>
                <button
                  onClick={() => setExpandedReplies((prev) => { const next = new Set(prev); next.delete(comment.id); return next; })}
                  className="flex items-center gap-2 text-xs font-semibold text-muted-foreground hover:text-foreground transition-colors"
                >
                  <span className="w-6 h-px bg-border" />
                  {t('hideReplies')}
                </button>
              </>
            )}
          </div>

          <button
            onClick={() => handleToggleLike(comment)}
            className="shrink-0 flex flex-col items-center gap-1 pt-0.5 w-6"
          >
            <Heart size={13} className={cn("transition-colors", comment.isLiked ? "fill-accent text-accent" : "text-muted-foreground")} />
            {comment.likes_count > 0 && (
              <span className="text-[11px] font-semibold text-muted-foreground">{comment.likes_count}</span>
            )}
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="fixed inset-0 z-[10000] flex flex-col justify-end sm:items-center sm:justify-center" onClick={onClose}>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="absolute inset-0 bg-black/70 backdrop-blur-sm"
      />
      <motion.div
        initial={{ y: "100%" }}
        animate={{ y: 0 }}
        exit={{ y: "100%" }}
        transition={{ type: 'spring', damping: 28, stiffness: 320 }}
        onClick={(e) => e.stopPropagation()}
        className="relative w-full sm:max-w-lg bg-surface border-t sm:border border-border rounded-t-sm sm:rounded-sm overflow-hidden flex flex-col"
        style={{ height: 'min(82vh, 720px)' }}
      >
        {/* Header: drag handle (mobile) + centered title, matching Instagram's
            comment sheet chrome but in the platform's own surface/border tokens. */}
        <div className="shrink-0 pt-2 pb-3 border-b border-border relative">
          <div className="w-10 h-1 bg-border rounded-full mx-auto mb-3 sm:hidden" />
          <h3 className="text-sm font-semibold text-foreground text-center">{t('comments')}</h3>
          <button
            onClick={onClose}
            className="absolute right-3 top-2 p-1.5 text-muted-foreground hover:text-foreground hover:bg-surface-2 rounded-sm transition-colors"
          >
            <X size={18} />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto scrollbar-hide px-4">
          {loading ? (
            <div className="flex justify-center py-8">
              <div className="w-5 h-5 border-2 border-accent border-t-transparent rounded-full animate-spin" />
            </div>
          ) : comments.length > 0 ? (
            <div className="divide-y divide-border/60">
              {comments.map((comment) => (
                <CommentItem key={comment.id} comment={comment} />
              ))}
            </div>
          ) : (
            <p className="text-center text-sm font-semibold text-muted-foreground py-10">
              {t('noComments')}
            </p>
          )}
        </div>

        <div className="shrink-0 border-t border-border">
          <div className="flex items-center gap-1 px-3 py-2 overflow-x-auto scrollbar-hide">
            {QUICK_REACTIONS.map((emoji) => (
              <button
                key={emoji}
                onClick={() => insertEmoji(emoji)}
                className="shrink-0 text-lg p-1.5 hover:scale-125 transition-transform"
              >
                {emoji}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2 px-4 py-3">
            <div className="w-8 h-8 rounded-full overflow-hidden border border-border bg-surface-2 shrink-0">
              <Avatar src={session?.user.user_metadata.avatar_url} className="w-full h-full" />
            </div>
            <input
              type="text"
              value={newComment}
              onChange={(e) => setNewComment(e.target.value)}
              placeholder={t('writeComment')}
              className="flex-1 bg-surface-2 border border-border rounded-full px-4 py-2 text-sm focus:outline-none focus:border-accent/50 transition-all text-foreground placeholder-muted-foreground/60 font-semibold"
              onKeyDown={(e) => e.key === 'Enter' && handleSubmit(null, newComment)}
            />
            <button
              onClick={() => handleSubmit(null, newComment)}
              disabled={!newComment.trim()}
              className="p-2 bg-accent text-accent-foreground border border-accent rounded-full hover:opacity-90 transition-all disabled:opacity-50 disabled:cursor-not-allowed shrink-0"
            >
              <Send size={18} />
            </button>
          </div>
        </div>
      </motion.div>
    </div>
  );
};
