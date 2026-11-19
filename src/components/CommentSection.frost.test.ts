import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';

describe('Comment sheet — media frost', () => {
  it('uses the same iOS folder frost as Paths, floating with all four corners', () => {
    const source = readSource('src/components/CommentSection.tsx');
    expect(source).toContain('media-frost-scrim');
    expect(source).toContain('media-frost-panel');
    expect(source).toContain('ui-liquid--dark');
    expect(source).toContain('mb-[max(12px,env(safe-area-inset-bottom))]');
    expect(source).not.toMatch(/className="[^"]*bg-black\/70/);
    const surface = readSource('src/components/ui/surface.css');
    expect(surface).toContain(':is(.short-path-panel, .media-frost-panel).ui-liquid-dialog');
    expect(surface).toContain(':is(.short-path-scrim, .media-frost-scrim)');
    expect(surface).toContain('--media-frost-radius: 38px');
    expect(surface).toContain('var(--lg-contour)');
    expect(surface).toContain('--color-surface-2: #3a3a3c');
    expect(surface).not.toMatch(/media-frost-panel\.ui-liquid-dialog\.ui-liquid-dialog--sheet \{[^}]*0 0;/);
  });
});
