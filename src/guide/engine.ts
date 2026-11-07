import type { GuideChapter, GuideStep } from './chapters';
import type { GuideChapterName, GuideProgress } from './core';

/**
 * What the guide decides on each look at the screen — pure, so it is tested without a browser.
 * The host (GuideHost.tsx) supplies how a selector is found on screen.
 */

export type TargetState = 'visible' | 'covered';
export interface Found<E> { el: E; which: number; state: TargetState }
/** Finds a step's target: the first of its targets that is drawn on the page. */
export type Finder<E> = (step: GuideStep) => Found<E> | null;

/** The chapters that may open on `pathname`, in priority order: the page's own first, then the menu. */
export function candidateChapters(chapters: readonly GuideChapter[], pathname: string, progress: GuideProgress, later: ReadonlySet<GuideChapterName>): GuideChapter[] {
  const open = chapters.filter((c) => !progress[c.name]?.done && !later.has(c.name));
  return [
    ...open.filter((c) => c.route !== null && c.route.test(pathname)),
    ...open.filter((c) => c.route === null),
  ];
}

/** The saved step, kept inside the chapter (a finished chapter's step is one past its last). */
function clampStep(chapter: GuideChapter, saved: number): number {
  return Math.max(0, Math.min(saved, chapter.steps.length - 1));
}

export interface Decision<E> {
  chapter: GuideChapter;
  index: number;
  found: Found<E>;
  /** The saved step's target is gone and this is the nearest earlier step that is on screen. */
  rewound: boolean;
}

/**
 * The step to show in `chapter`: the saved one when its target is on screen; when its target is
 * GONE (not merely covered) and `allowRewind`, the nearest earlier step whose target is visible.
 * Null when there is nothing to point at right now.
 */
export function decideStep<E>(chapter: GuideChapter, saved: number, find: Finder<E>, allowRewind: boolean): Decision<E> | null {
  const index = clampStep(chapter, saved);
  const here = find(chapter.steps[index]);
  if (here) return here.state === 'visible' ? { chapter, index, found: here, rewound: false } : null;
  if (!allowRewind) return null;
  for (let i = index - 1; i >= 0; i--) {
    const earlier = find(chapter.steps[i]);
    if (earlier?.state === 'visible') return { chapter, index: i, found: earlier, rewound: true };
  }
  return null;
}

/** Whether the saved step's target is simply missing (as opposed to on the page but covered). */
export function stepMissing<E>(chapter: GuideChapter, saved: number, find: Finder<E>): boolean {
  return find(chapter.steps[clampStep(chapter, saved)]) === null;
}

/**
 * The saved step moved past every step whose outcome the screen already shows (`passedWhen`): a
 * member of this group is not asked to join it. Returns the saved step itself when nothing is passed.
 */
export function passSettledSteps(chapter: GuideChapter, saved: number, drawn: (selector: string) => boolean): number {
  let index = saved;
  while (index < chapter.steps.length) {
    const passedWhen = chapter.steps[index].passedWhen;
    if (!passedWhen || !drawn(passedWhen)) break;
    index += 1;
  }
  return index;
}

/** The step after `index`, or done when it was the last. */
export function nextStep(chapter: GuideChapter, index: number): { step: number; done: boolean } {
  const next = index + 1;
  return next >= chapter.steps.length ? { step: chapter.steps.length, done: true } : { step: next, done: false };
}
