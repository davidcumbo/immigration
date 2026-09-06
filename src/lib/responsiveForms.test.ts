import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf8');
const modal = readFileSync(resolve(process.cwd(), 'src/components/ui/Modal.tsx'), 'utf8');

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
    expect(css).toContain('font-size: 1rem !important');
  });

  it('locks the page underneath semantic and legacy form modals', () => {
    expect(css).toContain('html:has([aria-modal="true"])');
    expect(css).toContain('body:has([aria-modal="true"])');
    expect(css).toContain('html:has([class~="fixed"][class~="inset-0"][class*="z-"])');
    expect(css).toContain('body:has(.fixed.inset-0 form)');
    expect(css).toContain('overscroll-behavior: none');
  });

  it('marks every full-screen Story viewer as an isolated modal surface', () => {
    for (const file of ['StoryLightbox.tsx', 'Stories.tsx', 'TurismoStories.tsx']) {
      const source = readFileSync(resolve(process.cwd(), `src/components/${file}`), 'utf8');
      expect(source).toContain('aria-modal="true"');
      expect(source).toContain('event.stopPropagation()');
      expect(source).toContain('overscroll-none');
    }
  });

  it('unifies field height, corners and keyboard focus', () => {
    expect(css).toContain('min-height: 2.5rem');
    expect(css).toContain('outline: 2px solid var(--color-accent)');
  });

  it('uses a full-height mobile sheet with compact modal controls', () => {
    expect(modal).toContain('max-h-[100dvh]');
    expect(modal).toContain('pb-[max(0.75rem,env(safe-area-inset-bottom))]');
    expect(modal).toContain('h-8 w-8');
  });

  it('keeps the Turismo cancel action icon-only on phones', () => {
    const composer = readFileSync(resolve(process.cwd(), 'src/components/StoryComposer.tsx'), 'utf8');
    expect(composer).toContain('<X size={16} className="sm:hidden" />');
    expect(composer).toContain('<span className="hidden sm:inline">{t(\'cancel\')}</span>');
  });
});
