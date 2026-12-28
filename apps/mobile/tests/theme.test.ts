import { describe, expect, it } from 'vitest';
import { colors, touchTarget, typeScale } from '../src/theme';

describe('theme', () => {
  it('keeps the immitrip brand tokens', () => {
    expect(colors.accent).toBe('#1D9BF0');
    expect(colors.hashtag).toBe('#F06AA8');
    expect(colors.background).toBe('#000000');
    expect(colors.error).toBe('#C81E1E');
  });

  it('keeps touch targets at 48pt or more', () => {
    expect(touchTarget).toBeGreaterThanOrEqual(48);
  });

  it('keeps the web type scale', () => {
    expect(typeScale.body).toBe(16);
    expect(typeScale.meta).toBe(12);
    expect(typeScale.pageTitle).toBe(28);
  });
});
