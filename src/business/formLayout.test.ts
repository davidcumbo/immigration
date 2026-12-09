import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Business and Ads ship their own CSS (never social index.css). Forms, cards
 * and fields must stay inside the viewport — equal widths, no sideways pan.
 */
describe('Business and Ads form / card / field layout', () => {
  const bizCss = fs.readFileSync(path.join(process.cwd(), 'src/business/business.css'), 'utf8');
  const adsCss = fs.readFileSync(path.join(process.cwd(), 'src/ads/ads.css'), 'utf8');
  const bizUi = fs.readFileSync(path.join(process.cwd(), 'src/business/ui.tsx'), 'utf8');
  const adsUi = fs.readFileSync(path.join(process.cwd(), 'src/ads/ui.tsx'), 'utf8');
  const caseForm = fs.readFileSync(path.join(process.cwd(), 'src/business/relocation/shared.tsx'), 'utf8');

  it('constrains every form and control to the column', () => {
    for (const css of [bizCss, adsCss]) {
      expect(css).toContain('#root form');
      expect(css).toMatch(/#root form[\s\S]*max-width:\s*100%/);
      expect(css).toMatch(/:where\(fieldset, input, textarea, select, button\)[\s\S]*min-width:\s*0/);
      expect(css).toMatch(/:where\(\.grid, \.flex\) > \*[\s\S]*min-width:\s*0/);
    }
  });

  it('keeps selects from stretching past long option labels', () => {
    for (const css of [bizCss, adsCss]) {
      expect(css).toMatch(/-select \{[\s\S]*text-overflow:\s*ellipsis/);
      expect(css).toMatch(/-select \{[\s\S]*min-width:\s*0|min-width:\s*0[\s\S]*-select/);
      expect(css).toContain('max-width: 100%');
    }
  });

  it('blocks horizontal pan inside modal bodies', () => {
    for (const css of [bizCss, adsCss]) {
      expect(css).toMatch(/modal-body \{[\s\S]*overflow-x:\s*clip/);
      expect(css).toMatch(/modal-body \{[\s\S]*touch-action:\s*pan-y/);
      expect(css).toMatch(/modal-body \{[\s\S]*overscroll-behavior-x:\s*none/);
    }
  });

  it('locks every vertical Tailwind scrollport against sideways pan', () => {
    for (const css of [bizCss, adsCss]) {
      expect(css).toMatch(/\[class\*="overflow-y-auto"\]/);
      expect(css).toMatch(/\[class\*="overflow-y-scroll"\]/);
      expect(css).toMatch(/\[class~="overflow-auto"\]/);
      expect(css).toMatch(/overflow-x:\s*clip/);
      expect(css).toMatch(/\[class\*="snap-x"\]/);
    }
  });

  it('stacks multi-column form grids on phones', () => {
    for (const css of [bizCss, adsCss]) {
      expect(css).toContain('@media (max-width: 639px)');
      expect(css).toContain('[class~="grid-cols-2"]');
      expect(css).toContain('grid-template-columns: minmax(0, 1fr) !important');
    }
  });

  it('gives Field wrappers a bounded column class', () => {
    expect(bizUi).toContain('biz-field min-w-0 max-w-full');
    expect(adsUi).toContain('ads-field min-w-0 max-w-full');
  });

  it('keeps the relocation case form single-column on phones with equal fields', () => {
    expect(caseForm).toContain('w-full min-w-0 max-w-full');
    expect(caseForm).toContain('grid-cols-1');
    expect(caseForm).toContain('min-w-0 grid-cols-1');
  });
});
