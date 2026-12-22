import { preloadOpeningImages } from '../lib/openingMedia';
import { ReflectivePhoto } from './media/ReflectivePhoto';
import React, { useState, useEffect, useRef } from 'react';
import { openSafeExternalUrl } from '../lib/openSafeExternalUrl';
import { createPortal } from 'react-dom';
import { Share2, Bookmark, CheckCircle2, Check, Image as ImageIcon, Send, User, Volume2, VolumeX, X, Loader2, Video, MapPin, Smile, ShoppingBag, Globe, Languages, Clock, MoreHorizontal, Play, Repeat2, BookOpen } from 'lucide-react';
import { ReactionIcon } from './ui/ReactionIcon';
import { GroupContentComment } from './chatgroup/GroupContentComment';
import { ApprovedStamp } from './ui/ApprovedStamp';
import { Avatar } from './Avatar';
import { motion, AnimatePresence } from 'motion/react';
import { motionSprings } from '../lib/motion';
import { usePlatformReducedMotion } from './ui/PlatformMotion';
import { cn, extractExternalVideoUrl, formatRelativeTime } from '../lib/utils';
import { formatCount } from '../lib/formatCount';
import { externalVideoIdOf, externalVideoStill } from '../lib/externalVideo';
import { ExternalVideoPlayer } from './video/ExternalVideoPlayer';
import { REPORT_REASONS } from '../lib/reportReasons';
import { markNotInterested } from '../lib/recommendations/client';
import { recordRecEvent } from '../lib/recommendations/signals';
import { recordDiscoveryDismissal } from '../lib/discovery/sessionState';
import { supabase } from '../lib/supabase';
import { sanitizeHtmlWithPublicIds } from '../lib/sanitize';
import { Session } from '@supabase/supabase-js';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { useToggleRepost, useToggleSave, useToggleStamp } from '../lib/feedInteractionMutations';
import { dismissSavePrompt, promptSaveToCollection } from '../lib/savePrompt';
import { describeSocialError } from '../lib/socialApi';
import { useDoubleTap } from '../lib/doubleTap';
import { commentIdFromSearch } from '../lib/commentMentions';
import { CommentSection } from './CommentSection';
import { ShareMenu } from './ShareMenu';
import { PostCarousel } from './PostCarousel';
import { PostSlideView } from './PostSlideView';
import { PostSlide, TextAlign, VerticalAlign, resolvePostSlides, getSlidePosition, setSlidePosition, isBlankHtml } from '../lib/postSlides';
import { PostCoverView } from './PostCoverView';
import { isPickedCover } from '../lib/postCovers';
import { useCanvasEntry } from '../hooks/useCanvasCatalog';
import { FEED_CANVAS_TIER, resolveCanvasUrls } from '../lib/canvas/catalog';
import type { Poll } from '../lib/pollDraft';
import type { ReferencedArticle } from '../lib/postReference';
import { VerifiedBadge } from './VerifiedBadge';
import { mediaSrc, siteUrl } from '../lib/platform';
import { fetchPromotePostTargets, openPromotePost } from '../lib/promotePost';
import { VoiceNotePlayer } from './voice/VoiceNotePlayer';
import { audioMuteTint, audioPostTint } from '../lib/audioPostTint';
import { hapticLike } from '../lib/haptic';
import { cancelProfilePrefetch, scheduleProfilePrefetch } from '../lib/prefetchProfileView';
import { avatarTransitionName, postMediaTransitionName, withViewTransition } from '../lib/viewTransition';
import { useQueryClient } from '@tanstack/react-query';

// Interaction panels are sizeable and closed for almost every feed render.
// Download each one only after its action is selected.
const PostEditModal = React.lazy(() => import('./PostEditModal').then(m => ({ default: m.PostEditModal })));

export interface PostProps {
  id: string;
  type?: string;
  /** The person who posted — a specialist's page is their profile (2026-10-23). */
  author: {
    id?: string;
    name: string;
    handle: string;
    avatar: string;
    isVerified?: boolean;
  };
  content: string;
  title?: string;
  image?: string;
  /** A Canvas photo template picked via CanvasPicker — takes precedence over `image`
   *  when set. Absent/null on posts written before the Canvas library existed. */
  backgroundId?: string | null;
  youtube_url?: string;
  /** Voice note under /media/audios/… — same caps as group chat. */
  audio_url?: string | null;
  /** Unique listeners who started playback (voice posts). */
  audioListens?: number;
  /** Cover text placement. DB default is 'center'/'center' for every post. */
  text_align?: TextAlign;
  vertical_align?: VerticalAlign;
  /** Carousel slides. Absent on posts written before slides existed — one is
   *  derived from `content` at render time so nothing is lost. */
  slides?: PostSlide[];
  /** Poll attached to this post, if any — mutually exclusive with slides/video.
   *  Already mapped to the view model (mapPollRow) by whichever query fetched it. */
  poll?: Poll | null;
  /** A published article this post links to as "read more" — see postReference.ts.
   *  Already mapped (mapReferencedArticle) by whichever query fetched it; null/absent
   *  is the overwhelmingly common case (no reference attached). */
  referencedArticle?: ReferencedArticle | null;
  /** Moderation state. Only the author and admins ever receive a non-approved post. */
  status?: 'pending' | 'approved' | 'rejected' | 'shadowbanned';
  /** The moderator's message with the decision: set only on a pending or rejected post, for its
   *  author or an admin (lib/postModeration.ts). */
  moderation_note?: string | null;
  likes: number;
  comments: number;
  reposts?: number;
  shares?: number;
  saves?: number;
  timestamp: string;
  isStamped?: boolean;
  isReposted?: boolean;
  /** Whether the viewer saved this post. Resolved in one batched query by list
   *  views; left undefined only when a post is rendered on its own. */
  isSaved?: boolean;
  isTurismo?: boolean;
}

const PostCardImpl: React.FC<{
  post: PostProps;
  session: Session | null;
  className?: string;
  /** Lets the parent list drop the row immediately after a successful delete. */
  onDeleted?: (postId: string) => void;
  /** Above-the-fold card (first item in the feed): images load eager instead of lazy. */
  priority?: boolean;
  /**
   * The post comes from an account this reader does not follow — a suggestion, and labelled as
   * one (lib/discovery/). It also makes the card's "não me interessa" count as feedback ON
   * SUGGESTIONS, which is what lets the discovery cadence come down for this reader.
   */
  suggested?: boolean;
  /**
   * `watch`: the card under a video's own page (PostPage), which shows the player and the
   * title itself. The card then brings what is around them — the author, the actions, the
   * full description — and no thumbnail of the video already playing above it.
   */
  variant?: 'feed' | 'watch';
}> = ({ post, session, className, onDeleted, priority = false, suggested = false, variant = 'feed' }) => {
  const reduceMotion = usePlatformReducedMotion();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  // Only the dedicated post route may auto-open from `?comment=` — never every feed card.
  const focusCommentId = location.pathname === `/post/${post.id}`
    ? commentIdFromSearch(searchParams.get('comment'))
    : null;
  const { t, language } = useLanguage();
  const { addToast } = useToast();
  const queryClient = useQueryClient();
  // Shared optimistic toggles. They own the query-cache write and its
  // rollback; this component keeps its own state purely so the button reacts
  // on the same frame and so the card still works where no feed-interactions
  // query exists (PostPage).
  const toggleStamp = useToggleStamp(session?.user?.id);
  const toggleRepost = useToggleRepost(session?.user?.id);
  const toggleSave = useToggleSave(session?.user?.id);
  const [showComments, setShowComments] = useState(() => Boolean(focusCommentId));

  useEffect(() => {
    if (focusCommentId) setShowComments(true);
  }, [focusCommentId]);
  const [showShareMenu, setShowShareMenu] = useState(false);
  const [isReporting, setIsReporting] = useState(false);
  const [showReportConfirm, setShowReportConfirm] = useState(false);
  const [reportReason, setReportReason] = useState<string | null>(null);
  const [customReportReason, setCustomReportReason] = useState('');
  const isOwnPost = !!session && session.user.id === post.author.id;
  const [showAuthorMenu, setShowAuthorMenu] = useState(false);
  const [showEditPost, setShowEditPost] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [isDismissing, setIsDismissing] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isDeleted, setIsDeleted] = useState(false);
  const [isStamped, setIsStamped] = useState(post.isStamped || false);
  const [stampReplays, setStampReplays] = useState(0);
  const [stampsCount, setStampsCount] = useState(post.likes || 0);
  const [isReposted, setIsReposted] = useState(post.isReposted || false);
  const [repostsCount, setRepostsCount] = useState(post.reposts || 0);
  // Local so a comment delete (see onCommentCountChange below) can move it the
  // instant it happens, instead of waiting for the post row to be refetched.
  const [commentsCount, setCommentsCount] = useState(post.comments || 0);
  const [audioListens, setAudioListens] = useState(post.audioListens || 0);
  const [isSaved, setIsSaved] = useState(post.isSaved ?? false);
  const [sharesCount, setSharesCount] = useState(post.shares || 0);
  const [savesCount, setSavesCount] = useState(post.saves || 0);
  const [isExpanded, setIsExpanded] = useState(false);
  const [isTruncated, setIsTruncated] = useState(false);
  const contentRef = useRef<HTMLDivElement>(null);

  const videoUrl = post.youtube_url || extractExternalVideoUrl(post.content);
  // Thumbnail + play overlay instead of a live iframe, so the card shows none of the
  // video host's chrome (logo, title bar, channel avatar, its own save and share controls).
  // The player only mounts inside the modal, on click (components/video/ExternalVideoPlayer).
  // Only an id in the video host's own alphabet makes this a video post (lib/externalVideo).
  const videoId = externalVideoIdOf(videoUrl);
  /** Voice post: hug the player height — never the tall 4:5 photo face. */
  const isAudioPost = Boolean(post.audio_url) && !videoId;
  const audioFaceTint = isAudioPost ? audioPostTint(post.id) : null;
  const audioSpeakerTint = isAudioPost ? audioMuteTint(post.id) : null;
  const [showVideoModal, setShowVideoModal] = useState(false);
  const watch = variant === 'watch' && Boolean(videoId);

  // Cover + slides. Video posts resolve to zero slides, so the player is untouched.
  const slides = React.useMemo(() => resolvePostSlides(post), [post.id, post.slides, post.content, post.youtube_url, post.image, post.backgroundId]);
  const hasSlides = !videoId && slides.length > 0;

  // Panel 0 is the cover, panels 1..N are the slides.
  const [slideIndex, setSlideIndex] = useState(() => getSlidePosition(post.id));
  const slideCount = slides.length + 1;
  const slideDotIndexes = React.useMemo(() => {
    const visibleDots = Math.min(slideCount, 7);
    const safeIndex = Math.max(0, Math.min(slideIndex, slideCount - 1));
    const start = Math.max(0, Math.min(safeIndex - Math.floor(visibleDots / 2), slideCount - visibleDots));
    return Array.from({ length: visibleDots }, (_, index) => start + index);
  }, [slideCount, slideIndex]);

  const handleSlideChange = (index: number) => {
    setSlideIndex(index);
    setSlidePosition(post.id, index);
  };

  // A swipe ends in a click event on some browsers — only treat a near-stationary
  // pointer as a tap, so dragging through a deck never opens the post by accident.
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
    openSafeExternalUrl(url);
  };

  const displayContent = post.content;

  // Sanitizes, then chips the public IDs — both steps happen on the parsed DOM inside
  // sanitizeHtmlWithPublicIds(), so the ID transform can never reach into an attribute
  // value the sanitizer kept (which the previous string-level .replace() could).
  const processedContent = React.useMemo(
    () => (displayContent ? sanitizeHtmlWithPublicIds(displayContent) : ''),
    [displayContent]
  );

  // The description as rich text — the card's one place that hands HTML to the page, and
  // only ever the sanitised `processedContent` above (scripts/security-gate.mjs). The plain
  // post body and a video page's description both render through it.
  const renderDescriptionHtml = (className: string) => (
    <div className={className} dangerouslySetInnerHTML={{ __html: processedContent }} />
  );

  /**
   * The cover: the post's own image and description. It is the first panel of the
   * carousel and the only place an image is allowed — slides carry text only.
   *
   * `fillHeight` is only set for the feed card's fixed-height carousel (see
   * below): the cover then fills the box. Uploaded photos keep their real
   * aspect inside that box (`object-contain`); leftover bands are a glass
   * reflection of the same photo — never a crop of a short landscape.
   */
  // Resolved lazily and only when the post actually has one — every other post pays
  // nothing for this (React Query's `enabled: !!id` short-circuits the fetch).
  const { data: canvasEntry } = useCanvasEntry(post.backgroundId);
  // Feed + watch both keep preview quality; Cloudflare caches the bytes at the edge.
  const canvasTier = variant === 'feed' ? FEED_CANVAS_TIER : 'preview';
  const canvasUrls = canvasEntry ? resolveCanvasUrls(canvasEntry, canvasTier) : null;
  if (priority) {
    preloadOpeningImages([videoId ? externalVideoStill(videoId, 'hq')
      : canvasUrls ? canvasUrls.webp
      : post.backgroundId ? null : post.image]);
  }

  const renderCover = (clamped: boolean, fillHeight = false) => {
    const hasText = !isBlankHtml(post.content);

    // Picked templates (Canvas photo, or the legacy /covers/... pick) are designed to
    // be written on, so the copy sits over the image. Uploaded images keep the
    // original stacked layout — they were framed by their author as standalone
    // photos, and overlaying text on an arbitrary upload would cover whatever the
    // photo was actually about.
    const coverImage = canvasUrls ? canvasUrls.webp : isPickedCover(post.image) ? post.image : null;
    if (coverImage) {
      return (
        <div
          className={cn(fillHeight && "h-full")}
        >
          <PostCoverView
            image={coverImage}
            imageAvif={canvasUrls?.avif}
            title={post.title}
            contentHtml={hasText ? processedContent : undefined}
            textAlign={post.text_align}
            verticalAlign={post.vertical_align}
            fillHeight={fillHeight}
            clamped={clamped}
            reserveIndicatorSpace={hasSlides}
            priority={priority}
          />
        </div>
      );
    }

    return (
      <div
        className={cn(
          "w-full bg-background flex flex-col",
          fillHeight && "h-full overflow-hidden"
        )}
      >
        {post.image && (
          <div
            className={cn(
              "w-full overflow-hidden bg-black",
              fillHeight
                ? 'h-full min-h-0 flex-1'
                : 'aspect-[4/5]'
            )}
          >
            <ReflectivePhoto
              src={post.image}
              alt={t('postAlt')}
              eager={priority}
              className="h-full w-full"
              transitionName={
                location.pathname === `/post/${post.id}`
                  ? postMediaTransitionName(post.id)
                  : undefined
              }
            />
          </div>
        )}
        {hasText && !fillHeight && (
          <div className={cn("px-3", post.image ? "py-3" : "py-1", fillHeight && "flex-1 min-h-0 overflow-hidden")}>
            {renderDescriptionHtml(cn(
              "text-base leading-relaxed text-foreground prose dark:prose-invert max-w-none",
              clamped && "line-clamp-6"
            ))}
          </div>
        )}
        {hasSlides && !fillHeight && <div className="h-8 shrink-0" aria-hidden />}
      </div>
    );
  };

  React.useEffect(() => {
    // A public id in the text names a person; the redirect route resolves it to their profile.
    const handleIdClick = (e: MouseEvent) => {
      const target = (e.target as HTMLElement).closest('.public-id-link') as HTMLElement;
      if (target) {
        const publicId = target.getAttribute('data-public-id');
        if (publicId) {
          e.stopPropagation();
          navigate(`/profile-redirect/${encodeURIComponent(publicId)}`);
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

  // "Did I stamp/save this?" is per-viewer, so a list view resolves it for the
  // whole page in one query per table and hands the answers down as props (see
  // Feed.tsx). Asking again per card is what turned a single feed render into
  // 2xN PostgREST round-trips: production edge logs for 2026-08-26 show 407
  // stamps and 481 saved_items requests from one user in ~68 minutes, against a
  // database that was already CPU-starved. Fall back to a per-card lookup only
  // when the parent genuinely did not supply the value — a post opened on its
  // own, where one round-trip is the correct cost.
  //
  // Keyed on session.user.id rather than the session object: Supabase mints a
  // new session object on every token refresh, so depending on the object
  // re-ran both queries for every card on a timer.
  useEffect(() => {
    if (!session) return;
    if (post.isSaved === undefined) checkIfSaved();
    if (post.isStamped === undefined) checkIfStampedStatus();
  }, [session?.user.id, post.id, post.isSaved, post.isStamped]);

  /**
   * Adopt interaction state that arrives AFTER first render.
   *
   * Feed.tsx no longer resolves like/repost/save state inside the persisted
   * feed query — that state is viewer-specific and the feed payload is
   * persisted under a key with no viewer scoping, so it moved to a separate,
   * viewer-scoped, never-persisted query whose result is merged into these
   * props a moment later. Without this effect, the initial `useState(...)`
   * calls above would have captured the pre-merge placeholders (all false)
   * and a returning viewer's own likes and saves would render permanently
   * un-highlighted until the card happened to remount.
   *
   * The sync is suppressed only while a toggle is genuinely in flight. The
   * mutations below write the new value into the query cache optimistically,
   * which flows straight back down as a new prop — so during that window the
   * props and this local state agree, and after it the server is authoritative
   * again. Undefined props are ignored entirely: that is the standalone-post
   * case (PostPage) which the per-card fallback above covers.
   *
   * `pendingToggleCount` is a COUNTER, not a boolean. The Phase 4 version was
   * a boolean set to `true` on every toggle and never reset, which silently
   * disabled this sync permanently after a viewer's first like — the card then
   * ignored server truth for the rest of its life. A counter also handles
   * overlapping toggles (like, then save before the like settles): the sync
   * resumes only once the last one finishes, not the first.
   */
  const pendingToggleCount = useRef(0);
  useEffect(() => {
    if (pendingToggleCount.current > 0) return;
    if (post.isStamped !== undefined) setIsStamped(post.isStamped);
    if (post.isReposted !== undefined) setIsReposted(post.isReposted);
    if (post.isSaved !== undefined) setIsSaved(post.isSaved);
  }, [post.isStamped, post.isReposted, post.isSaved]);

  /**
   * Wraps a toggle so the in-flight window is tracked correctly even when the
   * mutation throws. Returns the mutation's own promise so callers can await.
   */
  const runToggle = async (action: () => Promise<unknown>) => {
    pendingToggleCount.current += 1;
    try {
      await action();
    } finally {
      pendingToggleCount.current = Math.max(0, pendingToggleCount.current - 1);
    }
  };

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

    const wasSaved = isSaved;
    // Local state moves first so the button responds on this frame; the
    // mutation performs the same optimistic write against the query cache and
    // rolls BOTH back below if the server rejects it.
    setIsSaved(!wasSaved);
    setSavesCount(prev => (wasSaved ? Math.max(0, prev - 1) : prev + 1));

    try {
      await runToggle(() => toggleSave.mutateAsync({ postId: post.id, isActive: wasSaved }));
      // The save prompt, "Guardado · Guardar na coleção" — and gone again if it was an un-save.
      if (wasSaved) dismissSavePrompt({ type: 'post', targetId: post.id });
      else promptSaveToCollection({ type: 'post', targetId: post.id });
    } catch (err) {
      console.error('Error toggling save:', err);
      setIsSaved(wasSaved);
      setSavesCount(prev => (wasSaved ? prev + 1 : Math.max(0, prev - 1)));
      addToast(
        describeSocialError(err, t('errorGeneric') || 'Não foi possível guardar. Tente novamente.', t('accountLockedApi')),
        'error',
      );
    }
  };

  const handleReportPost = () => {
    setShowAuthorMenu(false);
    if (!session) {
      navigate('/auth');
      return;
    }
    setReportReason(null);
    setCustomReportReason('');
    setShowReportConfirm(true);
  };

  /**
   * Negative feedback (§28).
   *
   * Both variants confirm with a toast rather than removing the card mid-scroll: yanking
   * an item out from under someone's thumb is disorienting, and the point of the action is
   * the FUTURE ranking, not this render. The suppression applies from the next request.
   */
  const applyNegativeFeedback = async (
    scope: 'entity' | 'author',
    key: string,
    reason: 'not_relevant' | 'less_from_creator'
  ) => {
    setShowAuthorMenu(false);
    if (!session) {
      navigate('/auth');
      return;
    }
    setIsDismissing(true);
    try {
      await markNotInterested(scope, key, scope === 'entity' ? 'post' : undefined, reason);
      // Refusing a SUGGESTED post is the clearest instruction the discovery cadence receives,
      // and it has to count now rather than on the next visit: the event below is what the
      // engine learns from over the week, the counter is what the next screenful reads.
      if (suggested) {
        recordDiscoveryDismissal();
        recordRecEvent({ type: 'suggestion_dismiss', kind: 'post', id: post.id }, 'home_feed');
      }
      addToast(t('recHidden') || 'Não voltaremos a mostrar isto', 'success');
    } catch {
      // A failed dismissal is not worth an error dialog over a working feed, but it must
      // not silently claim success either.
      addToast(t('recSaveFailed') || 'Não foi possível guardar', 'error');
    } finally {
      setIsDismissing(false);
    }
  };

  const handleNotInterested = () =>
    void applyNegativeFeedback('entity', post.id, 'not_relevant');

  const handleLessFromCreator = () =>
    void applyNegativeFeedback('author', post.author.id, 'less_from_creator');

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
    // Notes-style editor is a page (`/compose`), not PostEditModal.
    navigate(`/compose?edit=${encodeURIComponent(post.id)}`);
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

    const wasStamped = isStamped;

    setIsStamped(!wasStamped);
    setStampsCount(prev => (wasStamped ? Math.max(0, prev - 1) : prev + 1));
    // Like only — 10ms; unlike is silent. Respects OS / browser vibrate-off.
    if (!wasStamped) hapticLike();

    try {
      // A repeated tap is safe: the mutation treats a 23505 unique violation
      // as success, because "the stamp already exists" is the state the tap
      // asked for. See useToggleStamp.
      await runToggle(() => toggleStamp.mutateAsync({ postId: post.id, isActive: wasStamped }));
    } catch (err) {
      console.error('Error stamping post:', err);
      setIsStamped(wasStamped);
      setStampsCount(prev => (wasStamped ? prev + 1 : Math.max(0, prev - 1)));
      addToast(
        describeSocialError(err, t('errorGeneric') || 'Não foi possível registar a reação.', t('accountLockedApi')),
        'error',
      );
    }
  };

  // A double tap on the media likes: it never takes the like away, and on a post
  // already liked it only stamps again.
  const likeByDoubleTap = useDoubleTap(() => {
    if (isStamped) setStampReplays((count) => count + 1);
    else void handleStamp();
  });

  const handleRepost = async () => {
    if (!session) {
      navigate('/auth');
      return;
    }

    const wasReposted = isReposted;
    setIsReposted(!wasReposted);
    setRepostsCount((prev) => (wasReposted ? Math.max(0, prev - 1) : prev + 1));

    try {
      await runToggle(() => toggleRepost.mutateAsync({ postId: post.id, isActive: wasReposted }));
    } catch (err) {
      console.error('Error reposting:', err);
      setIsReposted(wasReposted);
      setRepostsCount((prev) => (wasReposted ? prev + 1 : Math.max(0, prev - 1)));
      addToast(
        describeSocialError(err, t('errorGeneric') || 'Não foi possível republicar.', t('accountLockedApi')),
        'error',
      );
    }
  };

  const authorAvatarRef = useRef<HTMLDivElement | null>(null);
  const handleAuthorClick = () => {
    // Name only the clicked face so duplicate authors in the feed never share
    // the same view-transition-name in one document.
    const node = authorAvatarRef.current;
    if (node) node.style.viewTransitionName = avatarTransitionName(post.author.id);
    withViewTransition(() => navigate(`/profile/${post.author.id}`));
  };
  const armAuthorPrefetch = () => {
    scheduleProfilePrefetch(queryClient, post.author.id, session?.user?.id);
  };
  const cancelAuthorPrefetch = () => {
    cancelProfilePrefetch(post.author.id);
  };

  const formatTime = (timestamp: string) => formatRelativeTime(timestamp, language);

  if (isDeleted) return null;

  // Author and action rows sit on the feed background, outside the 4:5 card.
  return (
    <motion.div
      data-motion-reveal="managed"
      layout={reduceMotion ? false : 'position'}
      initial={reduceMotion || priority ? false : { opacity: 0, y: 22, scale: 0.985 }}
      animate={reduceMotion || priority ? { opacity: 1, y: 0, scale: 1 } : undefined}
      whileInView={{ opacity: 1, y: 0, scale: 1 }}
      viewport={{ once: true, amount: 0.14 }}
      transition={reduceMotion ? { duration: 0 } : motionSprings.card}
      className={cn("w-full min-w-0 lg:max-w-[480px] lg:mx-auto group", className)}
    >
      <div className="min-w-0">
      {/* The two dialogs below are portaled to document.body, like every other panel
          this card opens. Rendered in place they sat INSIDE this card, and the platform's
          "no card inside a card" rule flattened their own card to transparent — the
          reasons floated on the dimmed page with no surface behind them. The card root is
          also a transformed motion.div, which would trap a fixed overlay in its own
          stacking context. */}
      {/* Report confirmation — platform-styled modal, not the browser's native confirm() */}
      {createPortal(
        <AnimatePresence>
          {showReportConfirm && (
            <div className="fixed inset-0 z-[10000] flex items-center justify-center p-4">
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => !isReporting && setShowReportConfirm(false)}
                className="absolute inset-0 bg-black/70 backdrop-blur-sm"
              />
              <motion.div
                initial={{ opacity: 0, scale: 0.95, y: 20 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95, y: 20 }}
                role="dialog"
                aria-modal="true"
                aria-label={t('report') || 'Denunciar'}
                className="ui-card ui-card--flush ui-liquid-dialog relative flex max-h-[85vh] w-full max-w-sm flex-col"
              >
                <div className="shrink-0 px-[14px] pb-3 pt-[14px] text-center">
                  <h3 className="ui-section-label">{t('report') || 'Denunciar'}</h3>
                  <p className="ui-row-desc">
                    {t('selectReportReason') || 'Selecione um motivo'}
                  </p>
                </div>

                {/* A list inside a card is rows, not boxes: the card is the only frame
                    and one hairline separates the reasons. */}
                <div className="min-h-0 flex-1 overflow-y-auto scrollbar-hide border-t border-border">
                  <div className="divide-y divide-border">
                    {REPORT_REASONS.map((r) => (
                      <button
                        key={r.code}
                        type="button"
                        onClick={() => setReportReason(r.code)}
                        disabled={isReporting}
                        aria-pressed={reportReason === r.code}
                        className="ui-row w-full text-left transition-colors hover:bg-surface-2 disabled:opacity-50"
                      >
                        <span className="ui-row-title">{t(r.translationKey)}</span>
                        {reportReason === r.code && <Check size={18} className="text-accent" aria-hidden="true" />}
                      </button>
                    ))}
                  </div>

                  {reportReason === 'other' && (
                    <div className="border-t border-border p-[14px]">
                      <textarea
                        value={customReportReason}
                        onChange={(e) => setCustomReportReason(e.target.value)}
                        placeholder={t('reportReasonOtherPlaceholder') || 'Descreva o motivo...'}
                        rows={3}
                        className="ui-input"
                        autoFocus
                      />
                    </div>
                  )}
                </div>

                <div className="flex shrink-0 gap-3 border-t border-border p-[14px]">
                  <button
                    onClick={() => setShowReportConfirm(false)}
                    disabled={isReporting}
                    className="ui-pill ui-pill--keep-label flex-1 disabled:opacity-50"
                  >
                    {t('cancel') || 'Cancelar'}
                  </button>
                  <button
                    onClick={confirmReportPost}
                    disabled={isReporting || !canSubmitReport}
                    className="ui-pill ui-pill--primary ui-pill--keep-label flex-1 disabled:opacity-50"
                  >
                    {isReporting ? <Loader2 size={16} className="animate-spin" /> : t('report') || 'Denunciar'}
                  </button>
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>,
        document.body
      )}

      {/* Delete confirmation — platform-styled, same pattern as the report modal. */}
      {createPortal(
        <AnimatePresence>
          {showDeleteConfirm && (
            <div className="fixed inset-0 z-[10000] flex items-center justify-center p-4">
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => !isDeleting && setShowDeleteConfirm(false)}
                className="absolute inset-0 bg-black/70 backdrop-blur-sm"
              />
              <motion.div
                initial={{ opacity: 0, scale: 0.95, y: 20 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95, y: 20 }}
                role="dialog"
                aria-modal="true"
                aria-label={t('deletePost') || 'Apagar publicação'}
                className="ui-card ui-card--flush ui-card--padded ui-liquid-dialog relative w-full max-w-sm text-center"
              >
                <h3 className="ui-section-label">{t('deletePost') || 'Apagar publicação'}</h3>
                <p className="ui-row-desc mb-4">
                  {t('confirmDeletePost') || 'Apagar esta publicação definitivamente? Os comentários e reações vão com ela.'}
                </p>
                <div className="flex gap-3">
                  <button
                    onClick={() => setShowDeleteConfirm(false)}
                    disabled={isDeleting}
                    className="ui-pill ui-pill--keep-label flex-1 disabled:opacity-50"
                  >
                    {t('cancel') || 'Cancelar'}
                  </button>
                  <button
                    onClick={confirmDeletePost}
                    disabled={isDeleting}
                    className="ui-pill ui-pill--danger ui-pill--keep-label flex-1 disabled:opacity-50"
                  >
                    {isDeleting ? <Loader2 size={16} className="animate-spin" /> : t('delete') || 'Eliminar'}
                  </button>
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>,
        document.body
      )}

        <div className={cn(
          "mx-auto mb-0.5 flex w-fit max-w-full items-center justify-center gap-2 px-2",
          // On a video's page the author reads left, under the title, with the menu at the end.
          watch && "mx-0 mb-0 w-full justify-between px-0.5",
        )}>
          <div className="flex h-6 min-w-0 items-center gap-2 overflow-hidden">
            <div className="relative h-6 w-6 shrink-0 self-center">
              <div
                ref={authorAvatarRef}
                className="h-6 w-6 overflow-hidden rounded-full border border-border bg-surface-2 cursor-pointer"
                onClick={handleAuthorClick}
                onPointerEnter={armAuthorPrefetch}
                onPointerLeave={cancelAuthorPrefetch}
                onTouchStart={armAuthorPrefetch}
                onTouchEnd={cancelAuthorPrefetch}
                onTouchCancel={cancelAuthorPrefetch}
              >
                <Avatar
                  src={post.author.avatar}
                  userId={post.author.id}
                  className="w-full h-full rounded-full"
                  iconClassName="w-3 h-3 text-muted-foreground"
                />
              </div>
            </div>
            <div className="flex h-6 min-w-0 items-center gap-1.5 leading-none">
              <span
                className="inline-flex h-6 items-center truncate fs-14 font-semibold leading-none text-foreground cursor-pointer hover:underline"
                onClick={handleAuthorClick}
                onPointerEnter={armAuthorPrefetch}
                onPointerLeave={cancelAuthorPrefetch}
                onTouchStart={armAuthorPrefetch}
                onTouchEnd={cancelAuthorPrefetch}
                onTouchCancel={cancelAuthorPrefetch}
              >
                {post.author.name}
              </span>
              {post.author.isVerified && <VerifiedBadge size={15} label={t('verified') || 'Verificado'} />}
              <span className="text-muted-foreground text-xs shrink-0">•</span>
              <span className="text-xs font-medium text-muted-foreground shrink-0">
                {formatTime(post.timestamp)}
              </span>
            </div>
          </div>

          {/* Booking lives on the specialist's profile (owner, 2026-10-22), not on the card. */}
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); setShowAuthorMenu(true); }}
              className="inline-flex h-6 w-[38px] items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground"
              title={t('more') || 'Mais'}
              aria-haspopup="dialog"
              aria-expanded={showAuthorMenu}
            >
              <MoreHorizontal size={18} />
            </button>
          </div>
        </div>

        {/* Suggested, and said so — the reader can tell at a glance why someone they do not
            follow is in their feed. On its OWN line, measured: inside the header row it took a
            third of the author's name at 320px (155 -> 104px) and still truncated itself to
            "Sug...". The card's menu already carries the "não me interessa" that teaches the
            budget to show fewer of these. */}
        {suggested && (
          <p className="mx-auto mb-1 max-w-full truncate px-2 text-center fs-11 font-medium leading-none text-muted-foreground">
            {t('recSuggestedForYou')}
          </p>
        )}

      {!watch && (
      <div
        className={cn(
          'ui-card ui-card--flush feed-post-face flex flex-col relative isolate',
          /* Photo / video / slides keep the tall face; voice posts hug the player. */
          !isAudioPost && 'aspect-[4/5]',
        )}
      >
      <ApprovedStamp active={isStamped} replays={stampReplays} />
      {/* The card's own heading block: the moderation notice and the post's title share
          one 14px inset (the card owns its padding once) instead of each guessing its own
          — the title used to sit flush against the card's top edge. */}
      {((post.status && post.status !== 'approved') || (post.title && !canvasEntry && !isPickedCover(post.image))) && (
        <div className="space-y-2 px-[14px] pb-2 pt-[14px]">
          {/* Moderation state. RLS only ever hands a non-approved post to its own
              author (or an admin), so this banner is never seen by the public. */}
          {post.status && post.status !== 'approved' && (
            <div className="rounded-[14px] bg-surface-2 px-3 py-2">
              <div className="flex items-center gap-2">
                <Clock size={14} className="text-accent shrink-0" />
                <span className="text-xs font-semibold text-foreground">
                  {post.status === 'pending'
                    ? (t('postPendingApproval') || 'Aguarda aprovação da equipa — visível só para si.')
                    : post.status === 'shadowbanned'
                      ? t('postShadowbanned')
                      : (t('postRejected') || 'Publicação rejeitada — visível só para si.')}
                </span>
              </div>
              {post.moderation_note && (
                <p className="mt-1.5 text-xs font-medium text-muted-foreground leading-relaxed">
                  {post.moderation_note}
                </p>
              )}
            </div>
          )}

          {/* A picked cover (Canvas photo or legacy template) already sets the title
              over the artwork, so showing it here as well would print it twice. */}
          {post.title && !canvasEntry && !isPickedCover(post.image) && (
            <p className="ui-row-title">
              {post.title}
            </p>
          )}
        </div>
      )}

      {/* Media Content */}
      <div
        className={cn(
          'relative overflow-hidden',
          isAudioPost ? 'flex-none' : 'flex-1 min-h-0',
        )}
        onClick={likeByDoubleTap}
      >
        {videoId ? (
          <div
            onClick={() => setShowVideoModal(true)}
            className="w-full h-full bg-black overflow-hidden relative cursor-pointer group/video"
          >
            <img
              src={mediaSrc(videoId ? externalVideoStill(videoId, 'hq') : undefined)}
              alt={post.title || ''}
              className="w-full h-full object-cover opacity-80 group-hover/video:opacity-100 transition-opacity"
              referrerPolicy="no-referrer"
              loading={priority ? 'eager' : 'lazy'}
              fetchPriority={priority ? 'high' : 'auto'}
              decoding="async"
            />
            <div className="absolute inset-0 bg-black/30 group-hover/video:bg-black/15 transition-colors flex items-center justify-center">
              <div className="w-14 h-14 rounded-full bg-accent text-accent-foreground flex items-center justify-center group-hover/video:scale-110 transition-transform">
                <Play size={22} fill="currentColor" className="ml-1" />
              </div>
            </div>
          </div>
        ) : hasSlides ? (
          /* Cover first, then the slides — swipe horizontally without leaving the feed.
             Vertical scrolling still moves the feed; only the horizontal gesture
             changes slide. One fixed height for every post's
             carousel (staticHeight) so swiping between panels never resizes the
             card — panels clip their overflow instead of growing it. */
          <PostCarousel
            activeIndex={slideIndex}
            onIndexChange={handleSlideChange}
            showIndicator={false}
            enableKeyboard
            staticHeight
            className="h-full"
            ariaLabel={post.title || t('postDescription')}
          >
            {renderCover(true, true)}
            {slides.map((slide) => (
              <div key={slide.id} className="h-full">
                <PostSlideView slide={slide} clamp />
              </div>
            ))}
          </PostCarousel>
        ) : post.audio_url ? (
          /* Full-bleed audio face: waves under play (parallel with listens);
             scrub runs longer on the top row; ui-card clips the bottom contour. */
          <div>
            <div
              className={cn('feed-audio-face', audioFaceTint && 'feed-audio-face--tinted')}
              style={
                audioFaceTint
                  ? ({
                      ['--vnp-tint-bg' as string]: audioFaceTint.background,
                      ['--vnp-tint-ink' as string]: audioFaceTint.text,
                      ['--vnp-tint-muted' as string]: audioFaceTint.muted,
                      ['--vnp-tint-fill' as string]: audioFaceTint.fill,
                      ...(audioSpeakerTint
                        ? {
                            ['--vnp-mute-bg' as string]: audioSpeakerTint.background,
                            ['--vnp-mute-ink' as string]: audioSpeakerTint.text,
                          }
                        : null),
                    } as React.CSSProperties)
                  : undefined
              }
            >
              <VoiceNotePlayer
                src={post.audio_url}
                variant="card"
                tint={audioFaceTint ?? undefined}
                postId={post.id}
                onListenCount={(listens) => setAudioListens(listens)}
                aria-label={t('catAudio') || 'Áudio'}
                className="feed-audio-face__player"
              />
              <p className="feed-audio-face__listens fs-12 font-normal tabular-nums">
                {(audioListens === 1 ? t('audioListenedOne') : t('audioListenedMany')).replace(
                  '{count}',
                  formatCount(audioListens, language),
                )}
              </p>
            </div>
            {post.content ? (
              <div className="ui-row-desc px-[14px] pb-3 pt-1 text-sm whitespace-pre-wrap break-words">
                {post.content.replace(/<[^>]*>/g, '')}
              </div>
            ) : null}
          </div>
        ) : (
          renderCover(true, true)
        )}

          {hasSlides && (
            <div
              className="absolute inset-x-0 bottom-3 z-30 flex items-center justify-center gap-1 px-1"
              role="group"
              aria-label={t('slideNavigation') || 'Navegação dos slides'}
            >
              {slideDotIndexes.map((index, visibleIndex) => {
                const isActive = index === slideIndex;
                const isWindowEdge = slideCount > slideDotIndexes.length
                  && ((visibleIndex === 0 && index > 0) || (visibleIndex === slideDotIndexes.length - 1 && index < slideCount - 1));

                return (
                  <button
                    key={index}
                    type="button"
                    onClick={() => handleSlideChange(index)}
                    aria-label={`${index + 1} / ${slideCount}`}
                    aria-current={isActive ? 'true' : undefined}
                    className={cn(
                      "h-1.5 w-1.5 shrink-0 rounded-full transition-all hover:bg-white",
                      isActive ? "scale-125 bg-accent" : "bg-white/40",
                      isWindowEdge && !isActive && "scale-75"
                    )}
                  />
                );
              })}
              {/* Beside the dots, not stacked below them — same row, same z-layer,
                  so it reads as one small cluster of controls over the cover. */}
              {post.referencedArticle && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    navigate(`/blog/${encodeURIComponent(post.referencedArticle!.slug)}`);
                  }}
                  title={post.referencedArticle.title}
                  className="ml-1 flex shrink-0 items-center gap-1 rounded-full bg-black/55 px-2 py-0.5 fs-10 font-bold text-white backdrop-blur-sm transition-colors hover:bg-black/70"
                >
                  <BookOpen size={10} className="shrink-0" />
                  {t('postArticleReferenceCta') || 'Referência'}
                </button>
              )}
            </div>
          )}

          {/* A post with no carousel (single image, uploaded photo, video) has nowhere
              to sit beside — the corner is the only place left, so the button stands
              alone there instead of being dropped. */}
          {!hasSlides && post.referencedArticle && (
            <div className="absolute bottom-3 right-3 z-30">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  navigate(`/blog/${encodeURIComponent(post.referencedArticle!.slug)}`);
                }}
                title={post.referencedArticle.title}
                className="flex items-center gap-1 rounded-full bg-black/55 px-2 py-0.5 fs-10 font-bold text-white backdrop-blur-sm transition-colors hover:bg-black/70"
              >
                <BookOpen size={10} className="shrink-0" />
                {t('postArticleReferenceCta') || 'Referência'}
              </button>
            </div>
          )}

      </div>
      </div>
      )}

      {/* The comment field is glued to the card. The other controls follow it. */}
        <div className="w-full">
          <GroupContentComment
            postId={post.id}
            count={commentsCount}
            onPosted={() => setCommentsCount((count) => count + 1)}
            onOpen={() => setShowComments(true)}
          />
        </div>

      {/* Actions stay directly on the feed background, below the comment field. */}
        <div className={cn(
          "mt-0.5 flex min-h-6 flex-wrap items-center justify-center gap-0.5 px-1 text-foreground sm:px-2",
          watch && "mt-3 justify-start px-0 sm:px-0",
        )}>
          <button
            type="button"
            onClick={handleStamp}
            title={t('like') || 'Gostar'}
            className={cn(
              "inline-flex h-6 items-center gap-1.5 rounded-full px-1.5 text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground sm:px-2",
              isStamped && "text-accent"
            )}
          >
            <ReactionIcon kind="like" active={isStamped}><CheckCircle2 size={18} className={cn(isStamped && "fill-accent text-black")} /></ReactionIcon>
            <span className="fs-12 font-normal tabular-nums">{formatCount(stampsCount, language)}</span>
          </button>

          <button
            type="button"
            onClick={handleRepost}
            title={t('repost') || 'Repostar'}
            className={cn(
              "inline-flex h-6 items-center gap-1.5 rounded-full px-1.5 text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground sm:px-2",
              isReposted && "text-accent"
            )}
          >
            <ReactionIcon kind="repost" active={isReposted}><Repeat2 size={18} /></ReactionIcon>
            <span className="fs-12 font-normal tabular-nums">{formatCount(repostsCount, language)}</span>
          </button>

          <div className="flex min-w-0 items-center gap-0.5">

            {hasSlides && post.content && (
              <button
                type="button"
                onClick={handleTranslate}
                title={t('translate')}
                aria-label={t('translate')}
                className="inline-flex h-6 w-[38px] items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground"
              >
                <Languages size={18} aria-hidden="true" />
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowShareMenu(true)}
              title={t('share') || 'Partilhar'}
              className="inline-flex h-6 w-[38px] items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground"
            >
              <Share2 size={18} />
            </button>

            <button
              type="button"
              onClick={handleToggleSave}
              title={t('save') || 'Guardar'}
              className={cn(
                "inline-flex h-6 w-[38px] items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground",
                isSaved && "text-accent"
              )}
            >
              <ReactionIcon kind="save" active={isSaved}><Bookmark size={18} className={cn(isSaved && "fill-accent")} /></ReactionIcon>
            </button>
          </div>
        </div>

      {/* On a video's page: the description in full, under the actions — the player first, then the words. */}
      {watch && processedContent && (
        <div className="mt-3 rounded-2xl bg-surface-2 px-4 py-3" data-testid="video-description">
          {renderDescriptionHtml("prose dark:prose-invert max-w-none fs-14 leading-relaxed text-foreground")}
        </div>
      )}

      {/* Video Modal — the player only exists here, on click, so the card
          itself never shows the video host's own chrome. */}
      {createPortal(
        <AnimatePresence>
          {showVideoModal && videoId && (
            <div
              className="fixed inset-0 z-[10000] flex items-center justify-center p-4 bg-black/90 backdrop-blur-md"
              onClick={() => setShowVideoModal(false)}
            >
              <motion.div
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.95 }}
                className="ui-card ui-card--flush ui-liquid-dialog w-full max-w-2xl relative"
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  onClick={() => setShowVideoModal(false)}
                  className="ui-control absolute right-3 top-3 z-10"
                  aria-label={t('close')}
                >
                  <X size={18} />
                </button>
                {videoId && (
                  <ExternalVideoPlayer videoId={videoId} title={post.title || t('video') || 'Vídeo'} autoplay className="rounded-none" />
                )}
              </motion.div>
            </div>
          )}
        </AnimatePresence>,
        document.body
      )}

      {/* Post actions use the same responsive sheet language as comments, but
          keep an intrinsic height so the panel only occupies the space needed
          by the actions that are actually available for this post. */}
      {createPortal(
        <AnimatePresence>
          {showAuthorMenu && (
            <div
              className="fixed inset-0 z-[10000] flex flex-col justify-end sm:items-center sm:justify-center"
              onClick={() => setShowAuthorMenu(false)}
            >
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="absolute inset-0 bg-black/70 backdrop-blur-sm"
              />
              <motion.div
                initial={{ y: '100%' }}
                animate={{ y: 0 }}
                exit={{ y: '100%' }}
                transition={{ type: 'spring', damping: 28, stiffness: 320 }}
                role="dialog"
                aria-modal="true"
                aria-label={t('postOptions')}
                onClick={(e) => e.stopPropagation()}
                className="ui-card ui-card--flush ui-card--sheet ui-liquid-dialog ui-liquid-dialog--sheet relative flex w-full flex-col sm:max-w-lg"
              >
                <div className="ui-sheet-head">
                  <h3 className="ui-section-label">{t('postOptions')}</h3>
                  <button
                    type="button"
                    onClick={() => setShowAuthorMenu(false)}
                    className="ui-control"
                    aria-label={t('close')}
                  >
                    <X size={18} />
                  </button>
                </div>

                {/* Rows, not boxes: the sheet is the only frame, one hairline between
                    actions, and no icon tile repeating what the label already says. */}
                <div className="divide-y divide-border pb-[env(safe-area-inset-bottom)]">
                  {isOwnPost ? (
                    <>
                      {!videoId && (
                        <button
                          type="button"
                          onClick={handleEditPost}
                          className="ui-row w-full text-left transition-colors hover:bg-surface-2"
                        >
                          <span className="ui-row-title">{t('editPostAction')}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={async () => {
                          setShowAuthorMenu(false);
                          try {
                            const accounts = await fetchPromotePostTargets(post.id);
                            if (accounts.length === 0) {
                              addToast(t('promotePostUnavailable'), 'error');
                              return;
                            }
                            openPromotePost(accounts[0].id, post.id);
                          } catch {
                            addToast(t('promotePostUnavailable'), 'error');
                          }
                        }}
                        className="ui-row w-full text-left transition-colors hover:bg-surface-2"
                      >
                        <span className="ui-row-title">{t('promotePost')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => { setShowAuthorMenu(false); setShowDeleteConfirm(true); }}
                        className="ui-row w-full text-left transition-colors hover:bg-surface-2"
                      >
                        <span className="ui-row-title">{t('deletePost')}</span>
                      </button>
                    </>
                  ) : (
                    <>
                      {/*
                        "Not interested" (§28). Two scopes, because they mean different
                        things: hiding this post is permanent and affects nothing else,
                        while "less from this author" expires — a recommender that
                        permanently amputates a creator off one bad afternoon is worse
                        than one that occasionally repeats itself.

                        Deliberately separate from Report directly below it. A report is a
                        SAFETY signal, not a statement that the topic is boring, and the
                        engine scores it as exactly zero interest evidence.
                      */}
                      <button
                        type="button"
                        onClick={handleNotInterested}
                        disabled={isDismissing}
                        className="ui-row w-full text-left transition-colors hover:bg-surface-2 disabled:opacity-50"
                      >
                        <span className="ui-row-title">
                          {t('recNotInterested') || 'Não tenho interesse'}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={handleLessFromCreator}
                        disabled={isDismissing}
                        className="ui-row w-full text-left transition-colors hover:bg-surface-2 disabled:opacity-50"
                      >
                        <span className="ui-row-title">
                          {t('recLessFromCreator') || 'Ver menos deste autor'}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={handleReportPost}
                        disabled={isReporting}
                        className="ui-row w-full text-left transition-colors hover:bg-surface-2 disabled:opacity-50"
                      >
                        <span className="ui-row-title">{t('report')}</span>
                      </button>
                    </>
                  )}
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>,
        document.body
      )}

      {createPortal(
        <AnimatePresence>
          {showEditPost && session && (
            <React.Suspense fallback={null}>
              <PostEditModal
                post={post}
                session={session}
                onClose={() => setShowEditPost(false)}
              />
            </React.Suspense>
          )}
        </AnimatePresence>,
        document.body
      )}

      {/* Comments — a bottom sheet opened from the feed card.
          It has its own overlay/backdrop so it remains above the card.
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
              focusCommentId={focusCommentId}
              onClose={() => {
                setShowComments(false);
                if (focusCommentId) {
                  const next = new URLSearchParams(searchParams);
                  next.delete('comment');
                  setSearchParams(next, { replace: true });
                }
              }}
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
              url={siteUrl(`/post/${post.id}`)}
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

/**
 * Feed's highest-frequency render target — one instance per visible post,
 * re-rendering on every stamp/repost/save anywhere in the list before this
 * (Phase 8). Plain React.memo (default shallow prop comparison), not a
 * custom comparator: `post` only changes identity when Feed.tsx's
 * feedItemsWithInteractions actually recomputed THIS item's own flags (see
 * that file), `session`/`className`/`onDeleted`/`priority` are all already
 * stable or primitive from every real call site. A custom comparator would
 * only buy back the rare case of a session-identity change (hourly token
 * refresh) re-rendering every visible card — not worth the extra
 * maintenance surface for that.
 */
export const PostCard = React.memo(PostCardImpl);
