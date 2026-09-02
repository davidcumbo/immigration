/**
 * Intent scoring — the tested reference implementation of the Paths formula.
 *
 * The DATABASE is authoritative: `paths_record_signals` and `paths_recompute_intent` do the
 * real scoring, because a score a client could compute is a score a client could forge.
 * This module exists so the formula's SHAPE — decay, the confidence discount, the tier
 * thresholds, the contradictory-signal penalty — is expressed once in a form that can be
 * unit-tested cheaply, without a database.
 *
 * The NUMBERS are not duplicated: they live in `paths_settings.scoring` / `.thresholds` and
 * the defaults below mirror that row's own defaults. If you retune the weights, retune them
 * there; these constants exist so tests have something concrete to assert against.
 *
 * Deliberately free of React and Supabase imports, exactly like `adsRelevance.ts`, so it
 * runs in the plain node test environment the rest of the suite uses.
 */

import type { PathConfidence, PathSignalType } from './types';

/**
 * Per-signal weights, mirroring the database defaults.
 *
 * Ordered by how strongly each one predicts "this person is trying to DO this", rather
 * than merely "finds this interesting" — the interest/intent distinction is the whole
 * point of the feature. Impressions are worth exactly nothing: being shown a thumbnail
 * is not evidence about anyone's goals.
 */
export const INTENT_WEIGHTS = Object.freeze({
  video_impression: 0,
  video_open: 1,
  /** Scaled by watch depth — see `watchDepthFraction`. */
  video_watch: 2,
  video_complete: 3,
  video_repeat: 2,
  video_save: 5,
  video_share: 4,
  related_click: 2.5,
  search: 4,
  country_view: 1,
  /**
   * Leaving content behind for a real module (jobs, housing, a specialist) is the
   * strongest evidence available that this is an objective and not a curiosity.
   */
  job_view: 6,
  accommodation_view: 6,
  specialist_view: 6,
  community_view: 6,
  event_view: 6,
  path_open: 6,
  path_action_click: 6,
  /** Negative and contradictory signals subtract. */
  quick_abandon: -1.5,
  not_interested: -4,
  path_dismiss: -12,
  /** Product/analytics events that carry no intent meaning. */
  video_impression_noop: 0,
  path_impression: 0,
  path_return: 0,
} as const);

export const SCORING_DEFAULTS = Object.freeze({
  /**
   * Half-life in days of an intent score with no new signals. Immigration objectives move
   * over months, not hours — decaying faster would erase a real plan between two weekend
   * browsing sessions.
   */
  halfLifeDays: 21,
  /**
   * Confidence discount constant. Effective score is `score * n / (n + k)`, so k sets how
   * many independent signals it takes before a high raw score is actually believed. This
   * is the guard that stops one video, watched five times, reading as a plan.
   */
  confidenceK: 6,
  maxScore: 100,
  /** Dwell seconds treated as full engagement when percent watched is unmeasurable. */
  dwellFullSeconds: 300,
  /** Fraction of a gain that is subtracted from rival destinations for the same goal. */
  competingDestinationPenalty: 0.35,
});

export const CONFIDENCE_THRESHOLDS = Object.freeze({
  /**
   * MEDIUM gates silent ranking influence only — nothing is shown to anyone at this tier,
   * so it is deliberately the permissive threshold. Too strict and the recommender simply
   * ignores intent for most users; too loose and the cost is a differently ordered rail.
   */
  medium: 9,
  /** HIGH is what actually surfaces a Path to a person, and stays hard on purpose. */
  high: 30,
  /** Minimum distinct signals before a Path may EVER be shown, regardless of score. */
  minSignalsForHigh: 5,
  /** Minimum distinct videos. Re-watching one video is one interest, not a plan. */
  minEntitiesForHigh: 3,
  dismissCooldownDays: 90,
});

/**
 * Exponential decay of an intent score over time.
 *
 * Pure and idempotent in the sense that matters: decaying by `a` days then `b` days gives
 * the same answer as decaying once by `a + b`, which is why the database can apply it
 * lazily on each read without compounding.
 */
export function decayScore(
  score: number,
  daysElapsed: number,
  halfLifeDays: number = SCORING_DEFAULTS.halfLifeDays
): number {
  if (!Number.isFinite(score) || score <= 0) return 0;
  if (!Number.isFinite(daysElapsed) || daysElapsed <= 0) return score;
  const halfLife = halfLifeDays > 0 ? halfLifeDays : SCORING_DEFAULTS.halfLifeDays;
  return score * Math.pow(0.5, daysElapsed / halfLife);
}

/**
 * The score after discounting for how little evidence it rests on.
 *
 * A score of 40 built from two signals is far weaker evidence than the same 40 built from
 * twenty, and this is what encodes that difference.
 */
export function effectiveScore(
  score: number,
  signalCount: number,
  k: number = SCORING_DEFAULTS.confidenceK
): number {
  if (!Number.isFinite(score) || score <= 0) return 0;
  const n = Math.max(0, signalCount);
  const denominator = n + (k > 0 ? k : SCORING_DEFAULTS.confidenceK);
  if (denominator <= 0) return 0;
  return score * (n / denominator);
}

/**
 * How much of a video counted as watched.
 *
 * `percentWatched` is used when a surface can genuinely measure it. When it cannot — the
 * normal case for a bare YouTube iframe — the honest fallback is dwell time, saturating at
 * `dwellFullSeconds`. It is NOT a completion figure and is never presented as one.
 */
export function watchDepthFraction(
  percentWatched: number | null | undefined,
  watchSeconds: number | null | undefined,
  dwellFullSeconds: number = SCORING_DEFAULTS.dwellFullSeconds
): number {
  if (typeof percentWatched === 'number' && Number.isFinite(percentWatched)) {
    return Math.min(1, Math.max(0, percentWatched / 100));
  }
  if (typeof watchSeconds === 'number' && Number.isFinite(watchSeconds) && watchSeconds > 0) {
    const full = dwellFullSeconds > 0 ? dwellFullSeconds : SCORING_DEFAULTS.dwellFullSeconds;
    return Math.min(1, watchSeconds / full);
  }
  return 0;
}

/** The intent contribution of one signal. Negative for contradictory signals. */
export function signalWeight(
  type: PathSignalType,
  options: { percentWatched?: number | null; watchSeconds?: number | null } = {}
): number {
  const weights = INTENT_WEIGHTS as Record<string, number>;
  const base = weights[type];
  if (typeof base !== 'number') return 0;
  if (type === 'video_watch') {
    return base * watchDepthFraction(options.percentWatched, options.watchSeconds);
  }
  return base;
}

export interface IntentEvidence {
  score: number;
  /** Total signals recorded for this objective + destination. */
  signalCount: number;
  /** Distinct videos/entities behind those signals. */
  entityCount: number;
}

/**
 * The confidence tier for one piece of intent evidence.
 *
 * HIGH deliberately requires three independent things to be true at once: a high enough
 * discounted score, enough signals, and enough DISTINCT content. All three exist to make
 * the brief's central rule concrete — watching one video about a country must never be
 * enough to tell someone they are exploring moving there (§9).
 */
export function classifyConfidence(
  evidence: IntentEvidence,
  thresholds: {
    medium?: number;
    high?: number;
    minSignalsForHigh?: number;
    minEntitiesForHigh?: number;
    confidenceK?: number;
  } = {}
): PathConfidence {
  const medium = thresholds.medium ?? CONFIDENCE_THRESHOLDS.medium;
  const high = thresholds.high ?? CONFIDENCE_THRESHOLDS.high;
  const minSignals = thresholds.minSignalsForHigh ?? CONFIDENCE_THRESHOLDS.minSignalsForHigh;
  const minEntities = thresholds.minEntitiesForHigh ?? CONFIDENCE_THRESHOLDS.minEntitiesForHigh;
  const k = thresholds.confidenceK ?? SCORING_DEFAULTS.confidenceK;

  const effective = effectiveScore(evidence.score, evidence.signalCount, k);

  if (
    effective >= high &&
    evidence.signalCount >= minSignals &&
    evidence.entityCount >= minEntities
  ) {
    return 'high';
  }
  if (effective >= medium) return 'medium';
  return 'low';
}

/**
 * What a rival destination loses when the user commits evidence to another one.
 *
 * This is what makes "the user starts strongly exploring Spain instead" actually REDUCE
 * the Portugal score, rather than merely letting Portugal be outranked while it sits at
 * full strength forever (§10).
 */
export function competingDestinationPenalty(
  gain: number,
  fraction: number = SCORING_DEFAULTS.competingDestinationPenalty
): number {
  if (!Number.isFinite(gain) || gain <= 0) return 0;
  const f = Math.min(1, Math.max(0, fraction));
  return gain * f;
}

/**
 * Applies one signal to existing evidence, returning the new evidence.
 *
 * Mirrors what `paths_record_signals` does per event: add the weighted gain, clamp at
 * zero and at the ceiling, count the signal, and count the entity only the first time
 * this particular video is seen.
 */
export function applySignal(
  evidence: IntentEvidence,
  weight: number,
  options: { isNewEntity?: boolean; maxScore?: number } = {}
): IntentEvidence {
  const max = options.maxScore ?? SCORING_DEFAULTS.maxScore;
  return {
    score: Math.min(max, Math.max(0, evidence.score + weight)),
    signalCount: evidence.signalCount + 1,
    entityCount: evidence.entityCount + (options.isNewEntity ? 1 : 0),
  };
}

/** Whether a dismissal is still within its cooldown and must be respected. */
export function isDismissalActive(
  dismissedAt: string | Date | null | undefined,
  now: Date = new Date(),
  cooldownDays: number = CONFIDENCE_THRESHOLDS.dismissCooldownDays
): boolean {
  if (!dismissedAt) return false;
  const at = dismissedAt instanceof Date ? dismissedAt : new Date(dismissedAt);
  const time = at.getTime();
  if (Number.isNaN(time)) return false;
  const elapsedDays = (now.getTime() - time) / 86_400_000;
  return elapsedDays < cooldownDays;
}
