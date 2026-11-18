import { describe, expect, it } from 'vitest';
import { liftFade, tipFromLift } from './CoverflowGallery';

describe('coverflow swipe-up tip', () => {
  it('tips the circle onto its back as the finger lifts it', () => {
    expect(tipFromLift(0, 80)).toBe(0);
    expect(tipFromLift(-40, 80)).toBe(44);
    expect(tipFromLift(-80, 80)).toBe(88);
    expect(tipFromLift(-200, 80)).toBe(88);
  });

  it('fades the tipped circle so the next story can take its place', () => {
    expect(liftFade(0, 80)).toBe(1);
    expect(liftFade(-38, 80)).toBeCloseTo(0.5, 1);
    expect(liftFade(-80, 80)).toBe(0);
  });
});
