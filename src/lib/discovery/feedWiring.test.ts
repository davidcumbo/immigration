import { describe, expect, it } from 'vitest';
import { readSource } from '../../test/readSource';

/**
 * The Home Feed's wiring of the discovery mix, asserted against the source.
 *
 * Feed.tsx has no rendering harness in this suite (see feedPageClient.test.ts for the same
 * approach), and these are properties where the cost or the stability of the feed depends on
 * WHERE a call sits, not on what a pure function returns.
 */
const FEED = readSource('src/components/Feed.tsx');

describe('the Home Feed asks for a suggestion rail only when it may show one', () => {
  it('gates the rails on the cooldown, which needs no server answer', () => {
    // A rail is rec_recommend — the single most expensive query this database runs. The
    // cooldown is answerable from session storage plus the budget's own minutes, so a rail the
    // reader will not be shown must never be requested "optimistically" while the cadence read
    // is still in flight.
    expect(FEED).toContain(
      "const railsWanted = (surface: 'people' | 'communities') => mixEnabled && mix.cooldownReady(surface);",
    );
    expect(FEED).toContain("usePeopleSuggestions(railsWanted('people')");
    expect(FEED).toContain("useCommunitySuggestions(railsWanted('communities')");
    // And it must NOT be waiting for the profile read before asking: that cost the rails their
    // place on the first page, because the positions are decided once.
    expect(FEED).not.toContain('railsReady && mix.cooldownReady');
  });

  it('plans the ads over the prepared stream, not the raw feed', () => {
    // The ads engine places "a card after every 6th item". If it counted a list that still held
    // the story rows the mix pulled out, every sponsored card would land against a different
    // post than the one it was planned for.
    const prepared = FEED.indexOf('const prepared = useMemo(');
    const ads = FEED.indexOf('const feedAds = useFeedAds(');
    const compose = FEED.indexOf('composeDiscoveryMix(prepared');
    expect(prepared).toBeGreaterThan(-1);
    expect(ads).toBeGreaterThan(prepared);
    expect(compose).toBeGreaterThan(ads);
    expect(FEED).toContain('useFeedAds({ enabled: !isAnonymous, items: prepared.stream })');
  });

  it('counts impressions over what is drawn, not over what was loaded', () => {
    // A story row held back for a discovery slot has been seen by nobody, and the engine's
    // 7-day record is what the cadence reads back.
    expect(FEED).toContain('visibleItems.filter((item: any) => item?.type === \'post\')');
    expect(FEED).toContain('}, [visibleItems, feed.status, isAnonymous]);');
  });
});
