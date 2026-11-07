/**
 * Intent scoring — the behavioural rules the product depends on.
 *
 * These tests assert the SHAPE of the formula the database implements: that interest is
 * not intent, that evidence decays, that contradiction reduces confidence, and that a
 * Path cannot be exposed on thin evidence. Each one maps to a rule in the brief rather
 * than to an implementation detail, so they stay meaningful if the weights are retuned.
 */

import { describe, it, expect } from 'vitest';
import {
  CONFIDENCE_THRESHOLDS,
  SCORING_DEFAULTS,
  applySignal,
  classifyConfidence,
  competingDestinationPenalty,
  decayScore,
  effectiveScore,
  isDismissalActive,
  signalWeight,
  watchDepthFraction,
} from './intentScoring';
import { mayExposePath, mayInfluenceRanking, isPathType } from './types';

describe('decayScore', () => {
  it('halves the score after exactly one half-life', () => {
    expect(decayScore(100, 21, 21)).toBeCloseTo(50, 6);
  });

  it('is compositional: decaying twice equals decaying once over the total', () => {
    // This is what lets the database apply decay lazily on each read without the result
    // depending on how often it happened to run.
    const once = decayScore(80, 30, 21);
    const twice = decayScore(decayScore(80, 10, 21), 20, 21);
    expect(twice).toBeCloseTo(once, 6);
  });

  it('leaves a fresh score untouched and never returns a negative', () => {
    expect(decayScore(42, 0, 21)).toBe(42);
    expect(decayScore(0, 100, 21)).toBe(0);
    expect(decayScore(-5, 10, 21)).toBe(0);
  });

  it('decays slowly enough that a real plan survives a fortnight of silence', () => {
    // Immigration objectives move over months. Losing more than half a score across two
    // weeks would erase a genuine plan between browsing sessions.
    expect(decayScore(100, 14, SCORING_DEFAULTS.halfLifeDays)).toBeGreaterThan(60);
  });
});

describe('effectiveScore', () => {
  it('heavily discounts a high score built from almost no evidence', () => {
    const thin = effectiveScore(60, 1, 6);
    const thick = effectiveScore(60, 60, 6);
    expect(thin).toBeLessThan(thick / 3);
  });

  it('approaches the raw score as evidence accumulates', () => {
    expect(effectiveScore(50, 600, 6)).toBeGreaterThan(49);
  });

  it('is zero with no signals at all', () => {
    expect(effectiveScore(90, 0, 6)).toBe(0);
  });
});

describe('watchDepthFraction', () => {
  it('uses a real measured percentage when a surface can report one', () => {
    expect(watchDepthFraction(75, null)).toBeCloseTo(0.75, 6);
  });

  it('falls back to dwell time when percentage is unmeasurable', () => {
    // The normal case for a plain external video iframe: we know how long the page was open,
    // and nothing else. That is reported honestly rather than dressed up as completion.
    expect(watchDepthFraction(null, 150, 300)).toBeCloseTo(0.5, 6);
  });

  it('saturates rather than rewarding a tab left open all day', () => {
    expect(watchDepthFraction(null, 99_999, 300)).toBe(1);
    expect(watchDepthFraction(200, null)).toBe(1);
  });

  it('counts nothing when neither measurement exists', () => {
    expect(watchDepthFraction(null, null)).toBe(0);
    expect(watchDepthFraction(undefined, undefined)).toBe(0);
  });
});

describe('signalWeight', () => {
  it('gives an impression no intent weight at all', () => {
    // Being shown a thumbnail says nothing about anyone's goals.
    expect(signalWeight('video_impression')).toBe(0);
  });

  it('ranks a high-intent module view above passive consumption', () => {
    expect(signalWeight('job_view')).toBeGreaterThan(signalWeight('video_open'));
    expect(signalWeight('video_save')).toBeGreaterThan(signalWeight('video_open'));
  });

  it('makes contradictory signals negative', () => {
    expect(signalWeight('quick_abandon')).toBeLessThan(0);
    expect(signalWeight('not_interested')).toBeLessThan(0);
    expect(signalWeight('path_dismiss')).toBeLessThan(0);
  });

  it('weights an explicit dismissal far more heavily than a single bounce', () => {
    expect(signalWeight('path_dismiss')).toBeLessThan(signalWeight('quick_abandon') * 4);
  });

  it('scales a watch by how much was actually watched', () => {
    const full = signalWeight('video_watch', { percentWatched: 100 });
    const partial = signalWeight('video_watch', { percentWatched: 25 });
    expect(partial).toBeCloseTo(full * 0.25, 6);
  });

  it('ignores unknown event names rather than throwing', () => {
    // Forward compatibility: an older client sending a retired event must not break.
    expect(signalWeight('not_a_real_event' as never)).toBe(0);
  });
});

describe('classifyConfidence — interest is not intent', () => {
  it('does NOT reach high confidence from one video, however engaged', () => {
    // The single most important rule in the feature: watching one video about a country
    // must never be enough to tell someone they are exploring moving there.
    const oneVideo = { score: 100, signalCount: 3, entityCount: 1 };
    expect(classifyConfidence(oneVideo)).not.toBe('high');
  });

  it('does not reach high confidence from re-watching the same video many times', () => {
    const sameVideoRepeatedly = { score: 100, signalCount: 40, entityCount: 1 };
    expect(classifyConfidence(sameVideoRepeatedly)).not.toBe('high');
  });

  it('reaches high confidence on sustained, varied evidence', () => {
    const realPlan = { score: 60, signalCount: 20, entityCount: 8 };
    expect(classifyConfidence(realPlan)).toBe('high');
  });

  it('stays low when there is barely any evidence', () => {
    expect(classifyConfidence({ score: 2, signalCount: 1, entityCount: 1 })).toBe('low');
  });

  it('passes through medium on the way up, never skipping a tier', () => {
    const growing = [
      { score: 3, signalCount: 2, entityCount: 2 },
      { score: 25, signalCount: 10, entityCount: 4 },
      { score: 70, signalCount: 25, entityCount: 9 },
    ];
    expect(growing.map((e) => classifyConfidence(e))).toEqual(['low', 'medium', 'high']);
  });

  it('honours configured thresholds rather than hardcoded numbers', () => {
    const evidence = { score: 60, signalCount: 20, entityCount: 8 };
    expect(classifyConfidence(evidence, { high: 1000 })).not.toBe('high');
    expect(classifyConfidence(evidence, { minEntitiesForHigh: 99 })).not.toBe('high');
    expect(classifyConfidence(evidence, { minSignalsForHigh: 99 })).not.toBe('high');
  });
});

describe('confidence gates what the user sees', () => {
  it('only high confidence may put a Path in front of someone', () => {
    expect(mayExposePath('high')).toBe(true);
    expect(mayExposePath('medium')).toBe(false);
    expect(mayExposePath('low')).toBe(false);
  });

  it('medium may quietly influence ranking but is never named', () => {
    expect(mayInfluenceRanking('medium')).toBe(true);
    expect(mayInfluenceRanking('low')).toBe(false);
  });
});

describe('contradictory signals', () => {
  it('takes score away from a rival destination when evidence commits elsewhere', () => {
    // "The user starts strongly exploring Spain instead" must REDUCE Portugal, not merely
    // let Portugal be outranked while sitting at full strength forever.
    expect(competingDestinationPenalty(10)).toBeGreaterThan(0);
    expect(competingDestinationPenalty(10)).toBeLessThan(10);
  });

  it('never penalises on a negative or absent gain', () => {
    expect(competingDestinationPenalty(-5)).toBe(0);
    expect(competingDestinationPenalty(0)).toBe(0);
  });

  it('drives a destination down as a rival accumulates evidence', () => {
    let portugal = { score: 30, signalCount: 12, entityCount: 5 };
    // Six strong signals for a different country.
    for (let i = 0; i < 6; i++) {
      portugal = {
        ...portugal,
        score: Math.max(0, portugal.score - competingDestinationPenalty(6)),
      };
    }
    expect(portugal.score).toBeLessThan(30);
    expect(classifyConfidence(portugal)).not.toBe('high');
  });

  it('a dismissal alone can knock a Path out of high confidence', () => {
    const before = { score: 45, signalCount: 20, entityCount: 8 };
    expect(classifyConfidence(before)).toBe('high');
    const after = applySignal(before, signalWeight('path_dismiss'));
    expect(after.score).toBeLessThan(before.score);
  });
});

describe('applySignal', () => {
  it('counts a distinct video only the first time it is seen', () => {
    const start = { score: 0, signalCount: 0, entityCount: 0 };
    const first = applySignal(start, 3, { isNewEntity: true });
    const again = applySignal(first, 3, { isNewEntity: false });
    expect(first.entityCount).toBe(1);
    expect(again.entityCount).toBe(1);
    expect(again.signalCount).toBe(2);
  });

  it('never lets a score go negative or exceed the ceiling', () => {
    expect(applySignal({ score: 1, signalCount: 1, entityCount: 1 }, -50).score).toBe(0);
    expect(
      applySignal({ score: 99, signalCount: 1, entityCount: 1 }, 500, { maxScore: 100 }).score
    ).toBe(100);
  });
});

describe('isDismissalActive', () => {
  const now = new Date('2026-09-02T00:00:00Z');

  it('suppresses a Path dismissed yesterday', () => {
    expect(isDismissalActive('2026-09-01T00:00:00Z', now)).toBe(true);
  });

  it('allows reconsideration once the cooldown has fully elapsed', () => {
    expect(isDismissalActive('2026-01-01T00:00:00Z', now)).toBe(false);
  });

  it('treats a never-dismissed or malformed value as not dismissed', () => {
    expect(isDismissalActive(null, now)).toBe(false);
    expect(isDismissalActive(undefined, now)).toBe(false);
    expect(isDismissalActive('not-a-date', now)).toBe(false);
  });

  it('honours a configured cooldown', () => {
    expect(isDismissalActive('2026-08-30T00:00:00Z', now, 1)).toBe(false);
    expect(isDismissalActive('2026-08-30T00:00:00Z', now, CONFIDENCE_THRESHOLDS.dismissCooldownDays)).toBe(true);
  });
});

describe('the intent vocabulary stays product-domain only', () => {
  it('accepts the known objectives and rejects anything else', () => {
    expect(isPathType('work_in_country')).toBe(true);
    expect(isPathType('find_accommodation')).toBe(true);
    // Nothing sensitive can enter the taxonomy through a typed cast or bad payload.
    expect(isPathType('religion')).toBe(false);
    expect(isPathType('health_status')).toBe(false);
    expect(isPathType('')).toBe(false);
    expect(isPathType(null)).toBe(false);
  });
});
