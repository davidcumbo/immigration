import { describe, expect, it } from 'vitest';
import { readSource } from '../../test/readSource';

describe('Short Path drawer — phone flush', () => {
  it('stretches to the overlay edges with no bottom shell padding (no black gap)', () => {
    const source = readSource('src/components/shorts/ShortPathDrawer.tsx');
    expect(source).toContain('absolute inset-y-0 right-0 h-full');
    expect(source).toContain('!rounded-none');
    expect(source).toContain('sm:!rounded-l-[var(--media-frost-radius,38px)]');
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

  it('uses iOS folder glass: large radius, rim contour, heavy frost, dark ink', () => {
    const source = readSource('src/components/shorts/ShortPathDrawer.tsx');
    expect(source).toContain('short-path-scrim');
    expect(source).toContain('short-path-panel');
    expect(source).toContain('ui-liquid--dark');
    expect(source).not.toContain('className="absolute inset-0 bg-black/70"');
    const surface = readSource('src/components/ui/surface.css');
    expect(surface).toContain(':is(.short-path-panel, .media-frost-panel).ui-liquid-dialog');
    expect(surface).toContain('--media-frost-radius: 38px');
    expect(surface).toContain('color-mix(in srgb, #ffffff 22%, transparent)');
    expect(surface).toMatch(/:is\(\.short-path-panel, \.media-frost-panel\)\.ui-liquid-dialog \{[^}]*blur\(28px\) saturate\(1\.8\)/);
    expect(surface).toContain('var(--lg-contour)');
    expect(surface).toContain('0.5px solid rgba(255, 255, 255, 0.38)');
    expect(surface).toContain('--color-foreground: #ffffff');
    expect(surface).toContain('--color-surface-2: #3a3a3c');
    expect(surface).toContain('--lg-disc: rgba(255, 255, 255, 0.28)');
    expect(surface).toContain(':is(.ui-control, .ui-pill)');
    expect(surface).toContain('.ui-row-thumb');
    expect(surface).toContain('img');
  });
});
