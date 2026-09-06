import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Eye, Heart, Loader2, MoreHorizontal, Trash2, Volume2, VolumeX, X } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useStoryPlaybackTokens } from '../hooks/useStoryPlaybackTokens';
import { StoryVideo } from './StoryVideo';
import { StoryText } from './StoryText';
import { useLanguage } from '../lib/LanguageContext';
import { useAuth } from '../lib/AuthContext';
import { useToast } from '../lib/ToastContext';
import { formatRelativeTime } from '../lib/utils';
import { Avatar } from './Avatar';

interface StoryViewer {
  viewer_id: string;
  viewed_at: string;
  full_name: string | null;
  avatar_url: string | null;
}

export interface LightboxStory {
  id: string;
  user_id: string;
  media_url: string;
  description: string | null;
  created_at: string;
  /**
   * When this story stops being visible. `get_paginated_turismo_posts` has
   * always returned it; this type simply did not declare it, so every caller
   * was structurally discarding the one field that makes a story ephemeral.
   * Nullable because the column is — see storyExpiry.ts, which owns the rule.
   */
  expires_at: string | null;
  reactions_count: number | null;
  views_count: number | null;
  full_name: string | null;
  avatar_url: string | null;
  /**
   * 'image' | 'video'. Absent on rows read from a cache written before video stories
   * existed, which is why every check below is `=== 'video'` rather than `!== 'image'`:
   * an unknown media type renders as the photo it has always been.
   */
  media_type?: string | null;
  /**
   * R2 object key, NOT a URL — the video is only reachable through the token-gated
   * /story-media route. `media_url` still holds a poster image for video stories, which is
   * what lets the strip, the feed card and the map pin render one without knowing it is a
   * video.
   */
  video_path?: string | null;
  duration_seconds?: number | null;
  width?: number | null;
  height?: number | null;
  /**
   * Text stories only: names a background preset. `description` carries the story itself
   * rather than a caption, and `media_url` holds the rendered image the thumbnail surfaces
   * use — this viewer draws the text natively instead.
   */
  background_id?: string | null;
}

interface StoryLightboxProps {
  stories: LightboxStory[];
  /** Story to show. `null` closes the lightbox. */
  activeId: string | null;
  /**
   * Where the story sat on screen when it was opened. The panel grows out of
   * that box and shrinks back into it on close; without one it just fades.
   */
  originRect?: DOMRect | null;
  onActiveIdChange: (id: string) => void;
  onClose: () => void;
}

/** Largest the panel is ever drawn, before the viewport clamps it further. */
const MAX_PANEL_WIDTH = 460;
const PANEL_ASPECT = 16 / 9;

function usePanelBox() {
  const read = () => {
    const vw = typeof window === 'undefined' ? 1024 : window.innerWidth;
    const vh = typeof window === 'undefined' ? 768 : window.innerHeight;
    const width = Math.min(vw - 24, MAX_PANEL_WIDTH);
    const height = Math.min(vh - 24, Math.round(width * PANEL_ASPECT));
    return { vw, vh, width, height, left: (vw - width) / 2, top: (vh - height) / 2 };
  };

  const [box, setBox] = useState(read);
  useEffect(() => {
    const onResize = () => setBox(read());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  return box;
}

/**
 * The story viewer the feed opens in place, instead of routing to /turismo.
 *
 * The open/close animation is computed rather than left to a layout animation:
 * the panel's box is derived from the viewport up front, so the transform that
 * maps it onto the thumbnail is known on the very first frame. That matters
 * here because the thumbnail lives inside the coverflow's `preserve-3d` stage,
 * where a measured layout animation has a rotated, perspective-projected
 * ancestor to reason about and does not reliably land where it should.
 *
 * /turismo keeps its own vertical, TikTok-style viewer; this one is the
 * in-place, one-story-at-a-time reading of the same `turismo_posts` data, and
 * calls the same view/reaction RPCs.
 */
export function StoryLightbox({
  stories,
  activeId,
  originRect,
  onActiveIdChange,
  onClose,
}: StoryLightboxProps) {
  const { t, language } = useLanguage();
  const { user } = useAuth();
  const { addToast } = useToast();
  const queryClient = useQueryClient();
  const panel = usePanelBox();

  // Counted locally so a reaction and a view register immediately; the strip's
  // own poll brings the authoritative numbers back within the minute.
  const [reacted, setReacted] = useState<Record<string, boolean>>({});
  const [bumps, setBumps] = useState<Record<string, number>>({});

  const [viewersOpen, setViewersOpen] = useState(false);
  const [showMenu, setShowMenu] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // Sound on. Muting existed only to get past autoplay policy; now that a story video never
  // starts on its own, the tap that starts it IS the gesture browsers require, so there is
  // nothing left to work around. The speaker button below still turns it off.
  const [muted, setMuted] = useState(false);

  const index = useMemo(
    () => stories.findIndex((s) => s.id === activeId),
    [stories, activeId]
  );
  const story = index >= 0 ? stories[index] : null;
  const isOwner = !!user && !!story && user.id === story.user_id;

  // All keyed to whichever story was open when they were shown — turning the
  // page underneath them (arrow keys, swipe) would otherwise leave a stale
  // panel open over the new story's photo.
  useEffect(() => {
    setViewersOpen(false);
    setShowMenu(false);
    setConfirmDelete(false);
  }, [story?.id]);

  // Loaded as soon as the owner opens their own story, not on demand — the
  // first few avatars sit directly on the photo (see the viewers chip below)
  // so they need to already be there before anyone taps anything.
  const { data: viewers, isLoading: viewersLoading } = useQuery({
    queryKey: ['turismo-post-viewers', story?.id],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_turismo_post_viewers', {
        p_post_id: story!.id,
      });
      if (error) throw error;
      return (data ?? []) as StoryViewer[];
    },
    enabled: isOwner && !!story,
    staleTime: 0,
    refetchOnMount: 'always',
  });

  const { tokens: playbackTokens, retryOnError } = useStoryPlaybackTokens(stories);
  const isVideoStory = story?.media_type === 'video';
  const isTextStory = story?.media_type === 'text';

  const deleteStory = async () => {
    if (!story) return;
    setDeleting(true);
    try {
      const { error } = await supabase.from('turismo_posts').delete().eq('id', story.id);
      if (error) throw error;
      queryClient.invalidateQueries({ queryKey: ['turismo-stories-strip'] });
      queryClient.invalidateQueries({ queryKey: ['turismo-posts'] });
      addToast(t('storyDeleted'), 'success');
      onClose();
    } catch (err) {
      console.error('Error deleting story:', err);
      addToast(t('toastErrDeleteStory'), 'error');
    } finally {
      setDeleting(false);
      setConfirmDelete(false);
    }
  };

  const go = useCallback(
    (dir: number) => {
      if (stories.length < 2 || index < 0) return;
      const next = (((index + dir) % stories.length) + stories.length) % stories.length;
      onActiveIdChange(stories[next].id);
    },
    [index, stories, onActiveIdChange]
  );

  // Deliberately does NOT toggle `no-nav` — same as StoryComposer, which this
  // panel is dressed to match. That class forces `main`'s left rail padding to
  // 0 and hides the fixed sidebar/nav (see index.css), a layout recalculation
  // across the whole page that on desktop (a 392px rail collapsing, a sticky
  // sidebar disappearing) is heavy enough, underneath an animating
  // backdrop-blur overlay, to read as a flash. The panel is only ~460px wide;
  // it never needed the header gone to make room for itself.
  useEffect(() => {
    if (!story) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowRight') go(1);
      else if (e.key === 'ArrowLeft') go(-1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [story, go, onClose]);

  // One view per story per opening. Still non-blocking — a view counter is not worth
  // interrupting someone's reading over — but no longer SILENT.
  //
  // This used to be `.then(undefined, () => {})`, which discarded the error object entirely.
  // That is how the counter managed to fail 100% of the time, for the entire life of the
  // feature, without anyone noticing: the RPC raised on every call from a non-author (an
  // ambiguous `post_id` in its ON CONFLICT clause — fixed in 20260906090000), PostgREST
  // returned 400, and this threw it away. A write that is allowed to fail quietly still has
  // to say so somewhere.
  useEffect(() => {
    if (!story) return;
    supabase.rpc('increment_turismo_views', { post_id: story.id }).then(({ error }) => {
      if (error) console.error('increment_turismo_views failed', error);
    }, (error) => console.error('increment_turismo_views failed', error));
  }, [story?.id]);

  // Swipe (touch/mouse drag) and scroll (wheel) both advance the same way the
  // coverflow strip itself does — horizontal drag left/right, or a vertical
  // wheel tick, since that's the far more common desktop input and "scroll to
  // advance" is the literal ask. One step per gesture: a swipe fires on
  // release past the distance threshold, and a wheel tick locks out further
  // ticks for a short cooldown so one continuous trackpad scroll doesn't fire
  // through several stories at once.
  const dragStart = useRef<{ x: number; y: number } | null>(null);
  const wheelLocked = useRef(false);

  // A swipe up on the viewers chip opens the full list, same gesture as
  // dismissing pulls a sheet down elsewhere in the app. A plain tap still
  // works too (onClick fires normally when the pointer barely moves).
  const viewersDragStart = useRef<number | null>(null);
  const onViewersPointerDown = (e: React.PointerEvent) => {
    e.stopPropagation();
    viewersDragStart.current = e.clientY;
  };
  const onViewersPointerUp = (e: React.PointerEvent) => {
    e.stopPropagation();
    const start = viewersDragStart.current;
    viewersDragStart.current = null;
    if (start !== null && start - e.clientY > 20) setViewersOpen(true);
  };

  const onPointerDown = (e: React.PointerEvent) => {
    dragStart.current = { x: e.clientX, y: e.clientY };
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const start = dragStart.current;
    dragStart.current = null;
    if (!start) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) go(dx < 0 ? 1 : -1);
  };

  const onWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    if (wheelLocked.current) return;
    const delta = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
    if (Math.abs(delta) < 24) return;
    wheelLocked.current = true;
    go(delta > 0 ? 1 : -1);
    window.setTimeout(() => { wheelLocked.current = false; }, 420);
  };

  const react = async () => {
    if (!story) return;
    if (!user) { addToast(t('needLoginToReact'), 'info'); return; }
    if (reacted[story.id]) return;
    setReacted((r) => ({ ...r, [story.id]: true }));
    setBumps((b) => ({ ...b, [story.id]: (b[story.id] ?? 0) + 1 }));
    const { error } = await supabase.rpc('increment_turismo_reactions', { post_id: story.id });
    if (error) {
      setReacted((r) => ({ ...r, [story.id]: false }));
      setBumps((b) => ({ ...b, [story.id]: Math.max(0, (b[story.id] ?? 1) - 1) }));
    }
  };

  // The transform that lays the panel exactly over the thumbnail. Scaling about
  // the centre means only the two centres have to be matched up.
  //
  // Opacity stays at 1 throughout: the panel grows out of the card and shrinks
  // back onto it at full strength, so it reads as the photo itself moving rather
  // than as one image cross-fading into another.
  const from = originRect
    ? {
        opacity: 1,
        scale: originRect.width / panel.width,
        x: originRect.left + originRect.width / 2 - (panel.left + panel.width / 2),
        y: originRect.top + originRect.height / 2 - (panel.top + panel.height / 2),
      }
    : { opacity: 0, scale: 0.92, x: 0, y: 0 };

  // Same easing the coverflow itself moves on, so opening a card and turning one
  // feel like the same object. A tween rather than a spring because the backdrop
  // has to fade on exactly the same clock — a spring's settle time is not a
  // number you can hand to a duration.
  const MOVE = { duration: 0.34, ease: [0.22, 1, 0.36, 1] as const };

  const body = (
    <AnimatePresence>
      {story && (
        <div
          key="story-lightbox"
          role="dialog"
          aria-modal="true"
          aria-label={t('story') || 'Story'}
          onClick={(event) => event.stopPropagation()}
          onWheel={(event) => event.stopPropagation()}
          className="fixed inset-0 z-[100] overscroll-none"
        >
          {/* The backdrop is a sibling of the panel, not its parent. As a parent
              its exit fade multiplied into the panel underneath, so the shrink
              was running invisibly behind an already-transparent layer and the
              close read as a plain fade. */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={MOVE}
            onClick={onClose}
            className="absolute inset-0 bg-black/60 backdrop-blur-md"
          />

          <motion.div
            initial={from}
            animate={{ opacity: 1, scale: 1, x: 0, y: 0 }}
            exit={from}
            transition={MOVE}
            onClick={(e) => e.stopPropagation()}
            onPointerDown={stories.length > 1 ? onPointerDown : undefined}
            onPointerUp={stories.length > 1 ? onPointerUp : undefined}
            onPointerCancel={() => { dragStart.current = null; }}
            onWheel={stories.length > 1 ? onWheel : undefined}
            style={{
              position: 'fixed',
              left: panel.left,
              top: panel.top,
              width: panel.width,
              height: panel.height,
              touchAction: 'pan-y',
            }}
            className="overflow-hidden rounded-sm bg-white/10 backdrop-blur-2xl backdrop-saturate-150"
          >
            {isTextStory ? (
              <StoryText text={story.description} backgroundId={story.background_id} />
            ) : isVideoStory ? (
              // Only one story is on screen at a time here, so the open one is always the
              // active slide.
              <StoryVideo
                storyId={story.id}
                posterUrl={story.media_url}
                token={playbackTokens[story.id]}
                active
                muted={muted}
                onError={retryOnError}
                alt={story.description || t('storyVideoAlt')}
                playLabel={t('playStoryVideo')}
              />
            ) : (
              <img
                src={story.media_url}
                alt={story.description || t('storyAlt')}
                referrerPolicy="no-referrer"
                className="absolute inset-0 w-full h-full object-contain"
              />
            )}

            {/* From here down the panel is dressed exactly like a card in the
                strip: the same scrim, the same accent-ringed avatar, the same
                black/40 chips, the caption in the same white type. No frame
                around the panel and no surfaces of its own — everything simply
                sits on the photo, so growing one into the other is continuous. */}
            <div className="absolute inset-0 bg-gradient-to-b from-black/30 via-transparent to-black/80 pointer-events-none" />

            <div className="absolute inset-x-3 top-3 flex items-start justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Avatar
                  src={story.avatar_url}
                  className="w-7 h-7 rounded-full border-2 border-accent overflow-hidden shrink-0"
                />
                <div className="min-w-0 flex items-baseline gap-1.5">
                  <span className="text-sm font-bold text-white truncate">
                    {story.full_name || t('anonymous')}
                  </span>
                  <span className="text-xs font-semibold text-white/60 shrink-0">
                    {formatRelativeTime(story.created_at, language)}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {isVideoStory && (
                  <button
                    onClick={() => setMuted((m) => !m)}
                    aria-label={muted ? t('unmute') : t('mute')}
                    aria-pressed={!muted}
                    className="w-7 h-7 flex items-center justify-center bg-black/40 backdrop-blur-md rounded-sm text-white transition-colors hover:bg-black/60"
                  >
                    {muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
                  </button>
                )}
                {isOwner && (
                  <button
                    onClick={() => setShowMenu(true)}
                    aria-label={t('more')}
                    className="w-7 h-7 flex items-center justify-center bg-black/40 backdrop-blur-md rounded-sm text-white transition-colors hover:bg-black/60"
                  >
                    <MoreHorizontal size={14} />
                  </button>
                )}
                <button
                  onClick={onClose}
                  aria-label={t('close')}
                  className="w-7 h-7 flex items-center justify-center bg-black/40 backdrop-blur-md rounded-sm text-white transition-colors hover:bg-black/60"
                >
                  <X size={14} />
                </button>
              </div>
            </div>

            {stories.length > 1 && (
              <>
                <button
                  onClick={() => go(-1)}
                  aria-label={t('previous')}
                  className="absolute left-2 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center bg-black/40 backdrop-blur-md rounded-full text-white transition-colors hover:bg-black/60"
                >
                  <ChevronLeft size={18} />
                </button>
                <button
                  onClick={() => go(1)}
                  aria-label={t('next')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center bg-black/40 backdrop-blur-md rounded-full text-white transition-colors hover:bg-black/60"
                >
                  <ChevronRight size={18} />
                </button>
              </>
            )}

            <div className="absolute inset-x-3 bottom-3 flex flex-col gap-2">
              {/* Not for a text story: there `description` IS the story, already filling the
                  panel above, and repeating it as a caption would show it twice. */}
              {story.description && !isTextStory && (
                <p className="text-sm font-bold text-white leading-tight max-h-24 overflow-y-auto scrollbar-hide">
                  {story.description}
                </p>
              )}
              <div className="flex items-center gap-2">
                <button
                  onClick={react}
                  aria-pressed={!!reacted[story.id]}
                  className={
                    'flex items-center gap-1 px-1.5 py-0.5 rounded-sm text-xs font-bold transition-all active:scale-95 ' +
                    (reacted[story.id]
                      ? 'bg-accent text-accent-foreground'
                      : 'bg-black/40 backdrop-blur-md text-white hover:bg-black/60')
                  }
                >
                  <Heart size={10} className={reacted[story.id] ? 'fill-current' : 'fill-white'} />
                  {(story.reactions_count ?? 0) + (bumps[story.id] ?? 0)}
                </button>
                {isOwner ? (
                  // Always visible, no tap needed — a swipe up (or a plain
                  // tap) on the chip itself opens the full list.
                  <button
                    onClick={() => setViewersOpen(true)}
                    onPointerDown={onViewersPointerDown}
                    onPointerUp={onViewersPointerUp}
                    onPointerCancel={() => { viewersDragStart.current = null; }}
                    className="flex items-center gap-1.5 pl-1 pr-2 py-0.5 bg-black/40 backdrop-blur-md rounded-sm text-xs font-bold text-white transition-colors hover:bg-black/60"
                  >
                    {viewers && viewers.length > 0 ? (
                      <span className="flex -space-x-1.5">
                        {viewers.slice(0, 3).map((v) => (
                          <Avatar
                            key={v.viewer_id}
                            src={v.avatar_url}
                            className="w-4 h-4 rounded-full border border-black overflow-hidden"
                          />
                        ))}
                      </span>
                    ) : (
                      <Eye size={10} />
                    )}
                    {story.views_count ?? 0}
                  </button>
                ) : (
                  <span className="flex items-center gap-1 px-1.5 py-0.5 bg-black/40 backdrop-blur-md rounded-sm text-xs font-bold text-white">
                    <Eye size={10} />
                    {story.views_count ?? 0}
                  </span>
                )}
              </div>
            </div>

          {/* Owner-only: who viewed this story. Slides up over the photo
              itself (not a separate centred dialog) since the chip that
              opens it already sits on the photo too — swiping it down, or
              tapping the scrim above it, closes it the same way it opened. */}
          <AnimatePresence>
            {viewersOpen && isOwner && (
              <>
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  onClick={() => setViewersOpen(false)}
                  className="absolute inset-0 z-20 bg-black/40"
                />
                <motion.div
                  initial={{ y: '100%' }}
                  animate={{ y: 0 }}
                  exit={{ y: '100%' }}
                  transition={{ type: 'spring', damping: 30, stiffness: 320 }}
                  onClick={(e) => e.stopPropagation()}
                  className="absolute inset-x-0 bottom-0 z-30 max-h-[75%] flex flex-col bg-background rounded-t-sm border-t border-border overflow-hidden"
                >
                  <div
                    onPointerDown={(e) => { viewersDragStart.current = e.clientY; }}
                    onPointerUp={(e) => {
                      const start = viewersDragStart.current;
                      viewersDragStart.current = null;
                      if (start !== null && e.clientY - start > 40) setViewersOpen(false);
                    }}
                    className="flex justify-center pt-2 pb-1 shrink-0 cursor-grab active:cursor-grabbing"
                  >
                    <div className="w-9 h-1 rounded-full bg-border" />
                  </div>

                  <div className="flex items-center justify-between gap-4 px-4 pb-2 shrink-0">
                    <h3 className="text-sm font-semibold text-foreground">
                      {t('storyViewers')} · {story.views_count ?? 0}
                    </h3>
                    <button
                      onClick={() => setViewersOpen(false)}
                      aria-label={t('close')}
                      className="p-1 -m-1 text-muted-foreground hover:text-foreground transition-colors"
                    >
                      <X size={16} />
                    </button>
                  </div>

                  <div className="flex-1 overflow-y-auto custom-scrollbar px-2 pb-2">
                    {viewersLoading ? (
                      <div className="flex items-center justify-center py-10 text-muted-foreground">
                        <Loader2 size={20} className="animate-spin" />
                      </div>
                    ) : !viewers || viewers.length === 0 ? (
                      <p className="text-sm font-semibold text-muted-foreground text-center py-10">
                        {t('noStoryViewsYet')}
                      </p>
                    ) : (
                      <div className="space-y-1">
                        {viewers.map((v) => (
                          <div
                            key={v.viewer_id}
                            className="flex items-center gap-3 p-2 rounded-sm hover:bg-surface-2 transition-colors"
                          >
                            <Avatar
                              src={v.avatar_url}
                              className="w-9 h-9 rounded-full overflow-hidden border border-border shrink-0"
                            />
                            <p className="min-w-0 flex-1 text-sm font-semibold text-foreground truncate">
                              {v.full_name || t('anonymous')}
                            </p>
                            <span className="text-xs font-bold text-muted-foreground shrink-0">
                              {formatRelativeTime(v.viewed_at, language)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </motion.div>
              </>
            )}
          </AnimatePresence>
          </motion.div>

          {/* Story options — just delete today, same "..." menu shape as
              PostCard's post-options sheet. */}
          <AnimatePresence>
            {showMenu && (
              <div
                className="fixed inset-0 z-[105] flex flex-col justify-end sm:items-center sm:justify-center"
                onClick={() => setShowMenu(false)}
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
                  aria-label={t('storyOptions')}
                  onClick={(e) => e.stopPropagation()}
                  className="relative flex w-full flex-col overflow-hidden rounded-t-sm border-t border-border bg-surface sm:max-w-sm sm:rounded-sm sm:border"
                >
                  <div className="relative shrink-0 border-b border-border pb-3 pt-2">
                    <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-border sm:hidden" />
                    <h3 className="text-center text-sm font-semibold text-foreground">{t('storyOptions')}</h3>
                    <button
                      onClick={() => setShowMenu(false)}
                      className="absolute right-3 top-2 rounded-sm p-1.5 text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground"
                      aria-label={t('close')}
                    >
                      <X size={18} />
                    </button>
                  </div>

                  <div className="p-2">
                    <button
                      onClick={() => { setShowMenu(false); setConfirmDelete(true); }}
                      className="flex w-full items-center gap-3 rounded-sm px-3 py-3 text-left transition-colors hover:bg-surface-2"
                    >
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-sm border border-border bg-surface-2 text-muted-foreground">
                        <Trash2 size={17} />
                      </span>
                      <span className="text-sm font-bold text-foreground">{t('deleteStory')}</span>
                    </button>
                  </div>
                </motion.div>
              </div>
            )}
          </AnimatePresence>

          {/* Delete confirmation — same shape as PostCard's, the closest
              existing "delete my own content" pattern in the app. */}
          <AnimatePresence>
            {confirmDelete && (
              <div className="fixed inset-0 z-[120] flex items-center justify-center p-4">
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  onClick={() => !deleting && setConfirmDelete(false)}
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
                    <h3 className="text-xl font-semibold text-foreground mb-2 tracking-tighter">{t('deleteStory')}</h3>
                    <p className="text-muted-foreground text-sm leading-relaxed mb-6 font-semibold">
                      {t('confirmDeleteStory')}
                    </p>
                    <div className="flex gap-3">
                      <button
                        onClick={() => setConfirmDelete(false)}
                        disabled={deleting}
                        className="flex-1 py-3 bg-surface-2 text-foreground font-semibold text-sm rounded-sm hover:bg-border transition-colors border border-border disabled:opacity-50"
                      >
                        {t('cancel')}
                      </button>
                      <button
                        onClick={deleteStory}
                        disabled={deleting}
                        className="flex-1 py-3 bg-danger text-white font-semibold text-sm rounded-sm border border-danger hover:opacity-90 transition-all disabled:opacity-50 flex items-center justify-center gap-2"
                      >
                        {deleting ? <Loader2 size={16} className="animate-spin" /> : t('delete')}
                      </button>
                    </div>
                  </div>
                </motion.div>
              </div>
            )}
          </AnimatePresence>
        </div>
      )}
    </AnimatePresence>
  );

  if (typeof document === 'undefined') return null;
  return createPortal(body, document.body);
}
