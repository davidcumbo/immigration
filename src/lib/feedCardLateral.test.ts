import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = process.cwd();
const read = (rel: string) => readFileSync(path.join(root, rel), 'utf8');

/**
 * Phone Home feed: discovery rails/cards share the Notifications list card
 * gutter (`px-1` / 4px via `lib/feedSideInset.ts`). Full-bleed post/ad media
 * stay edge-aligned via HOME_FEED_LAYOUT.list `-mx-1`.
 */
describe('feed card lateral inset matches notifications on phone', () => {
  it('event and places rails use 4px side inset', () => {
    const events = read('src/components/eventFeed.css');
    const places = read('src/components/placesToVisitFeed.css');
    expect(events).toMatch(/\.event-feed-rail \{[^}]*padding:\s*0 4px 0\.25rem/);
    expect(places).toMatch(/\.places-for-you-rail \{[^}]*padding:\s*0 4px 0\.25rem/);
  });

  it('community/people suggestion rails use the 16px Notifications chrome inset', () => {
    const community = read('src/components/CommunitySuggestions.tsx');
    const people = read('src/components/PeopleSuggestions.tsx');
    const inset = read('src/lib/feedSideInset.ts');
    expect(community).toContain('FEED_SUGGESTION_INSET_X');
    expect(people).toContain('FEED_SUGGESTION_INSET_X');
    expect(inset).toContain("FEED_SUGGESTION_INSET_X = 'px-4 sm:px-0'");
    expect(community).not.toContain('px-0 pb-1');
    expect(people).not.toContain('px-0 pb-1');
  });

  it('help, explorers and polls use the shared 4px feed side inset token', () => {
    const help = read('src/components/CommunityHelpFeedCard.tsx');
    expect(help).toContain('FEED_SIDE_INSET_X');
    expect(help).toContain('snap-x');
    expect(help).not.toMatch(/from ['"]\.\/PostCarousel['"]/);
    const explorers = read('src/components/ViralExplorersFeedCard.tsx');
    expect(explorers).toContain('FEED_SIDE_INSET_MX');
    expect(explorers).toContain('FEED_SIDE_INSET_X');
    const poll = read('src/components/PollFeedCard.tsx');
    expect(poll).toContain('FEED_SIDE_INSET_MX');
  });

  it('Notifications page chrome keeps mx-4 that suggestion rails mirror', () => {
    const notif = read('src/pages/NotificationsPage.tsx');
    expect(notif).toContain('mx-4 sm:mx-6');
  });

  it('feed list still cancels the page gutter so posts stay edge-aligned', () => {
    const shell = read('src/components/HomeFeedShell.tsx');
    expect(shell).toContain("page: 'home-feed-page max-w-6xl mx-auto px-1 sm:px-4 pb-4 pt-0");
    expect(shell).toContain("list: '-mx-1 flex min-w-0 flex-col gap-[14px]");
  });

  it('Notifications list keeps the same phone card gutter the feed token mirrors', () => {
    const notif = read('src/pages/NotificationsPage.tsx');
    expect(notif).toContain('px-1 sm:px-4 md:px-0');
  });

  it('event detail cancels the shell gutter on phone so cards match feed posts', () => {
    const css = read('src/pages/eventDetail.css');
    expect(css).toMatch(/\.ev-detail \{[^}]*margin-inline:\s*calc\(-1 \* var\(--ui-gutter/);
    expect(css).not.toMatch(/\.ev-detail \{[^}]*padding:\s*0\.5rem 1rem 2rem/);
    expect(css).toMatch(/\.ev-detail \{[^}]*padding:\s*0\.5rem 0 2rem/);
  });
});
