import { describe, expect, it } from 'vitest';
import { applyAgeDecay, filterSeenCandidates, isEligibleByAge, shouldKillLowValue } from './seenFilter';

describe('filterSeenCandidates', () => {
  it('excludes shorts once seen and decays posts on re-show', () => {
    const rows = filterSeenCandidates([
      { id: 'a', kind: 'short', score: 1, seenCount: 1, alreadySeen: true },
      { id: 'b', kind: 'post', score: 1, seenCount: 0, alreadySeen: false },
      { id: 'c', kind: 'post', score: 1, seenCount: 1, alreadySeen: true },
      { id: 'd', kind: 'post', score: 1, seenCount: 3, alreadySeen: true },
    ]);
    expect(rows.map((r) => r.id)).toEqual(['b', 'c']);
    expect(rows.find((r) => r.id === 'b')?.scoreFinal).toBe(1);
    expect(rows.find((r) => r.id === 'c')?.scoreFinal).toBeCloseTo(0.4);
  });
});

describe('age + low-value helpers', () => {
  it('decays by age and keeps viral old posts', () => {
    expect(applyAgeDecay(10, 9)).toBeCloseTo(1);
    expect(isEligibleByAge(10, 0)).toBe(true);
    expect(isEligibleByAge(50, 0)).toBe(false);
    expect(isEligibleByAge(50, 51)).toBe(true);
    expect(shouldKillLowValue(200, 2)).toBe(true);
    expect(shouldKillLowValue(800, 5)).toBe(false);
  });
});
