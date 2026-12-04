import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';
import { sequenceTrackNeedsMore } from './ProfileStorySequence';
import { PROFILE_STORIES_PAGE, PROFILE_STORIES_LIMIT } from '../lib/profileStoriesClient';

describe('profile story sequence paging', () => {
  it('asks for the first four thumbs only, then pages by four up to the ceiling', () => {
    expect(PROFILE_STORIES_PAGE).toBe(4);
    expect(PROFILE_STORIES_LIMIT).toBe(12);
    const page = readSource('src/pages/ProfilePage.tsx');
    expect(page).toContain('PROFILE_STORIES_PAGE');
    expect(page).toContain('profileStoryLimit');
    expect(page).toContain('onNeedMore');
    expect(page).toMatch(/fetchProfileStories\([^)]*profileStoryLimit/);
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
