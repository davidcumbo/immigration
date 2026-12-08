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