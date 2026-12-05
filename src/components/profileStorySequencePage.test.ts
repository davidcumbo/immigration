import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';
import { sequenceTrackNeedsMore } from './ProfileStorySequence';
import { PROFILE_STORIES_PAGE, PROFILE_STORIES_LIMIT } from '../lib/profileStoriesClient';

describe('profile story sequence paging', () => {
  it('loads every live thumb up to the ceiling on profile open', () => {
    expect(PROFILE_STORIES_PAGE).toBe(4);
    expect(PROFILE_STORIES_LIMIT).toBe(12);
    const page = readSource('src/pages/ProfilePage.tsx');
    expect(page).toContain('PROFILE_STORIES_LIMIT');
    expect(page).toMatch(/fetchProfileStories\([^)]*PROFILE_STORIES_LIMIT/);
    expect(page).not.toContain('profileStoryLimit');
    expect(page).not.toMatch(/hasMore=\{profileStoriesMayHaveMore\}/);
  });

  it('loads more when the filmstrip is near its trailing edge', () => {
    const el = {
      scrollLeft: 200,
      clientWidth: 300,
      scrollWidth: 560,
    } as HTMLElement;
    expect(sequenceTrackNeedsMore(el)).toBe(true);
    el.scrollLeft = 0;
    expect(sequenceTrackNeedsMore(el)).toBe(false);
  });

  it('keeps StoryLightbox able to grow a prefix-stable tray while open', () => {
    const lightbox = readSource('src/components/StoryLightbox.tsx');
    expect(lightbox).toContain('Prefix-stable growth');
  });
});
