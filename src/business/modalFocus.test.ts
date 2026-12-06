import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Mobile: opening a Business/Ads dialog must focus the panel shell, never an
 * input/textarea/select — otherwise the soft keyboard appears before a tap.
 * Footer actions stack on narrow screens so Cancel is not clipped off-screen.
 */
describe('Business and Ads modal focus / footer', () => {
  const biz = fs.readFileSync(path.join(process.cwd(), 'src/business/ui.tsx'), 'utf8');
  const ads = fs.readFileSync(path.join(process.cwd(), 'src/ads/ui.tsx'), 'utf8');
  const bizCss = fs.readFileSync(path.join(process.cwd(), 'src/business/business.css'), 'utf8');
  const adsCss = fs.readFileSync(path.join(process.cwd(), 'src/ads/ads.css'), 'utf8');

  it('focuses the dialog panel instead of the second focusable (the field)', () => {
    for (const source of [biz, ads]) {
      expect(source).toContain('panel.current?.focus({ preventScroll: true })');
      expect(source).not.toMatch(/focusables\(\)\s*\[\s*1\s*\]/);
    }
  });

  it('blurs any focused control inside the panel on close', () => {
    for (const source of [biz, ads]) {
      expect(source).toContain('panel.current?.contains(active)');
      expect(source).toContain('active.blur()');
    }
  });

  it('stacks modal footer buttons on phone widths', () => {
    for (const source of [biz, ads]) {
      expect(source).toContain('flex-col');
      expect(source).toContain('sm:flex-row');
    }
    for (const css of [bizCss, adsCss]) {
      expect(css).toMatch(/modal-footer[\s\S]*width:\s*100%/);
      expect(css).toMatch(/min-width:\s*0/);
    }
  });
});
