import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';

const COVERFLOW = readSource('src/components/StoriesCoverflow.tsx');

describe('Home stories strip preview performance', () => {
  it('organic slide src uses avatar_url, not story media_url', () => {
    expect(COVERFLOW).toMatch(/src:\s*story\.avatar_url/);
    expect(COVERFLOW).not.toMatch(/src:\s*story\.media_url/);
  });

  it('does not warm canvas full-tier shards before the lightbox opens', () => {
    expect(COVERFLOW).not.toContain('warmCanvasEntries');
  });

  it('disables coverflow opening-image preload on the strip', () => {
    expect(COVERFLOW).toContain('preloadOpening={false}');
  });
});

describe('sequential story image cards stay on media_url (unchanged by strip preview)', () => {
  it('profile filmstrip still paints story media, not only the avatar', () => {
    const sequence = readSource('src/components/ProfileStorySequence.tsx');
    expect(sequence).toContain('mediaSrc(story.media_url)');
  });

  it('feed author story carousel still paints story media', () => {
    const feed = readSource('src/components/TurismoFeedCard.tsx');
    expect(feed).toContain('mediaSrc(post.media_url)');
  });
});
