import { describe, expect, it } from 'vitest';
import {
  REALTIME_RECONNECT_POLICY,
  backoffCeiling,
  equalJitter,
  fullJitter,
  jitterAbove,
  realtimeReconnectAfterMs,
} from './reconnectBackoff';

const lowest = () => 0;
const highest = () => 0.999_999;

describe('backoffCeiling', () => {
  const policy = { baseMs: 1_000, capMs: 10_000 };

  it('doubles per attempt and stops at the cap', () => {
    expect([1, 2, 3, 4, 5, 6].map((attempt) => backoffCeiling(attempt, policy))).toEqual([
      1_000, 2_000, 4_000, 8_000, 10_000, 10_000,
    ]);
  });

  it('treats a nonsense attempt number as the first attempt, never as a zero window', () => {
    for (const attempt of [0, -3, Number.NaN, Number.NEGATIVE_INFINITY]) {
      expect(backoffCeiling(attempt, policy)).toBe(1_000);
    }
  });

  it('stays finite for absurd attempt counts', () => {
    expect(backoffCeiling(10_000, policy)).toBe(10_000);
    expect(backoffCeiling(Number.POSITIVE_INFINITY, policy)).toBe(1_000);
  });
});

describe('fullJitter', () => {
  it('draws inside [floor, ceiling]', () => {
    const policy = { baseMs: 2_000, capMs: 30_000, floorMs: 1_000 };
    expect(fullJitter(1, policy, lowest)).toBe(1_000);
    expect(fullJitter(1, policy, highest)).toBe(2_000);
    expect(fullJitter(10, policy, highest)).toBe(30_000);
  });

  it('clamps a floor above the ceiling, so a misconfigured policy cannot invert the window', () => {
    expect(fullJitter(1, { baseMs: 200, capMs: 30_000, floorMs: 1_000 }, lowest)).toBe(200);
    expect(fullJitter(1, { baseMs: 200, capMs: 30_000, floorMs: 1_000 }, highest)).toBe(200);
  });

  it('survives a broken random source', () => {
    const policy = { baseMs: 1_000, capMs: 8_000 };
    for (const value of [Number.NaN, -1, 1, 5]) {
      const delay = fullJitter(3, policy, () => value);
      expect(delay).toBeGreaterThanOrEqual(0);
      expect(delay).toBeLessThanOrEqual(4_000);
    }
  });
});

describe('equalJitter', () => {
  it('draws inside [ceiling/2, ceiling]', () => {
    const policy = { baseMs: 1_000, capMs: 15_000 };
    expect(equalJitter(3, policy, lowest)).toBe(2_000);
    expect(equalJitter(3, policy, highest)).toBe(4_000);
  });
});

describe('realtimeReconnectAfterMs', () => {
  it('heals a blip quickly: the first reconnect lands within 1–2 s', () => {
    expect(realtimeReconnectAfterMs(1, lowest)).toBe(1_000);
    expect(realtimeReconnectAfterMs(1, highest)).toBe(2_000);
  });

  it('opens a 30 s window once the server keeps refusing', () => {
    expect(realtimeReconnectAfterMs(6, highest)).toBe(REALTIME_RECONNECT_POLICY.capMs);
    expect(realtimeReconnectAfterMs(50, lowest)).toBe(REALTIME_RECONNECT_POLICY.floorMs);
  });

  it('turns a mass disconnect into a band, not a spike', () => {
    // 10 000 clients dropped at the same instant, all on their 5th attempt. The library default
    // sends every one of them at exactly 10 000 ms; here the busiest second must hold a small
    // fraction of the crowd.
    let seed = 42;
    const lcg = () => {
      seed = (seed * 1_103_515_245 + 12_345) % 2 ** 31;
      return seed / 2 ** 31;
    };
    const perSecond = new Map<number, number>();
    for (let i = 0; i < 10_000; i += 1) {
      const second = Math.floor(realtimeReconnectAfterMs(5, lcg) / 1_000);
      perSecond.set(second, (perSecond.get(second) ?? 0) + 1);
    }
    const busiest = Math.max(...perSecond.values());
    expect(busiest).toBeLessThan(10_000 * 0.08);
  });
});

describe('jitterAbove', () => {
  it('only ever lengthens the delay the server asked for, by at most the fraction', () => {
    expect(jitterAbove(3_000, 30_000, 0.2, lowest)).toBe(3_000);
    expect(jitterAbove(3_000, 30_000, 0.2, highest)).toBe(3_600);
  });

  it('respects the cap and ignores garbage input', () => {
    expect(jitterAbove(29_000, 30_000, 0.2, highest)).toBe(30_000);
    expect(jitterAbove(Number.NaN, 30_000, 0.2, highest)).toBe(0);
    expect(jitterAbove(-5, 30_000, 0.2, highest)).toBe(0);
  });
});
