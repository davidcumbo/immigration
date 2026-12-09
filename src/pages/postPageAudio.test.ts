import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';

/**
 * Opening a voice post from the profile grid (or any /post/:id link) must hand
 * `audio_url` to PostCard — otherwise the face is an empty tall 4:5 card.
 */
describe('PostPage maps audio_url for voice posts', () => {
  it('passes data.audio_url into the PostCard post shape', () => {
    const page = readSource('src/pages/PostPage.tsx');
    expect(page).toContain('audio_url: data.audio_url');
    expect(page).toContain('<PostCard post={post}');
  });

  it('passes audio_listens_count into the PostCard post shape', () => {
    const page = readSource('src/pages/PostPage.tsx');
    expect(page).toContain('audioListens: data.audio_listens_count || 0');
  });
});
