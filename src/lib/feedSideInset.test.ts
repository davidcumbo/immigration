import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';
import {
  FEED_SIDE_INSET_MX,
  FEED_SIDE_INSET_PX,
  FEED_SIDE_INSET_X,
  FEED_SUGGESTION_INSET_MX,
  FEED_SUGGESTION_INSET_PX,
  FEED_SUGGESTION_INSET_X,
} from './feedSideInset';

/**
 * Every Home feed surface that is not a full-bleed PostCard / Ad face must use
 * the shared side inset so discovery cards match Notifications spacing
 * (owner, 2026-12-06: "espaço dos cards de notificações").
 */
describe('feed side inset — same as Notifications cards', () => {
  it('exposes the 4px phone token used by NotificationsPage list (px-1), cleared on sm+', () => {
    expect(FEED_SIDE_INSET_PX).toBe(4);
    expect(FEED_SIDE_INSET_X).toBe('px-1 sm:px-0');
    expect(FEED_SIDE_INSET_MX).toBe('mx-1 sm:mx-0');
    const notif = readSource('src/pages/NotificationsPage.tsx');
    // Phone list gutter around the period ui-card; sm+ uses px-4 like the Home page.
    expect(notif).toContain('px-1 sm:px-4 md:px-0');
    expect(notif).toContain('ui-card divide-y divide-border');
  });

  it('exposes the 16px suggestion token matching Notifications page chrome (mx-4)', () => {
    expect(FEED_SUGGESTION_INSET_PX).toBe(16);
    expect(FEED_SUGGESTION_INSET_X).toBe('px-4 sm:px-0');
    expect(FEED_SUGGESTION_INSET_MX).toBe('mx-4 sm:mx-0');
    const notif = readSource('src/pages/NotificationsPage.tsx');
    expect(notif).toContain('mx-4 sm:mx-6');
  });

  it('wires community/people rails to the suggestion inset; other discovery to the 4px token', () => {
    for (const file of [
      'src/components/CommunitySuggestions.tsx',
      'src/components/PeopleSuggestions.tsx',
    ]) {
      const src = readSource(file);
      expect(src, file).toContain('FEED_SUGGESTION_INSET_X');
      expect(src, file).not.toMatch(/FEED_SIDE_INSET_(X|MX)/);
    }
    const files = [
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
    // Help is a horizontal rail of separate cards (not one PostCarousel shell).
    const help = readSource('src/components/CommunityHelpFeedCard.tsx');
    expect(help).toContain('FEED_SIDE_INSET_X');
    expect(help).toContain('snap-x');
    expect(help).not.toMatch(/from ['"]\.\/PostCarousel['"]/);
  });

  it('inventories every Feed.tsx draw path against an inset policy', () => {
    const feed = readSource('src/components/Feed.tsx');
    // Full-bleed media twins (outer edge = list edge after HOME_FEED_LAYOUT.list -mx-1).
    expect(feed).toContain('PostCard');
    expect(feed).toContain('AdFeedCard');
    // Bordered / rail discovery — FEED_SIDE_INSET (4px = Notifications card gutter).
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

  it('keeps event and places CSS on the same 4px rail inset', () => {
    const events = readSource('src/components/eventFeed.css');
    const places = readSource('src/components/placesToVisitFeed.css');
    expect(events).toMatch(/\.event-feed-rail \{[^}]*padding:\s*0 4px 0\.25rem/);
    expect(places).toMatch(/\.places-for-you-rail \{[^}]*padding:\s*0 4px 0\.25rem/);
    expect(events).toMatch(/\.event-feed-header \{[^}]*padding:\s*0 4px/);
    expect(places).toMatch(/\.places-for-you-title \{[^}]*padding:\s*0 4px/);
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
    // cards re-apply the Notifications 4px gutter instead.
    const post = readSource('src/components/PostCard.tsx');
    const ad = readSource('src/components/AdFeedCard.tsx');
    expect(post).not.toContain('FEED_SIDE_INSET');
    expect(ad).not.toContain('FEED_SIDE_INSET');
    expect(post).toContain('feed-post-face');
    expect(ad).toContain('ui-card--flush');
  });
});
