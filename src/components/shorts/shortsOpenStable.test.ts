import { describe, expect, it } from 'vitest';
import { readSource } from '../../test/readSource';

describe('Shorts opens with one scroll authority', () => {
  const feed = readSource('src/components/shorts/ShortsFeed.tsx');

  it('scrolls instantly via scrollTop only — never scrollIntoView', () => {
    expect(feed).toContain('root.scrollTop = node.offsetTop - first.offsetTop');
    expect(feed).not.toMatch(/scrollIntoView\(/);
  });

  it('keeps one active-card IntersectionObserver across timeline appends', () => {
    expect(feed).toContain('activeCardObserverRef');
    expect(feed).toContain('timelineRef');
  });
});
