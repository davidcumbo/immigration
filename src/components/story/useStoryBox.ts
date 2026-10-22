import { useEffect, useState } from 'react';

/**
 * Below this width the story viewer is genuinely full-screen (a phone IS the screen, so that's
 * what "exactly like Instagram" means there). At or above it — a real desktop window — a
 * full-bleed story stretched across the whole browser width looked broken, not immersive,
 * so it goes back to what this viewer always did on desktop: a centred, phone-proportioned
 * card over a dimmed backdrop. Same breakpoint the rest of the app treats as "desktop"
 * (Tailwind's `md`).
 */
export const STORY_DESKTOP_BREAKPOINT = 768;
const MODAL_MAX_WIDTH = 420;
const MODAL_ASPECT = 16 / 9;

export interface StoryBox {
  isDesktop: boolean;
  left: number;
  top: number;
  width: number;
  height: number;
}

/** The story viewer's panel: the whole screen on a phone, the centred phone-shaped card on a desktop. */
export function readStoryBox(vw: number, vh: number): StoryBox {
  const isDesktop = vw >= STORY_DESKTOP_BREAKPOINT;
  if (!isDesktop) return { isDesktop, left: 0, top: 0, width: vw, height: vh };
  const width = Math.min(vw - 48, MODAL_MAX_WIDTH);
  const height = Math.min(vh - 48, Math.round(width * MODAL_ASPECT));
  return { isDesktop, left: (vw - width) / 2, top: (vh - height) / 2, width, height };
}

const readWindow = (): StoryBox => readStoryBox(
  typeof window === 'undefined' ? 1024 : window.innerWidth,
  typeof window === 'undefined' ? 768 : window.innerHeight,
);

/**
 * The story viewer's geometry, followed through window resizes. Shared by every surface that
 * is drawn "like a story" — the viewer itself (StoryLightbox) and the video call
 * (components/mentoring/call) — so the two can never drift apart.
 */
export function useStoryBox(): StoryBox {
  const [box, setBox] = useState(readWindow);
  useEffect(() => {
    const onResize = () => setBox(readWindow());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  return box;
}
