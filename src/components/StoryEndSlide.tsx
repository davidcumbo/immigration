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
  { bg: '#f472b6', fg: '#000000' }, // rose, black lettering — the owner's pick
] as const;

/** A passport stamp of an African country, written in that country's own language (the owner). */
interface Stamp {
  /** Upper line: the state's name, as its stamp would say it. */
  top: string;
  /** The big word. */
  main: string;
  /** "Entry", in the stamp's language. */
  entry: string;
  /** The port of entry. */
  city: string;
  /** BCP 47 language, for the date line and the element's lang. */
  lang: string;
  shape: 'rect' | 'oval' | 'round';
}

const STAMPS: Stamp[] = [
  { top: 'REPÚBLICA DE ANGOLA', main: 'ANGOLA', entry: 'ENTRADA', city: 'LUANDA', lang: 'pt-AO', shape: 'oval' },
  { top: 'RÉPUBLIQUE DÉMOCRATIQUE', main: 'CONGO RDC', entry: 'ENTRÉE', city: 'KINSHASA', lang: 'fr-CD', shape: 'rect' },
  { top: 'REPUBLIC OF', main: 'SOUTH AFRICA', entry: 'ARRIVAL', city: 'JOHANNESBURG', lang: 'en-ZA', shape: 'rect' },
  { top: 'REPUBLIC OF', main: 'NAMIBIA', entry: 'ARRIVAL', city: 'WINDHOEK', lang: 'en-NA', shape: 'round' },
  { top: 'ኢትዮጵያ', main: 'ETHIOPIA', entry: 'መግቢያ', city: 'ADDIS ABABA', lang: 'am-ET', shape: 'oval' },
  { top: 'REPÚBLICA DE', main: 'MOÇAMBIQUE', entry: 'ENTRADA', city: 'MAPUTO', lang: 'pt-MZ', shape: 'rect' },
  { top: 'RÉPUBLIQUE DU', main: 'SÉNÉGAL', entry: 'ENTRÉE', city: 'DAKAR', lang: 'fr-SN', shape: 'round' },
  { top: 'JAMHURI YA', main: 'KENYA', entry: 'KARIBU', city: 'NAIROBI', lang: 'sw-KE', shape: 'oval' },
  { top: 'المملكة المغربية', main: 'المغرب', entry: 'دخول', city: 'CASABLANCA', lang: 'ar-MA', shape: 'rect' },
  { top: 'FEDERAL REPUBLIC OF', main: 'NIGERIA', entry: 'ARRIVAL', city: 'LAGOS', lang: 'en-NG', shape: 'round' },
  { top: 'REPÚBLICA DE', main: 'CABO VERDE', entry: 'ENTRADA', city: 'PRAIA', lang: 'pt-CV', shape: 'oval' },
  { top: 'REPUBLIC OF', main: 'GHANA', entry: 'ARRIVAL', city: 'ACCRA', lang: 'en-GH', shape: 'rect' },
];

/** Stamp inks — no green (the owner). */
const INKS = ['#1d9bf0', '#ec4899', '#a855f7', '#8b5cf6', '#d946ef', '#6366f1'];

/** Today's date as the stamp's own country writes it. */
function stampDate(lang: string): string {
  try {
    return new Intl.DateTimeFormat(lang, { day: '2-digit', month: 'short', year: 'numeric' }).format(new Date()).toUpperCase();
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

type Floater =
  | { kind: 'emoji'; e: string; left: string; top: string; delay: string; size: string }
  | { kind: 'stamp'; stamp: number; left: string; top: string; delay: string; tilt: string };

/**
 * Where they appear, in % of the page: a band over the notes, both sides of the photo, and the
 * floor under the companions — never on the notes' letters, the photo or the faces (the owner,
 * 2026-10-09: "espalha … direita, esquerda, superior e inferior"). Stamps are wide, so they take
 * only the top and bottom bands; emojis use the sides too.
 */
const WIDE_SLOTS = [
  ['16%', '9%'], ['70%', '13%'], ['20%', '86%'], ['74%', '90%'], ['46%', '16%'], ['48%', '94%'],
];
const SLOTS = [
  ['8%', '42%'], ['92%', '48%'], ['36%', '6%'], ['88%', '80%'], ['7%', '60%'], ['60%', '8%'],
  ['93%', '66%'], ['12%', '80%'], ['84%', '7%'], ['6%', '12%'], ['40%', '88%'], ['94%', '56%'],
];

/**
 * What rises in the free lower part of the page, as on a story the companions are cheering (the
 * owner, 2026-10-09): 3D emojis (Microsoft Fluent Emoji, MIT, self-hosted in
 * public/story-end-emoji, 96 px WebP, ~3 KB each, cached for a year — the same on every phone)
 * and passport stamps of African countries, each in its own language, drawn in CSS. Transform
 * and opacity only, paused unless this page is on screen.
 */
const EMOJIS = ['heart-eyes', 'plane', 'hearts', 'luggage', 'heart', 'globe', 'star-struck', 'passport', 'party', 'camera', 'kiss', 'hot', 'drum', 'lion', 'map'];
const FLOATERS: Floater[] = Array.from({ length: 27 }, (_, i): Floater => {
  const delay = `${(i * 1.1).toFixed(1)}s`;
  // Every third one a stamp, cycling through the twelve countries.
  if (i % 3 === 2) {
    const [left, top] = WIDE_SLOTS[Math.floor(i / 3) % WIDE_SLOTS.length];
    return { kind: 'stamp', stamp: Math.floor(i / 3) % STAMPS.length, left, top, delay, tilt: `${i % 2 ? 7 : -7}deg` };
  }
  const [left, top] = SLOTS[(i - Math.floor(i / 3)) % SLOTS.length];
  return { kind: 'emoji', e: EMOJIS[(i - Math.floor(i / 3)) % EMOJIS.length], left, top, delay, size: `${32 + (i % 4) * 3}px` };

});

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
                className={`story-end-floater story-end-stamp story-end-stamp--${STAMPS[f.stamp].shape}`}
                style={{ '--left': f.left, '--top': f.top, '--delay': f.delay, '--tilt': f.tilt, '--ink': INKS[f.stamp % INKS.length] } as React.CSSProperties}
                lang={STAMPS[f.stamp].lang}
              >
                <span className="se-top">{STAMPS[f.stamp].top}</span>
                <span className="se-main">{STAMPS[f.stamp].main}</span>
                <span className="se-row">✈ {STAMPS[f.stamp].entry} · {stampDate(STAMPS[f.stamp].lang)}</span>
                <span className="se-foot">{STAMPS[f.stamp].city}</span>
              </span>
            ) : (
              <img
                key={i}
                className="story-end-floater story-end-emoji"
                src={`/story-end-emoji/v1/${f.e}.webp`}
                alt=""
                width={96}
                height={96}
                decoding="async"
                draggable={false}
                style={{ '--left': f.left, '--top': f.top, '--delay': f.delay, '--size': f.size } as React.CSSProperties}
              />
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
