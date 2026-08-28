import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { cn } from '../../lib/utils';

export interface CoverflowSlide {
  /** Stable id — handed back to the caller by `onSelect`. */
  id: string;
  src: string;
  alt?: string;
  title?: string;
}

export interface CoverflowGalleryProps {
  slides: CoverflowSlide[];
  /** Height of the centre card, in px. Ignored while `fitHeight` is on. */
  cardHeight?: number;
  /** Width of the centre card. Defaults to `height * aspectRatio`. */
  cardWidth?: number;
  /** w/h of a card. 0.72 is the 283x393 proportion of the reference preset. */
  aspectRatio?: number;
  /** Size the cards off the container's own height instead of `cardHeight`. */
  fitHeight?: boolean;
  /** Breathing room kept above + below the card while `fitHeight` is on. */
  fitInset?: number;
  /** Degrees each step away from centre turns around the Y axis. */
  tilt?: number;
  /** Degrees each step away from centre rolls around the Z axis. */
  sideTilt?: number;
  /** Horizontal offset per step, as a fraction of the card's width. */
  spread?: number;
  /** How visible the off-centre cards stay, 0-100. */
  opacity?: number;
  /** Seconds a card takes to move. */
  duration?: number;
  autoplay?: boolean;
  autoplayDirection?: 'leftToRight' | 'rightToLeft';
  /** Seconds each card holds before autoplay advances. */
  autoplayDelay?: number;
  /** Renders `slide.title` at the bottom-left of the card, over a scrim. */
  showTitle?: boolean;
  /** Slide to centre. Optional: without it the gallery is fully uncontrolled. */
  activeIndex?: number;
  /** Fires whenever the centred slide changes, by click, swipe, key or autoplay. */
  onIndexChange?: (index: number) => void;
  /**
   * Fires when the centre card is clicked. Without it, that click advances instead.
   *
   * `originRect` is where that card sits on screen at the moment of the click,
   * so a caller opening a viewer can grow it out of the card the reader tapped
   * rather than fading it in from nowhere.
   */
  onSelect?: (slide: CoverflowSlide, index: number, originRect: DOMRect | null) => void;
  /** Extra content drawn inside each card, above the image and below the scrim. */
  renderOverlay?: (slide: CoverflowSlide, isActive: boolean, distanceFromCenter: number) => React.ReactNode;
  className?: string;
  cardClassName?: string;
  ariaLabel?: string;
}

// Fixed internals — these are the depth/feel of the effect itself, not per-caller
// knobs. In a preserve-3d context paint order follows 3D position rather than
// z-index, so the centre card is pushed nearest the viewer and its neighbours
// fall back behind it on their own.
const PERSPECTIVE = 1600;
const SCALE_STEP = 0.16;
// How many cards render on each side of centre — 2*MAX_VISIBLE+1 shown at once
// (always odd, symmetric around the centre card). A short list already caps
// this on its own: `ax` (steps from centre) can't exceed floor(n/2) once the
// circular wraparound picks the shortest path both ways, so raising this only
// changes anything once there are enough slides to reach it — e.g. a 30-story
// strip now shows 9 at a time in the stack instead of 5, with the rest still
// reachable by swiping/clicking through.
const MAX_VISIBLE = 4;
const DEPTH = 240;
const EASE = 'cubic-bezier(0.22, 1, 0.36, 1)';
/** Horizontal travel, in px, before a drag counts as a swipe instead of a tap. */
const SWIPE_THRESHOLD = 40;

function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReduced(mq.matches);
    const onChange = () => setReduced(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return reduced;
}

/**
 * A 3D coverflow: the centre card stands upright in the spotlight while its
 * neighbours tilt back in perspective. Click a side card (or swipe, or use the
 * arrow keys) to bring it to centre; clicking the centre card calls `onSelect`.
 *
 * Deliberately presentation-only — it knows nothing about what it is showing,
 * so callers supply the slides and whatever overlay belongs on top of them.
 * Adapted from Originkit's Coverflow Gallery, with the Framer-specific plumbing
 * dropped and the fixed pixel geometry made proportional to the card size, so
 * the same component works at feed-strip scale and at full-page scale.
 */
export function CoverflowGallery({
  slides,
  cardHeight = 393,
  cardWidth,
  aspectRatio = 0.72,
  fitHeight = false,
  fitInset = 24,
  tilt = 12,
  sideTilt = 8,
  spread = 0.85,
  opacity = 60,
  duration = 0.6,
  autoplay = false,
  autoplayDirection = 'rightToLeft',
  autoplayDelay = 4,
  showTitle = false,
  activeIndex: controlledIndex,
  onIndexChange,
  onSelect,
  renderOverlay,
  className,
  cardClassName,
  ariaLabel,
}: CoverflowGalleryProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(controlledIndex ?? 0);
  const [measured, setMeasured] = useState<number | null>(null);
  const [layoutReady, setLayoutReady] = useState(!fitHeight);
  const reduceMotion = usePrefersReducedMotion();

  const n = slides.length;

  useEffect(() => {
    if (controlledIndex !== undefined) setActive(controlledIndex);
  }, [controlledIndex]);

  // Keep the centred slide valid when the list itself changes underneath us.
  useEffect(() => {
    setActive((a) => (n === 0 ? 0 : Math.max(0, Math.min(n - 1, a))));
  }, [n]);

  // `fitHeight` sizes the cards off however much room the container was given,
  // which is what lets one fixed-height strip stay correct across breakpoints
  // without the caller restating the card size at each one.
  useLayoutEffect(() => {
    if (!fitHeight) return;
    const el = rootRef.current;
    if (!el) return;
    const update = () => setMeasured(el.clientHeight);
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [fitHeight]);

  // A container that has not been laid out yet reports a height of 0 — during
  // the first frames of a load, while a stylesheet is still arriving, or under
  // a display:none ancestor. That is not a measurement, and treating it as one
  // fell through to `cardHeight`: the 393px default, several times the strip's
  // own height, painted over the page until the observer corrected it a frame
  // or two later — the "carousel opens huge, then snaps small" flash. Wait for
  // a real height instead. Without a ResizeObserver there is no second chance
  // to measure, so there `cardHeight` stays the best guess available.
  const awaitingMeasure = fitHeight && !measured && typeof ResizeObserver !== 'undefined';
  const sizedHeight = fitHeight && measured ? Math.max(120, measured - fitInset * 2) : cardHeight;
  // Collapsed, not merely hidden: a hidden stack at full size still contributes
  // its absolutely positioned spread (±MAX_VISIBLE cards) to the document's
  // scrollable width, which is a horizontal scrollbar flashing in and out.
  const height = awaitingMeasure ? 0 : sizedHeight;
  const width = awaitingMeasure ? 0 : (cardWidth ?? Math.round(sizedHeight * aspectRatio));

  // The measured layout is painted once without motion, and only then does
  // motion come on for the moves a reader actually makes. This is the same gate
  // that used to hang off `measured === null`, which let a 0 through as if it
  // were a real height — so transitions switched on over placeholder geometry
  // and the stack visibly flew into place as the feed opened. Keyed to
  // `awaitingMeasure` it flips only after a height the cards were truly sized
  // from, one frame later.
  useEffect(() => {
    if (layoutReady || awaitingMeasure) return;
    const frame = window.requestAnimationFrame(() => setLayoutReady(true));
    return () => window.cancelAnimationFrame(frame);
  }, [awaitingMeasure, layoutReady]);

  // Input lock while a card is mid-move: without it, rapid clicks and held keys
  // stack up and the strip reads as jittery rather than as one smooth move.
  const moveMs = Math.max(50, (reduceMotion ? 0 : duration) * 1000);
  const lockRef = useRef(false);
  const lockTimer = useRef<number | null>(null);
  useEffect(() => () => { if (lockTimer.current) window.clearTimeout(lockTimer.current); }, []);

  const commit = useCallback((next: number) => {
    lockRef.current = true;
    if (lockTimer.current) window.clearTimeout(lockTimer.current);
    lockTimer.current = window.setTimeout(() => { lockRef.current = false; }, moveMs);
    setActive(next);
    onIndexChange?.(next);
  }, [moveMs, onIndexChange]);

  const step = useCallback((dir: number) => {
    if (lockRef.current || n < 2) return;
    commit((((active + dir) % n) + n) % n);
  }, [active, commit, n]);

  // Where each card currently sits on screen, so `onSelect` can hand its caller
  // an origin to grow a viewer out of.
  const cardRefs = useRef<(HTMLDivElement | null)[]>([]);
  const rectOf = (i: number) => cardRefs.current[i]?.getBoundingClientRect() ?? null;

  const handleCardClick = useCallback((i: number) => {
    if (lockRef.current) return;
    if (i !== active) { commit(i); return; }
    if (onSelect) { onSelect(slides[i], i, rectOf(i)); return; }
    step(1);
  }, [active, commit, onSelect, slides, step]);

  // Autoplay. The reduced-motion check covers it too: a strip that keeps moving
  // on its own is exactly what that preference is asking us not to do.
  useEffect(() => {
    if (!autoplay || reduceMotion || n < 2) return;
    const dir = autoplayDirection === 'leftToRight' ? -1 : 1;
    const id = window.setInterval(() => step(dir), Math.max(0.3, autoplayDelay) * 1000);
    return () => window.clearInterval(id);
  }, [autoplay, autoplayDirection, autoplayDelay, reduceMotion, n, step]);

  const onKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (e.key === 'ArrowRight') { e.preventDefault(); step(1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1); }
    // Enter/Space is the keyboard equivalent of clicking the centre card —
    // without it, arrow keys can reach a slide that can never be opened.
    else if (onSelect && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      onSelect(slides[active], active, rectOf(active));
    }
  }, [step, onSelect, slides, active]);

  // Touch swipe. The stage keeps `touch-action: pan-y` so a vertical drag still
  // scrolls the page — only a gesture that is clearly horizontal moves a card,
  // and that same gesture suppresses the click it would otherwise end in.
  const dragRef = useRef<{ x: number; y: number } | null>(null);
  const swipedRef = useRef(false);

  const onPointerDown = (e: React.PointerEvent) => {
    dragRef.current = { x: e.clientX, y: e.clientY };
    swipedRef.current = false;
  };

  const onPointerUp = (e: React.PointerEvent) => {
    const start = dragRef.current;
    dragRef.current = null;
    if (!start) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (Math.abs(dx) > SWIPE_THRESHOLD && Math.abs(dx) > Math.abs(dy)) {
      swipedRef.current = true;
      step(dx < 0 ? 1 : -1);
    }
  };

  // Cards glide to their new position/scale/opacity on every move — a click, a
  // swipe, a key, or a caller-driven activeIndex change — but never on the
  // first painted layout, which `layoutReady` holds still, and never at all
  // under a reduced-motion preference.
  const transitionCss = reduceMotion || !layoutReady
    ? 'none'
    : `transform ${duration}s ${EASE}, opacity ${duration}s ${EASE}`;
  // 100% = the off-centre cards stay fully visible, 0% = they disappear. The
  // overlay that darkens them is the inverse of that.
  const dim = 1 - Math.max(0, Math.min(100, opacity)) / 100;

  if (n === 0) return null;

  return (
    <div
      ref={rootRef}
      className={cn('relative flex items-center justify-center overflow-visible outline-none', className)}
      style={{
        perspective: `${PERSPECTIVE}px`,
        touchAction: 'pan-y',
        // `visibility` rather than an unmount: the element still takes part in
        // layout while hidden, so it keeps reporting a height and the observer
        // above still fires — unmounting it would leave nothing to measure.
        visibility: awaitingMeasure ? 'hidden' : 'visible',
      }}
      tabIndex={0}
      role="group"
      aria-roledescription="carousel"
      aria-label={ariaLabel}
      onKeyDown={onKeyDown}
      onPointerDown={onPointerDown}
      onPointerUp={onPointerUp}
      onPointerCancel={() => { dragRef.current = null; }}
    >
      <div className="relative" style={{ width, height, transformStyle: 'preserve-3d' }}>
        {slides.map((slide, i) => {
          // Shortest way round the loop, so the first and last cards are
          // neighbours rather than a full list apart.
          let rel = i - active;
          if (rel > n / 2) rel -= n;
          if (rel < -n / 2) rel += n;

          const ax = Math.abs(rel);
          const visible = ax <= MAX_VISIBLE;
          const isActive = rel === 0;
          const scale = Math.max(0.4, 1 - ax * SCALE_STEP);
          // The immediate neighbours darken by the configured `dim`, same as
          // before; cards further out (only reachable now that MAX_VISIBLE > 2)
          // ramp on past that, down to almost fully shadowed at the outermost
          // step — a soft falloff toward the edges instead of one flat dim
          // level for every off-centre card regardless of distance.
          const cardDim = isActive
            ? 0
            : Math.min(0.92, dim + (ax - 1) * ((0.92 - dim) / Math.max(1, MAX_VISIBLE - 1)));

          return (
            <div
              key={slide.id}
              ref={(el) => { cardRefs.current[i] = el; }}
              onClick={() => {
                if (swipedRef.current) { swipedRef.current = false; return; }
                handleCardClick(i);
              }}
              aria-hidden={!visible}
              aria-label={slide.title}
              className={cn(
                'absolute left-1/2 top-1/2 overflow-visible rounded-sm bg-surface-2',
                !isActive && 'cursor-pointer',
                isActive && onSelect && 'cursor-pointer',
                cardClassName
              )}
              style={{
                width,
                height,
                transformStyle: 'preserve-3d',
                transformOrigin: 'center center',
                transform: `translate(-50%, -50%) translateX(${rel * width * spread}px) translateZ(${-ax * DEPTH}px) rotateY(${-rel * tilt}deg) rotateZ(${rel * sideTilt}deg) scale(${scale})`,
                transition: transitionCss,
                opacity: visible ? 1 : 0,
                pointerEvents: visible ? 'auto' : 'none',
                zIndex: visible ? MAX_VISIBLE + 1 - ax : 0,
                backfaceVisibility: 'hidden',
                willChange: reduceMotion ? undefined : 'transform, opacity',
              }}
            >
              {slide.src && (
                <img
                  src={slide.src}
                  alt={slide.alt ?? slide.title ?? ''}
                  draggable={false}
                  referrerPolicy="no-referrer"
                  className="absolute inset-0 h-full w-full select-none rounded-sm object-cover"
                />
              )}

              {(showTitle || renderOverlay) && (
                <div className="pointer-events-none absolute inset-0 rounded-sm bg-gradient-to-b from-black/30 via-transparent to-black/80" />
              )}

              {renderOverlay?.(slide, isActive, ax)}

              {showTitle && slide.title && (
                <div className="absolute bottom-3 left-3 right-3 pointer-events-none">
                  <p className="m-0 line-clamp-2 text-center text-xs font-semibold leading-tight text-white drop-shadow-md whitespace-pre-line">
                    {slide.title}
                  </p>
                </div>
              )}

              {/* Darkens everything but the centre card, the effect's own focus cue. */}
              <div
                className="pointer-events-none absolute inset-0 rounded-sm bg-black"
                style={{
                  opacity: cardDim,
                  transition: transitionCss,
                }}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}
