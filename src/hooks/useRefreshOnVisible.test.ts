import { describe, expect, it } from 'vitest';
import { shouldRefreshNow } from './useRefreshOnVisible';

describe('shouldRefreshNow', () => {
  it('refreshes once the gap has passed, and not before', () => {
    expect(shouldRefreshNow(1_000, 1_000 + 30_000, 30_000)).toBe(true);
    expect(shouldRefreshNow(1_000, 1_000 + 29_999, 30_000)).toBe(false);
  });
});
