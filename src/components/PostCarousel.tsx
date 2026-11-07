import React, { useRef, useState, useEffect, useLayoutEffect } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { motion } from 'motion/react';
import { cn } from '../lib/utils';
import { motionSprings } from '../lib/motion';
import { usePlatformReducedMotion } from './ui/PlatformMotion';

interface PostCarouselProps {
  children: React.ReactNode;
  className?: string;
  /**
   * Slide to show. Optional: without it the carousel is fully uncontrolled and
   * behaves exactly as it always has (author-grouped posts in the feed).
   */
  activeIndex?: number;
  /** Fires whenever the visible slide changes, by swipe, arrow, key or dot. */
  onIndexChange?: (index: number) => void;
  /** Discrete ● ○ ○ dots + "3 / 8" counter under the track. */
  showIndicator?: boolean;
  /** Optional text that replaces the numeric counter without changing the dots. */
  indicatorText?: React.ReactNode;
  /** Thin progress bar across the top of the track. */
  showProgress?: boolean;
  /** ← → move between slides once the carousel has focus. */
  enableKeyboard?: boolean;
  /**
   * Locks the carousel to a single height that never changes while swiping —
   * for the compact feed card, where the height jumping to match each panel's
   * content reads as jank. Panels clip their overflow instead of growing the
   * container; pair with a definite height in `className` (e.g. `h-[460px]`).
   * Omit for callers that want the height to track the active panel's natural
   * content height (e.g. the full-post modal, meant for unclamped reading).
   */
  staticHeight?: boolean;
  ariaLabel?: string;
}

export const PostCarousel: React.FC<PostCarouselProps> = ({
  children,
  className,
  activeIndex: controlledIndex,
  onIndexChange,
  showIndicator = false,
  indicatorText,
  showProgress = false,
  enableKeyboard = false,
  staticHeight = false,
  ariaLabel,
}) => {
  const reduceMotion = usePlatformReducedMotion();
  const scrollRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [activeIndex, setActiveIndex] = useState(controlledIndex ?? 0);
  const [heights, setHeights] = useState<number[]>([]);
  const itemRefs = useRef<(HTMLDivElement | null)[]>([]);

  const items = React.Children.toArray(children);
  const count = items.length;

  const goTo = (index: number, behavior: ScrollBehavior = 'smooth') => {
    const el = scrollRef.current;
    if (!el) return;
    const clamped = Math.max(0, Math.min(index, count - 1));
    el.scrollTo({ left: clamped * el.clientWidth, behavior: reduceMotion ? 'auto' : behavior });
  };

  const scroll = (direction: 'left' | 'right') => {
    if (scrollRef.current) {
      const { scrollLeft, clientWidth } = scrollRef.current;
      const scrollTo = direction === 'left' ? scrollLeft - clientWidth : scrollLeft + clientWidth;
      scrollRef.current.scrollTo({ left: scrollTo, behavior: reduceMotion ? 'auto' : 'smooth' });
    }
  };

  const handleScroll = () => {
    if (scrollRef.current) {
      const { scrollLeft, clientWidth } = scrollRef.current;
      const index = Math.round(scrollLeft / clientWidth);
      if (index !== activeIndex) {
        setActiveIndex(index);
        onIndexChange?.(index);
      }
    }
  };

  // Jump straight to the remembered slide on first paint — no visible scroll.
  useLayoutEffect(() => {
    if (!controlledIndex) return;
    goTo(controlledIndex, 'auto');
    setActiveIndex(controlledIndex);
    // Only on mount: afterwards the effect below tracks prop changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Follow the controlled index when the parent moves it (e.g. opening the post).
  useEffect(() => {
    if (controlledIndex === undefined || controlledIndex === activeIndex) return;
    goTo(controlledIndex);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [controlledIndex]);

  useEffect(() => {
    // staticHeight callers own their height via CSS (a definite value in
    // `className`) — measuring content height would just be discarded work.
    if (staticHeight) return;

    const updateHeights = () => {
      const newHeights = itemRefs.current.map(ref => ref?.offsetHeight || 0);
      setHeights(newHeights);
    };

    // Use ResizeObserver to track height changes in children (like text expansion)
    const observers = itemRefs.current.map((ref, index) => {
      if (!ref) return null;
      const observer = new ResizeObserver(() => {
        updateHeights();
      });
      observer.observe(ref);
      return observer;
    });

    updateHeights();

    window.addEventListener('resize', updateHeights);
    return () => {
      window.removeEventListener('resize', updateHeights);
      observers.forEach(observer => observer?.disconnect());
    };
  }, [children, staticHeight]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (!enableKeyboard) return;
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      goTo(activeIndex + 1);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      goTo(activeIndex - 1);
    }
  };

  return (
    <motion.div
      ref={containerRef}
      animate={staticHeight ? undefined : { height: heights[activeIndex] || 'auto' }}
      transition={reduceMotion ? { duration: 0 } : motionSprings.panel}
      className={cn("relative group/carousel w-full overflow-hidden", className)}
    >
      {/* Desktop Navigation Buttons */}
      <motion.button
        type="button"
        aria-label="Previous slide"
        onClick={() => scroll('left')}
        whileHover={reduceMotion ? undefined : { scale: 1.04 }}
        whileTap={reduceMotion ? undefined : { scale: 0.96 }}
        transition={reduceMotion ? { duration: 0 } : motionSprings.control}
        className="absolute left-4 top-1/2 -translate-y-1/2 z-20 p-2.5 bg-surface-2 border border-border rounded-full text-foreground opacity-0 group-hover/carousel:opacity-100 group-focus-within/carousel:opacity-100 transition-[opacity,background-color] duration-200 motion-reduce:transition-none hidden md:flex items-center justify-center hover:bg-border"
      >
        <ChevronLeft size={20} aria-hidden="true" />
      </motion.button>
      <motion.button
        type="button"
        aria-label="Next slide"
        onClick={() => scroll('right')}
        whileHover={reduceMotion ? undefined : { scale: 1.04 }}
        whileTap={reduceMotion ? undefined : { scale: 0.96 }}
        transition={reduceMotion ? { duration: 0 } : motionSprings.control}
        className="absolute right-4 top-1/2 -translate-y-1/2 z-20 p-2.5 bg-surface-2 border border-border rounded-full text-foreground opacity-0 group-hover/carousel:opacity-100 group-focus-within/carousel:opacity-100 transition-[opacity,background-color] duration-200 motion-reduce:transition-none hidden md:flex items-center justify-center hover:bg-border"
      >
        <ChevronRight size={20} aria-hidden="true" />
      </motion.button>

      {showProgress && count > 1 && (
        <div className="absolute top-0 left-0 right-0 z-20 h-0.5 bg-border/60">
          <motion.div
            initial={false}
            className="h-full w-full origin-left bg-accent"
            animate={{ scaleX: (activeIndex + 1) / count }}
            transition={reduceMotion ? { duration: 0 } : motionSprings.control}
          />
        </div>
      )}

      {/* Carousel Container */}
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        onKeyDown={handleKeyDown}
        tabIndex={enableKeyboard ? 0 : undefined}
        role={enableKeyboard ? 'group' : undefined}
        aria-label={ariaLabel}
        className={cn(
          "flex gap-0 overflow-x-auto overflow-y-hidden scrollbar-hide snap-x snap-mandatory overscroll-x-contain focus:outline-none px-0",
          // stretch so each panel fills the fixed height instead of shrink-wrapping it
          staticHeight ? "items-stretch h-full" : "items-start"
        )}
        style={{
          scrollbarWidth: 'none',
          msOverflowStyle: 'none',
          WebkitOverflowScrolling: 'touch',
          // Both axes, explicitly. `pan-x` alone let the deck swipe sideways but
          // told the browser to discard every vertical gesture that began on a
          // card — so in the feed you couldn't scroll the page by dragging the
          // middle of a post, which is where a thumb naturally lands. Naming both
          // keeps the horizontal swipe working (the reason `auto` was avoided:
          // it also enables double-tap/pinch zoom here) while letting the browser
          // lock to whichever axis the gesture actually starts along.
          touchAction: 'pan-x pan-y'
        }}
      >
        {items.map((child, index) => (
          <div
            key={index}
            ref={el => { itemRefs.current[index] = el; }}
            className={cn("flex-none snap-start w-full", staticHeight ? "h-full overflow-hidden" : "h-auto")}
          >
            {child}
          </div>
        ))}
      </div>

      {showIndicator && count > 1 && (
        <div className="absolute bottom-3 left-0 right-0 z-20 flex items-center justify-center gap-2 pointer-events-none">
          {/* No pill at all — no border, no surface, no blur. The only call site that
              shows this indicator is the profile cover, and the owner wants the CLICK!
              label to read as bare text over the image, with the dots beside it. */}
          <div className="pointer-events-auto flex items-center gap-1.5">
            {items.map((_, index) => (
              <motion.button
                key={index}
                type="button"
                onClick={() => goTo(index)}
                aria-label={`${index + 1} / ${count}`}
                aria-current={index === activeIndex}
                initial={false}
                animate={{ width: index === activeIndex ? 16 : 6 }}
                transition={reduceMotion ? { duration: 0 } : motionSprings.control}
                className={cn(
                  "h-1.5 rounded-full transition-colors duration-200 motion-reduce:transition-none",
                  index === activeIndex ? "w-4 bg-accent" : "w-1.5 bg-muted-foreground/50 hover:bg-muted-foreground"
                )}
              />
            ))}
            <span className={cn(
              "ml-1 text-xs font-black",
              indicatorText ? "text-accent" : "text-muted-foreground tabular-nums"
            )}>
              {indicatorText ?? (activeIndex + 1) + '/' + count}
            </span>
          </div>
        </div>
      )}
    </motion.div>
  );
};
