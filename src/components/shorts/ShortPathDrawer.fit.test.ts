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

  it('never paints a Path list scrollbar (scrollbar-hide only, no custom-scrollbar)', () => {
    const source = readSource('src/components/shorts/ShortPathDrawer.tsx');
    expect(source).toContain('scrollbar-hide');
    expect(source).not.toMatch(/className="[^"]*custom-scrollbar/);
  });
});
