import { describe, expect, it } from 'vitest';
import { DOUBLE_TAP_MS, isDoubleTap } from './doubleTap';
import { readSource } from '../test/readSource';

describe('isDoubleTap — two quick taps on the same spot like', () => {
  const first = { at: 1000, x: 100, y: 200 };

  it('is a double tap when the second comes quickly and close', () => {
    expect(isDoubleTap(first, { at: 1000 + DOUBLE_TAP_MS, x: 120, y: 210 })).toBe(true);
  });

  it('is not one without a first tap, too late, too far, or out of order', () => {
    expect(isDoubleTap(null, first)).toBe(false);
    expect(isDoubleTap(first, { at: 1001 + DOUBLE_TAP_MS, x: 100, y: 200 })).toBe(false);
    expect(isDoubleTap(first, { at: 1100, x: 200, y: 200 })).toBe(false);
    expect(isDoubleTap(first, { at: 900, x: 100, y: 200 })).toBe(false);
  });

  it('is wired on the post media and on the Short, never on their own controls', () => {
    // Media shell: double-tap on the face (photo/video keep flex-1; audio is flex-none).
    expect(readSource('src/components/PostCard.tsx')).toContain('onClick={likeByDoubleTap}');
    expect(readSource('src/components/PostCard.tsx')).toMatch(/className=\{cn\(\s*'relative overflow-hidden'/);
    expect(readSource('src/components/shorts/ShortCard.tsx')).toContain('onClick={onCardClick}');
    // The Short's pause target is the middle of the video: it still counts.
    expect(readSource('src/components/shorts/ShortPlayer.tsx')).toContain('data-double-tap');
    expect(readSource('src/lib/doubleTap.ts')).toContain('button:not([data-double-tap])');
  });
});
