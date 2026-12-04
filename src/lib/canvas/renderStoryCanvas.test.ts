/**
 * @vitest-environment jsdom
 */
import { describe, expect, it, vi } from 'vitest';
import { drawContain, drawReflectiveContain } from './renderStoryCanvas';

function fakeImage(width: number, height: number): HTMLImageElement {
  return { naturalWidth: width, naturalHeight: height } as HTMLImageElement;
}

describe('drawContain', () => {
  it('fits a larger photo inside the card without cropping', () => {
    const calls: unknown[][] = [];
    const context = {
      drawImage: (...args: unknown[]) => { calls.push(args); },
    } as unknown as CanvasRenderingContext2D;
    drawContain(context, fakeImage(2000, 2000), 1080, 1920);
    expect(calls).toHaveLength(1);
    const [, x, y, w, h] = calls[0] as [unknown, number, number, number, number];
    // Square into 9:16: limited by width → 1080×1080, centred vertically.
    expect(w).toBe(1080);
    expect(h).toBe(1080);
    expect(x).toBe(0);
    expect(y).toBe((1920 - 1080) / 2);
  });

  it('does not enlarge a small original past its natural size', () => {
    const calls: unknown[][] = [];
    const context = {
      drawImage: (...args: unknown[]) => { calls.push(args); },
    } as unknown as CanvasRenderingContext2D;
    drawContain(context, fakeImage(400, 300), 1080, 1920);
    const [, x, y, w, h] = calls[0] as [unknown, number, number, number, number];
    expect(w).toBe(400);
    expect(h).toBe(300);
    expect(x).toBe((1080 - 400) / 2);
    expect(y).toBe((1920 - 300) / 2);
  });
});

describe('drawReflectiveContain', () => {
  it('paints a blurred cover wash under the sharp contain photo', () => {
    const calls: unknown[][] = [];
    const context = {
      save: vi.fn(),
      restore: vi.fn(),
      filter: 'none',
      fillStyle: '',
      fillRect: vi.fn(),
      drawImage: (...args: unknown[]) => { calls.push(args); },
    } as unknown as CanvasRenderingContext2D;
    drawReflectiveContain(context, fakeImage(400, 300), 1080, 1920);
    expect(context.save).toHaveBeenCalled();
    expect(context.restore).toHaveBeenCalled();
    expect(context.fillRect).toHaveBeenCalledWith(0, 0, 1080, 1920);
    // Cover wash + sharp contain.
    expect(calls).toHaveLength(2);
    const [, , , sharpW, sharpH] = calls[1] as [unknown, number, number, number, number];
    expect(sharpW).toBe(400);
    expect(sharpH).toBe(300);
  });
});
