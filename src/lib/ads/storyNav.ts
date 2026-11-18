/**
 * Which slide the story viewer is committed to, including while a page turn is in flight.
 *
 * A sponsored slide sits between stories. Reporting every rounded scroll position during
 * that turn committed the story on either side before the ad was reached, and a later snap
 * pulled the scroll back there — so next and previous on an ad looked like they did nothing.
 * While a turn has a target, intermediate positions are ignored. A free swipe has no target,
 * so each index it actually reaches is committed.
 */

export interface StoryNav {
  /** The slide currently committed. */
  at: number;
  /** Destination of a page turn still in flight. Null when the reader is not turning. */
  target: number | null;
}

export function storyNavAt(at: number): StoryNav {
  return { at, target: null };
}

/** The slide a snap must show: the destination of a turn, otherwise the committed slide. */
export function storyNavAnchor(nav: StoryNav): number {
  return nav.target ?? nav.at;
}

/**
 * Start a page turn by one slide. `lastSlot` is the last legal index (the end prompt counts
 * when there is one). Returns null when the turn would leave the tray. A second press while
 * the first turn is still in flight steps on from that destination.
 */
export function beginStoryNav(nav: StoryNav, dir: number, lastSlot: number): StoryNav | null {
  if (dir === 0 || lastSlot < 0) return null;
  const from = storyNavAnchor(nav);
  const next = from + dir;
  if (next < 0 || next > lastSlot) return null;
  return { at: from, target: next };
}

export interface StoryScrollReport {
  nav: StoryNav;
  /** This report is a slide to commit: a free swipe reached it, or a turn arrived. */
  commit: boolean;
}

/** `reported` is a slide index, already rounded. */
export function reportStoryScroll(nav: StoryNav, reported: number): StoryScrollReport {
  if (!Number.isInteger(reported) || reported < 0) return { nav, commit: false };
  if (nav.target !== null) {
    if (reported !== nav.target) return { nav, commit: false };
    return { nav: { at: reported, target: null }, commit: true };
  }
  if (reported === nav.at) return { nav, commit: false };
  return { nav: { at: reported, target: null }, commit: true };
}
