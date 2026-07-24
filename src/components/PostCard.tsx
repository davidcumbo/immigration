import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { MessageCircle, Share2, Bookmark, CheckCircle2, Check, Image as ImageIcon, Send, User, Volume2, VolumeX, X, Loader2, Video, MapPin, Smile, ShoppingBag, Globe, AlertCircle, Calendar } from 'lucide-react';
import { Avatar } from './Avatar';
import { motion, AnimatePresence } from 'motion/react';
import { cn, getYouTubeEmbedUrl, extractYouTubeUrl } from '../lib/utils';
import { supabase } from '../lib/supabase';
import { sanitizeHtml } from '../lib/sanitize';
import { Session } from '@supabase/supabase-js';
import { useNavigate } from 'react-router-dom';
import { useLanguage } from '../lib/LanguageContext';
import { useBooking } from '../lib/BookingContext';
import { CommentSection } from './CommentSection';
import { ShareMenu } from './ShareMenu';
import { formatDistanceToNow } from 'date-fns';
import { ptBR } from 'date-fns/locale';

export interface PostProps {
  id: string;
  type?: string;
  author: {
    id?: string;
    name: string;
    handle: string;
    avatar: string;
    isVerified?: boolean;
    isBusiness?: boolean;
    public_id?: string;
  };
  content: string;
  title?: string;
  image?: string;
  youtube_url?: string;
  likes: number;
  comments: number;
  shares?: number;
  saves?: number;
  timestamp: string;
  isStamped?: boolean;
  isTurismo?: boolean;
}

export const PostCard: React.FC<{ post: PostProps; session: Session | null; className?: string }> = ({ post, session, className }) => {
  const navigate = useNavigate();
  const { t, language } = useLanguage();
  const { openBooking } = useBooking();
  const [showComments, setShowComments] = useState(false);
  const [showShareMenu, setShowShareMenu] = useState(false);
  const [isStamped, setIsStamped] = useState(post.isStamped || false);
  const [stampsCount, setStampsCount] = useState(post.likes || 0);
  const [isSaved, setIsSaved] = useState(false);
  const [sharesCount, setSharesCount] = useState(post.shares || 0);
  const [savesCount, setSavesCount] = useState(post.saves || 0);
  const [isExpanded, setIsExpanded] = useState(false);
  const [isTruncated, setIsTruncated] = useState(false);
  const [showDescriptionModal, setShowDescriptionModal] = useState(false);
  const [flyingHearts, setFlyingHearts] = useState<{ id: number; x: number; y: number; delay: number; scale: number }[]>([]);
  const contentRef = useRef<HTMLDivElement>(null);

  const youtubeUrl = post.youtube_url || extractYouTubeUrl(post.content);
  const embedUrl = getYouTubeEmbedUrl(youtubeUrl || '');

  const handleTranslate = (e: React.MouseEvent) => {
    e.stopPropagation();
    
    // Format the text for better organization in Google Translate
    // We strip potential HTML tags and structure it with labels if there's a title
    const cleanText = post.content.replace(/<[^>]*>/g, '');
    const organizedText = post.title 
      ? `${post.title}\n\n${cleanText}`
      : cleanText;

    const encodedText = encodeURIComponent(organizedText);
    const targetLang = language; // Target language is the user's selected language
    const url = `https://translate.google.com/?sl=auto&tl=${targetLang}&text=${encodedText}&op=translate`;
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const displayContent = post.content;

  const processedContent = React.useMemo(() => {
    if (!displayContent) return '';
    // Sanitize first (content may originate from a direct API write, not just the
    // editor UI) — only then inject the highlight span, whose template is a fixed
    // safe string with just the regex-matched alphanumeric ID interpolated.
    const safe = sanitizeHtml(displayContent);
    return safe.replace(/(EDXIMMIG-USR-[A-Z0-9]+)/g, (match) => {
      return `<strong class="public-id-link text-[#0866ff] hover:underline cursor-pointer font-black tracking-tight" data-public-id="${match}">${match}</strong>`;
    });
  }, [displayContent]);

  React.useEffect(() => {
    const handleIdClick = async (e: MouseEvent) => {
      const target = (e.target as HTMLElement).closest('.public-id-link') as HTMLElement;
      if (target) {
        const publicId = target.getAttribute('data-public-id');
        if (publicId) {
          e.stopPropagation();
          const { data } = await supabase
            .from('business_profiles')
            .select('id')
            .eq('public_id', publicId)
            .maybeSingle();
          if (data) navigate(`/specialists/${data.id}`);
        }
      }
    };

    const contentEl = contentRef.current;
    if (contentEl) {
      contentEl.addEventListener('click', handleIdClick);
    }
    return () => {
      if (contentEl) contentEl.removeEventListener('click', handleIdClick);
    };
  }, [navigate]);

  useEffect(() => {
    const checkTruncation = () => {
      const el = contentRef.current;
      if (el) {
        // We only check truncation when it's NOT expanded
        if (!isExpanded) {
          setIsTruncated(el.scrollHeight > el.clientHeight);
        }
      }
    };

    checkTruncation();
    // Re-check after a small delay to ensure styles and prose are applied
    const timer = setTimeout(checkTruncation, 100);
    return () => clearTimeout(timer);
  }, [post.content, isExpanded]);

  useEffect(() => {
    if (session) {
      checkIfSaved();
      checkIfStampedStatus();
    }
  }, [session, post.id]);

  const checkIfStampedStatus = async () => {
    try {
      const { data, error } = await supabase
        .from('stamps')
        .select('id')
        .eq('author_id', session?.user.id)
        .eq('post_id', post.id)
        .maybeSingle();
      
      if (data) setIsStamped(true);
    } catch (err) {
      console.error('Error checking if stamped:', err);
    }
  };

  const checkIfSaved = async () => {
    try {
      const { data, error } = await supabase
        .from('saved_items')
        .select('id')
        .eq('user_id', session?.user.id)
        .eq('post_id', post.id)
        .eq('item_type', 'post')
        .maybeSingle();
      
      if (data) setIsSaved(true);
    } catch (err) {
      console.error('Error checking if saved:', err);
    }
  };

  const handleToggleSave = async () => {
    if (!session) {
      navigate('/auth');
      return;
    }

    try {
      if (isSaved) {
        const { error } = await supabase
          .from('saved_items')
          .delete()
          .eq('user_id', session.user.id)
          .eq('post_id', post.id)
          .eq('item_type', 'post');
        
        if (error) throw error;
        setIsSaved(false);
        setSavesCount(prev => Math.max(0, prev - 1));
      } else {
        const { error } = await supabase
          .from('saved_items')
          .insert({
            user_id: session.user.id,
            post_id: post.id,
            item_type: 'post'
          });
        
        if (error) throw error;
        setIsSaved(true);
        setSavesCount(prev => prev + 1);
      }
    } catch (err) {
      console.error('Error toggling save:', err);
    }
  };

  const handleAction = (action: () => void) => {
    if (!session) {
      navigate('/auth');
      return;
    }
    action();
  };

  const handleStamp = async () => {
    if (!session) {
      navigate('/auth');
      return;
    }

    try {
      if (!isStamped) {
        // Add hearts
        const newHearts = Array.from({ length: 6 }).map((_, i) => ({
          id: Date.now() + i,
          x: Math.random() * 60 - 30,
          y: Math.random() * 40 - 20,
          delay: i * 0.1,
          scale: 0.5 + Math.random()
        }));
        setFlyingHearts(prev => [...prev, ...newHearts]);
        setTimeout(() => {
          setFlyingHearts(prev => prev.filter(h => !newHearts.find(nh => nh.id === h.id)));
        }, 1500);
      }

      if (isStamped) {
        // Remover carimbo
        const { error } = await supabase
          .from('stamps')
          .delete()
          .eq('post_id', post.id)
          .eq('author_id', session.user.id);

        if (error) throw error;
        setIsStamped(false);
        setStampsCount(prev => Math.max(0, prev - 1));
      } else {
        // Adicionar carimbo
        const { error } = await supabase
          .from('stamps')
          .insert({
            post_id: post.id,
            author_id: session.user.id,
          });

        if (error) {
          if (error.code === '23505') {
            setIsStamped(true);
            return;
          }
          throw error;
        }
        setIsStamped(true);
        setStampsCount(prev => prev + 1);
      }
    } catch (err) {
      console.error('Error stamping post:', err);
    }
  };

  const handleAuthorClick = () => {
    if (post.author.isBusiness) {
      navigate(`/specialists/${post.author.id}`);
    } else {
      navigate(`/profile/${post.author.id}`);
    }
  };

  const formatTime = (timestamp: string) => {
    const date = new Date(timestamp);
    const now = new Date();
    const diffInSeconds = Math.floor((now.getTime() - date.getTime()) / 1000);

    if (diffInSeconds < 60) return t('justNow');
    
    const diffInMinutes = Math.floor(diffInSeconds / 60);
    if (diffInMinutes < 60) return `${diffInMinutes}${t('minutesAgo')}`;
    
    const diffInHours = Math.floor(diffInMinutes / 60);
    if (diffInHours < 24) return `${diffInHours}${t('hoursAgo')}`;
    
    const diffInDays = Math.floor(diffInHours / 24);
    return `${diffInDays}${t('1dAgo')}`;
  };

  const [showNoMenuModal, setShowNoMenuModal] = useState(false);
  const [checkingMenu, setCheckingMenu] = useState(false);

  const handleViewMenu = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!post.author.id) return;

    setCheckingMenu(true);
    try {
      const { data, error } = await supabase
        .from('interactive_menus')
        .select('id')
        .eq('business_id', post.author.id)
        .maybeSingle();

      if (error) throw error;

      if (data) {
        navigate(`/specialists/${post.author.id}?tab=menu`);
      } else {
        setShowNoMenuModal(true);
      }
    } catch (err) {
      console.error('Error checking menu:', err);
      // Fallback: navigate anyway if check fails, or show modal
      setShowNoMenuModal(true);
    } finally {
      setCheckingMenu(false);
    }
  };

  return (
    <motion.div 
      layout
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className={cn("bg-[#1a1a1b] border border-[#343536] rounded-sm overflow-hidden mb-4 shadow-none flex flex-col group hover:border-[#818384] transition-colors", className)}
    >
      <div className="flex-1 min-w-0 flex flex-col">
      <AnimatePresence>
        {showNoMenuModal && (
          <div className="fixed inset-0 z-[10000] flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowNoMenuModal(false)}
              className="absolute inset-0 bg-black/80 backdrop-blur-sm"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="relative w-full max-w-sm bg-[#1a1a1b] rounded-sm p-6 border border-[#343536] shadow-2xl overflow-hidden"
            >
              <div className="text-center">
                <div className="w-16 h-16 bg-[#272729] rounded-sm border border-[#343536] flex items-center justify-center mx-auto mb-4">
                  <AlertCircle className="text-[#1d9bf0]" size={32} />
                </div>
                <h3 className="text-xl font-black text-white mb-2 uppercase italic tracking-tighter">{t('noMenuAvailable')}</h3>
                <p className="text-[#818384] text-sm leading-relaxed mb-6 font-semibold">
                  {t('noMenuContactInfo')}
                </p>
                <div className="flex flex-col gap-3">
                  <button 
                    onClick={() => setShowNoMenuModal(false)}
                    className="w-full py-3 bg-[#272729] text-white font-black uppercase tracking-widest text-[10px] rounded-sm hover:bg-[#343536] transition-colors border border-[#343536]"
                  >
                    {t('close')}
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Header Info (Reddit Style - External) */}
      <div className="p-3 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="relative">
            <div 
              className="w-8 h-8 rounded-full overflow-hidden border border-[#343536] cursor-pointer bg-[#272729]"
              onClick={handleAuthorClick}
            >
              <Avatar 
                src={post.author.avatar} 
                className="w-full h-full"
                iconClassName="text-white"
              />
            </div>
            {post.author.isVerified && (
              <div className="absolute -bottom-0.5 -right-0.5 bg-[#1a1a1b] rounded-full p-0.5">
                <CheckCircle2 className="w-3 h-3 text-[#0866ff] fill-[#0866ff] stroke-[#1a1a1b] stroke-1" />
              </div>
            )}
          </div>
          <div className="flex flex-col">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span 
                className="font-bold text-[13px] text-[#d7dadc] hover:underline cursor-pointer"
                onClick={handleAuthorClick}
              >
                {post.author.isBusiness ? post.author.name : (() => {
                  const clean = post.author.name.replace(/\s+/g, '');
                  return `u/${clean.charAt(0).toUpperCase() + clean.slice(1).toLowerCase()}`;
                })()}
              </span>
              <span className="text-[#818384] text-[13px]">•</span>
              <span className="text-[13px] text-[#818384]">
                {formatTime(post.timestamp)}
              </span>
            </div>
          </div>
        </div>
        
        {post.author.isBusiness && (
          <button 
             onClick={(e) => {
               e.stopPropagation();
               handleAction(() => openBooking(post.author.id!));
             }}
             className="px-2.5 md:px-4 py-1.5 md:py-1 bg-[#1d9bf0] text-[#1a1a1b] font-bold rounded-full text-[12px] hover:bg-[#1a8cd8] transition-colors flex items-center justify-center gap-1 active:scale-95 transition-all"
          >
            <Calendar size={14} className="shrink-0 text-[#1a1a1b]" />
            <span className="hidden md:inline">{t('bookNow')}</span>
          </button>
        )}
      </div>

      {post.title && (
        <div className="px-3 pb-2">
          <h3 className="text-[18px] font-bold text-[#d7dadc] leading-snug tracking-tight">
            {post.title}
          </h3>
        </div>
      )}

      {/* Media Content */}
      <div className="relative">
        {embedUrl ? (
          <div className="w-full aspect-video bg-black overflow-hidden">
            <iframe
              src={embedUrl}
              className="w-full h-full border-0"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              allowFullScreen
            />
          </div>
        ) : post.image ? (
          <div 
            className="w-full bg-[#030303] flex items-center justify-center cursor-pointer"
            onClick={() => setShowDescriptionModal(true)}
          >
            <img 
              src={post.image} 
              alt="Post" 
              className="max-h-[600px] w-full object-contain"
              referrerPolicy="no-referrer"
            />
          </div>
        ) : (
          <div 
            className="px-3 py-1 cursor-pointer"
            onClick={() => setShowDescriptionModal(true)}
          >
            <div 
              className="text-[14px] leading-relaxed text-[#d7dadc] prose prose-invert max-w-none line-clamp-6"
              dangerouslySetInnerHTML={{ __html: processedContent }}
            />
          </div>
        )}
      </div>

      {/* Actions (Simplified Reddit Style) */}
      <div className="px-2 py-1 flex items-center gap-1">
        <div className="flex items-center bg-[#272729] rounded-sm mr-2">
          <button 
            onClick={handleStamp}
            className={cn(
              "p-2 hover:bg-[#343536] transition-colors rounded-sm",
              isStamped ? "text-[#1d9bf0]" : "text-[#818384]"
            )}
          >
             <CheckCircle2 size={18} className={cn(isStamped && "fill-[#1d9bf0] text-white")} />
          </button>
          <span className="text-[12px] font-bold text-[#d7dadc] px-1">{stampsCount}</span>
          <button 
            className="p-2 hover:bg-[#343536] transition-colors rounded-sm text-[#818384]"
          >
             <AlertCircle size={18} className="rotate-180" />
          </button>
        </div>

        <button 
          onClick={() => setShowComments(!showComments)}
          className="flex items-center gap-2 p-2 hover:bg-[#272729] rounded-sm transition-colors text-[#818384]"
        >
          <MessageCircle size={18} />
          <span className="text-[12px] font-bold">{post.comments} {t('comments') || 'Comments'}</span>
        </button>

        <button 
          onClick={() => setShowShareMenu(true)}
          className="flex items-center gap-2 p-2 hover:bg-[#272729] rounded-sm transition-colors text-[#818384]"
        >
          <Share2 size={18} />
          <span className="text-[12px] font-bold hidden md:inline">{t('share') || 'Share'}</span>
        </button>

        <button 
          onClick={handleToggleSave}
          className={cn(
            "p-2 hover:bg-[#272729] rounded-sm transition-colors ml-auto",
            isSaved ? "text-[#0866ff]" : "text-[#818384]"
          )}
        >
          <Bookmark size={18} className={cn(isSaved && "fill-[#0866ff]")} />
        </button>
      </div>

      {/* Description Modal (for long text) */}
      <AnimatePresence>
        {showDescriptionModal && (
          <div className="fixed inset-0 z-[10000] flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowDescriptionModal(false)}
              className="absolute inset-0 bg-black/80 backdrop-blur-md"
            />
            <motion.div
              initial={{ y: "100%" }}
              animate={{ y: 0 }}
              exit={{ y: "100%" }}
              transition={{ type: 'spring', damping: 25, stiffness: 300 }}
              className="relative w-full max-w-2xl bg-[#1a1a1b] rounded-sm border border-[#343536] shadow-2xl overflow-hidden max-h-[90vh] flex flex-col"
            >
              <div className="p-4 border-b border-[#343536] flex items-center justify-between bg-[#151516]">
                <h3 className="text-sm font-black text-white uppercase italic tracking-widest truncate pr-8">{post.title || t('postDescription')}</h3>
                <button 
                  onClick={() => setShowDescriptionModal(false)}
                  className="p-1.5 hover:bg-[#272729] rounded-sm transition-colors text-[#818384] hover:text-white"
                >
                  <X size={18} />
                </button>
              </div>
              <div className="p-6 overflow-y-auto scrollbar-hide">
                <div 
                  className="text-[14px] leading-relaxed text-[#d7dadc] prose prose-invert max-w-none font-medium"
                  dangerouslySetInnerHTML={{ __html: processedContent }}
                />
                
                {post.content && (
                  <div className="mt-8 pt-6 border-t border-[#343536]">
                    <div className="flex items-center justify-between mb-4">
                      <div className="flex items-center gap-2 text-[#818384] text-[10px] font-black uppercase tracking-widest">
                        <Globe size={14} className="text-[#1d9bf0]" />
                        <span>{t('showingTranslation')}</span>
                      </div>
                      <button
                        onClick={handleTranslate}
                        className="px-6 py-2 rounded-sm transition-all flex items-center gap-2 text-[10px] font-black uppercase tracking-widest bg-[#272729] text-white hover:bg-[#343536] border border-[#343536] italic"
                      >
                        <Globe size={16} />
                        {t('translate')}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Share Menu Portal */}
      <AnimatePresence>
        {showShareMenu && createPortal(
          <ShareMenu 
            url={`${window.location.origin}/post/${post.id}`}
            title={post.title || post.content.substring(0, 50) + '...'}
            onClose={() => setShowShareMenu(false)}
          />,
          document.body
        )}
      </AnimatePresence>
      </div>
    </motion.div>
  );
};
