import React, { useState, useEffect } from 'react';
import { supabase } from '../lib/supabase';
import { Session } from '@supabase/supabase-js';
import { Send, Reply, Trash2, User } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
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
  author: {
    full_name: string;
    avatar_url: string;
  };
  replies?: Comment[];
}

interface CommentSectionProps {
  postId: string;
  session: Session | null;
  /** Lets the post card keep its own comment count in step the moment a delete lands, without waiting on a refetch. */
  onCommentCountChange?: (delta: number) => void;
}

// Beyond this, deeper replies stop indenting further and render flush with
// this level instead of continuing to eat into the card's width.
const MAX_INDENT_DEPTH = 4;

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

export const CommentSection: React.FC<CommentSectionProps> = ({ postId, session, onCommentCountChange }) => {
  const [comments, setComments] = useState<Comment[]>([]);
  const [newComment, setNewComment] = useState('');
  const [replyText, setReplyText] = useState('');
  const [replyingTo, setReplyingTo] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const { t, language } = useLanguage();

  useEffect(() => {
    fetchComments();
  }, [postId]);

  const fetchComments = async () => {
    try {
      setLoading(true);
      const { data, error } = await supabase
        .from('comments')
        .select(`
          *,
          author:profiles(full_name, avatar_url)
        `)
        .eq('post_id', postId)
        .order('created_at', { ascending: true });

      if (error) throw error;

      // Organizar comentários em árvore (aninhados)
      const commentMap = new Map<string, Comment>();
      const rootComments: Comment[] = [];

      data.forEach((comment: any) => {
        const c = { ...comment, replies: [] };
        commentMap.set(c.id, c);
      });

      data.forEach((comment: any) => {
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
      const { error } = await supabase
        .from('comments')
        .insert({
          post_id: postId,
          author_id: session.user.id,
          parent_id: parentId,
          content,
        });

      if (error) throw error;

      if (parentId) {
        setReplyText('');
        setReplyingTo(null);
      } else {
        setNewComment('');
      }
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
      const { error } = await supabase
        .from('comments')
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

  const CommentItem: React.FC<{ comment: Comment; depth?: number }> = ({ comment, depth = 0 }) => (
    // Indentation stops compounding past MAX_INDENT_DEPTH — otherwise a long
    // reply chain (each level's ml-8+pl-4 nested inside the last) eventually
    // squeezes the card down to nothing on narrower screens.
    <div className={cn("mb-4", depth > 0 && depth <= MAX_INDENT_DEPTH && "ml-8 border-l border-border pl-4")}>
      <div className="flex gap-3">
        <div className="w-8 h-8 rounded-full overflow-hidden border border-border bg-surface-2 shrink-0">
          <Avatar src={comment.author.avatar_url} className="w-full h-full" />
        </div>
        {/* min-w-0: without it, a flex child won't shrink below its content's
            intrinsic width — a long unbroken string (or just deep nesting)
            was pushing the card wider than its column and getting clipped by
            the page edge instead of wrapping. */}
        <div className="flex-1 min-w-0">
          <div className="bg-surface-2 border border-border rounded-sm p-3">
            <div className="flex items-center justify-between gap-2 mb-1">
              <span className="text-sm font-semibold text-foreground truncate min-w-0">{comment.author.full_name}</span>
              <span className="text-xs font-bold text-muted-foreground shrink-0">
                {formatRelativeTime(comment.created_at, language)}
              </span>
            </div>
            <p className="text-sm font-semibold text-foreground break-words whitespace-pre-wrap">{comment.content}</p>
          </div>
          <div className="flex items-center gap-4 mt-1.5 ml-1">
            <button
              onClick={() => { setReplyingTo(comment.id); setReplyText(''); }}
              className="text-xs font-bold text-muted-foreground hover:text-foreground flex items-center gap-1 transition-colors"
            >
              <Reply size={12} /> {t('reply') || 'Responder'}
            </button>
            {session?.user.id === comment.author_id && (
              <button
                onClick={() => handleDelete(comment.id)}
                className="text-xs font-bold text-muted-foreground hover:text-accent flex items-center gap-1 transition-colors"
              >
                <Trash2 size={12} /> {t('delete') || 'Excluir'}
              </button>
            )}
          </div>

          {replyingTo === comment.id && (
            <div className="mt-3 flex gap-2">
              <input
                type="text"
                value={replyText}
                onChange={(e) => setReplyText(e.target.value)}
                placeholder={t('writeReply')}
                className="flex-1 bg-surface border border-border rounded-sm px-4 py-1.5 text-xs focus:outline-none focus:border-accent/50 transition-all text-foreground placeholder-muted-foreground/60 font-semibold"
                onKeyDown={(e) => e.key === 'Enter' && handleSubmit(comment.id, replyText)}
                autoFocus
              />
              <button
                onClick={() => handleSubmit(comment.id, replyText)}
                disabled={!replyText.trim()}
                className="p-2 bg-accent text-accent-foreground border border-accent rounded-sm hover:opacity-90 transition-all disabled:opacity-50 disabled:cursor-not-allowed shrink-0"
              >
                <Send size={14} />
              </button>
              <button
                onClick={() => { setReplyingTo(null); setReplyText(''); }}
                className="text-xs font-bold text-muted-foreground hover:text-foreground transition-colors shrink-0"
              >
                {t('cancel') || 'Cancelar'}
              </button>
            </div>
          )}

          {comment.replies && comment.replies.length > 0 && (
            <div className="mt-3">
              {comment.replies.map(reply => (
                <CommentItem key={reply.id} comment={reply} depth={depth + 1} />
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <div className="px-4 py-4 border-t border-border">
      <div className="mb-6 flex gap-3">
        <div className="w-8 h-8 rounded-full overflow-hidden border border-border bg-surface-2 shrink-0">
          <Avatar src={session?.user.user_metadata.avatar_url} className="w-full h-full" />
        </div>
        <div className="flex-1 flex gap-2">
          <input
            type="text"
            value={newComment}
            onChange={(e) => setNewComment(e.target.value)}
            placeholder={t('writeComment')}
            className="flex-1 bg-surface border border-border rounded-sm px-4 py-2 text-sm focus:outline-none focus:border-accent/50 transition-all text-foreground placeholder-muted-foreground/60 font-semibold"
            onKeyDown={(e) => e.key === 'Enter' && handleSubmit(null, newComment)}
          />
          <button
            onClick={() => handleSubmit(null, newComment)}
            disabled={!newComment.trim()}
            className="p-2 bg-accent text-accent-foreground border border-accent rounded-sm hover:opacity-90 transition-all disabled:opacity-50 disabled:cursor-not-allowed shrink-0"
          >
            <Send size={18} />
          </button>
        </div>
      </div>

      {loading ? (
        <div className="flex justify-center py-4">
          <div className="w-5 h-5 border-2 border-accent border-t-transparent rounded-full animate-spin" />
        </div>
      ) : (
        <div className="space-y-4">
          {comments.length > 0 ? (
            comments.map(comment => (
              <CommentItem key={comment.id} comment={comment} />
            ))
          ) : (
            <p className="text-center text-sm font-semibold text-muted-foreground py-6">
              {t('noComments')}
            </p>
          )}
        </div>
      )}
    </div>
  );
};
