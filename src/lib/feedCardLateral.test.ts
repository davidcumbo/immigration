import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = process.cwd();
const read = (rel: string) => readFileSync(path.join(root, rel), 'utf8');

/**
 * Phone Home feed: non-post cards must approach the side edge the same way
 * PostCard does (HOME_FEED_LAYOUT.list `-mx-1` cancels page `px-1` → flush).
 * Rails must not add their own 12–16px side padding on mobile.
 */
describe('feed card lateral inset matches posts on phone', () => {
  it('event and places rails have no mobile side padding', () => {
    const events = read('src/components/eventFeed.css');
    const places = read('src/components/placesToVisitFeed.css');
    expect(events).toMatch(/\.event-feed-rail \{[^}]*padding:\s*0 0 0\.25rem/);
    expect(events).not.toMatch(/\.event-feed-rail \{[^}]*padding:\s*0 1rem/);
    expect(places).toMatch(/\.places-for-you-rail \{[^}]*padding:\s*0 0 0\.25rem/);
    expect(places).not.toMatch(/\.places-for-you-rail \{[^}]*padding:\s*0 1rem/);
  });

  it('turismo story strip stays edge-aligned; suggestion rails match PostCard 14px inset', () => {
    const turismo = read('src/components/TurismoFeedCard.tsx');
    expect(turismo).toContain('overflow-x-auto overscroll-x-contain"');
    expect(turismo).not.toMatch(/overflow-x-auto overscroll-x-contain px-2/);
    const community = read('src/components/CommunitySuggestions.tsx');
    const people = read('src/components/PeopleSuggestions.tsx');
    expect(community).toContain('suggestion-rail');
    // Suggestion cards must not kiss the screen edge — PostCard content uses px-[14px].
    expect(community).toContain('px-[14px] pb-1');
    expect(community).not.toContain('px-0 pb-1');
    expect(people).toContain('px-[14px] pb-1');
    expect(people).not.toContain('px-0 pb-1');
  });

  it('community help cards use the same 14px side inset', () => {
    const help = read('src/components/CommunityHelpFeedCard.tsx');
    expect(help).toContain('mx-[14px]');
  });

  it('feed list still cancels the page gutter so posts stay edge-aligned', () => {
    const shell = read('src/components/HomeFeedShell.tsx');
    expect(shell).toContain("page: 'max-w-6xl mx-auto px-1 sm:px-4");
    expect(shell).toContain("list: '-mx-1 flex min-w-0 flex-col gap-[14px]");
  });

  it('event detail cancels the shell gutter on phone so cards match feed posts', () => {
    const css = read('src/pages/eventDetail.css');
    expect(css).toMatch(/\.ev-detail \{[^}]*margin-inline:\s*calc\(-1 \* var\(--ui-gutter/);
    expect(css).not.toMatch(/\.ev-detail \{[^}]*padding:\s*0\.5rem 1rem 2rem/);
    expect(css).toMatch(/\.ev-detail \{[^}]*padding:\s*0\.5rem 0 2rem/);
  });
});
