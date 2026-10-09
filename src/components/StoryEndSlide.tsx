import React, { useEffect, useRef, useState } from 'react';
import { useReducedMotion } from 'motion/react';
import { X } from 'lucide-react';
import { Avatar } from './Avatar';
import { cn } from '../lib/utils';
import './storyEnd.css';

export interface StoryEndPerson {
  id: string;
  name: string | null;
  avatarUrl: string | null;
}

interface StoryEndSlideProps {
  /** The member reading — the story they are invited to post is theirs. */
  me: { name: string; avatarUrl: string | null };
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
  { bg: '#ec4899', fg: '#ffffff' }, // pink
  { bg: '#a855f7', fg: '#ffffff' }, // purple
  { bg: '#f472b6', fg: '#1a0b14' }, // rose
  { bg: '#8b5cf6', fg: '#ffffff' }, // violet
  { bg: '#d946ef', fg: '#ffffff' }, // fuchsia
  { bg: '#c084fc', fg: '#1a0b14' }, // lilac
] as const;

type Floater =
  | { kind: 'emoji'; e: string; x: string; delay: string; size: string }
  | { kind: 'stamp'; label: 'storyEndStampVisa' | 'storyEndStampApproved' | 'storyEndStampBoarding'; x: string; delay: string; tilt: string; color: string };

/**
 * What rises over the photo, as on a story the companions are cheering (the owner, 2026-10-09:
 * many colours, warm emojis, visa stamps, planes, bags): the device's own emojis — on a phone
 * they ARE the polished, three-dimensional icons of the reference, and they cost nothing (text,
 * no image) — and visa stamps in several inks with a Ndebele/kente zigzag band. Transform and
 * opacity only, paused unless this page is on screen.
 */
const FLOATERS: Floater[] = [
  { kind: 'emoji', e: '😍', x: '-58px', delay: '0s', size: '36px' },
  { kind: 'emoji', e: '✈️', x: '40px', delay: '0.7s', size: '38px' },
  { kind: 'stamp', label: 'storyEndStampVisa', x: '-10px', delay: '1.4s', tilt: '-8deg', color: '#1d9bf0' },
  { kind: 'emoji', e: '🥰', x: '74px', delay: '2.1s', size: '34px' },
  { kind: 'emoji', e: '🧳', x: '-76px', delay: '2.8s', size: '34px' },
  { kind: 'emoji', e: '❤️', x: '12px', delay: '3.5s', size: '32px' },
  { kind: 'stamp', label: 'storyEndStampApproved', x: '-44px', delay: '4.2s', tilt: '7deg', color: '#22c55e' },
  { kind: 'emoji', e: '🌍', x: '62px', delay: '4.9s', size: '36px' },
  { kind: 'emoji', e: '🤩', x: '-24px', delay: '5.6s', size: '36px' },
  { kind: 'emoji', e: '🛂', x: '30px', delay: '6.3s', size: '32px' },
  { kind: 'stamp', label: 'storyEndStampBoarding', x: '54px', delay: '7s', tilt: '-5deg', color: '#a855f7' },
  { kind: 'emoji', e: '🥳', x: '-66px', delay: '7.7s', size: '36px' },
  { kind: 'emoji', e: '📸', x: '-6px', delay: '8.4s', size: '32px' },
  { kind: 'emoji', e: '😘', x: '70px', delay: '9.1s', size: '34px' },
  { kind: 'stamp', label: 'storyEndStampVisa', x: '-50px', delay: '9.8s', tilt: '6deg', color: '#ec4899' },
  { kind: 'emoji', e: '🥵', x: '22px', delay: '10.5s', size: '34px' },
  { kind: 'emoji', e: '🥁', x: '-34px', delay: '11.2s', size: '32px' },
  { kind: 'stamp', label: 'storyEndStampApproved', x: '46px', delay: '11.9s', tilt: '-7deg', color: '#14b8a6' },
  { kind: 'emoji', e: '🦁', x: '-70px', delay: '12.6s', size: '34px' },
  { kind: 'emoji', e: '🗺️', x: '8px', delay: '13.3s', size: '32px' },
];

/**
 * The last page of the stories viewer, after the last story: the member's own photo, large, in
 * the middle, a bubble over it where their companions ask for news ("Estamos com saudades",
 * "Onde visitaste hoje?", …), a few of those companions' avatars "waiting for your story", and
 * the way to post one — laid out like the owner's reference (a Facebook profile-photo story,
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


  return (
    <div className={cn('story-end', active && 'is-active')} onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
      {/* The member's photo again, blurred into the whole page — the reference's backdrop. */}
      <div className="story-end-backdrop" aria-hidden="true">
        {me.avatarUrl && <img src={me.avatarUrl} alt="" referrerPolicy="no-referrer" draggable={false} />}
      </div>

      {/* No name at the top (the owner, 2026-10-09): only the way out. */}
      <div className="story-end-head">
        <button type="button" className="story-end-close" onClick={onClose} aria-label={t('close')}>
          <X aria-hidden="true" />
        </button>
      </div>

      {!reduceMotion && (
        <div className="story-end-float" aria-hidden="true">
          {FLOATERS.map((f, i) =>
            f.kind === 'stamp' ? (
              <span
                key={i}
                className="story-end-floater story-end-stamp"
                style={{ '--x': f.x, '--delay': f.delay, '--tilt': f.tilt, '--ink': f.color } as React.CSSProperties}
              >
                {t(f.label)}
              </span>
            ) : (
              <span
                key={i}
                className="story-end-floater story-end-emoji"
                style={{ '--x': f.x, '--delay': f.delay, '--size': f.size } as React.CSSProperties}
              >
                {f.e}
              </span>
            ),
          )}
        </div>
      )}

      {/* The member's photo sits in the exact middle of the page; the bubble hangs above it. */}
      <div className="story-end-center">
        <div className="story-end-photo">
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
          <Avatar src={me.avatarUrl} alt={me.name} className="rounded-full" iconClassName="w-2/5 h-2/5" />

          {companions.length > 0 && (
            <div className="story-end-waiting">
              <span className="story-end-waiting-label">{t('storyEndWaiting')}</span>
              <span className="story-end-faces">
                {companions.map((c) => (
                  <span key={c.id} className="story-end-face" title={c.name ?? undefined}>
                    <Avatar src={c.avatarUrl} alt={c.name ?? ''} className="rounded-full" />
                  </span>
                ))}
              </span>
            </div>
          )}
        </div>
      </div>

    </div>
  );
}
