import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { MessageCircle, Share2, Bookmark, CheckCircle2, Check, Image as ImageIcon, Send, User, Volume2, VolumeX, X, Loader2, Video, MapPin, Smile, ShoppingBag, Globe, AlertCircle, Calendar, BookOpen, Clock, MoreHorizontal, Edit3, Trash2, Play, Repeat2 } from 'lucide-react';
import { Avatar } from './Avatar';
import { motion, AnimatePresence } from 'motion/react';
import { cn, getYouTubeEmbedUrl, getYouTubeId, extractYouTubeUrl, formatRelativeTime } from '../lib/utils';
import { REPORT_REASONS } from '../lib/reportReasons';
import { supabase } from '../lib/supabase';
import { sanitizeHtmlWithPublicIds } from '../lib/sanitize';
import { Session } from '@supabase/supabase-js';
import { useNavigate } from 'react-router-dom';
import { useLanguage } from '../lib/LanguageContext';
import { useBooking } from '../lib/BookingContext';
import { useToast } from '../lib/ToastContext';
import { CommentSection } from './CommentSection';
import { ShareMenu } from './ShareMenu';
import { PostCarousel } from './PostCarousel';
import { PostSlideView } from './PostSlideView';
import { PostSlide, TextAlign, VerticalAlign, resolvePostSlides, getSlidePosition, setSlidePosition, isBlankHtml } from '../lib/postSlides';
import { PostCoverView } from './PostCoverView';
import { isPickedCover } from '../lib/postCovers';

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
  /** Cover text placement. DB default is 'center'/'center' for every post. */
  text_align?: TextAlign;
  vertical_align?: VerticalAlign;
  /** Carousel slides. Absent on posts written before slides existed — one is
   *  derived from `content` at render time so nothing is lost. */
  slides?: PostSlide[];
  /** Moderation state. Only the author and admins ever receive a non-approved post. */
  status?: 'pending' | 'approved' | 'rejected';
  /** Admin's message attached to the moderation decision. */
  moderation_note?: string | null;
  likes: number;
  comments: number;
  reposts?: number;
  shares?: number;
  saves?: number;
  timestamp: string;
  isStamped?: boolean;
  isReposted?: boolean;
  isTurismo?: boolean;
}

export const PostCard: React.FC<{
  post: PostProps;
  session: Session | null;
  className?: string;
  /** Lets the parent list drop the row immediately after a successful delete. */
  onDeleted?: (postId: string) => void;
}> = ({ post, session, className, onDeleted }) => {
  const navigate = useNavigate();
  const { t, language } = useLanguage();
  const { openBooking } = useBooking();
  const { addToast } = useToast();
  const [showComments, setShowComments] = useState(false);
  const [showShareMenu, setShowShareMenu] = useState(false);
  const [isReporting, setIsReporting] = useState(false);
  const [showReportConfirm, setShowReportConfirm] = useState(false);
  const [reportReason, setReportReason] = useState<string | null>(null);
  const [customReportReason, setCustomReportReason] = useState('');
  const isOwnPost = !!session && session.user.id === post.author.id;
  const [showAuthorMenu, setShowAuthorMenu] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isDeleted, setIsDeleted] = useState(false);
  const [isStamped, setIsStamped] = useState(post.isStamped || false);
  const [stampsCount, setStampsCount] = useState(post.likes || 0);
  const [isReposted, setIsReposted] = useState(post.isReposted || false);
  const [repostsCount, setRepostsCount] = useState(post.reposts || 0);
  // Local so a comment delete (see onCommentCountChange below) can move it the
  // instant it happens, instead of waiting for the post row to be refetched.
  const [commentsCount, setCommentsCount] = useState(post.comments || 0);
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
  // Thumbnail + play overlay instead of a live iframe, so the card shows no
  // YouTube chrome (logo, title bar, channel avatar, "Watch later"/"Share").
  // The iframe only mounts inside the modal, on click — same pattern as the
  // group content tab (ChatGroupPage).
  const youtubeId = getYouTubeId(youtubeUrl || '');
  const [showVideoModal, setShowVideoModal] = useState(false);

  // Cover + slides. Video posts resolve to zero slides, so the player is untouched.
  const slides = React.useMemo(() => resolvePostSlides(post), [post.id, post.slides, post.content, post.youtube_url]);
  const hasSlides = !embedUrl && slides.length > 0;
  // Panel 0 is the cover, panels 1..N are the slides.
  const [slideIndex, setSlideIndex] = useState(() => getSlidePosition(post.id));
  const pointerStart = useRef<{ x: number; y: number } | null>(null);

  const handleSlideChange = (index: number) => {
    setSlideIndex(index);
    setSlidePosition(post.id, index);
  };

  // A swipe ends in a click event on some browsers — only treat a near-stationary
  // pointer as a tap, so dragging through a deck never opens the post by accident.
  const tapToOpen = {
    onPointerDown: (e: React.PointerEvent) => {
      pointerStart.current = { x: e.clientX, y: e.clientY };
    },
    onClick: (e: React.MouseEvent) => {
      const start = pointerStart.current;
      if (start && (Math.abs(e.clientX - start.x) > 8 || Math.abs(e.clientY - start.y) > 8)) return;
      setShowDescriptionModal(true);
    },
  };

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

  // Sanitizes, then chips the public IDs — both steps happen on the parsed DOM inside
  // sanitizeHtmlWithPublicIds(), so the ID transform can never reach into an attribute
  // value the sanitizer kept (which the previous string-level .replace() could).
  const processedContent = React.useMemo(
    () => (displayContent ? sanitizeHtmlWithPublicIds(displayContent) : ''),
    [displayContent]
  );

  /**
   * The cover: the post's own image and description. It is the first panel of the
   * carousel and the only place an image is allowed — slides carry text only.
   *
   * `fillHeight` is only set for the feed card's fixed-height carousel (see
   * below): the cover then fills the box (`object-cover`, split with any text)
   * instead of its normal free-standing sizing (`object-contain`, capped at
   * 600px) used everywhere else — the plain non-carousel post and the full
   * post modal, both unaffected by the fixed height.
   */
  const renderCover = (clamped: boolean, interactive = true, fillHeight = false) => {
    const hasText = !isBlankHtml(post.content);

    // Picked templates are designed to be written on, so the copy sits over the
    // image. Uploaded images keep the original stacked layout — they were framed
    // by their author as standalone photos, and overlaying text on an arbitrary
    // upload would cover whatever the photo was actually about.
    if (isPickedCover(post.image)) {
      return (
        <div
          className={cn(fillHeight && "h-full", interactive && "cursor-pointer")}
          {...(interactive ? tapToOpen : {})}
        >
          <PostCoverView
            image={post.image!}
            title={post.title}
            contentHtml={hasText ? processedContent : undefined}
            textAlign={post.text_align}
            verticalAlign={post.vertical_align}
            fillHeight={fillHeight}
            clamped={clamped}
            reserveIndicatorSpace={hasSlides}
          />
        </div>
      );
    }

    return (
      <div
        className={cn(
          "w-full bg-background flex flex-col",
          fillHeight && "h-full overflow-hidden",
          interactive && "cursor-pointer"
        )}
        {...(interactive ? tapToOpen : {})}
      >
        {post.image && (
          <img
            src={post.image}
            alt={t('postAlt')}
            className={cn(
              "w-full",
              fillHeight
                ? `${hasText ? 'h-1/2 shrink-0' : 'h-full'} object-cover`
                : 'max-h-[600px] object-contain'
            )}
            referrerPolicy="no-referrer"
          />
        )}
        {hasText && (
          <div className={cn("px-3", post.image ? "py-3" : "py-1", fillHeight && "flex-1 min-h-0 overflow-hidden")}>
            <div
              className={cn(
                "text-base leading-relaxed text-foreground prose dark:prose-invert max-w-none",
                clamped && "line-clamp-6"
              )}
              dangerouslySetInnerHTML={{ __html: processedContent }}
            />
          </div>
        )}
        {hasSlides && <div className="h-8 shrink-0" aria-hidden />}
      </div>
    );
  };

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

  const handleReportPost = () => {
    if (!session) {
      navigate('/auth');
      return;
    }
    setReportReason(null);
    setCustomReportReason('');
    setShowReportConfirm(true);
  };

  const canSubmitReport = reportReason && (reportReason !== 'other' || customReportReason.trim().length > 0);

  const confirmReportPost = async () => {
    if (!session || !canSubmitReport) return;
    setIsReporting(true);
    try {
      const finalReason = reportReason === 'other' ? customReportReason.trim() : reportReason;
      const { error } = await supabase
        .from('reports')
        .insert({
          post_id: post.id,
          reporter_id: session.user.id,
          reported_user_id: post.author.id,
          reason: finalReason,
          status: 'pending',
        });
      if (error) throw error;
      addToast(t('toastPostReported') || 'Publicação denunciada.', 'success');
    } catch (err) {
      console.error('Error reporting post:', err);
      addToast(t('toastErrReportPost') || 'Erro ao denunciar a publicação.', 'error');
    } finally {
      setIsReporting(false);
      setShowReportConfirm(false);
    }
  };

  const handleEditPost = () => {
    setShowAuthorMenu(false);
    navigate(`/profile?edit=${post.id}`);
  };

  const confirmDeletePost = async () => {
    if (!session || !isOwnPost) return;
    setIsDeleting(true);
    try {
      // RLS (posts_delete_own) already restricts this to the author; slides,
      // comments, stamps, saves and the community-group link all cascade from
      // the FK (reports.post_id sets NULL instead, keeping the report on record).
      const { error } = await supabase.from('posts').delete().eq('id', post.id);
      if (error) throw error;
      setIsDeleted(true);
      onDeleted?.(post.id);
      addToast(t('toastPostDeleted') || 'Publicação eliminada.', 'success');
    } catch (err) {
      console.error('Error deleting post:', err);
      addToast(t('toastErrDeletePost') || 'Erro ao eliminar a publicação.', 'error');
    } finally {
      setIsDeleting(false);
      setShowDeleteConfirm(false);
    }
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

  const handleRepost = async () => {
    if (!session) {
      navigate('/auth');
      return;
    }

    try {
      if (isReposted) {
        const { error } = await supabase
          .from('reposts')
          .delete()
          .eq('post_id', post.id)
          .eq('author_id', session.user.id);

        if (error) throw error;
        setIsReposted(false);
        setRepostsCount((prev) => Math.max(0, prev - 1));
      } else {
        const { error } = await supabase
          .from('reposts')
          .insert({
            post_id: post.id,
            author_id: session.user.id,
          });

        if (error) {
          if (error.code === '23505') {
            setIsReposted(true);
            return;
          }
          throw error;
        }
        setIsReposted(true);
        setRepostsCount((prev) => prev + 1);
      }
    } catch (err) {
      console.error('Error reposting:', err);
    }
  };

  const handleAuthorClick = () => {
    if (post.author.isBusiness) {
      navigate(`/specialists/${post.author.id}`);
    } else {
      navigate(`/profile/${post.author.id}`);
    }
  };

  const formatTime = (timestamp: string) => formatRelativeTime(timestamp, language);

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

  if (isDeleted) return null;

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className={cn("h-[456px] bg-surface border border-border rounded-sm overflow-hidden mb-4 flex flex-col group hover:border-muted-foreground transition-colors", className)}
    >
      <div className="flex-1 min-h-0 min-w-0 flex flex-col">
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
              className="relative w-full max-w-sm bg-surface rounded-sm p-6 border border-border overflow-hidden"
            >
              <div className="text-center">
                <div className="w-16 h-16 bg-surface-2 rounded-sm border border-border flex items-center justify-center mx-auto mb-4">
                  <AlertCircle className="text-accent" size={32} />
                </div>
                <h3 className="text-xl font-semibold text-foreground mb-2 tracking-tighter">{t('noMenuAvailable')}</h3>
                <p className="text-muted-foreground text-sm leading-relaxed mb-6 font-semibold">
                  {t('noMenuContactInfo')}
                </p>
                <div className="flex flex-col gap-3">
                  <button
                    onClick={() => setShowNoMenuModal(false)}
                    className="w-full py-3 bg-surface-2 text-foreground font-semibold text-sm rounded-sm hover:bg-border transition-colors border border-border"
                  >
                    {t('close')}
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Report confirmation — platform-styled modal, not the browser's native confirm() */}
      <AnimatePresence>
        {showReportConfirm && (
          <div className="fixed inset-0 z-[10000] flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => !isReporting && setShowReportConfirm(false)}
              className="absolute inset-0 bg-black/80 backdrop-blur-sm"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="relative w-full max-w-sm bg-surface rounded-sm border border-border overflow-hidden max-h-[85vh] flex flex-col"
            >
              <div className="p-6 pb-4 text-center shrink-0">
                <div className="w-16 h-16 bg-accent/10 rounded-sm border border-accent/20 flex items-center justify-center mx-auto mb-4">
                  <AlertCircle className="text-accent" size={32} />
                </div>
                <h3 className="text-xl font-semibold text-foreground mb-2 tracking-tighter">{t('report') || 'Denunciar'}</h3>
                <p className="text-muted-foreground text-sm leading-relaxed font-semibold">
                  {t('selectReportReason') || 'Selecione um motivo'}
                </p>
              </div>

              <div className="px-6 overflow-y-auto scrollbar-hide flex-1 min-h-0 space-y-2">
                {REPORT_REASONS.map((r) => (
                  <button
                    key={r.code}
                    onClick={() => setReportReason(r.code)}
                    disabled={isReporting}
                    className={cn(
                      "w-full text-left px-4 py-2.5 rounded-sm border text-sm font-semibold transition-all disabled:opacity-50",
                      reportReason === r.code
                        ? "bg-accent/10 border-accent text-accent"
                        : "bg-surface-2 border-border text-foreground hover:border-accent/30"
                    )}
                  >
                    {t(r.translationKey)}
                  </button>
                ))}

                {reportReason === 'other' && (
                  <textarea
                    value={customReportReason}
                    onChange={(e) => setCustomReportReason(e.target.value)}
                    placeholder={t('reportReasonOtherPlaceholder') || 'Descreva o motivo...'}
                    rows={3}
                    className="w-full bg-surface border border-border rounded-sm px-4 py-3 text-sm focus:outline-none focus:border-accent/50 transition-all text-foreground placeholder-muted-foreground/60 font-semibold resize-none"
                    autoFocus
                  />
                )}
              </div>

              <div className="p-6 pt-4 flex gap-3 shrink-0 border-t border-border mt-4">
                <button
                  onClick={() => setShowReportConfirm(false)}
                  disabled={isReporting}
                  className="flex-1 py-3 bg-surface-2 text-foreground font-semibold text-sm rounded-sm hover:bg-border transition-colors border border-border disabled:opacity-50"
                >
                  {t('cancel') || 'Cancelar'}
                </button>
                <button
                  onClick={confirmReportPost}
                  disabled={isReporting || !canSubmitReport}
                  className="flex-1 py-3 bg-accent text-accent-foreground font-semibold text-sm rounded-sm border border-accent hover:opacity-90 transition-all disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  {isReporting ? <Loader2 size={16} className="animate-spin" /> : t('report') || 'Denunciar'}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Delete confirmation — platform-styled, same pattern as the report modal. */}
      <AnimatePresence>
        {showDeleteConfirm && (
          <div className="fixed inset-0 z-[10000] flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => !isDeleting && setShowDeleteConfirm(false)}
              className="absolute inset-0 bg-black/80 backdrop-blur-sm"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="relative w-full max-w-sm bg-surface rounded-sm p-6 border border-border overflow-hidden"
            >
              <div className="text-center">
                <div className="w-16 h-16 bg-danger/10 rounded-sm border border-danger/20 flex items-center justify-center mx-auto mb-4">
                  <Trash2 className="text-danger" size={28} />
                </div>
                <h3 className="text-xl font-semibold text-foreground mb-2 tracking-tighter">{t('deletePost') || 'Apagar publicação'}</h3>
                <p className="text-muted-foreground text-sm leading-relaxed mb-6 font-semibold">
                  {t('confirmDeletePost') || 'Apagar esta publicação definitivamente? Os comentários e reações vão com ela.'}
                </p>
                <div className="flex gap-3">
                  <button
                    onClick={() => setShowDeleteConfirm(false)}
                    disabled={isDeleting}
                    className="flex-1 py-3 bg-surface-2 text-foreground font-semibold text-sm rounded-sm hover:bg-border transition-colors border border-border disabled:opacity-50"
                  >
                    {t('cancel') || 'Cancelar'}
                  </button>
                  <button
                    onClick={confirmDeletePost}
                    disabled={isDeleting}
                    className="flex-1 py-3 bg-danger text-white font-semibold text-sm rounded-sm border border-danger hover:opacity-90 transition-all disabled:opacity-50 flex items-center justify-center gap-2"
                  >
                    {isDeleting ? <Loader2 size={16} className="animate-spin" /> : t('delete') || 'Eliminar'}
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Moderation state. RLS only ever hands a non-approved post to its own
          author (or an admin), so this banner is never seen by the public. */}
      {post.status && post.status !== 'approved' && (
        <div className="mx-3 mb-2 px-3 py-2 bg-surface-2 border border-border rounded-sm">
          <div className="flex items-center gap-2">
            <Clock size={14} className="text-accent shrink-0" />
            <span className="text-xs font-bold text-foreground">
              {post.status === 'pending'
                ? (t('postPendingApproval') || 'Aguarda aprovação da equipa — visível só para si.')
                : (t('postRejected') || 'Publicação rejeitada — visível só para si.')}
            </span>
          </div>
          {post.moderation_note && (
            <p className="mt-1.5 text-xs font-semibold text-muted-foreground leading-relaxed">
              {post.moderation_note}
            </p>
          )}
        </div>
      )}

      {/* A picked cover already sets the title over the artwork, so showing it
          here as well would print it twice. */}
      {post.title && !isPickedCover(post.image) && (
        <div className="px-3 pb-2">
          <h3 className="text-lg font-bold text-foreground leading-snug tracking-tight">
            {post.title}
          </h3>
        </div>
      )}

      {/* Media Content */}
      <div className="relative flex-1 min-h-0 overflow-hidden">
        {/* Header overlay — avatar/name/time/slide-badge/menu sit ON the image
            itself (Reels-style) instead of a separate bar above it. z-10 keeps
            it below the carousel's own z-20 progress bar, so slide progress
            stays visible through it; everything else here has no z-index, so
            z-10 alone is enough to paint above the media. */}
        <div className="absolute inset-x-0 top-0 z-10 pointer-events-none">
          <div className="h-24 bg-gradient-to-b from-black/70 via-black/25 to-transparent" />
        </div>
        <div className="absolute inset-x-0 top-0 z-10 p-3 flex items-center justify-between">
          <div className="flex items-center gap-2 min-w-0">
            <div className="relative shrink-0">
              <div
                className="w-8 h-8 rounded-full overflow-hidden border border-white/50 cursor-pointer bg-surface-2"
                onClick={handleAuthorClick}
              >
                <Avatar
                  src={post.author.avatar}
                  className="w-full h-full"
                  iconClassName="text-muted-foreground"
                />
              </div>
              {post.author.isVerified && (
                <div className="absolute -bottom-0.5 -right-0.5 bg-surface rounded-full p-0.5">
                  <CheckCircle2 className="w-3 h-3 text-accent fill-accent stroke-surface stroke-1" />
                </div>
              )}
            </div>
            <div className="min-w-0 flex items-center gap-1.5 flex-wrap">
              <span
                className="font-bold text-sm text-white hover:underline cursor-pointer truncate drop-shadow-sm"
                onClick={handleAuthorClick}
              >
                {post.author.name}
              </span>
              <span className="text-white/70 text-sm shrink-0 drop-shadow-sm">•</span>
              <span className="text-sm text-white/70 shrink-0 drop-shadow-sm">
                {formatTime(post.timestamp)}
              </span>
              {hasSlides && (
                <div className="flex items-center gap-1 px-1.5 py-0.5 bg-black/40 border border-white/20 rounded-sm shrink-0">
                  <BookOpen size={10} className="text-white" />
                  <span className="text-xs font-bold text-white">
                    {slides.length} {slides.length === 1 ? (t('slideSingular') || 'Slide') : (t('slidesPlural') || 'Slides')}
                  </span>
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {post.author.isBusiness && (
              <button
                 onClick={(e) => {
                   e.stopPropagation();
                   handleAction(() => openBooking(post.author.id!));
                 }}
                 className="px-2.5 md:px-4 py-1.5 md:py-1 bg-accent text-surface font-bold rounded-full text-sm hover:bg-accent-hover transition-colors flex items-center justify-center gap-1 active:scale-95 transition-all"
              >
                <Calendar size={14} className="shrink-0 text-surface" />
                <span className="hidden md:inline">{t('bookNow')}</span>
              </button>
            )}

            {isOwnPost && (
              <div className="relative">
                <button
                  onClick={(e) => { e.stopPropagation(); setShowAuthorMenu((v) => !v); }}
                  className="p-2 text-white/90 hover:text-white hover:bg-white/10 rounded-sm transition-colors"
                  title={t('more') || 'Mais'}
                >
                  <MoreHorizontal size={18} />
                </button>
                <AnimatePresence>
                  {showAuthorMenu && (
                    <motion.div
                      initial={{ opacity: 0, y: 10, scale: 0.95 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: 10, scale: 0.95 }}
                      className="absolute right-0 mt-2 w-40 bg-surface border border-border rounded-sm overflow-hidden z-20 p-1"
                    >
                      {/* Video posts are create/delete only — youtube_url is fixed at
                          creation and the composer has no path to change it. */}
                      {!embedUrl && (
                        <button
                          onClick={(e) => { e.stopPropagation(); handleEditPost(); }}
                          className="w-full flex items-center gap-2 px-3 py-2.5 text-sm font-semibold rounded-sm text-foreground hover:bg-surface-2 transition-colors"
                        >
                          <Edit3 size={14} className="text-muted-foreground" />
                          {t('edit') || 'Editar'}
                        </button>
                      )}
                      <button
                        onClick={(e) => { e.stopPropagation(); setShowAuthorMenu(false); setShowDeleteConfirm(true); }}
                        className="w-full flex items-center gap-2 px-3 py-2.5 text-sm font-semibold rounded-sm text-danger hover:bg-surface-2 transition-colors"
                      >
                        <Trash2 size={14} />
                        {t('delete') || 'Eliminar'}
                      </button>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            )}
          </div>
        </div>

        {embedUrl ? (
          <div
            onClick={() => setShowVideoModal(true)}
            className="w-full h-full bg-black overflow-hidden relative cursor-pointer group/video"
          >
            <img
              src={`https://img.youtube.com/vi/${youtubeId}/hqdefault.jpg`}
              alt={post.title || ''}
              className="w-full h-full object-cover opacity-80 group-hover/video:opacity-100 transition-opacity"
              referrerPolicy="no-referrer"
            />
            <div className="absolute inset-0 bg-black/30 group-hover/video:bg-foreground/10 transition-colors flex items-center justify-center">
              <div className="w-14 h-14 rounded-full bg-accent text-accent-foreground flex items-center justify-center group-hover/video:scale-110 transition-transform">
                <Play size={22} fill="currentColor" className="ml-1" />
              </div>
            </div>
          </div>
        ) : hasSlides ? (
          /* Cover first, then the slides — swipe horizontally without leaving the feed.
             Vertical scrolling still moves the feed; only the horizontal gesture
             changes slide, as on Instagram. One fixed height for every post's
             carousel (staticHeight) so swiping between panels never resizes the
             card — panels clip their overflow instead of growing it. */
          <PostCarousel
            activeIndex={slideIndex}
            onIndexChange={handleSlideChange}
            showIndicator
            showProgress
            enableKeyboard
            staticHeight
            className="h-full"
            ariaLabel={post.title || t('postDescription')}
          >
            {renderCover(true, true, true)}
            {slides.map((slide, index) => (
              <div key={slide.id} className="h-full" {...tapToOpen}>
                <PostSlideView slide={slide} index={index + 1} total={slides.length} clamp />
              </div>
            ))}
          </PostCarousel>
        ) : (
          renderCover(true, true, true)
        )}
      </div>

      {/* Actions (Simplified Reddit Style) */}
      <div className="px-2 py-1 flex items-center gap-1 shrink-0">
        <div className="flex items-center bg-surface-2 rounded-sm mr-2">
          <button 
            onClick={handleStamp}
            className={cn(
              "p-2 hover:bg-border transition-colors rounded-sm",
              isStamped ? "text-accent" : "text-muted-foreground"
            )}
          >
             <CheckCircle2 size={18} className={cn(isStamped && "fill-accent text-foreground")} />
          </button>
          <span className="text-sm font-bold text-foreground px-1">{stampsCount}</span>
          <button
            onClick={handleReportPost}
            disabled={isReporting}
            title={t('report') || 'Denunciar'}
            className="p-2 hover:bg-border transition-colors rounded-sm text-muted-foreground disabled:opacity-50"
          >
             <AlertCircle size={18} className="rotate-180" />
          </button>
        </div>

        <button
          onClick={() => setShowComments(true)}
          className="flex items-center gap-2 p-2 hover:bg-surface-2 rounded-sm transition-colors text-muted-foreground"
        >
          <MessageCircle size={18} />
          <span className="text-sm font-bold whitespace-nowrap">{commentsCount} <span className="hidden md:inline">{t('comments') || 'Comments'}</span></span>
        </button>

        <button
          onClick={handleRepost}
          className={cn(
            "flex items-center gap-2 p-2 hover:bg-surface-2 rounded-sm transition-colors",
            isReposted ? "text-accent" : "text-muted-foreground"
          )}
        >
          <Repeat2 size={18} />
          <span className="text-sm font-bold">{repostsCount} <span className="hidden md:inline">{t('repost')}</span></span>
        </button>

        <button
          onClick={() => setShowShareMenu(true)}
          className="flex items-center gap-2 p-2 hover:bg-surface-2 rounded-sm transition-colors text-muted-foreground"
        >
          <Share2 size={18} />
          <span className="text-sm font-bold hidden md:inline">{t('share') || 'Share'}</span>
        </button>

        <button
          onClick={handleToggleSave}
          className={cn(
            "p-2 hover:bg-surface-2 rounded-sm transition-colors ml-auto",
            isSaved ? "text-accent" : "text-muted-foreground"
          )}
        >
          <Bookmark size={18} className={cn(isSaved && "fill-accent")} />
        </button>
      </div>

      {/* Video Modal — the iframe only exists here, on click, so the card
          itself never shows YouTube's own chrome. */}
      <AnimatePresence>
        {showVideoModal && embedUrl && (
          <div
            className="fixed inset-0 z-[10000] flex items-center justify-center p-4 bg-black/90 backdrop-blur-md"
            onClick={() => setShowVideoModal(false)}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="w-full max-w-2xl bg-surface rounded-sm overflow-hidden relative"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                onClick={() => setShowVideoModal(false)}
                className="absolute top-4 right-4 z-10 p-2 bg-black/40 hover:bg-black/60 rounded-full text-white transition-all"
              >
                <X size={20} />
              </button>
              <div className="aspect-video w-full bg-black">
                <iframe
                  src={`${embedUrl}?autoplay=1&rel=0`}
                  className="w-full h-full border-0"
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                />
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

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
              className="relative w-full max-w-2xl bg-surface rounded-sm border border-border overflow-hidden max-h-[90vh] flex flex-col"
            >
              {/* Floating close button — same treatment as the video modal's,
                  since the author row that used to live in a fixed bar here now
                  overlays the image itself instead (see below) and there's no
                  separate bar left to hang a close button off of. */}
              <button
                onClick={() => setShowDescriptionModal(false)}
                className="absolute top-3 right-3 z-20 p-2 bg-black/40 hover:bg-black/60 rounded-full text-white transition-all"
              >
                <X size={18} />
              </button>
              <div className="flex-1 min-h-0 overflow-y-auto scrollbar-hide">
                {/* Opens on the slide the reader was on in the feed, and keeps that
                    position in sync when they keep swiping here. */}
                {hasSlides && (
                  <div className="relative">
                    {/* Author row overlaid on the image — same treatment as the
                        feed card's own header, so both look the same. No slide
                        badge/menu here: the carousel below already shows its own
                        slide-position indicator, and edit/delete stays reachable
                        from the feed card's own menu rather than duplicating it. */}
                    <div className="absolute inset-x-0 top-0 z-10 pointer-events-none">
                      <div className="h-24 bg-gradient-to-b from-black/70 via-black/25 to-transparent" />
                    </div>
                    <div className="absolute inset-x-0 top-0 z-10 p-3 pr-14 flex items-center gap-2 min-w-0">
                      <div className="relative shrink-0">
                        <div
                          className="w-8 h-8 rounded-full overflow-hidden border border-white/50 cursor-pointer bg-surface-2"
                          onClick={handleAuthorClick}
                        >
                          <Avatar
                            src={post.author.avatar}
                            className="w-full h-full"
                            iconClassName="text-muted-foreground"
                          />
                        </div>
                        {post.author.isVerified && (
                          <div className="absolute -bottom-0.5 -right-0.5 bg-surface rounded-full p-0.5">
                            <CheckCircle2 className="w-3 h-3 text-accent fill-accent stroke-surface stroke-1" />
                          </div>
                        )}
                      </div>
                      <div className="min-w-0 flex items-center gap-1.5 flex-wrap">
                        <span
                          className="font-bold text-sm text-white hover:underline cursor-pointer truncate drop-shadow-sm"
                          onClick={handleAuthorClick}
                        >
                          {post.author.name}
                        </span>
                        <span className="text-white/70 text-sm shrink-0 drop-shadow-sm">•</span>
                        <span className="text-sm text-white/70 shrink-0 drop-shadow-sm">
                          {formatTime(post.timestamp)}
                        </span>
                      </div>
                    </div>

                    <PostCarousel
                      activeIndex={slideIndex}
                      onIndexChange={handleSlideChange}
                      showIndicator
                      showProgress
                      enableKeyboard
                      ariaLabel={post.title || t('postDescription')}
                    >
                      {renderCover(false, false)}
                      {slides.map((slide, index) => (
                        <PostSlideView
                          key={slide.id}
                          slide={slide}
                          index={index + 1}
                          total={slides.length}
                        />
                      ))}
                    </PostCarousel>
                  </div>
                )}

                <div className="p-6">
                  {post.title && !isPickedCover(post.image) && (
                    <h3 className="text-sm font-semibold text-foreground mb-4">{post.title}</h3>
                  )}
                  {!hasSlides && (
                    <div
                      className="text-base leading-relaxed text-foreground prose dark:prose-invert max-w-none font-medium"
                      dangerouslySetInnerHTML={{ __html: processedContent }}
                    />
                  )}

                  {post.content && (
                    <div className="mt-8 pt-6 border-t border-border">
                      <div className="flex items-center justify-between mb-4">
                        <div className="flex items-center gap-2 text-muted-foreground text-sm font-semibold">
                          <Globe size={14} className="text-accent" />
                          <span>{t('showingTranslation')}</span>
                        </div>
                        <button
                          onClick={handleTranslate}
                          className="px-6 py-2 rounded-sm transition-all flex items-center gap-2 text-sm font-semibold bg-surface-2 text-foreground hover:bg-border border border-border"
                        >
                          <Globe size={16} />
                          {t('translate')}
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* Actions (same buttons as the feed card) */}
                <div className="px-4 py-1 flex items-center gap-1 border-t border-border">
                  <div className="flex items-center bg-surface-2 rounded-sm mr-2">
                    <button
                      onClick={handleStamp}
                      className={cn(
                        "p-2 hover:bg-border transition-colors rounded-sm",
                        isStamped ? "text-accent" : "text-muted-foreground"
                      )}
                    >
                      <CheckCircle2 size={18} className={cn(isStamped && "fill-accent text-foreground")} />
                    </button>
                    <span className="text-sm font-bold text-foreground px-1">{stampsCount}</span>
                    <button
                      onClick={handleReportPost}
                      disabled={isReporting}
                      title={t('report') || 'Denunciar'}
                      className="p-2 hover:bg-border transition-colors rounded-sm text-muted-foreground disabled:opacity-50"
                    >
                      <AlertCircle size={18} className="rotate-180" />
                    </button>
                  </div>

                  <button
                    onClick={() => setShowComments(true)}
                    className="flex items-center gap-2 p-2 hover:bg-surface-2 rounded-sm transition-colors text-muted-foreground"
                  >
                    <MessageCircle size={18} />
                    <span className="text-sm font-bold whitespace-nowrap">{commentsCount} <span className="hidden md:inline">{t('comments') || 'Comments'}</span></span>
                  </button>

                  <button
                    onClick={handleRepost}
                    className={cn(
                      "flex items-center gap-2 p-2 hover:bg-surface-2 rounded-sm transition-colors",
                      isReposted ? "text-accent" : "text-muted-foreground"
                    )}
                  >
                    <Repeat2 size={18} />
                    <span className="text-sm font-bold">{repostsCount} <span className="hidden md:inline">{t('repost')}</span></span>
                  </button>

                  <button
                    onClick={() => setShowShareMenu(true)}
                    className="flex items-center gap-2 p-2 hover:bg-surface-2 rounded-sm transition-colors text-muted-foreground"
                  >
                    <Share2 size={18} />
                    <span className="text-sm font-bold hidden md:inline">{t('share') || 'Share'}</span>
                  </button>

                  <button
                    onClick={handleToggleSave}
                    className={cn(
                      "p-2 hover:bg-surface-2 rounded-sm transition-colors ml-auto",
                      isSaved ? "text-accent" : "text-muted-foreground"
                    )}
                  >
                    <Bookmark size={18} className={cn(isSaved && "fill-accent")} />
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Comments — Instagram-style bottom sheet, shared by both the feed
          card's comment button and the description modal's, above. Its own
          overlay/backdrop, so it stacks over whichever one triggered it.
          Portaled to document.body for the same reason ShareMenu is below:
          this card's own root is a motion.div animating `y`, which gives it
          an inline transform and — per CSS stacking rules — a transform makes
          an element a new stacking context, trapping a merely-high z-index
          descendant behind unrelated fixed-position siblings elsewhere in the
          app (e.g. the mobile bottom nav) that never got their own transform. */}
      {createPortal(
        <AnimatePresence>
          {showComments && (
            <CommentSection
              postId={post.id}
              session={session}
              onClose={() => setShowComments(false)}
              onCommentCountChange={(delta) => setCommentsCount((c) => Math.max(0, c + delta))}
            />
          )}
        </AnimatePresence>,
        document.body
      )}

      {/* Share Menu Portal — AnimatePresence must wrap the motion child from
          inside the portal; wrapping the createPortal() call itself makes
          AnimatePresence unable to see the portaled content, so it never renders. */}
      {createPortal(
        <AnimatePresence>
          {showShareMenu && (
            <ShareMenu
              url={`${window.location.origin}/post/${post.id}`}
              title={post.title || post.content.substring(0, 50) + '...'}
              onClose={() => setShowShareMenu(false)}
            />
          )}
        </AnimatePresence>,
        document.body
      )}
      </div>
    </motion.div>
  );
};
