import { describe, expect, it } from 'vitest';
import { stuckScrollTop } from './stickyHold';

describe('stuckScrollTop', () => {
  it('a stuck bar: the scroll where it sticks, on the next whole pixel', () => {
    expect(stuckScrollTop(900, 622, 2.5)).toBe(620);
    expect(stuckScrollTop(5000, 300.2, 32)).toBe(269);
  });

  it('a bar that is not stuck (or only just reaching its place) moves nothing', () => {
    expect(stuckScrollTop(100, 622, 2.5)).toBeNull();
    expect(stuckScrollTop(619.5, 622, 2.5)).toBeNull();
  });
});
