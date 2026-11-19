import { describe, expect, it } from 'vitest';
import { readSource } from '../../test/readSource';

describe('Short Path drawer — phone flush', () => {
  it('stretches to the overlay edges with no bottom shell padding (no black gap)', () => {
    const source = readSource('src/components/shorts/ShortPathDrawer.tsx');
    expect(source).toContain('absolute inset-y-0 right-0 h-full');
    expect(source).toContain('!rounded-none');
    expect(source).toContain('sm:!rounded-l-[var(--ui-radius)]');
    expect(source).not.toContain("paddingBottom: 'env(safe-area-inset-bottom)'");
    expect(source).toContain('pb-[max(1.5rem,env(safe-area-inset-bottom))]');
    // surface.css caps .ui-liquid-dialog at 100dvh-24px unless h-full / max-h-* / h-[…] is set
    expect(source).toMatch(/h-full/);
  });

  it('never paints a Path list scrollbar (scrollbar-hide only, no custom-scrollbar)', () => {
    const source = readSource('src/components/shorts/ShortPathDrawer.tsx');
    expect(source).toContain('scrollbar-hide');
    expect(source).not.toMatch(/className="[^"]*custom-scrollbar/);
  });

  it('frosts the Short behind with the light guide backdrop, not a 70% black plate', () => {
    const source = readSource('src/components/shorts/ShortPathDrawer.tsx');
    expect(source).toContain('short-path-scrim');
    expect(source).not.toMatch(/short-path-scrim[^"]*bg-black\/70|bg-black\/70[^"]*short-path-scrim/);
    expect(source).not.toContain('className="absolute inset-0 bg-black/70"');
    const surface = readSource('src/components/ui/surface.css');
    expect(surface).toContain('body .short-path-scrim.absolute.inset-0:has(~ .ui-liquid-dialog)');
    expect(surface).toContain('blur(3px)');
  });
});
