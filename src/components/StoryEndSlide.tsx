import React, { Suspense, lazy, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useReducedMotion } from 'motion/react';
import { X } from 'lucide-react';
import { Avatar } from './Avatar';
import { cn } from '../lib/utils';
import './storyEnd.css';
import { mediaSrc } from '../lib/platform';

export interface StoryEndPerson {
  id: string;
  name: string | null;
  avatarUrl: string | null;
}

interface StoryEndSlideProps {
  /** The member reading — the story they are invited to post is theirs. */
  me: { id?: string | null; name: string; avatarUrl: string | null };
  /** A few of the people who accompany them: the ones waiting for that story. */
  companions: StoryEndPerson[];
  /** True while this slide is the one on screen: the reactions float and the messages turn only then. */
  active: boolean;
  onClose: () => void;
  /** A swipe on from this page goes on to the next story (the first again). */
  onNext: () => void;
  t: (key: string) => string;
}

/** Movement, in px, that makes a touch a swipe. */
const SWIPE_PX = 50;

/** What the companions "say", one at a time in the bubble over the member's photo. */
const NUDGES = [
  'storyEndNudge1',
  'storyEndNudge2',
  'storyEndNudge3',
  'storyEndNudge4',
  'storyEndNudge5',
  'storyEndNudge6',
] as const;
const NUDGE_MS = 3600;
/**
 * Each message its own vivid, feminine ink — pinks, purples, lilac (the owner, 2026-10-09: "cores femininas", no green) — solid
 * colours, no gradient, each with the lettering colour that reads on it (black on the light
 * ones, white on the deep ones).
 */
const NUDGE_INKS = [
  { bg: '#f472b6', fg: '#000000' }, // rose, black lettering — the owner's pick
] as const;

/**
 * The passport stamps and 3D emojis around the photo — their own chunk, fetched only when someone
 * reaches this page (StoryEndStamps).
 */
const StoryEndStamps = lazy(() => import('./StoryEndStamps'));

/**
 * The last page of the stories viewer, after the last story: the member's own photo, large, in
 * the middle, a bubble over it where their companions ask for news ("Estamos com saudades",
 * "Onde visitaste hoje?", …), a few of those companions' avatars "waiting for your story", and
 * the way to post one — laid out as measured from the owner's reference (a profile-photo story,
 * 2026-10-09), in the platform's colours: the accent blue with black lettering, never red.
 *
 * The way to post one is the viewer's own bottom bar, where a story's comment field sits
 * (StoryLightbox) — the owner, 2026-10-09.
 */
export function StoryEndSlide({ me, companions, active, onClose, onNext, t }: StoryEndSlideProps) {
  const reduceMotion = !!useReducedMotion();
  const [nudge, setNudge] = useState(0);
  // The list ends here, so the scroller cannot carry a swipe further: read it ourselves — up
  // (the viewer's own direction) or to the left — and go on to the next story.
  const touch = useRef<{ x: number; y: number } | null>(null);
  const onTouchStart = (e: React.TouchEvent) => {
    const t0 = e.touches[0];
    touch.current = t0 ? { x: t0.clientX, y: t0.clientY } : null;
  };
  const onTouchEnd = (e: React.TouchEvent) => {
    const start = touch.current;
    touch.current = null;
    const t1 = e.changedTouches[0];
    if (!start || !t1) return;
    const dx = t1.clientX - start.x;
    const dy = t1.clientY - start.y;
    if (dy < -SWIPE_PX && Math.abs(dy) > Math.abs(dx)) onNext();
    else if (dx < -SWIPE_PX && Math.abs(dx) > Math.abs(dy)) onNext();
  };

  useEffect(() => {
    if (!active || reduceMotion) return;
    const id = window.setInterval(() => setNudge((n) => (n + 1) % NUDGES.length), NUDGE_MS);
    return () => window.clearInterval(id);
  }, [active, reduceMotion]);
  // Mounted the first time this page is shown, then kept: the stamps' chunk loads once.
  const [shown, setShown] = useState(active);
  useEffect(() => {
    if (active) setShown(true);
  }, [active]);

  // Where the column landed, for the stamps and emojis around it (storyEnd.css bands, StoryEndStamps'
  // side slots): the photo's centre and the column's top and bottom, in px from the page's top. The
  // column is laid out by CSS (centred under the top bar, never under it); this only reports it.
  const rootRef = useRef<HTMLDivElement>(null);
  const stackRef = useRef<HTMLDivElement>(null);
  const photoRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const root = rootRef.current;
    const stack = stackRef.current;
    const photo = photoRef.current;
    if (!root || !stack || !photo) return;
    const measure = () => {
      const r = root.getBoundingClientRect();
      if (!r.height) return;
      // The content, not the column's box (which spans the page): the note's top — less the quote
      // mark's 18px over it — and the last element's bottom.
      const first = stack.firstElementChild?.getBoundingClientRect();
      const last = stack.lastElementChild?.getBoundingClientRect();
      const p = photo.getBoundingClientRect();
      if (!first || !last) return;
      root.style.setProperty('--cy', `${Math.round(p.top + p.height / 2 - r.top)}px`);
      root.style.setProperty('--stack-top', `${Math.round(first.top - 18 - r.top)}px`);
      root.style.setProperty('--stack-bottom', `${Math.round(last.bottom - r.top)}px`);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    observer.observe(stack);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={rootRef} className={cn('story-end', active && 'is-active')} onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
      {/* The member's photo again, blurred into the whole page — the reference's backdrop. */}
      <div className="story-end-backdrop" aria-hidden="true">
        {me.avatarUrl && <img src={mediaSrc(me.avatarUrl)} alt="" referrerPolicy="no-referrer" draggable={false} />}
      </div>

      {/* No name at the top (the owner, 2026-10-09): only the way out — the platform's own round
          button (`ui-control`, every page's header), in its own bar the column never reaches. */}
      <div className="story-end-head">
        <button type="button" className="ui-control story-end-close" onClick={onClose} aria-label={t('close')}>
          <X size={20} aria-hidden="true" />
        </button>
      </div>

      {!reduceMotion && shown && (
        <Suspense fallback={null}>
          <StoryEndStamps active={active} t={t} />
        </Suspense>
      )}

      {/* One centred column (the owner, 2026-11-07: "reorganiza … para ser altamente profissional"):
          the companions' note, the member's photo, the companions waiting — in that order, at fixed
          spacing, centred in the space under the top bar, so the note can never run under the close
          button and nothing is cut at the bottom of a short screen (the photo shrinks with it). */}
      <div ref={stackRef} className="story-end-stack">
        <div
          className="story-end-bubble"
          style={{ '--ink': NUDGE_INKS[nudge % NUDGE_INKS.length].bg, '--ink-fg': NUDGE_INKS[nudge % NUDGE_INKS.length].fg } as React.CSSProperties}
        >
          <span className="story-end-bubble-quote" aria-hidden="true">“</span>
          <span className="story-end-bubble-label">{t('storyEndBubbleLabel')}</span>
          <p key={nudge} className="story-end-bubble-text" aria-live="polite">{t(NUDGES[nudge])}</p>
          <span className="story-end-bubble-dot story-end-bubble-dot--big" aria-hidden="true" />
          <span className="story-end-bubble-dot story-end-bubble-dot--small" aria-hidden="true" />
        </div>
        <div ref={photoRef} className="story-end-photo">
          <Avatar src={me.avatarUrl} alt={me.name} userId={me.id} className="rounded-full" iconClassName="w-2/5 h-2/5" />
        </div>
        {companions.length > 0 && (
          <div className="story-end-waiting">
            <span className="story-end-faces">
              {companions.map((c) => (
                <span key={c.id} className="story-end-face" title={c.name ?? undefined}>
                  <Avatar src={c.avatarUrl} alt={c.name ?? ''} userId={c.id} className="rounded-full" />
                </span>
              ))}
            </span>
            <span className="story-end-waiting-label">{t('storyEndWaiting')}</span>
          </div>
        )}
      </div>
    </div>
  );
}
