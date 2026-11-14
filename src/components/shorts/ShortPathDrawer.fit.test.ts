import { describe, expect, it } from 'vitest';
import { readSource } from '../../test/readSource';

describe('Short Path drawer — phone flush', () => {
  it('fills the phone height and kills the bottom corner radius on mobile', () => {
    const source = readSource('src/components/shorts/ShortPathDrawer.tsx');
    expect(source).toContain('h-[100dvh]');
    expect(source).toContain('max-h-[100dvh]');
    expect(source).toContain('!rounded-none');
    expect(source).toContain('sm:!rounded-l-[var(--ui-radius)]');
  });

  it('hides the Path list scrollbar on phone', () => {
    const source = readSource('src/components/shorts/ShortPathDrawer.tsx');
    expect(source).toContain('max-md:scrollbar-hide');
  });
});
