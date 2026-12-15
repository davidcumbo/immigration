import { beforeEach, describe, expect, it, vi } from 'vitest';

const fetchViralShorts = vi.fn();
const fetchForYouFeed = vi.fn();
const fetchBrowseFeed = vi.fn();

vi.mock('./shortsClient', () => ({
  fetchViralShorts: (...args: unknown[]) => fetchViralShorts(...args),
  fetchForYouFeed: (...args: unknown[]) => fetchForYouFeed(...args),
  fetchBrowseFeed: (...args: unknown[]) => fetchBrowseFeed(...args),
}));

import { createChainedShortsLoader, seedQueueFromRail } from './shortsGlobalQueue';

const short = (id: string) => ({ id, published_at: '2026-01-01T00:00:00Z' }) as any;

describe('seedQueueFromRail', () => {
  it('puts the selected Short first and dedupes', () => {
    const rail = [short('a'), short('b'), short('c'), short('b')];
    expect(seedQueueFromRail(rail, 'b').map((item) => item.id)).toEqual(['b', 'a', 'c']);
  });
});

describe('createChainedShortsLoader', () => {
  beforeEach(() => {
    fetchViralShorts.mockReset();
    fetchForYouFeed.mockReset();
    fetchBrowseFeed.mockReset();
  });

  it('drains the rail seed before calling network feeds', async () => {
    const load = createChainedShortsLoader({ seed: [short('r1'), short('r2')] });
    const first = await load({ excludeIds: ['open'], before: null });
    expect(first.map((item) => item.id)).toEqual(['r1', 'r2']);
    expect(fetchViralShorts).not.toHaveBeenCalled();

    fetchViralShorts.mockResolvedValue([short('v1')]);
    const second = await load({ excludeIds: ['open', 'r1', 'r2'], before: null });
    expect(second.map((item) => item.id)).toEqual(['v1']);
    expect(fetchViralShorts).toHaveBeenCalled();
  });

  it('hands off viral → for_you → browse when earlier sources are empty', async () => {
    const load = createChainedShortsLoader();
    fetchViralShorts.mockResolvedValue([]);
    fetchForYouFeed.mockResolvedValue([]);
    fetchBrowseFeed.mockResolvedValue([short('b1'), short('b2')]);
    const page = await load({ excludeIds: [], before: null });
    expect(page.map((item) => item.id)).toEqual(['b1', 'b2']);
    expect(fetchForYouFeed).toHaveBeenCalled();
    expect(fetchBrowseFeed).toHaveBeenCalled();
  });

  it('skips ids already in excludeIds (no duplicates in session queue)', async () => {
    const load = createChainedShortsLoader({ seed: [short('a'), short('b')] });
    const page = await load({ excludeIds: ['a'], before: null });
    expect(page.map((item) => item.id)).toEqual(['b']);
  });

  it('soft-retries the chain once when every source returns empty', async () => {
    const load = createChainedShortsLoader();
    fetchViralShorts
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([short('v-retry')]);
    fetchForYouFeed.mockResolvedValue([]);
    fetchBrowseFeed.mockResolvedValue([]);
    const page = await load({ excludeIds: [], before: null });
    expect(page.map((item) => item.id)).toEqual(['v-retry']);
    expect(fetchViralShorts).toHaveBeenCalledTimes(2);
  });
});
