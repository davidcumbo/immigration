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
    // Each rail enables on its own cooldown — no XOR focus that blanks empty locks.
    expect(FEED).not.toContain('useSuggestionRailFocus');
    expect(FEED).not.toContain('surface === railFocus');
    expect(FEED).toContain('mix.cooldownReady(surface)');
    expect(FEED).toContain("usePeopleSuggestions(railsWanted('people')");
    expect(FEED).toContain("useCommunitySuggestions(railsWanted('communities')");
    expect(FEED).toContain("useGroupTopicFeed(railsWanted('topics')");
    expect(FEED).toContain("usePlacesToVisitFeed(railsWanted('places')");
    expect(FEED).toContain("useViralExplorersFeed(railsWanted('explorers')");
    // And it must NOT wait for the profile read, nor for the feed to have N items, before asking:
    // the render in which the feed first has items is the render in which page one's positions
    // are committed, so a rail asked for then can only ever land on page two.
    expect(FEED).not.toContain('railsReady && mix.cooldownReady');
    expect(FEED).toContain("usePeopleSuggestions(railsWanted('people'));");
    expect(FEED).toContain("useCommunitySuggestions(railsWanted('communities'));");
    expect(FEED).toContain("useGroupTopicFeed(railsWanted('topics'));");
    expect(FEED).toContain("usePlacesToVisitFeed(railsWanted('places'));");
    expect(FEED).toContain("useViralExplorersFeed(railsWanted('explorers'));");
    expect(FEED).not.toMatch(/railsWanted\('(people|communities|topics|places|explorers)'\) && feedItems\.length/);
    // While those fetches are in flight, compose must pass railsPending so the planner does
    // not lock page-one misses as null forever — capped by openRailsFrozen so late rails
    // cannot keep inserting above the fold after open.
    expect(FEED).toContain('railsPending');
    expect(FEED).toContain('railsPendingForCompose');
    expect(FEED).toContain('openRailsFrozen');
    expect(FEED).toContain('suggestedPeople.loading');
    expect(FEED).toContain('suggestedTopics.loading');
    expect(FEED).toContain('suggestedPlaces.loading');
    expect(FEED).toContain('suggestedExplorers.isLoading');
  });

  it('does not rebind the load-more observer on every activeLoadMore identity', () => {
    expect(FEED).toContain('activeLoadMoreRef');
    expect(FEED).not.toMatch(/observer\.observe\(node\);\s*return \(\) => observer\.disconnect\(\);\s*\}, \[activeLoadMore, feed\.status\]/);
    expect(FEED).toMatch(/observer\.observe\(node\);\s*return \(\) => observer\.disconnect\(\);\s*\}, \[feedMode, feed\.status\]/);
  });

  it('keys the planners on the feed generation, not on the first item', () => {
    // The first item also changes when the reader blocks its author; rebuilding the planners
    // then re-decided every block on screen (hooks/useDiscoveryMix.test.ts covers the hook).
    expect(FEED).toContain('generation: feed.generation');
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
    expect(FEED).toContain('useFeedAds({ enabled: mixEnabled, items: prepared.stream })');
    expect(FEED).toContain("const mixEnabled = !isAnonymous && feedMode === 'text';");
  });

  it('renders community rails in the feed with the full card surface', () => {
    expect(FEED).toContain('<CommunitySuggestions priority={priority}');
    expect(FEED).toContain('feedStyle="card"');
  });

  it('renders people rails in the feed with the full card surface', () => {
    expect(FEED).toContain('<PeopleSuggestions priority={priority}');
    expect(FEED).toContain('feedStyle="card"');
  });

  it('folds specialists into the centre column on a phone (sidebar is lg-only)', () => {
    expect(FEED).toContain('withHomeSpecialistsRail');
    expect(FEED).toContain('<SpecialistsSuggestions');
    expect(FEED).toContain('useSpecialistSuggestions');
    expect(FEED).toContain("item.type === 'specialists_suggestions'");
  });

  it('wraps group topic cards in the same gutter shell as Search discovery', () => {
    expect(FEED).toContain('GROUP_TOPIC_DISCOVERY_GUTTER');
    expect(FEED).toContain('<div className={GROUP_TOPIC_DISCOVERY_GUTTER}>');
    expect(FEED).toContain('<GroupTopicFeedCard');
  });

  it('renders Visitas places-to-visit cards in the same discovery gutter', () => {
    expect(FEED).toContain('<PlacesToVisitFeedCard');
    expect(FEED).toContain("item.type === 'places_to_visit'");
    expect(FEED).toContain('countries={suggestedPlaces.countries}');
    const places = readSource('src/components/PlacesToVisitFeedCard.tsx');
    expect(places).toContain('places-for-you-rail');
    expect(places).toContain('placesToVisitForYou');
    expect(places).toContain('placesToVisitTagLesserKnown');
    expect(places).toContain('placeFeedCoverSrc');
    expect(places).toContain('activateNearCentre');
    expect(places).toContain('placesToVisitDismiss');
    expect(places).toContain('ProofStack');
    expect(places).toContain('proofAvatars');
    expect(places).toContain('places-for-you-proof');
    expect(places).not.toContain('placesToVisitViralEyebrow');
    expect(places).not.toContain('placesToVisitContinentViral');
    const placesCss = readSource('src/components/placesToVisitFeed.css');
    const cardBlock = placesCss.match(/\.places-for-you-card\s*\{[^}]*\}/)?.[0] ?? '';
    expect(cardBlock).toMatch(/box-shadow:\s*none\b/);
  });

  it('renders Exploradores virais as their own discovery slot, not glued to places', () => {
    expect(FEED).toContain('<ViralExplorersFeedCard');
    expect(FEED).toContain("item.type === 'viral_explorers'");
    expect(FEED).toContain('availableExplorers');
    expect(FEED).not.toContain('showExplorers');
    expect(FEED).not.toContain('item.slot === 0 && suggestedExplorers.people.length > 0');
    const explorers = readSource('src/components/ViralExplorersFeedCard.tsx');
    expect(explorers).not.toContain('viralExplorersHint');
    expect(explorers).not.toContain('index + 1');
    expect(explorers).toContain("markSuggestionRailShown(viewerId, 'explorers')");
  });

  it('keeps event carousels on discovery slots with a Ver todos header', () => {
    expect(FEED).toContain("item.type === 'event_group'");
    expect(FEED).toContain('<EventFeedCard');
    const compose = readSource('src/lib/discovery/compose.ts');
    expect(compose).toContain("item.type === 'event_group'");
    expect(compose).toContain('heldEvents');
    expect(compose).toContain("kind === 'events'");
    const card = readSource('src/components/EventFeedCard.tsx');
    expect(card).toContain('orderEventFeedCards');
    expect(card).toContain('event-feed-see-all');
    expect(card).toContain('to="/eventos"');
    expect(card).toContain("t('events')");
    expect(card).toContain("t('viewAllPlural')");
  });

  it('counts impressions over what is drawn, not over what was loaded', () => {
    // A story row held back for a discovery slot has been seen by nobody, and the engine's
    // 7-day record is what the cadence reads back.
    const callbackStart = FEED.indexOf('const reportItemVisible = useCallback(');
    const callbackEnd = FEED.indexOf('}, [isAnonymous]);', callbackStart);
    expect(callbackStart, 'viewport impression callback not found').toBeGreaterThan(-1);
    expect(callbackEnd, 'viewport impression callback end not found').toBeGreaterThan(callbackStart);
    const callback = FEED.slice(callbackStart, callbackEnd);
    expect(callback).toContain('if (isAnonymous) return;');
    expect(callback).toContain("if (item.type === 'post')");
    expect(callback).toContain("recordImpressions('post', [item.id], 'home_feed')");
    expect(callback).toContain('reportPostView(item.id)');
    expect(callback).toContain("if (item.type === 'turismo_group') recordImpressions('story', (item.posts ?? []).map((story: any) => story.id), 'stories');");
    // Only the feed itself counts: a repeated lap (lib/feedLaps.ts) is not a new view.
    expect(FEED).toMatch(/<ViewportFeedItem\b[^>]*\bonVisible=\{\(\) => \{ if \(lap === 0\) reportItemVisible\(item\); \}\}/);
  });
});
