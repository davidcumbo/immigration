import React, { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  animate,
  motion,
  useMotionValue,
  useMotionValueEvent,
  useSpring,
  useTransform,
  type MotionValue,
} from 'motion/react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '../../lib/utils';
import { motionDurations } from '../../lib/motion';
import { openingStoryIndexes, preloadOpeningImages } from '../../lib/openingMedia';
import { usePlatformReducedMotion } from './PlatformMotion';
import './coverflowGallery.css';
import { mediaSrc } from '../../lib/platform';

export interface CoverflowSlide {
  /** Stable id — handed back to the caller by `onSelect`. */
  id: string;
  src: string;
  alt?: string;
  /** The name over the card's photo — the only words a card carries. */
  title: string;
  /** Sponsored Stories ad card in the Home strip. */
  sponsored?: boolean;
  /** Present when `sponsored` — opens the Stories viewer on that creative's preview. */
  choice?: import('../../lib/ads/types').AdSlotChoice;
}

export interface CoverflowLabels {
  previous: string;
  next: string;
  /** "Story 3 of 7" — for assistive tech only; the cards show no counter. */
  counter: (current: number, total: number) => string;
}

export interface CoverflowGalleryProps {
  slides: CoverflowSlide[];
  labels: CoverflowLabels;
  /** Slide to centre. Optional: without it the gallery is fully uncontrolled. */
  activeIndex?: number;
  /** Fires whenever the centred slide changes, by tap, drag, key or wheel. */
  onIndexChange?: (index: number) => void;
  /**
   * Fires when the centre card is tapped (or Enter/Space on the strip). `originRect` is where
   * the card sits on screen at that moment, so a viewer can grow out of it rather than fade in
   * from nowhere.
   */
  onSelect?: (slide: CoverflowSlide, index: number, originRect: DOMRect | null) => void;
  /**
   * The centre circle swiped UP (the owner, 2026-10-09 / 2026-11-18): it tips onto its back
   * ("deitado") and leaves; the next story takes that centre spot. The caller picks which.
   */
  onSwipeUp?: (slide: CoverflowSlide, index: number) => void;
  className?: string;
  ariaLabel?: string;
  /** When false, skip react-dom image preload (Home strip: avatars load only from mounted cards). */
  preloadOpening?: boolean;
}

// ── Geometry, measured from the reference video (see coverflowGallery.css) ──────────────────
/** Centre-to-centre distance of the k-th card from the middle, in card widths (projected). */
const SPREAD = [0, 0.766, 1.315, 1.76, 2.1];
/** Outer-edge heights in the video: 219 and 174 px against the centre card's 256. */
const SCALE = [1, 0.83, 0.66, 0.56, 0.5];
/**
 * How visible each card is, the centre's 1 down to 0 past the third card. Two cards show on
 * each side and, where the strip is wide enough, a sliver of a third. It also dims them: the
 * band behind is black, so a card at 0.75 reads as a card 25 % darker — and, as in the video's
 * glass cards, the one behind shows faintly through it. One compositor property per card, no
 * veil element to repaint.
 */
const OPACITY = [1, 0.75, 0.46, 0.2, 0];
/** Past this distance a card is fully hidden and its styles stop changing. */
const FAR = OPACITY.length - 1;
/** Degrees a side card turns about Y, inner edge receding (the video's outer edge is ~8 % taller). */
const TILT = 26;
const PERSPECTIVE = 900;
/** Cards further than this from the centre are not drawn (nor are their photos loaded). */
const MAX_NEAR = 3;
/** The pointer-follow tilt of the active card, in degrees at the card's edge. */
const HOVER_TILT = 7;
/** Movement, in px, before a press stops being a tap. */
const TAP_SLOP = 6;
/** How far up the centre card must be swiped to bring on the next story. */
const SWIPE_UP_PX = 44;
/** Degrees the centre circle tips onto its back at a full card-height lift. */
const TIP_MAX_DEG = 88;
/** The reference's move: a critically damped spring, ~0.3 s to 90 %, no visible overshoot. */
const SPRING = { type: 'spring' as const, stiffness: 260, damping: 32, mass: 1, restDelta: 0.001, restSpeed: 0.01 };
/** How far (in seconds of travel) a release projects the gesture's velocity. */
const FLING_PROJECTION_S = 0.1;
/** The most cards one fling may travel. */
const MAX_FLING = 2;
/** How much of a step a card takes to dissolve at the far end of a loop and reappear at the other. */
const CROSS = 0.5;
/** The phone size of a card, should the stylesheet's own (`--cf-w` / `--cf-h`) be unreadable. */
const FALLBACK_SIZE = { w: 80, h: 80 };

/*
 * The name follows the circle (the owner, 2026-11-06: "deve seguir o formato circular"): it is set
 * along the lower half of a ring inside the card, in the card's own 100-unit square, so it grows and
 * shrinks with the circle. NAME_EM is the largest font size the stylesheet gives it, in those units.
 */
// The lower half of a radius-40 ring: a name centred on the bottom has room on both sides.
const NAME_ARC = 'M 10 50 A 40 40 0 0 0 90 50';
// A little of each end is kept free, so the first and last letters never reach the ends of the path
// (letters past an end are not drawn — that cut "Kenneth" to "neth" on an iPhone).
const NAME_ROOM = Math.PI * 40 - 12;
const NAME_EM = 15;
/** A regular letter's average width, in ems, generous for wide capitals: enough to tell whether a name fits. */
const GLYPH_EM = 0.58;

/**
 * What the arc carries (the owner, 2026-11-06): the whole name, never squeezed; a name of more than two
 * words shows the first two and a full stop ("Maria Da Conceição Mingas" → "Maria Da."). `fit` is the
 * share of the stylesheet's font size the text takes so it fits the arc: 1, or smaller for a long name.
 */
export function arcName(title: string): { text: string; fit: number } {
  const words = title.trim().split(/\s+/).filter(Boolean);
  const text = words.length > 2 ? `${words[0]} ${words[1]}.` : words.join(' ');
  const width = text.length * GLYPH_EM * NAME_EM;
  return { text, fit: width > NAME_ROOM ? Math.round((NAME_ROOM / width) * 100) / 100 : 1 };
}

function at(table: number[], a: number): number {
  if (a <= 0) return table[0];
  const i = Math.floor(a);
  if (i >= table.length - 1) return table[table.length - 1];
  return table[i] + (table[i + 1] - table[i]) * (a - i);
}

function mod(v: number, n: number): number {
  return ((v % n) + n) % n;
}

/**
 * Signed distance of slide `i` from the continuous position `p`, the shortest way round, in
 * (−n/2, n/2]: on an even loop the card exactly opposite the centre sits on the RIGHT.
 */
function relOf(i: number, p: number, n: number, loop: boolean): number {
  const rel = i - p;
  if (!loop || n < 2) return rel;
  const r = mod(rel, n);
  return r > n / 2 ? r - n : r;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

/**
 * Lift (px, ≤0) → how far the centre circle has tipped onto its back (deg).
 * A full card-height drag lays it nearly flat ("deitado").
 */
export function tipFromLift(liftPx: number, cardH: number): number {
  if (!(liftPx < 0) || !(cardH > 0)) return 0;
  return Math.min(TIP_MAX_DEG, (-liftPx / cardH) * TIP_MAX_DEG);
}

/** Fade while the tipped circle leaves, so the next story can take its place cleanly. */
export function liftFade(liftPx: number, cardH: number): number {
  if (!(liftPx < 0) || !(cardH > 0)) return 1;
  return Math.max(0, 1 + liftPx / (cardH * 0.95));
}

/**
 * How much of a card is drawn where `relOf` puts it, on a loop. A card crossing from one end of
 * the strip to the other must never be seen flying across it:
 * - odd length: no card rests at the crossing point (n/2 is a half step), so a card fades out
 *   in the half step before it and back in after it;
 * - even length: one card RESTS opposite the centre, on the right (4 stories: 1 left, 2 right).
 *   Leaving that spot it dissolves there while its copy appears at the left end (`ghostWeight`),
 *   over the half step after the crossing point.
 */
function primaryWeight(r: number, n: number, loop: boolean): number {
  if (!loop) return 1;
  const half = n / 2;
  if (n % 2 === 1) return clamp01((half - Math.abs(r)) / CROSS);
  return r > -half && r < -half + CROSS ? (r + half) / CROSS : 1;
}
/** The copy's share, at the far RIGHT end, while a card on an even loop dissolves across. */
function ghostWeight(r: number, n: number): number {
  const half = n / 2;
  return r > -half && r < -half + CROSS ? 1 - (r + half) / CROSS : 0;
}

function transformFor(relRaw: number, w: number, hx: number, hy: number, lift = 0, cardH = FALLBACK_SIZE.h): string {
  // Beyond FAR the card is hidden: the same string every frame, so nothing is written to it.
  const rel = Math.max(-FAR, Math.min(FAR, relRaw));
  const a = Math.abs(rel);
  const s = rel < 0 ? -1 : 1;
  const x = s * w * at(SPREAD, a);
  const scale = at(SCALE, a);
  const tilt = -s * (a < 1 ? TILT * a : TILT);
  const hover = a < 1 ? 1 - a : 0;
  const ry = hx * HOVER_TILT * hover;
  // Positive rotateX tips the top away — the circle lies down as the finger pulls it up.
  const tip = a < 1 ? tipFromLift(lift, cardH) : 0;
  const rx = -hy * HOVER_TILT * hover + tip;
  const y = a < 1 ? lift * (1 - a) : 0;
  return `translate(-50%, -50%) translateX(${x.toFixed(2)}px) translateY(${y.toFixed(1)}px) perspective(${PERSPECTIVE}px) rotateX(${rx.toFixed(2)}deg) rotateY(${(tilt + ry).toFixed(2)}deg) scale(${scale.toFixed(4)})`;
}

/**
 * The card's size is the stylesheet's: `--cf-w` / `--cf-h` on `.cf`, one pair per breakpoint
 * (coverflowGallery.css). The loading skeleton draws with the very same two values, so the
 * loaded strip lands exactly on it.
 */
function readCardSize(el: HTMLElement): { w: number; h: number } | null {
  const style = getComputedStyle(el);
  const w = parseFloat(style.getPropertyValue('--cf-w'));
  const h = parseFloat(style.getPropertyValue('--cf-h'));
  return w > 0 && h > 0 ? { w, h } : null;
}

let hoverQuery: MediaQueryList | null = null;
/** A mouse or trackpad, not a finger. Read from one MediaQueryList, never re-created per event. */
function supportsHover(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  hoverQuery ??= window.matchMedia('(hover: hover) and (pointer: fine)');
  return hoverQuery.matches;
}

/** A photo appears once it has decoded, instead of popping in half-drawn. */
function markLoaded(e: React.SyntheticEvent<HTMLImageElement>) {
  e.currentTarget.dataset.loaded = 'true';
}

/**
 * The side arrows also show while the KEYBOARD is in the strip — not because a mouse click left
 * focus there. The root carries `data-keyboard` for that (see the stylesheet: a `:has()` rule
 * would re-style every card whenever one mounts a photo mid-swipe).
 */
function markKeyboardFocus(e: React.FocusEvent<HTMLDivElement>) {
  let keyboard = false;
  try { keyboard = (e.target as Element).matches(':focus-visible'); } catch { /* no :focus-visible */ }
  e.currentTarget.toggleAttribute('data-keyboard', keyboard);
}
function clearKeyboardFocus(e: React.FocusEvent<HTMLDivElement>) {
  if (!e.currentTarget.contains(e.relatedTarget as Node | null)) e.currentTarget.removeAttribute('data-keyboard');
}

interface CardProps {
  index: number;
  slide: CoverflowSlide;
  n: number;
  loop: boolean;
  width: number;
  progress: MotionValue<number>;
  hoverX: MotionValue<number>;
  hoverY: MotionValue<number>;
  /** How far the centre card is being swiped up, px (negative). */
  lift: MotionValue<number>;
  /** Card height — tip and fade are measured against it. */
  cardH: number;
  isActive: boolean;
  near: boolean;
  /** An even loop short enough for its opposite card to be on screen: draw the crossing copy. */
  ghost: boolean;
  /**
   * The centre card and its two neighbours carry their name; further out a name would sit half
   * under the next card, so it fades away (at a midpoint crossing, never per frame).
   */
  showName: boolean;
  /** "Story 3 of 7" on the active card, for assistive tech; undefined on the others. */
  counterLabel?: string;
  /** The id of the gallery's one name arc (NAME_ARC), which every card's name is set on. */
  arcId: string;
  onTap: (index: number) => void;
  cardRef: (el: HTMLDivElement | null) => void;
}

/**
 * One card: the story's photo in a circle with the author's name inside it — nothing else (the
 * owner, 2026-11-06). Its place, size, turn, opacity and stacking order are functions of the strip's
 * continuous position, written by motion values straight to the element's style — React renders
 * a card only when it becomes or stops being the active one, or its photo is mounted, never
 * while it moves. Each value is written only when it changes: the stacking order at a midpoint,
 * visibility and hit-testing at their thresholds, nothing at all for a card past FAR.
 */
const Card = React.memo(function Card({
  index, slide, n, loop, ghost, width, progress, hoverX, hoverY, lift, cardH, isActive, near, showName,
  counterLabel, arcId, onTap, cardRef,
}: CardProps) {
  const inputs = [progress, hoverX, hoverY, lift] as MotionValue<number>[];
  const transform = useTransform(inputs, ([p, hx, hy, l]: number[]) => transformFor(relOf(index, p, n, loop), width, hx, hy, l, cardH));
  const opacity = useTransform([progress, lift] as MotionValue<number>[], ([p, l]: number[]) => {
    const r = relOf(index, p, n, loop);
    const a = Math.abs(r);
    const fade = a < 1 ? liftFade(l, cardH) : 1;
    return at(OPACITY, a) * primaryWeight(r, n, loop) * fade;
  });
  const zIndex = useTransform(progress, (p) => 50 - 10 * Math.min(FAR, Math.abs(Math.round(relOf(index, p, n, loop)))));
  const visibility = useTransform(opacity, (o) => (o > 0.02 ? 'visible' : 'hidden'));
  const pointerEvents = useTransform(progress, (p) => (Math.abs(relOf(index, p, n, loop)) < 2.5 ? 'auto' : 'none'));

  // The crossing copy, at the far right end (relOf + n) — only ever seen mid-move.
  const ghostTransform = useTransform(inputs, ([p, hx, hy]: number[]) => {
    const r = relOf(index, p, n, loop);
    return ghost && ghostWeight(r, n) > 0 ? transformFor(r + n, width, hx, hy, 0, cardH) : 'none';
  });
  const ghostOpacity = useTransform(progress, (p) => {
    if (!ghost) return 0;
    const r = relOf(index, p, n, loop);
    return at(OPACITY, Math.abs(r + n)) * ghostWeight(r, n);
  });
  const ghostZ = useTransform(progress, (p) => 50 - 10 * Math.min(FAR, Math.abs(Math.round(relOf(index, p, n, loop) + n))));
  const ghostVisibility = useTransform(ghostOpacity, (o) => (o > 0.02 ? 'visible' : 'hidden'));

  const name = useMemo(() => arcName(slide.title), [slide.title]);
  const face = (
    <>
      {near && slide.src && (
        <img
          className="cf-photo"
          src={mediaSrc(slide.src)}
          alt={slide.alt ?? slide.title}
          draggable={false}
          referrerPolicy="no-referrer"
          decoding="async"
          loading="eager"
          fetchPriority={showName ? 'high' : 'low'}
          onLoad={markLoaded}
        />
      )}
      <div className="cf-scrim" aria-hidden="true" />
      {slide.sponsored ? <span className="cf-sponsored" aria-hidden="true" /> : null}
      <svg className={cn('cf-name', !showName && 'cf-name--far')} viewBox="0 0 100 100" role="img" aria-label={slide.title}>
        {/* The anchor on <text>, where every browser honours it (Safari ignores it on <textPath>). */}
        <text textAnchor="middle" style={name.fit < 1 ? { fontSize: `calc(var(--cf-name-em) * ${name.fit})` } : undefined}>
          <textPath href={`#${arcId}`} startOffset="50%">{name.text}</textPath>
        </text>
      </svg>
    </>
  );

  return (
    <>
      <motion.div
        ref={cardRef}
        className={cn('cf-card', isActive && 'cf-card--active', slide.sponsored && 'cf-card--sponsored')}
        style={{ transform, opacity, visibility, pointerEvents, zIndex }}
        aria-hidden={!near}
        aria-current={isActive ? 'true' : undefined}
        onClick={() => onTap(index)}
      >
        {face}
        {counterLabel && <span className="sr-only">{counterLabel}</span>}
      </motion.div>
      {ghost && (
        <motion.div
          className="cf-card"
          style={{ transform: ghostTransform, opacity: ghostOpacity, visibility: ghostVisibility, zIndex: ghostZ, pointerEvents: 'none' }}
          aria-hidden="true"
        >
          {face}
        </motion.div>
      )}
    </>
  );
});

/**
 * The coverflow of the Home stories strip, after the owner's reference video: the centre card
 * upright, the neighbours smaller, dimmer and turned away in perspective. The list loops, so the
 * stories sit on both sides of the centre however few there are. Each card is the
 * author's avatar with their name along the circle. See coverflowGallery.css for the
 * measured numbers.
 *
 * Deliberately presentation-only — it knows nothing about what it is showing; the caller maps
 * its records onto `CoverflowSlide`s and receives taps back.
 *
 * Motion: one continuous position (`progress`, in slides) drives every card through motion
 * values, so a drag follows the finger one-to-one at the display's refresh rate without a
 * React render, and a release hands the gesture's velocity to the same spring a tap uses —
 * nothing "sticks" or snaps back before moving on. A press on the stage while a move is in
 * flight takes over from wherever the cards are.
 */
export function CoverflowGallery({
  slides,
  labels,
  activeIndex: controlledIndex,
  onIndexChange,
  onSelect,
  onSwipeUp,
  className,
  ariaLabel,
  preloadOpening = true,
}: CoverflowGalleryProps) {
  const n = slides.length;
  // Any list of two or more loops, so the stories sit on both sides of the centre however few
  // there are (the owner, 2026-10-09: 3 stories → one left, one right).
  const loop = n >= 2;
  // An even loop puts one card exactly opposite the centre; while that spot is on screen the
  // card needs its crossing copy (see primaryWeight).
  const ghost = loop && n % 2 === 0 && n / 2 <= FAR - 0.5;
  const reduceMotion = usePlatformReducedMotion();

  const rootRef = useRef<HTMLDivElement>(null);
  // One arc for every card's name, defined once; letters only, so it is a plain fragment in `href`.
  const arcId = `cf-arc-${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const stageRef = useRef<HTMLDivElement>(null);
  const cardRefs = useRef<(HTMLDivElement | null)[]>([]);

  // The latest callbacks and slides, read by stable handlers (so the cards' props do not
  // change identity on every parent render).
  const slidesRef = useRef(slides);
  slidesRef.current = slides;
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const onIndexChangeRef = useRef(onIndexChange);
  onIndexChangeRef.current = onIndexChange;
  const onSwipeUpRef = useRef(onSwipeUp);
  onSwipeUpRef.current = onSwipeUp;
  /** The centre card's lift while it is swiped up. */
  const lift = useMotionValue(0);
  /** True while the centre circle is tipping out after a committed swipe-up. */
  const tippingRef = useRef(false);

  // The strip's continuous position, in slides. Integers are rest positions.
  const progress = useMotionValue(controlledIndex ?? 0);
  const [active, setActive] = useState(controlledIndex ?? 0);
  // Download the three central photos before React mounts the surrounding cards.
  // Remaining near photos use low priority; distant photos still do not mount.
  if (preloadOpening) {
    preloadOpeningImages(openingStoryIndexes(active, n).map((index) => slides[index].src));
  }
  const activeRef = useRef(active);
  /** The last index this component reported, so its echo through the parent is not a command. */
  const reportedRef = useRef<number | null>(null);
  const [dragging, setDragging] = useState(false);

  // The pointer-follow tilt of the active card (desktop, hover-capable pointers only).
  const hoverXRaw = useMotionValue(0);
  const hoverYRaw = useMotionValue(0);
  const hoverX = useSpring(hoverXRaw, { stiffness: 160, damping: 22 });
  const hoverY = useSpring(hoverYRaw, { stiffness: 160, damping: 22 });

  // The card size is read from the stylesheet (one pair per breakpoint), again whenever the
  // strip's width changes — crossing the breakpoint changes the pair.
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  useLayoutEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const measure = () => {
      if (el.clientWidth === 0) return;
      const next = readCardSize(el) ?? FALLBACK_SIZE;
      setSize((prev) => (prev && prev.w === next.w && prev.h === next.h ? prev : next));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [n > 0]);
  const w = size?.w ?? FALLBACK_SIZE.w;
  const h = size?.h ?? FALLBACK_SIZE.h;

  // The rounded position is the "active" slide: it changes only when the strip crosses a
  // midpoint — never on every frame.
  useMotionValueEvent(progress, 'change', (p) => {
    const rounded = Math.round(p);
    const next = n === 0 ? 0 : loop ? mod(rounded, n) : Math.max(0, Math.min(n - 1, rounded));
    if (next !== activeRef.current) {
      activeRef.current = next;
      reportedRef.current = next;
      setActive(next);
      onIndexChangeRef.current?.(next);
    }
  });

  const animationRef = useRef<{ stop: () => void } | null>(null);
  /** Where the strip is heading, so a second press on "next" mid-move goes one further. */
  const targetRef = useRef<number | null>(null);
  const stopAnimation = useCallback(() => {
    animationRef.current?.stop();
    animationRef.current = null;
    targetRef.current = null;
  }, []);

  /** Moves the strip to rest at `target` (a position in slides, not yet wrapped). */
  const go = useCallback((target: number, velocity = 0) => {
    stopAnimation();
    if (n === 0) return;
    const bounded = loop ? target : Math.max(0, Math.min(n - 1, target));
    const settle = () => {
      // Back into [0, n) once at rest; the cards cannot tell the difference, and the
      // position stays small however long someone keeps swiping one way.
      if (loop) progress.set(mod(progress.get(), n));
    };
    if (reduceMotion) {
      progress.set(bounded);
      settle();
      return;
    }
    targetRef.current = bounded;
    animationRef.current = animate(progress, bounded, {
      ...SPRING,
      velocity,
      onComplete: () => { animationRef.current = null; targetRef.current = null; settle(); },
    });
  }, [loop, n, progress, reduceMotion, stopAnimation]);

  const step = useCallback((dir: number) => {
    if (n < 2) return;
    go((targetRef.current ?? Math.round(progress.get())) + dir);
  }, [go, n, progress]);

  /** Brings slide `i` to the centre by the shortest way round. */
  const goToIndex = useCallback((i: number) => {
    const p = progress.get();
    go(p + relOf(i, p, n, loop));
  }, [go, loop, n, progress]);

  const gesture = useRef<{
    id: number;
    x: number;
    y: number;
    p: number;
    intent: 'x' | 'y' | 'up' | null;
    /** The press began on the centre card (the only one that can be swiped up). */
    fromActive: boolean;
    samples: { t: number; p: number }[];
  } | null>(null);

  // Driven from outside (the viewer paging through stories, the newest story arriving):
  // follow, by the shortest way. The parent also hands back every index this component
  // reported itself; that echo arrives a frame or two late and is not a command — acting on
  // it mid-drag would start a spring that fights the finger.
  useEffect(() => {
    if (controlledIndex === undefined || n === 0) return;
    const target = mod(controlledIndex, n);
    if (target === reportedRef.current) return;
    if (gesture.current?.intent === 'x') return;
    if (target !== activeRef.current) goToIndex(target);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [controlledIndex, n]);

  // Keep the position valid when the list itself changes underneath us.
  useEffect(() => {
    if (n === 0) return;
    const p = progress.get();
    const clamped = loop ? mod(p, n) : Math.max(0, Math.min(n - 1, Math.round(p)));
    if (clamped !== p) progress.set(clamped);
    const next = mod(Math.round(progress.get()), n);
    if (next !== activeRef.current) { activeRef.current = next; setActive(next); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [n, loop]);

  useEffect(() => () => stopAnimation(), [stopAnimation]);

  const rectOf = (i: number) => cardRefs.current[i]?.getBoundingClientRect() ?? null;
  const select = useCallback((i: number) => {
    const slide = slidesRef.current[i];
    if (!onSelectRef.current || !slide) return;
    onSelectRef.current(slide, i, rectOf(i));
  }, []);

  // ── The drag ────────────────────────────────────────────────────────────────────────────
  const swipedRef = useRef(false);
  const stepPx = w * SPREAD[1];
  /** The stage's box, read when the mouse enters it (not on every move: that forces layout). */
  const stageRectRef = useRef<DOMRect | null>(null);

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (tippingRef.current) return;
    stopAnimation();
    swipedRef.current = false;
    gesture.current = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      p: progress.get(),
      intent: null,
      fromActive: !!(e.target as Element | null)?.closest?.('.cf-card--active'),
      samples: [{ t: e.timeStamp, p: progress.get() }],
    };
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const g = gesture.current;
    if (!g || g.id !== e.pointerId) {
      // Not pressing: the active card leans towards a hovering mouse.
      if (e.pointerType === 'mouse' && !reduceMotion && supportsHover()) {
        const r = stageRectRef.current;
        if (r && r.width > 0) {
          const cx = r.left + r.width / 2;
          const cy = r.top + r.height / 2;
          hoverXRaw.set(Math.max(-0.5, Math.min(0.5, (e.clientX - cx) / w)));
          hoverYRaw.set(Math.max(-0.5, Math.min(0.5, (e.clientY - cy) / h)));
        }
      }
      return;
    }
    const dx = e.clientX - g.x;
    const dy = e.clientY - g.y;
    if (g.intent === null) {
      if (Math.abs(dx) > TAP_SLOP && Math.abs(dx) > Math.abs(dy) * 1.2) {
        g.intent = 'x';
        // The drag starts from here: the slop is not added as a jump.
        g.x = e.clientX;
        g.y = e.clientY;
        g.p = progress.get();
        g.samples = [{ t: e.timeStamp, p: g.p }];
        setDragging(true);
        hoverXRaw.set(0);
        hoverYRaw.set(0);
        try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* not every pointer can be captured */ }
      } else if (Math.abs(dy) > TAP_SLOP) {
        if (dy < 0 && g.fromActive && onSwipeUpRef.current && n > 1) {
          // Up, on the centre card: it lifts with the finger (that card does not pan the page).
          g.intent = 'up';
          g.y = e.clientY;
          try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* not every pointer can be captured */ }
        } else {
          // Vertical: the page scrolls; this press is over for us.
          g.intent = 'y';
          gesture.current = null;
        }
      }
      return;
    }
    if (g.intent === 'up') {
      lift.set(Math.min(0, dy));
      return;
    }
    if (g.intent !== 'x') return;
    let p = g.p - dx / stepPx;
    if (!loop) {
      // Rubber-band past either end rather than stopping dead.
      if (p < 0) p = p * 0.35;
      else if (p > n - 1) p = n - 1 + (p - (n - 1)) * 0.35;
    }
    progress.set(p);
    g.samples.push({ t: e.timeStamp, p });
    if (g.samples.length > 6) g.samples.shift();
  };

  const endGesture = (e: React.PointerEvent<HTMLDivElement>) => {
    const g = gesture.current;
    if (!g || g.id !== e.pointerId) return;
    gesture.current = null;
    if (g.intent === 'up') {
      swipedRef.current = true;
      try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* already released */ }
      const done = lift.get() < -SWIPE_UP_PX;
      const i = activeRef.current;
      const slide = slidesRef.current[i];
      if (!done) {
        // Not far enough: the circle stands back up.
        if (reduceMotion) lift.set(0);
        else animate(lift, 0, SPRING);
        return;
      }
      // Tip the circle onto its back and off; then the next story takes the centre spot.
      const finish = () => {
        tippingRef.current = false;
        lift.set(0);
        if (slide) onSwipeUpRef.current?.(slide, i);
      };
      if (reduceMotion) {
        finish();
        return;
      }
      tippingRef.current = true;
      // Same spring the strip already uses for every move (SPRING) — tip out, then next lands.
      animationRef.current = animate(lift, -h * 1.2, {
        ...SPRING,
        onComplete: () => {
          animationRef.current = null;
          finish();
        },
      });
      return;
    }
    if (g.intent !== 'x') return;
    setDragging(false);
    swipedRef.current = true;
    try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* already released */ }
    // Velocity over the last ~30–80 ms of the gesture, in slides per second.
    const last = g.samples[g.samples.length - 1];
    let velocity = 0;
    for (let i = g.samples.length - 2; i >= 0; i--) {
      const s = g.samples[i];
      if (last.t - s.t >= 30 || i === 0) {
        velocity = last.t > s.t ? ((last.p - s.p) / (last.t - s.t)) * 1000 : 0;
        break;
      }
    }
    const p = progress.get();
    const start = Math.round(g.p);
    let target = Math.round(p + velocity * FLING_PROJECTION_S);
    target = Math.max(start - MAX_FLING, Math.min(start + MAX_FLING, target));
    go(target, velocity);
  };

  const onStagePointerEnter = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse') stageRectRef.current = e.currentTarget.getBoundingClientRect();
  };
  const onStagePointerLeave = () => {
    hoverXRaw.set(0);
    hoverYRaw.set(0);
  };

  // Trackpads and horizontal mouse wheels nudge the strip; a pause snaps it to rest.
  const wheelTimer = useRef<number | null>(null);
  const onWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (Math.abs(e.deltaX) <= Math.abs(e.deltaY) || n < 2) return;
    stopAnimation();
    let p = progress.get() + e.deltaX / stepPx;
    if (!loop) p = Math.max(-0.3, Math.min(n - 1 + 0.3, p));
    progress.set(p);
    if (wheelTimer.current) window.clearTimeout(wheelTimer.current);
    wheelTimer.current = window.setTimeout(() => go(Math.round(progress.get())), 120);
  };
  useEffect(() => () => { if (wheelTimer.current) window.clearTimeout(wheelTimer.current); }, []);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowRight') { e.preventDefault(); step(1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1); }
    // Enter/Space on the strip itself opens the active story; on a button inside it (the
    // arrows) they press that button, as they should.
    else if ((e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget) {
      e.preventDefault();
      select(activeRef.current);
    }
  };

  const onTap = useCallback((i: number) => {
    if (swipedRef.current) { swipedRef.current = false; return; }
    if (i === activeRef.current) select(i);
    else goToIndex(i);
  }, [goToIndex, select]);

  // Photos (and avatars) are mounted for the cards near the centre only: the rest are not
  // drawn, so their bytes are never fetched until a swipe brings them close.
  const near = useMemo(() => {
    const set = new Set<number>();
    for (let i = 0; i < n; i++) if (Math.abs(relOf(i, active, n, loop)) <= MAX_NEAR) set.add(i);
    return set;
  }, [active, n, loop]);

  const cardRefSetters = useMemo(
    () => slides.map((_, i) => (el: HTMLDivElement | null) => { cardRefs.current[i] = el; }),
    [slides],
  );

  if (n === 0) return null;

  return (
    <div
      ref={rootRef}
      className={cn('cf', onSwipeUp && 'cf--swipe-up', className)}
      // Measured once before anything moves; until then the cards are not shown at a guess.
      style={{ visibility: size === null ? 'hidden' : 'visible' }}
      tabIndex={0}
      role="group"
      aria-roledescription="carousel"
      aria-label={ariaLabel}
      onKeyDown={onKeyDown}
      onFocus={markKeyboardFocus}
      onBlur={clearKeyboardFocus}
    >
      <svg className="cf-defs" aria-hidden="true" focusable="false">
        <defs><path id={arcId} d={NAME_ARC} /></defs>
      </svg>
      <motion.div
        ref={stageRef}
        className="cf-stage"
        initial={reduceMotion ? false : { opacity: 0.84 }}
        animate={{ opacity: 1 }}
        transition={{ duration: reduceMotion ? 0 : motionDurations.normal, ease: 'easeOut' }}
        data-dragging={dragging || undefined}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endGesture}
        onPointerCancel={endGesture}
        onPointerEnter={onStagePointerEnter}
        onPointerLeave={onStagePointerLeave}
        onWheel={onWheel}
      >
        {slides.map((slide, i) => {
          // Fully invisible cards need no motion subscriptions or DOM nodes.
          if (Math.abs(relOf(i, active, n, loop)) > FAR) return null;
          const isActive = i === active;
          return (
            <Card
              key={slide.id}
              index={i}
              slide={slide}
              n={n}
              loop={loop}
              width={w}
              progress={progress}
              hoverX={hoverX}
              hoverY={hoverY}
              lift={lift}
              cardH={h}
              isActive={isActive}
              near={near.has(i)}
              ghost={ghost}
              showName={Math.abs(relOf(i, active, n, loop)) <= 1}
              counterLabel={isActive && n > 1 ? labels.counter(i + 1, n) : undefined}
              arcId={arcId}
              onTap={onTap}
              cardRef={cardRefSetters[i]}
            />
          );
        })}

        {/* With a mouse (hover-capable pointers only, see the stylesheet) two arrows appear at
            the stage's sides while the pointer is over the strip — the owner's request. A press
            on them must not start a drag. */}
        {n > 1 && (
          <>
            <button
              type="button"
              className="cf-arrow cf-arrow--prev"
              aria-label={labels.previous}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => step(-1)}
            >
              <ChevronLeft aria-hidden="true" />
            </button>
            <button
              type="button"
              className="cf-arrow cf-arrow--next"
              aria-label={labels.next}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => step(1)}
            >
              <ChevronRight aria-hidden="true" />
            </button>
          </>
        )}
      </motion.div>
    </div>
  );
}
