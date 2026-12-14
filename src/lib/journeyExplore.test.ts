import { describe, expect, it } from 'vitest';
import { JOURNEY_EXPLORE_LINKS, JOURNEY_LIBRARY_TOOL_TABS, journeyTabForSurface } from './journeyExplore';
import { JOURNEY_TABS } from './journeyTabs';

describe('journeyExplore', () => {
  it('points every explore shortcut at an existing App path', () => {
    expect(JOURNEY_EXPLORE_LINKS.map((link) => link.path)).toEqual([
      '/turismo',
      '/accommodations',
      '/jobs',
      '/specialists',
      '/services',
      '/eventos',
      '/my-groups',
      '/community',
      '/education',
      '/market',
      '/reservations',
    ]);
  });

  it('maps Muse bottom surfaces onto journey tabs without inventing routes', () => {
    expect(journeyTabForSurface('chat')).toBe('overview');
    expect(journeyTabForSurface('documents')).toBe('documents');
    expect(journeyTabForSurface('ideas')).toBe('planning');
    expect(journeyTabForSurface('goals')).toBe('relocation');
    expect(journeyTabForSurface('library')).toBeNull();
  });

  it('keeps every non-overview journey tab reachable from Library / bottom nav', () => {
    const nonOverview = JOURNEY_TABS.filter((tab) => tab !== 'overview');
    expect([...JOURNEY_LIBRARY_TOOL_TABS].sort()).toEqual([...nonOverview].sort());
  });
});
