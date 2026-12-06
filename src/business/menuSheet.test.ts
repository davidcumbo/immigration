import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/** Phone menu drawers use grouped cards with icon discs — Business and Ads. */
describe('Business and Ads menu sheet', () => {
  const bizShell = fs.readFileSync(path.join(process.cwd(), 'src/business/BusinessShell.tsx'), 'utf8');
  const adsShell = fs.readFileSync(path.join(process.cwd(), 'src/ads/AdsManagerShell.tsx'), 'utf8');
  const bizCss = fs.readFileSync(path.join(process.cwd(), 'src/business/business.css'), 'utf8');
  const adsCss = fs.readFileSync(path.join(process.cwd(), 'src/ads/ads.css'), 'utf8');

  it('draws drawer links inside titled menu groups with sheet icon tiles', () => {
    expect(bizShell).toContain('biz-menu-group');
    expect(bizShell).toContain('biz-nav-link--sheet');
    expect(bizShell).toContain('biz-nav-icon');
    expect(bizShell).toContain('nav.section.organization');
    expect(bizShell).toContain('DrawerShortcuts');
    expect(adsShell).toContain('ads-menu-group');
    expect(adsShell).toContain('ads-nav-link--sheet');
    expect(adsShell).toContain('sheet');
  });

  it('styles menu groups as rounded cards with active icon discs', () => {
    for (const css of [bizCss, adsCss]) {
      expect(css).toMatch(/menu-group \{[\s\S]*border-radius:\s*18px/);
      expect(css).toMatch(/menu-group \{[\s\S]*flex-shrink:\s*0/);
      expect(css).toMatch(/nav-link--sheet \{[\s\S]*height:\s*2\.85rem/);
      expect(css).toMatch(/nav-icon \{[\s\S]*border-radius:\s*999px/);
      expect(css).toMatch(/nav-link--sheet\.active[\s\S]*nav-icon[\s\S]*accent/);
    }
  });

  it('lets the dialog body scroll the whole menu instead of compressing groups', () => {
    expect(bizShell).toContain('biz-menu-sheet flex flex-col gap-3');
    expect(bizShell).not.toMatch(/biz-menu-sheet[^"]*h-full[^"]*overflow-y-auto/);
    expect(bizShell).not.toMatch(/NavSections[\s\S]{0,200}flex-1[\s\S]{0,80}overflow-y-auto/);
    expect(adsShell).toContain('ads-menu-sheet flex flex-col');
    expect(adsShell).not.toMatch(/ads-menu-sheet flex min-h-0 flex-1/);
  });
});
