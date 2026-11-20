import { describe, expect, it } from 'vitest';
import { landingSkyForLocalHour, msUntilNextLandingSkyChange } from './landingSky';

describe('landingSkyForLocalHour', () => {
  it('treats 06:00–17:59 as day and the rest as night', () => {
    expect(landingSkyForLocalHour(5)).toBe('night');
    expect(landingSkyForLocalHour(6)).toBe('day');
    expect(landingSkyForLocalHour(12)).toBe('day');
    expect(landingSkyForLocalHour(17)).toBe('day');
    expect(landingSkyForLocalHour(18)).toBe('night');
    expect(landingSkyForLocalHour(23)).toBe('night');
    expect(landingSkyForLocalHour(0)).toBe('night');
  });
});

describe('msUntilNextLandingSkyChange', () => {
  it('points at 18:00 during the day', () => {
    const now = new Date(2026, 10, 20, 10, 15, 0);
    const wait = msUntilNextLandingSkyChange(now);
    expect(wait).toBe(new Date(2026, 10, 20, 18, 0, 0).getTime() - now.getTime());
  });

  it('points at 06:00 after dusk', () => {
    const now = new Date(2026, 10, 20, 20, 0, 0);
    const wait = msUntilNextLandingSkyChange(now);
    expect(wait).toBe(new Date(2026, 10, 21, 6, 0, 0).getTime() - now.getTime());
  });
});
