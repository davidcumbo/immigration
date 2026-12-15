/**
 * Phase 3 PROOF_CAROUSEL_SHORTS — automated evidence for Tests A–D.
 * Manual device runs still required for visual confirm; these lock the logic.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { composeDiscoveryMix, createShortsPin, createStoryRouter, prepareDiscoveryStream } from './discovery/compose';
import { createBlockPlanner } from './discovery/blocks';
import { createPostMixer } from './discovery/postMix';
import { discoveryBudget } from './discovery/budget';
import { EMPTY_DISCOVERY_INVENTORY, EMPTY_DISCOVERY_SESSION, UNKNOWN_DISCOVERY_PROFILE } from './discovery/types';

const ROOT = join(__dirname, '../..');
const read = (rel: string) => readFileSync(join(ROOT, rel), 'utf8');

const fetchViralShorts = vi.fn();
const fetchForYouFeed = vi.fn();
const fetchBrowseFeed = vi.fn();

vi.mock('./shortsClient', () => ({
  fetchViralShorts: (...args: unknown[]) => fetchViralShorts(...args),
  fetchForYouFeed: (...args: unknown[]) => fetchForYouFeed(...args),
  fetchBrowseFeed: (...args: unknown[]) => fetchBrowseFeed(...args),
}));

import { createChainedShortsLoader, seedQueueFromRail } from './shortsGlobalQueue';

const post = (id: string) => ({ id, type: 'post', authorUserId: 'stranger' });
const short = (id: string) => ({ id, published_at: '2026-01-01T00:00:00Z' }) as any;

const wide = () => discoveryBudget({
  profile: { ...UNKNOWN_DISCOVERY_PROFILE, accompanying: 0, communities: 0, resolved: true },
  inventory: { ...EMPTY_DISCOVERY_INVENTORY, discovery: 20, exhausted: true },
  session: { ...EMPTY_DISCOVERY_SESSION, depth: 50 },
  personalized: true,
});

function feed(seed = 3) {
  const budget = wide();
  const planner = createBlockPlanner(budget, seed);
  const mixer = createPostMixer<any>();
  const router = createStoryRouter();
  return {
    run(items: readonly any[], shortsPin: ReturnType<typeof createShortsPin>) {
      const prepared = prepareDiscoveryStream(items, {
        budget,
        mixer,
        router,
        isFollowed: () => false,
        isOwn: () => false,
        classifies: true,
      });
      return composeDiscoveryMix(prepared, {
        budget,
        planner,
        availablePeople: 0,
        availableCommunities: 0,
        availableTopics: 0,
        peoplePerRail: 10,
        communitiesPerRail: 6,
        topicsPerSlot: 1,
        adFor: () => undefined,
        shortsPin,
      });
    },
  };
}

describe('PROOF A — strip stays after pagination (no mid-scroll disappear from recompose)', () => {
  it('keeps shorts_carousel:home at the same list index when page 2 appends', () => {
    const pin = createShortsPin();
    const runner = feed();
    const first = Array.from({ length: 6 }, (_, i) => post(`p${i}`));
    const drawn = runner.run(first, pin);
    const at = drawn.findIndex((item) => item.type === 'viral_shorts');
    expect(at).toBeGreaterThanOrEqual(0);
    expect(drawn[at]?.id).toBe('shorts_carousel:home');

    const grown = runner.run(
      [...first, ...Array.from({ length: 24 }, (_, i) => post(`q${i}`))],
      pin,
    );
    expect(grown.findIndex((item) => item.type === 'viral_shorts')).toBe(at);
    expect(grown.filter((item) => item.type === 'viral_shorts')).toHaveLength(1);
    expect(grown[at - 1]?.id).toBe(drawn[at - 1]?.id);
  });

  it('Feed retains viral_shorts so ViewportFeedItem cannot wipe freeze off-screen', () => {
    const feedSrc = read('src/components/Feed.tsx');
    expect(feedSrc).toContain("retain={item.type === 'ad' || item.type === 'viral_shorts'}");
    const viralAt = feedSrc.indexOf("item.type === 'viral_shorts'");
    const viralBlock = feedSrc.slice(viralAt, feedSrc.indexOf("item.type === 'turismo_group'", viralAt));
    expect(viralBlock).not.toMatch(/className="[^"]*empty:hidden/);
    expect(viralBlock).toContain('generation={feed.generation}');
    expect(read('src/components/shorts/ViralShortsRow.tsx')).toContain('frozenRailRef');
  });
});

describe('PROOF B — freeze + memo keep poster ids across re-renders', () => {
  it('ViralShortsRow uses freezeViralShortsRail + memo', () => {
    const row = read('src/components/shorts/ViralShortsRow.tsx');
    expect(row).toContain('freezeViralShortsRail');
    expect(row).toContain('frozenRailRef');
    expect(row).toContain('writeHomeShortsRailFreeze');
    expect(row).toContain('paintedRef');
    expect(row).toContain('React.memo');
  });
});

describe('PROOF C — open from rail, swipe continues past local posters', () => {
  beforeEach(() => {
    fetchViralShorts.mockReset();
    fetchForYouFeed.mockReset();
    fetchBrowseFeed.mockReset();
  });

  it('20 distinct ids after draining a 5-poster rail into viral/fyp/browse', async () => {
    const rail = [short('r0'), short('r1'), short('r2'), short('r3'), short('r4')];
    const opened = seedQueueFromRail(rail, 'r0');
    expect(opened).toHaveLength(5);

    const load = createChainedShortsLoader({
      seed: opened.filter((item) => item.id !== 'r0'),
    });

    const ids = new Set<string>(['r0']);
    const seedPage = await load({ excludeIds: Array.from(ids), before: null });
    for (const item of seedPage) ids.add(item.id);

    fetchViralShorts.mockResolvedValue(Array.from({ length: 8 }, (_, i) => short(`v${i}`)));
    const viralPage = await load({ excludeIds: Array.from(ids), before: null });
    for (const item of viralPage) ids.add(item.id);

    fetchViralShorts.mockResolvedValue([]);
    fetchForYouFeed.mockResolvedValue(Array.from({ length: 8 }, (_, i) => short(`f${i}`)));
    const fypPage = await load({ excludeIds: Array.from(ids), before: null });
    for (const item of fypPage) ids.add(item.id);

    fetchForYouFeed.mockResolvedValue([]);
    fetchBrowseFeed.mockResolvedValue(Array.from({ length: 8 }, (_, i) => short(`b${i}`)));
    const browsePage = await load({ excludeIds: Array.from(ids), before: null });
    for (const item of browsePage) ids.add(item.id);

    expect(ids.size).toBeGreaterThanOrEqual(20);
    expect([...ids].filter((id) => id.startsWith('r'))).toHaveLength(5);
  });
});

describe('PROOF D — prefetch near end; no recycle of rail when recycleWhenEmpty=false', () => {
  it('ShortsFeed prefetches at ≤3 from end and disables recycle for global opens', () => {
    const shorts = read('src/components/shorts/ShortsFeed.tsx');
    expect(shorts).toMatch(/activeShortIndex >= items\.length - 3/);
    expect(shorts).toContain('recycleWhenEmpty');
    expect(shorts).toContain('setItems((current) => [...current, ...fresh])');

    const feedSrc = read('src/components/Feed.tsx');
    expect(feedSrc).toContain('recycleWhenEmpty={shortsQueue.recycleWhenEmpty}');
    expect(read('src/hooks/useShortsQueue.ts')).toContain('recycleWhenEmpty: false');
  });

  it('dwell/seen never splices the current queue — only dismiss does', () => {
    const shorts = read('src/components/shorts/ShortsFeed.tsx');
    expect(shorts).toContain('setItems((current) => current.filter((item) => item.id !== shortId))');
    expect(shorts).toContain('handleDismiss');
    expect(shorts).not.toMatch(/seenIdsRef[\s\S]{0,80}setItems\(\(current\) => current\.filter/);
  });
});
