import { describe, expect, it } from 'vitest';
import { readSource } from '../../test/readSource';

// The viewfinder needs a live camera stream, which jsdom has no notion of, so the one rule
// that matters here is pinned on the markup: the preview is the whole recorded frame.
describe('the Shorts camera viewfinder', () => {
  it('shows the whole recorded frame — never cropped at the sides, exactly as viewers will see it', () => {
    const source = readSource('src/components/shorts/ShortCamera.tsx');
    const start = source.indexOf('<video');
    const video = source.slice(start, source.indexOf('/>', start));
    expect(start).toBeGreaterThan(-1);
    expect(video).toContain('object-contain');
    expect(video).not.toContain('object-cover');
  });
});
