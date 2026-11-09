import type { GuideChapterName, GuideSignal } from './core';
import type { GuideShape } from './shapes';

/**
 * What a chapter of the first-visit guide is, and the helpers every product writes its chapters with
 * (docs/guia-primeira-vez.md): the social app (social/chapters.ts), HIMMIH Ads and HIMMIH Business.
 * Framework-free and product-free, like src/panfiloChat/: the three apps draw the same guide. A chapter opens the first time
 * the member opens its page; it starts the same for everyone (no step is taken as done because the
 * member did it before). The bubble offers "Mais tarde" (quiet for hours on this device) or, on
 * chapters that would push a payment / optional commercial step, "Ignorar", which counts the
 * chapter as done so the score is not held hostage.
 *
 * A step points at a control marked `data-guide="…"` in the page itself — never at a class name or a
 * text, which change. When a step's control is gone (the member closed the menu, abandoned the story),
 * the chapter goes back to the nearest earlier step whose control is on screen (engine.ts): one rule
 * instead of a special case per screen.
 */

/** One control a step can point at, with what the bubble says next to it. */
export interface GuideTarget {
  selector: string;
  /** The i18n key in the product's own dictionary, and the words used if the key is missing. */
  text: string;
  fallback: string;
}

export interface GuideStep {
  /** Tried in order; the first one on screen is pointed at. */
  targets: GuideTarget[];
  shape: GuideShape;
  /** A tap on the target, or a signal the screen sends (core.ts). */
  until: 'tap' | GuideSignal;
  /** Where the bubble goes when there is room; it flips when there is not. */
  place: 'above' | 'below';
  /**
   * A marker that shows the step's outcome is already true HERE, so the action cannot be done at all
   * (a member of this group cannot join it again; a CV that exists cannot be created). Then the step
   * is passed. Never used to skip an action the member could still do: the guide starts the same for
   * everyone (the owner, 2026-11-07).
   */
  passedWhen?: string;
}

/** How the bubble's exit button behaves for this chapter. */
export type GuideDismiss = 'later' | 'ignore';

export interface GuideChapter {
  name: GuideChapterName;
  /** The page it opens on; null for the platform menu, which opens over any page. */
  route: RegExp | null;
  steps: GuideStep[];
  /**
   * "ignore" = the button says Ignorar and the chapter counts as done (payment, booking, optional
   * invites / accessibility). Default "later" = Mais tarde, quiet for hours, score unchanged.
   */
  dismiss?: GuideDismiss;
}

/** True when leaving this chapter via the bubble must mark it done (never force a payment). */
export function dismissesAsDone(chapter: GuideChapter): boolean {
  return chapter.dismiss === 'ignore';
}

export const target = (selector: string, text: string, fallback: string): GuideTarget => ({ selector, text, fallback });
/** The selector of a `data-guide` marker. */
export const marker = (name: string) => `[data-guide="${name}"]`;

/** A step with one target, done when the member taps it, its bubble below — the common case. */
export function step(only: GuideTarget, shape: GuideShape, options: Partial<Pick<GuideStep, 'until' | 'place' | 'passedWhen'>> = {}): GuideStep {
  return { targets: [only], shape, until: options.until ?? 'tap', place: options.place ?? 'below', passedWhen: options.passedWhen };
}

/** Panfilo.ai's own steps — the only ones drawn as a cloud — carry its name instead of a step count. */
export function isPanfiloStep(guideStep: GuideStep): boolean {
  return guideStep.shape === 'cloud';
}
