import { describe, expect, it } from 'vitest';
import { readSource } from '../../test/readSource';

/**
 * Owner lock (2026-12-05): Create Post / liquid dialogs must never pan sideways.
 * A sticky bar that bled past the scrollport (+ missing portal/scroll-lock) let
 * the cover card slide off-centre on a phone.
 */
describe('liquid dialogs never pan horizontally', () => {
  it('CreatePostModal portals, locks scroll, clips x overflow, and matches sticky bleed to padding', () => {
    const source = readSource('src/components/CreatePostModal.tsx');
    expect(source).toContain("from 'react-dom'");
    expect(source).toContain('createPortal');
    expect(source).toContain("useScrollLock(true, 'CreatePostModal')");
    expect(source).toContain('overflow-x-hidden');
    expect(source).toContain('-mx-3 sm:-mx-5');
    expect(source).not.toContain('-mx-4 sm:-mx-5');
    expect(source).toMatch(/createPortal\([\s\S]*document\.body/);
  });

  it('PostEditModal and shared Modal clip horizontal overflow the same way', () => {
    const edit = readSource('src/components/PostEditModal.tsx');
    const modal = readSource('src/components/ui/Modal.tsx');
    expect(edit).toContain('createPortal');
    expect(edit).toContain("useScrollLock(true, 'PostEditModal')");
    expect(edit).toContain('overflow-x-hidden');
    expect(modal).toContain('overflow-x-hidden');
  });

  it('surface.css forbids sideways pan on every card and liquid-dialog overlay', () => {
    const css = readSource('src/components/ui/surface.css');
    expect(css).toMatch(/body \.fixed\.inset-0:has\(\.ui-liquid-dialog\)[\s\S]*?touch-action:\s*pan-y/);
    expect(css).toMatch(/body \.fixed\.inset-0:has\(\.ui-card\)[\s\S]*?touch-action:\s*pan-y/);
    expect(css).toMatch(/body \.ui-card,[\s\S]*?body \.ui-liquid-dialog,[\s\S]*?touch-action:\s*pan-y/);
    expect(css).toMatch(/body \.ui-liquid-dialog \.overflow-y-auto,[\s\S]*?overflow-x:\s*clip/);
    expect(css).toMatch(/overflow-y:\s*auto/);
    expect(css).toMatch(/\[class\*="overflow-y-auto"\]/);
  });
});
