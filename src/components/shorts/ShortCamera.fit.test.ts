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

  it('draws the thirds grid over the recorded frame, not over the black bands around it', () => {
    const source = readSource('src/components/shorts/ShortCamera.tsx');
    // The camera's frame size is kept from the stream...
    expect(source).toContain('onLoadedMetadata');
    expect(source).toMatch(/setFrame\(w > 0 && h > 0 \? \{ w, h \} : null\)/);
    // ...the viewfinder is a size container, and the grid is the same contain box as the video.
    expect(source).toContain('[container-type:size]');
    const start = source.indexOf('data-testid="short-camera-grid"');
    const grid = source.slice(source.lastIndexOf('{grid && (', start), start);
    expect(grid).toContain('width: `min(100cqw, calc(100cqh * ${gridFrame.w} / ${gridFrame.h}))`');
    expect(grid).toContain('aspectRatio: `${gridFrame.w} / ${gridFrame.h}`');
    expect(grid).toContain('left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2');
    // A browser without container units (iOS before 16) keeps the old whole-viewfinder grid.
    expect(source).toContain("CSS.supports('width', '1cqw')");
    expect(source).toContain('const gridFrame = CONTAINER_UNITS ? frame : null;');
  });
});
