// Words written on a photo stay light in every look (Escuro, Claro, Pink, Preto e branco): the photo
// and its dark scrim do not change with the look, so the theme's text colour — dark in Claro and
// Pink — must never reach them. The owner's screenshot (2026-11-07): a post cover's title, "VISITE
// ANGOLA", dark on the photo in Claro.
//
// Two rules outside Tailwind's layers outweigh a plain `text-white`: `.ui-row-title` (surface.css)
// and `#root main :where(h1…h6)` (index.css) both paint `var(--color-foreground)`. Words over a photo
// that carry one of them need `!text-white`.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(path, 'utf8');

describe('words over a photo do not follow the look', () => {
  it('a post cover\'s title is white in every look', () => {
    const cover = read('src/components/PostCoverView.tsx');
    expect(cover).toMatch(/<p className="ui-row-title !text-white [^"]*">\s*\{title\}/);
  });

  it('the journey card\'s panel is a dark veil with white words, not a card inside a card', () => {
    const card = read('src/components/TurismoJourneyFeedCard.tsx');
    const start = card.indexOf('<div data-always-dark');
    expect(start).toBeGreaterThan(0);
    const panel = card.slice(start, card.indexOf('{journey.objective}”', start));
    expect(panel).toMatch(/bg-black\/\d+/);
    expect(panel).not.toMatch(/\bui-card\b|bg-background|text-foreground|text-accent\b/);
    expect(panel).toContain('ui-row-title !text-white');
  });

  it('a blog article\'s title on its cover photo is white in every look', () => {
    const blog = read('src/pages/BlogPage.tsx');
    const cover = blog.slice(blog.indexOf('id="blog-reader-cover"'), blog.indexOf('</h1>', blog.indexOf('id="blog-reader-cover"')));
    expect(cover).toMatch(/<h1 className="[^"]*!text-white[^"]*">/);
    expect(cover).not.toContain('text-foreground');
  });

  it('the publicity tiles and viewer write white on their photos', () => {
    const stories = read('src/components/Stories.tsx');
    expect(stories).toContain('<p className="text-xs font-semibold text-white leading-tight line-clamp-2">');
    expect(stories).toContain('<p className="text-white text-sm mb-6 font-medium line-clamp-3">');
    expect(stories).not.toMatch(/text-foreground\/(40|60)/);
  });

  it('the two rules that outweigh text-white are still the ones this file guards against', () => {
    expect(read('src/components/ui/surface.css')).toMatch(/\.ui-row-title \{\s*color: var\(--color-foreground\);/);
    expect(read('src/index.css')).toMatch(/#root main :where\(h1, h2, h3, h4, h5, h6\) \{[^}]*color: var\(--color-foreground\);/);
  });
});
