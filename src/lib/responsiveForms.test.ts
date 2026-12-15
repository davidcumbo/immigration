import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';

const css = readSource('src/index.css');
const modal = readSource('src/components/ui/Modal.tsx');

describe('platform responsive form contract', () => {
  it('keeps every form bounded by the viewport', () => {
    expect(css).toContain('#root form {');
    expect(css).toContain('max-width: 100%');
    expect(css).toContain('min-width: 0');
  });

  it('stacks multi-column form grids only on very narrow screens', () => {
    expect(css).toContain('@media (max-width: 479px)');
    expect(css).toContain('[class~="grid-cols-2"]');
    expect(css).toContain('grid-template-columns: minmax(0, 1fr) !important');
  });

  it('protects very small phones from input zoom and horizontal clipping', () => {
    expect(css).toContain('@media (max-width: 359px)');
    // 16px times the member's text size (Acessibilidade: 1 or more), so never under the 16px iOS zooms below.
    expect(css).toContain('font-size: calc(1rem * var(--a11y-text, 1)) !important');
  });

  it('locks the page underneath the scroll lock, semantic modals and legacy form modals', () => {
    expect(css).toContain('html[data-scroll-locked],');
    expect(css).toContain('body[data-scroll-locked],');
    expect(css).toContain('html:has([aria-modal="true"]:not([aria-hidden="true"] *))');
    expect(css).toContain('body:has([aria-modal="true"]:not([aria-hidden="true"] *))');
    expect(css).toContain('html:has([class~="fixed"][class~="inset-0"][class*="z-"]:not([aria-hidden="true"]):not([aria-hidden="true"] *))');
    expect(css).toContain('body:has(.fixed.inset-0 form)');
    expect(css).toContain('overscroll-behavior: none');
    // A locked <body> clips, never hides: `hidden` made it a scroll box, and every sticky bar
    // re-anchored to it and jumped out of sight (the Home bar, 2026-10-24). <html> still hides.
    const bodyRule = css.slice(css.indexOf('body[data-scroll-locked],\nbody:has([aria-modal'));
    expect(bodyRule.slice(0, bodyRule.indexOf('}'))).toContain('overflow: clip;');
    // Never on role="dialog" alone (a non-modal dock froze every page), never via `no-nav`.
    expect(css).not.toMatch(/:has\(\[role="dialog"\]\)/);
    expect(css).not.toMatch(/body\.no-nav\s*\{[^}]*overflow/);
  });

  it('marks every full-screen Story viewer as an isolated modal surface', () => {
    // The stories page has no viewer of its own: it opens StoryLightbox (TurismoStories.test.tsx).
    for (const file of ['StoryLightbox.tsx', 'Stories.tsx']) {
      const source = readSource(`src/components/${file}`);
      expect(source).toContain('aria-modal="true"');
      expect(source).toContain('event.stopPropagation()');
      expect(source).toContain('overscroll-none');
    }
  });

  it('unifies field height, corners and keyboard focus', () => {
    // Same capsule as SearchField filled / surface.css --ui-input-* (38px × 999px).
    expect(css).toContain('min-height: var(--ui-input-height, 38px)');
    expect(css).toContain('border-radius: var(--ui-input-radius, 999px)');
    expect(css).toContain('outline: 2px solid var(--color-accent)');
  });

  it('uses a full-height mobile sheet of liquid glass with the round modal control', () => {
    expect(modal).toContain('ui-liquid-dialog ui-liquid-dialog--sheet');
    expect(modal).toContain('max-h-[100dvh]');
    expect(modal).toContain('pb-[max(14px,env(safe-area-inset-bottom))]');
    expect(modal).toContain('className="ui-control ui-control--liquid"');
  });

  it('keeps the Turismo cancel action icon-only, with its accessible name', () => {
    const composer = readSource('src/components/StoryComposer.tsx');
    expect(composer).toContain("aria-label={t('cancel')}");
    // The story editor's close is the disc on the photo (measured from the owner's reference, 2026-10-02).
    expect(composer).toContain('className="story-ed-disc ui-liquid ui-liquid--dark story-ed-close story-ed-chrome"');
    expect(composer).not.toContain('<span className="hidden sm:inline">{t(\'cancel\')}</span>');
  });
});
