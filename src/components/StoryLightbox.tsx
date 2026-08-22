import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import { ChevronLeft, ChevronRight, Eye, Heart, X } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useLanguage } from '../lib/LanguageContext';
import { useAuth } from '../lib/AuthContext';
import { useToast } from '../lib/ToastContext';
import { Avatar } from './Avatar';

export interface LightboxStory {
  id: string;
  user_id: string;
  media_url: string;
  description: string | null;
  created_at: string;
  reactions_count: number | null;
  views_count: number | null;
  full_name: string | null;
  avatar_url: string | null;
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
  const { t } = useLanguage();
  const { user } = useAuth();
  const { addToast } = useToast();
  const panel = usePanelBox();

  // Counted locally so a reaction and a view register immediately; the strip's
  // own poll brings the authoritative numbers back within the minute.
  const [reacted, setReacted] = useState<Record<string, boolean>>({});
  const [bumps, setBumps] = useState<Record<string, number>>({});

  const index = useMemo(
    () => stories.findIndex((s) => s.id === activeId),
    [stories, activeId]
  );
  const story = index >= 0 ? stories[index] : null;

  const go = useCallback(
    (dir: number) => {
      if (stories.length < 2 || index < 0) return;
      const next = (((index + dir) % stories.length) + stories.length) % stories.length;
      onActiveIdChange(stories[next].id);
    },
    [index, stories, onActiveIdChange]
  );

  // Hides the app's bottom navigation while a full-screen surface is open —
  // the same class every other viewer in the app toggles.
  useEffect(() => {
    if (!story) return;
    document.body.classList.add('no-nav');
    return () => document.body.classList.remove('no-nav');
  }, [!!story]);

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

  // One view per story per opening. Failures are silent: a view counter is not
  // worth interrupting someone's reading over.
  useEffect(() => {
    if (!story) return;
    supabase.rpc('increment_turismo_views', { post_id: story.id }).then(undefined, () => {});
  }, [story?.id]);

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

  // The transform that puts the panel exactly where the thumbnail is. Scaling
  // about the centre means only the centres have to be matched up.
  const from = originRect
    ? {
        opacity: 0.4,
        scale: originRect.width / panel.width,
        x: originRect.left + originRect.width / 2 - (panel.left + panel.width / 2),
        y: originRect.top + originRect.height / 2 - (panel.top + panel.height / 2),
      }
    : { opacity: 0, scale: 0.92, x: 0, y: 0 };

  const body = (
    <AnimatePresence>
      {story && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          onClick={onClose}
          className="fixed inset-0 z-[100] bg-black/90 backdrop-blur-sm"
        >
          <motion.div
            initial={from}
            animate={{ opacity: 1, scale: 1, x: 0, y: 0 }}
            exit={from}
            transition={{ type: 'spring', stiffness: 260, damping: 30, mass: 0.8 }}
            onClick={(e) => e.stopPropagation()}
            style={{
              position: 'fixed',
              left: panel.left,
              top: panel.top,
              width: panel.width,
              height: panel.height,
            }}
            className="overflow-hidden rounded-sm bg-black border border-white/10"
          >
            <img
              src={story.media_url}
              alt={story.description || t('storyAlt')}
              referrerPolicy="no-referrer"
              className="absolute inset-0 w-full h-full object-contain"
            />

            <div className="absolute inset-0 bg-gradient-to-b from-black/60 via-transparent to-black/85 pointer-events-none" />

            {/* Author */}
            <div className="absolute top-3 left-3 flex items-center gap-2">
              <Avatar
                src={story.avatar_url}
                className="w-8 h-8 rounded-full border-2 border-accent overflow-hidden"
              />
              <span className="text-xs font-bold text-white">
                {story.full_name || t('anonymous')}
              </span>
            </div>

            <button
              onClick={onClose}
              aria-label={t('close')}
              className="absolute top-3 right-3 w-8 h-8 flex items-center justify-center bg-white/10 border border-white/20 rounded-sm text-white hover:bg-white/20 transition-colors"
            >
              <X size={14} />
            </button>

            {stories.length > 1 && (
              <>
                <button
                  onClick={() => go(-1)}
                  aria-label={t('previous')}
                  className="absolute left-2 top-1/2 -translate-y-1/2 w-9 h-9 flex items-center justify-center bg-black/40 border border-white/20 rounded-full text-white hover:bg-black/60 transition-colors"
                >
                  <ChevronLeft size={18} />
                </button>
                <button
                  onClick={() => go(1)}
                  aria-label={t('next')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 w-9 h-9 flex items-center justify-center bg-black/40 border border-white/20 rounded-full text-white hover:bg-black/60 transition-colors"
                >
                  <ChevronRight size={18} />
                </button>
              </>
            )}

            {/* Caption + counters */}
            <div className="absolute bottom-0 left-0 right-0 p-3 flex flex-col gap-2">
              {story.description && (
                <p className="text-xs font-semibold text-white leading-relaxed max-h-24 overflow-y-auto scrollbar-hide">
                  {story.description}
                </p>
              )}
              <div className="flex items-center gap-2">
                <button
                  onClick={react}
                  aria-pressed={!!reacted[story.id]}
                  className={
                    'flex items-center gap-1.5 px-2.5 py-1.5 rounded-sm border text-xs font-bold transition-all active:scale-95 ' +
                    (reacted[story.id]
                      ? 'bg-accent text-accent-foreground border-accent'
                      : 'bg-white/10 text-white border-white/20 hover:bg-white/20')
                  }
                >
                  <Heart size={12} className={reacted[story.id] ? 'fill-current' : ''} />
                  {(story.reactions_count ?? 0) + (bumps[story.id] ?? 0)}
                </button>
                <span className="flex items-center gap-1.5 px-2.5 py-1.5 bg-white/10 border border-white/20 rounded-sm text-xs font-bold text-white">
                  <Eye size={12} />
                  {story.views_count ?? 0}
                </span>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );

  if (typeof document === 'undefined') return null;
  return createPortal(body, document.body);
}
