import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Mobile: opening a Business/Ads dialog must focus the panel shell, never an
 * input/textarea/select — otherwise the soft keyboard appears before a tap.
 * Footer actions use compact icon buttons on phones so Cancel is not clipped.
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

  it('keeps modal footer actions compact with icon buttons on phones', () => {
    for (const source of [biz, ads]) {
      expect(source).toContain('justify-end');
      expect(source).toContain('DialogCancelButton');
      expect(source).toContain('DialogPrimaryButton');
    }
    for (const css of [bizCss, adsCss]) {
      expect(css).toMatch(/:has\(> svg\):not\([^)]*keep-label\)[\s\S]*flex:\s*0 0 2\.375rem/);
      expect(css).toMatch(/min-width:\s*0/);
    }
  });

  it('pins the dialog to the visual viewport so the form title stays visible', () => {
    for (const source of [biz, ads]) {
      expect(source).toContain('bindModalKeyboardFit');
      expect(source).toContain('sticky top-0');
      expect(source).toMatch(/modal-head/);
    }
  });
});
