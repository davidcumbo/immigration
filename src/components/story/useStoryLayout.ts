import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from 'react';

/** The send row under the card: 14px gap, the 44px row, 10px to the bottom (the reference). */
export const STORY_BAR_GAP = 14;
export const STORY_BAR_HEIGHT = 44;
export const STORY_BAR_BOTTOM = 10;
const BAR_BLOCK = STORY_BAR_GAP + STORY_BAR_HEIGHT + STORY_BAR_BOTTOM;

/** At and above this width the composer is a phone-sized card over the page (the viewer's breakpoint). */
const DESKTOP_MIN_WIDTH = 768;
const DESKTOP_MAX_FRAME_WIDTH = 420;

export interface StoryLayout {
  ready: boolean;
  isDesktop: boolean;
  rootW: number;
  rootH: number;
  /** The 9:16 card, in the composer root's coordinates. */
  frameW: number;
  frameH: number;
  frameLeft: number;
  frameTop: number;
  /** The part of the screen the keyboard leaves visible, in the root's coordinates. */
  visibleTop: number;
  visibleHeight: number;
  /** An on-screen keyboard is covering the bottom of the screen. */
  keyboard: boolean;
}

const EMPTY: StoryLayout = {
  ready: false,
  isDesktop: false,
  rootW: 0,
  rootH: 0,
  frameW: 0,
  frameH: 0,
  frameLeft: 0,
  frameTop: 0,
  visibleTop: 0,
  visibleHeight: 0,
  keyboard: false,
};

/**
 * Where the story card goes. It is always exactly 9:16 — the shape of the image that gets
 * posted — so a word placed near an edge is where it will be in the story. On a modern phone
 * that is the full width under the status bar, as in the reference; on a shorter screen (an
 * iPhone SE in Safari) the card keeps its shape and narrows rather than cropping the story.
 *
 * It also tracks the visual viewport: the keyboard covers the page without resizing it on
 * iOS, so the text editor and the caption read `visualViewport` to stay above it.
 */
export function useStoryLayout(rootRef: RefObject<HTMLElement | null>, active: boolean): StoryLayout {
  const [layout, setLayout] = useState<StoryLayout>(EMPTY);
  const previous = useRef<StoryLayout>(EMPTY);

  const measure = useCallback(() => {
    const root = rootRef.current;
    if (!root) return;
    const rootW = root.clientWidth;
    const rootH = root.clientHeight;
    const isDesktop = window.innerWidth >= DESKTOP_MIN_WIDTH;
    const style = getComputedStyle(root);
    const padTop = parseFloat(style.paddingTop) || 0;
    const padBottom = parseFloat(style.paddingBottom) || 0;
    const padX = parseFloat(style.paddingLeft) || 0;

    const viewport = window.visualViewport;
    const visibleTop = viewport ? Math.max(0, viewport.offsetTop) : 0;
    const visibleHeight = viewport ? Math.min(rootH, viewport.height) : rootH;
    const keyboard = !isDesktop && rootH - (visibleTop + visibleHeight) > 80;

    const prev = previous.current;
    // Some Android browsers shrink the layout viewport for the keyboard. Re-fitting the card
    // then would shrink the very text being typed, so while a field is focused and only the
    // height dropped, the card keeps its size and only the visible area moves.
    const typing = root.contains(document.activeElement)
      && document.activeElement instanceof HTMLTextAreaElement;
    if (prev.ready && typing && rootW === prev.rootW && rootH < prev.rootH - 100) {
      const next = { ...prev, rootH, visibleTop, visibleHeight: Math.min(visibleHeight, rootH), keyboard: true };
      previous.current = next;
      setLayout(next);
      return;
    }

    const availW = Math.max(0, rootW - 2 * padX);
    const availH = Math.max(0, rootH - padTop - padBottom);
    const maxW = isDesktop ? Math.min(availW, DESKTOP_MAX_FRAME_WIDTH) : availW;
    const frameH = Math.floor(Math.max(0, Math.min(availH - BAR_BLOCK, (maxW * 16) / 9)));
    const frameW = Math.min(Math.floor(maxW), Math.round((frameH * 9) / 16));
    const panelH = frameH + BAR_BLOCK;
    const next: StoryLayout = {
      ready: frameW > 0,
      isDesktop,
      rootW,
      rootH,
      frameW,
      frameH,
      frameLeft: Math.round((rootW - frameW) / 2),
      frameTop: Math.round(isDesktop ? padTop + Math.max(0, (availH - panelH) / 2) : padTop),
      visibleTop,
      visibleHeight,
      keyboard,
    };
    previous.current = next;
    setLayout(next);
  }, [rootRef]);

  useLayoutEffect(() => {
    if (!active) return;
    measure();
    const root = rootRef.current;
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => measure()) : null;
    if (root && observer) observer.observe(root);
    const viewport = window.visualViewport;
    window.addEventListener('resize', measure);
    viewport?.addEventListener('resize', measure);
    viewport?.addEventListener('scroll', measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', measure);
      viewport?.removeEventListener('resize', measure);
      viewport?.removeEventListener('scroll', measure);
    };
  }, [active, measure, rootRef]);

  return layout;
}
