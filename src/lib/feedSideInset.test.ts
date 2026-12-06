import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';
import { FEED_SIDE_INSET_MX, FEED_SIDE_INSET_PX, FEED_SIDE_INSET_X } from './feedSideInset';

/**
 * Every Home feed surface that is not a full-bleed PostCard / Ad face must use
 * the shared side inset so discovery cards match PostCard content padding
 * (owner, 2026-12-06).
 */
describe('feed side inset — same as PostCard content edge', () => {
  it('exposes the 14px token used by PostCard content and --ui-radius', () => {
    expect(FEED_SIDE_INSET_PX).toBe(14);
    expect(FEED_SIDE_INSET_X).toBe('px-[14px]');
    expect(FEED_SIDE_INSET_MX).toBe('mx-[14px]');
    const surface = readSource('src/components/ui/surface.css');
    expect(surface).toMatch(/--ui-radius:\s*14px/);
    const post = readSource('src/components/PostCard.tsx');
    expect(post).toContain('px-[14px]');
  });

  it('wires suggestion rails, help, explorers, topics, stories, Shorts and polls to the token', () => {
    const files = [
      'src/components/CommunitySuggestions.tsx',
      'src/components/PeopleSuggestions.tsx',
      'src/components/CommunityHelpFeedCard.tsx',
      'src/components/ViralExplorersFeedCard.tsx',
      'src/components/GroupTopicFeedCard.tsx',
      'src/components/TurismoFeedCard.tsx',
      'src/components/shorts/ViralShortsRow.tsx',
      'src/components/PollFeedCard.tsx',
    ];
    for (const file of files) {
      const src = readSource(file);
      expect(src, file).toContain('feedSideInset');
      expect(src, file).toMatch(/FEED_SIDE_INSET_(X|MX)/);
    }
  });

  it('inventories every Feed.tsx draw path against an inset policy', () => {
    const feed = readSource('src/components/Feed.tsx');
    // Full-bleed media twins (outer edge = list edge after HOME_FEED_LAYOUT.list -mx-1).
    expect(feed).toContain('PostCard');
    expect(feed).toContain('AdFeedCard');
    // Bordered / rail discovery — must use FEED_SIDE_INSET (14px = PostCard content).
    expect(feed).toContain('PollFeedCard');
    expect(feed).toContain('CommunitySuggestions');
    expect(feed).toContain('PeopleSuggestions');
    expect(feed).toContain('GroupTopicFeedCard');
    expect(feed).toContain('ViralExplorersFeedCard');
    expect(feed).toContain('PlacesToVisitFeedCard');
    expect(feed).toContain('ViralShortsRow');
    expect(feed).toContain('TurismoFeedCard');
    expect(feed).toContain('EventFeedCard');
    expect(feed).toContain('CommunityHelpFeedCard');
  });

  it('keeps event and places CSS on the same 14px rail inset', () => {
    const events = readSource('src/components/eventFeed.css');
    const places = readSource('src/components/placesToVisitFeed.css');
    expect(events).toMatch(/\.event-feed-rail \{[^}]*padding:\s*0 14px 0\.25rem/);
    expect(places).toMatch(/\.places-for-you-rail \{[^}]*padding:\s*0 14px 0\.25rem/);
  });

  it('Feed.tsx still draws every discovery kind that must honour the inset', () => {
    const feed = readSource('src/components/Feed.tsx');
    for (const type of [
      'community_suggestions',
      'people_suggestions',
      'group_topic',
      'viral_explorers',
      'places_to_visit',
      'viral_shorts',
      'turismo_group',
      'event_group',
      'help_request_group',
      'post',
      'ad',
    ]) {
      expect(feed).toContain(`'${type}'`);
    }
  });

  it('keeps full-bleed PostCard and Ad faces (no discovery side inset on the media shell)', () => {
    // Their outer edge is the list edge (HOME_FEED_LAYOUT.list -mx-1). Discovery
    // cards inset to the PostCard *content* padding instead.
    const post = readSource('src/components/PostCard.tsx');
    const ad = readSource('src/components/AdFeedCard.tsx');
    expect(post).not.toContain('FEED_SIDE_INSET');
    expect(ad).not.toContain('FEED_SIDE_INSET');
    expect(post).toContain('feed-post-face');
    expect(ad).toContain('ui-card--flush');
  });
});
