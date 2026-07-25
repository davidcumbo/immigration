import React, { useState, useEffect } from 'react';
import { supabase } from '../lib/supabase';
import { Session } from '@supabase/supabase-js';
import { Send, Reply, Trash2, User } from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';
import { enUS, fr, ptBR } from 'date-fns/locale';
import { motion, AnimatePresence } from 'motion/react';
import { Avatar } from './Avatar';
import { useLanguage } from '../lib/LanguageContext';

const locales: Record<string, any> = {
  en: enUS,
  fr: fr,
  pt: ptBR
};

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
}

export const CommentSection: React.FC<CommentSectionProps> = ({ postId, session }) => {
  const [comments, setComments] = useState<Comment[]>([]);
  const [newComment, setNewComment] = useState('');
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

  const handleSubmit = async (parentId: string | null = null) => {
    if (!session || !newComment.trim()) return;

    try {
      const { error } = await supabase
        .from('comments')
        .insert({
          post_id: postId,
          author_id: session.user.id,
          parent_id: parentId,
          content: newComment,
        });

      if (error) throw error;

      setNewComment('');
      setReplyingTo(null);
      fetchComments();
    } catch (err) {
      console.error('Error posting comment:', err);
    }
  };

  const handleDelete = async (commentId: string) => {
    if (!session) return;
    try {
      const { error } = await supabase
        .from('comments')
        .delete()
        .eq('id', commentId)
        .eq('author_id', session.user.id);

      if (error) throw error;
      fetchComments();
    } catch (err) {
      console.error('Error deleting comment:', err);
    }
  };

  const CommentItem: React.FC<{ comment: Comment; depth?: number }> = ({ comment, depth = 0 }) => (
    <div className={`mb-4 ${depth > 0 ? 'ml-8 border-l border-white/10 pl-4' : ''}`}>
      <div className="flex gap-3">
        <div className="w-8 h-8 rounded-full overflow-hidden bg-secondary shrink-0">
          <Avatar src={comment.author.avatar_url} className="w-full h-full" />
        </div>
        <div className="flex-1">
          <div className="bg-card-blue p-3 rounded-2xl rounded-tl-none">
            <div className="flex items-center justify-between mb-1">
              <span className="font-bold text-xs">{comment.author.full_name}</span>
              <span className="text-[10px] text-muted-foreground">
                {formatDistanceToNow(new Date(comment.created_at), { addSuffix: true, locale: locales[language] || ptBR })}
              </span>
            </div>
            <p className="text-sm text-slate-200">{comment.content}</p>
          </div>
          <div className="flex items-center gap-4 mt-1 ml-2">
            <button 
              onClick={() => setReplyingTo(comment.id)}
              className="text-[10px] font-bold text-muted-foreground hover:text-foreground flex items-center gap-1"
            >
              <Reply size={12} /> {t('reply') || 'Responder'}
            </button>
            {session?.user.id === comment.author_id && (
              <button 
                onClick={() => handleDelete(comment.id)}
                className="text-[10px] font-bold text-muted-foreground hover:text-accent flex items-center gap-1"
              >
                <Trash2 size={12} /> {t('delete') || 'Excluir'}
              </button>
            )}
          </div>

          {replyingTo === comment.id && (
            <div className="mt-3 flex gap-2">
              <input 
                type="text"
                value={newComment}
                onChange={(e) => setNewComment(e.target.value)}
                placeholder={t('writeReply')}
                className="flex-1 bg-secondary border border-white/10 rounded-full px-4 py-1.5 text-xs focus:outline-none focus:border-accent"
                autoFocus
              />
              <button 
                onClick={() => handleSubmit(comment.id)}
                className="p-2 bg-accent text-accent-foreground rounded-full hover:bg-emerald-700 transition-colors"
              >
                <Send size={14} />
              </button>
              <button 
                onClick={() => setReplyingTo(null)}
                className="text-[10px] text-muted-foreground hover:text-foreground"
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
    <div className="px-4 py-4 border-t border-white/5 bg-black/20">
      <div className="mb-6 flex gap-3">
        <div className="w-8 h-8 rounded-full overflow-hidden bg-secondary shrink-0 text-foreground">
          <Avatar src={session?.user.user_metadata.avatar_url} className="w-full h-full" />
        </div>
        <div className="flex-1 flex gap-2">
          <input 
            type="text"
            value={newComment}
            onChange={(e) => setNewComment(e.target.value)}
            placeholder={t('writeComment')}
            className="flex-1 bg-secondary border border-white/10 rounded-full px-4 py-2 text-sm focus:outline-none focus:border-accent"
            onKeyDown={(e) => e.key === 'Enter' && handleSubmit(null)}
          />
          <button 
            onClick={() => handleSubmit(null)}
            disabled={!newComment.trim()}
            className="p-2 bg-accent text-accent-foreground rounded-full hover:bg-emerald-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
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
            <p className="text-center text-xs text-muted-foreground py-4">
              {t('noComments')}
            </p>
          )}
        </div>
      )}
    </div>
  );
};
