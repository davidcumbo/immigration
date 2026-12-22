import { beforeEach, describe, expect, it, vi } from 'vitest';

const cacheGet = vi.fn();
const cacheSet = vi.fn(async () => true);

vi.mock('../cache/cache', () => ({
  cacheGet: (...args: unknown[]) => cacheGet(...args),
  cacheSet: (...args: unknown[]) => cacheSet(...args),
}));

import { dmSentKey, dmSentOverCap, recordDmSent } from './dmSent';

describe('dmSent', () => {
  beforeEach(() => {
    cacheGet.mockReset();
    cacheSet.mockReset();
    cacheSet.mockResolvedValue(true);
  });

  it('uses a day window for a new account and an hour window after that', () => {
    const now = new Date('2026-12-22T01:15:00Z');
    expect(dmSentKey('u1', 0, now).key).toContain('day');
    expect(dmSentKey('u1', 1, now).key).toContain('hour');
  });

  it('refuses only when the cached count has reached the cap', () => {
    expect(dmSentOverCap(null, 0)).toBe(false);
    expect(dmSentOverCap(2, 0)).toBe(false);
    expect(dmSentOverCap(3, 0)).toBe(true);
    expect(dmSentOverCap(20, 1)).toBe(true);
  });

  it('records one more send on the current window', async () => {
    cacheGet.mockResolvedValue(2);
    await recordDmSent({} as never, 'u1', 0, new Date('2026-12-22T01:15:00Z'));
    expect(cacheSet).toHaveBeenCalledWith({}, expect.stringContaining('u1'), 3, expect.any(Number), 'dm_sent');
  });
});
