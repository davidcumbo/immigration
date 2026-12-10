import { describe, expect, it } from 'vitest';
import { readSource } from '../../test/readSource';

describe('Shorts opens with one scroll authority', () => {
  const feed = readSource('src/components/shorts/ShortsFeed.tsx');

  it('scrolls instantly via scrollTop — never smooth scrollIntoView', () => {
    expect(feed).toContain('root.scrollTop = node.offsetTop - first.offsetTop');
    expect(feed).toContain("scrollIntoView({ behavior: 'auto', block: 'start' })");
    expect(feed).not.toMatch(/scrollIntoView\(\{\s*behavior:\s*['"]smooth['"]/);
  });

  it('keeps one active-card IntersectionObserver across timeline appends', () => {
    expect(feed).toContain('activeCardObserverRef');
    expect(feed).toContain('timelineRef');
  });
});
