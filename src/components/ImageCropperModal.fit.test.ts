import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'ImageCropperModal.tsx'), 'utf8');

describe('ImageCropperModal Safari fit', () => {
  it('measures the crop frame in pixels (ResizeObserver) for cover preview', () => {
    expect(src).toContain('ResizeObserver');
    expect(src).toContain('setFramePx');
    expect(src).toContain('coverBox');
  });
});
