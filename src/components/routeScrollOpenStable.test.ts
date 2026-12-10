import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';

describe('Route scroll restore settles instead of chasing frames', () => {
  const source = readSource('src/components/RouteScrollRestoration.tsx');

  it('stops when height plateaus, with a tight frame ceiling', () => {
    expect(source).toContain('stableFrames');
    expect(source).toContain('frame < 12 && stableFrames < 2');
    expect(source).not.toMatch(/frame < 20 && stableFrames < 3/);
  });
});
