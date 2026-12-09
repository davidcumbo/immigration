import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';

describe('Route scroll restore settles instead of chasing frames', () => {
  const source = readSource('src/components/RouteScrollRestoration.tsx');

  it('stops when height plateaus, not a fixed 12-frame yank', () => {
    expect(source).toContain('stableFrames');
    expect(source).toContain('stableFrames < 3');
    expect(source).not.toMatch(/frame < 12 && target\.y > maxY/);
  });
});
