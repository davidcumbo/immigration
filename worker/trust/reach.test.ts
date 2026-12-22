import { describe, expect, it, vi } from 'vitest';

const cacheSet = vi.fn(async () => true);
vi.mock('../cache/cache', () => ({ cacheSet: (...args: unknown[]) => cacheSet(...args) }));

import { setContentReach } from './reach';

describe('setContentReach', () => {
  it('stores 0.1 for a shadowbanned id', async () => {
    await setContentReach({} as never, 'comment-1', 0.1);
    expect(cacheSet).toHaveBeenCalledWith({}, expect.stringContaining('comment-1'), 0.1, expect.any(Number), 'content_reach');
  });
});
