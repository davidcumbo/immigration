import { describe, expect, it } from 'vitest';
import { normalizeTrustLevel, parseTrustSnapshot, trustDmCaps } from './dmCaps';

describe('trustDmCaps', () => {
  it('L0 is 3 messages per day', () => {
    expect(trustDmCaps(0)).toMatchObject({ windowSeconds: 86_400, max: 3, burstMax: 10 });
  });

  it('L1 is 20 per hour; L2 60; L3+ 90', () => {
    expect(trustDmCaps(1).max).toBe(20);
    expect(trustDmCaps(2).max).toBe(60);
    expect(trustDmCaps(3).max).toBe(90);
    expect(trustDmCaps(4).max).toBe(90);
    expect(trustDmCaps(1).windowSeconds).toBe(3_600);
  });

  it('unknown levels fail closed to L0', () => {
    expect(normalizeTrustLevel(null)).toBe(0);
    expect(normalizeTrustLevel(-1)).toBe(0);
    expect(normalizeTrustLevel(99)).toBe(4);
    expect(parseTrustSnapshot({ level: 1, restricted_dm: true })).toEqual({ level: 1, restrictedDm: true });
    expect(parseTrustSnapshot(null)).toEqual({ level: 0, restrictedDm: false });
  });
});
