import { describe, expect, it } from 'vitest';
import {
  EXPLORATION_EXIT, explorationPick, isExplorationMode, nextInterestWeight, normalizeInterests,
} from './coldStart';

describe('cold start decisions', () => {
  it('stays in exploration until thresholds are met', () => {
    expect(isExplorationMode({ impressionsDwell2s: 0, follows: 0, engagements: 0 })).toBe(true);
    expect(isExplorationMode({
      impressionsDwell2s: EXPLORATION_EXIT.impressionsDwell2s,
      follows: EXPLORATION_EXIT.follows,
      engagements: EXPLORATION_EXIT.engagements,
    })).toBe(false);
  });

  it('adjusts interest weights from dwell and normalizes topics', () => {
    expect(nextInterestWeight(1, 4000)).toBeCloseTo(1.2);
    expect(nextInterestWeight(1, 100)).toBeCloseTo(0.7);
    expect(normalizeInterests(['Visto', 'nope', 'humor'])).toEqual(['visto', 'humor']);
  });

  it('picks one post per interest for exploration', () => {
    const map = new Map([['visto', 'a'], ['humor', 'b'], ['trabalho', 'c']]);
    expect(explorationPick(map, ['visto', 'humor'], 10)).toEqual(['a', 'b']);
  });
});
