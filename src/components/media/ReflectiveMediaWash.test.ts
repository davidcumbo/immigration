import { describe, expect, it } from 'vitest';
import { containedMediaLayout } from './ReflectiveMediaWash';

describe('containedMediaLayout', () => {
  it('letterboxes a wide image in a tall frame (gaps top and bottom)', () => {
    const layout = containedMediaLayout(390, 780, 1200, 600);
    expect(layout.letterbox).toBe(true);
    expect(layout.width).toBe(390);
    expect(layout.height).toBe(195);
    expect(layout.left).toBe(0);
    expect(layout.top).toBe((780 - 195) / 2);
  });

  it('does not letterbox a tall image (side gutters only)', () => {
    const layout = containedMediaLayout(390, 780, 600, 1200);
    expect(layout.letterbox).toBe(false);
    expect(layout.height).toBe(780);
    expect(layout.width).toBe(390);
    expect(layout.top).toBe(0);
  });

  it('does not letterbox an exact fit', () => {
    const layout = containedMediaLayout(390, 780, 390, 780);
    expect(layout.letterbox).toBe(false);
    expect(layout.width).toBe(390);
    expect(layout.height).toBe(780);
    expect(layout.top).toBe(0);
    expect(layout.left).toBe(0);
  });

  it('refuses non-positive sizes', () => {
    expect(containedMediaLayout(0, 100, 50, 50).letterbox).toBe(false);
    expect(containedMediaLayout(100, 100, 0, 50).width).toBe(0);
  });

  it('does not upscale a small original (matches sharp story media)', () => {
    const layout = containedMediaLayout(390, 780, 200, 100);
    expect(layout.width).toBe(200);
    expect(layout.height).toBe(100);
    expect(layout.letterbox).toBe(false);
    expect(layout.left).toBe(95);
  });
});

