import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  animate,
  motion,
  useMotionValue,
  useTransform,
  type MotionValue,
} from 'motion/react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '../../lib/utils';
import { motionDurations } from '../../lib/motion';
import { openingStoryIndexes, preloadOpeningImages } from '../../lib/openingMedia';
import { useStoryRingState } from '../../lib/ActiveStoryAuthorsContext';
import { usePlatformReducedMotion } from './PlatformMotion';
import './coverflowGallery.css';
import { mediaSrc } from '../../lib/platform';

export interface CoverflowSlide {
  /** Stable id — handed back to the caller by `onSelect`. */
  id: string;
  src: string;
  alt?: string;
  /** Username under the avatar, truncated in CSS. */
  title: string;
  /** Author id — drives the live-story gradient ring (unseen / seen). */
  userId?: string;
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
  /** Slide to bring into view. Optional: without it the gallery is fully uncontrolled. */
  activeIndex?: number;
  /** Fires whenever the active slide changes, by tap, scroll, key or arrow. */
  onIndexChange?: (index: number) => void;
  /**
   * Fires when a card is tapped. `originRect` is where the card sits on screen at that
   * moment, so a viewer can grow out of it rather than fade in from nowhere.
   */
  onSelect?: (slide: CoverflowSlide, index: number, originRect: DOMRect | null) => void;
  /**
   * A card swiped UP tips onto its back ("deitado") and leaves; the next story takes its
   * place. The caller picks which (owner 2026-10-09 / 2026-11-18).
   */
  onSwipeUp?: (slide: CoverflowSlide, index: number) => void;
  className?: string;
  ariaLabel?: string;
  /** When false, skip react-dom image preload (Home strip: avatars load only from mounted cards). */
  preloadOpening?: boolean;
}

/** Movement, in px, before a press stops being a tap. */
const TAP_SLOP = 6;
/** How far up a card must be swiped to bring on the next story. */
const SWIPE_UP_PX = 44;
/** Degrees a circle tips onto its back at a full card-height lift. */
const TIP_MAX_DEG = 88;
/** The strip's settle spring — ~0.3 s to 90 %, no visible overshoot. */
const SPRING = { type: 'spring' as const, stiffness: 260, damping: 32, mass: 1, restDelta: 0.001, restSpeed: 0.01 };
/** The phone size of a card, should the stylesheet's own (`--cf-w` / `--cf-h`) be unreadable. */
const FALLBACK_SIZE = { w: 58, h: 58 };

/**
 * Lift (px, ≤0) → how far the circle has tipped onto its back (deg).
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

function clampIndex(i: number, n: number): number {
  if (n <= 0) return 0;
  return Math.max(0, Math.min(n - 1, i));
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

/** A photo appears once it has decoded, instead of popping in half-drawn. */
function markLoaded(e: React.SyntheticEvent<HTMLImageElement>) {
  e.currentTarget.dataset.loaded = 'true';
}

/**
 * The side arrows also show while the KEYBOARD is in the strip — not because a mouse click left
 * focus there. The root carries `data-keyboard` for that.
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
  isActive: boolean;
  /** How far this card is being swiped up, px (negative). Only the lifting card moves. */
  lift: MotionValue<number>;
  cardH: number;
  lifting: boolean;
  counterLabel?: string;
  onTap: (index: number) => void;
  onPointerDown: (index: number, e: React.PointerEvent<HTMLDivElement>) => void;
  cardRef: (el: HTMLDivElement | null) => void;
}

/**
 * One live-story tile: circular avatar with gradient ring + band gap, username truncated
 * under the circle. Every tile is the same size; the strip is a flat horizontal row
 * (owner, 2026-12-09).
 */
const Card = React.memo(function Card({
  index, slide, isActive, lift, cardH, lifting, counterLabel, onTap, onPointerDown, cardRef,
}: CardProps) {
  const authorRing = useStoryRingState(slide.sponsored ? null : slide.userId);
  const ringState = slide.sponsored
    ? 'sponsored'
    : authorRing === 'seen'
      ? 'seen'
      : 'unseen';

  const tipDeg = useTransform(lift, (l) => (lifting ? tipFromLift(l, cardH) : 0));
  const fade = useTransform(lift, (l) => (lifting ? liftFade(l, cardH) : 1));

  return (
    <motion.div
      ref={cardRef}
      className={cn('cf-card', isActive && 'cf-card--active', slide.sponsored && 'cf-card--sponsored')}
      style={
        lifting
          ? {
              opacity: fade,
              y: lift,
              rotateX: tipDeg,
              transformPerspective: 900,
            }
          : undefined
      }
      aria-label={slide.title}
      aria-current={isActive ? 'true' : undefined}
      onClick={() => onTap(index)}
      onPointerDown={(e) => onPointerDown(index, e)}
    >
      <span
        className={cn(
          'cf-avatar avatar-story-ring relative inline-flex shrink-0 overflow-visible rounded-full',
          ringState === 'sponsored' && 'cf-avatar--sponsored',
          ringState === 'unseen' && 'avatar-story-ring--unseen',
          ringState === 'seen' && 'avatar-story-ring--seen',
        )}
        data-story-ring={ringState === 'sponsored' ? undefined : ringState}
      >
        <span className="avatar-story-ring-gap">
          <span className="avatar-story-ring-face">
            {slide.src ? (
              <img
                className="cf-photo"
                src={mediaSrc(slide.src)}
                alt=""
                draggable={false}
                referrerPolicy="no-referrer"
                decoding="async"
                loading="eager"
                fetchPriority={isActive ? 'high' : 'low'}
                onLoad={markLoaded}
              />
            ) : null}
          </span>
        </span>
      </span>
      <span className="cf-label" title={slide.title}>
        {slide.title}
      </span>
      {counterLabel && <span className="sr-only">{counterLabel}</span>}
    </motion.div>
  );
});

/**
 * Home stories strip as a flat live-story row: every avatar the same size, evenly spaced,
 * left-aligned and horizontally scrollable — the reference chip alignment (owner, 2026-12-09).
 * Presentation-only; the caller maps records onto `CoverflowSlide`s and receives taps back.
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
  const reduceMotion = usePlatformReducedMotion();

  const rootRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const cardRefs = useRef<(HTMLDivElement | null)[]>([]);
  const slidesRef = useRef(slides);
  slidesRef.current = slides;
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const onIndexChangeRef = useRef(onIndexChange);
  onIndexChangeRef.current = onIndexChange;
  const onSwipeUpRef = useRef(onSwipeUp);
  onSwipeUpRef.current = onSwipeUp;

  const lift = useMotionValue(0);
  const tippingRef = useRef(false);
  const [liftingIndex, setLiftingIndex] = useState<number | null>(null);
  const [active, setActive] = useState(controlledIndex ?? 0);
  const activeRef = useRef(active);
  const reportedRef = useRef<number | null>(null);
  const scrollingProgrammatic = useRef(false);

  if (preloadOpening) {
    preloadOpeningImages(openingStoryIndexes(active, n).map((index) => slides[index]?.src).filter(Boolean) as string[]);
  }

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
  const h = size?.h ?? FALLBACK_SIZE.h;

  const setActiveIndex = useCallback((next: number) => {
    const i = clampIndex(next, n);
    if (i === activeRef.current) return;
    activeRef.current = i;
    reportedRef.current = i;
    setActive(i);
    onIndexChangeRef.current?.(i);
  }, [n]);

  const scrollToIndex = useCallback((i: number, behavior: ScrollBehavior = 'smooth') => {
    const stage = stageRef.current;
    const card = cardRefs.current[i];
    if (!stage || !card) return;
    scrollingProgrammatic.current = true;
    const left = card.offsetLeft - Math.max(0, (stage.clientWidth - card.offsetWidth) / 2);
    stage.scrollTo({ left, behavior: reduceMotion ? 'auto' : behavior });
    window.setTimeout(() => { scrollingProgrammatic.current = false; }, reduceMotion ? 0 : 320);
  }, [reduceMotion]);

  // Driven from outside (lightbox paging, newest story): bring that chip into view.
  useEffect(() => {
    if (controlledIndex === undefined || n === 0) return;
    const target = clampIndex(controlledIndex, n);
    if (target === reportedRef.current) return;
    if (target !== activeRef.current) {
      activeRef.current = target;
      reportedRef.current = target;
      setActive(target);
    }
    scrollToIndex(target);
  }, [controlledIndex, n, scrollToIndex]);

  useEffect(() => {
    if (n === 0) return;
    const next = clampIndex(activeRef.current, n);
    if (next !== activeRef.current) {
      activeRef.current = next;
      setActive(next);
    }
  }, [n]);

  const rectOf = (i: number) => cardRefs.current[i]?.getBoundingClientRect() ?? null;
  const select = useCallback((i: number) => {
    const slide = slidesRef.current[i];
    if (!onSelectRef.current || !slide) return;
    onSelectRef.current(slide, i, rectOf(i));
  }, []);

  const swipedRef = useRef(false);
  const gesture = useRef<{
    id: number;
    index: number;
    x: number;
    y: number;
    intent: 'x' | 'y' | 'up' | null;
  } | null>(null);
  const animationRef = useRef<{ stop: () => void } | null>(null);

  const onCardPointerDown = useCallback((index: number, e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (tippingRef.current) return;
    if (!onSwipeUpRef.current) return;
    // Only track for possible swipe-up; horizontal scroll stays the stage's.
    gesture.current = {
      id: e.pointerId,
      index,
      x: e.clientX,
      y: e.clientY,
      intent: null,
    };
  }, []);

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const g = gesture.current;
      if (!g || g.id !== e.pointerId) return;
      const dx = e.clientX - g.x;
      const dy = e.clientY - g.y;
      if (g.intent === null) {
        if (Math.abs(dx) > TAP_SLOP && Math.abs(dx) >= Math.abs(dy)) {
          // Horizontal: let the stage scroll; this press is not a swipe-up.
          g.intent = 'x';
          gesture.current = null;
          return;
        }
        if (Math.abs(dy) > TAP_SLOP && dy < 0 && Math.abs(dy) > Math.abs(dx) * 1.2) {
          g.intent = 'up';
          g.y = e.clientY;
          setLiftingIndex(g.index);
          swipedRef.current = true;
          try { (e.target as Element | null)?.closest?.('.cf-card')?.setPointerCapture?.(e.pointerId); } catch { /* */ }
        } else if (Math.abs(dy) > TAP_SLOP) {
          g.intent = 'y';
          gesture.current = null;
        }
        return;
      }
      if (g.intent === 'up') {
        lift.set(Math.min(0, e.clientY - g.y));
      }
    };
    const onUp = (e: PointerEvent) => {
      const g = gesture.current;
      if (!g || g.id !== e.pointerId) return;
      gesture.current = null;
      if (g.intent !== 'up') {
        setLiftingIndex(null);
        return;
      }
      const done = lift.get() < -SWIPE_UP_PX;
      const i = g.index;
      const slide = slidesRef.current[i];
      const finish = () => {
        tippingRef.current = false;
        lift.set(0);
        setLiftingIndex(null);
        if (done && slide) onSwipeUpRef.current?.(slide, i);
      };
      if (!done) {
        if (reduceMotion) {
          lift.set(0);
          setLiftingIndex(null);
        } else {
          animationRef.current = animate(lift, 0, {
            ...SPRING,
            onComplete: () => { animationRef.current = null; setLiftingIndex(null); },
          });
        }
        return;
      }
      if (reduceMotion) {
        finish();
        return;
      }
      tippingRef.current = true;
      animationRef.current = animate(lift, -h * 1.2, {
        ...SPRING,
        onComplete: () => {
          animationRef.current = null;
          finish();
        },
      });
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [h, lift, reduceMotion]);

  const onTap = useCallback((i: number) => {
    if (swipedRef.current) { swipedRef.current = false; return; }
    setActiveIndex(i);
    select(i);
  }, [select, setActiveIndex]);

  const step = useCallback((dir: number) => {
    if (n < 2) return;
    const next = clampIndex(activeRef.current + dir, n);
    setActiveIndex(next);
    scrollToIndex(next);
  }, [n, scrollToIndex, setActiveIndex]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowRight') { e.preventDefault(); step(1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1); }
    else if ((e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget) {
      e.preventDefault();
      select(activeRef.current);
    }
  };

  // While the reader scrolls by hand, the nearest chip becomes active (no spring fight).
  const onScroll = () => {
    if (scrollingProgrammatic.current || n === 0) return;
    const stage = stageRef.current;
    if (!stage) return;
    const mid = stage.scrollLeft + stage.clientWidth / 2;
    let best = 0;
    let bestDist = Infinity;
    for (let i = 0; i < n; i++) {
      const card = cardRefs.current[i];
      if (!card) continue;
      const center = card.offsetLeft + card.offsetWidth / 2;
      const d = Math.abs(center - mid);
      if (d < bestDist) { bestDist = d; best = i; }
    }
    setActiveIndex(best);
  };

  const cardRefSetters = useMemo(
    () => slides.map((_, i) => (el: HTMLDivElement | null) => { cardRefs.current[i] = el; }),
    [slides],
  );

  if (n === 0) return null;

  return (
    <div
      ref={rootRef}
      className={cn('cf', onSwipeUp && 'cf--swipe-up', className)}
      style={{ visibility: size === null ? 'hidden' : 'visible' }}
      tabIndex={0}
      role="group"
      aria-roledescription="carousel"
      aria-label={ariaLabel}
      onKeyDown={onKeyDown}
      onFocus={markKeyboardFocus}
      onBlur={clearKeyboardFocus}
    >
      <motion.div
        ref={stageRef}
        className="cf-stage"
        initial={reduceMotion ? false : { opacity: 0.84 }}
        animate={{ opacity: 1 }}
        transition={{ duration: reduceMotion ? 0 : motionDurations.normal, ease: 'easeOut' }}
        onScroll={onScroll}
      >
        {slides.map((slide, i) => (
          <Card
            key={slide.id}
            index={i}
            slide={slide}
            isActive={i === active}
            lift={lift}
            cardH={h}
            lifting={liftingIndex === i}
            counterLabel={i === active && n > 1 ? labels.counter(i + 1, n) : undefined}
            onTap={onTap}
            onPointerDown={onCardPointerDown}
            cardRef={cardRefSetters[i]}
          />
        ))}
      </motion.div>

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
    </div>
  );
}
