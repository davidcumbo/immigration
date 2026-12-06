import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/** Phone menu drawers: shortcuts rail + standalone rows + chevron footer (Business and Ads). */
describe('Business and Ads menu sheet', () => {
  const bizShell = fs.readFileSync(path.join(process.cwd(), 'src/business/BusinessShell.tsx'), 'utf8');
  const adsShell = fs.readFileSync(path.join(process.cwd(), 'src/ads/AdsManagerShell.tsx'), 'utf8');
  const bizCss = fs.readFileSync(path.join(process.cwd(), 'src/business/business.css'), 'utf8');
  const adsCss = fs.readFileSync(path.join(process.cwd(), 'src/ads/ads.css'), 'utf8');

  it('draws a shortcuts rail, standalone tool rows, see-more, and chevron footer', () => {
    expect(bizShell).toContain('PhoneMenuBody');
    expect(bizShell).toContain('biz-menu-shortcuts');
    expect(bizShell).toContain('biz-menu-see-more');
    expect(bizShell).toContain('biz-nav-link--chevron');
    expect(bizShell).toContain('nav.yourShortcuts');
    expect(bizShell).toMatch(/const tools = \[\.\.\.primary, \.\.\.staff\]/);
    expect(adsShell).toContain('PhoneMenuBody');
    expect(adsShell).toContain('ads-menu-shortcuts');
    expect(adsShell).toContain('ads-menu-see-more');
    expect(adsShell).toContain('ads-nav-link--chevron');
    // Ads: campaign tools are full rows; business section feeds the shortcut tiles.
    expect(adsShell).toMatch(/shortcuts = group\('business'\)/);
    expect(adsShell).toMatch(/tools = \[\.\.\.group\('primary'\)/);
  });

  it('styles shortcut tiles and full-width standalone rows', () => {
    for (const css of [bizCss, adsCss]) {
      expect(css).toMatch(/menu-shortcuts \{[\s\S]*overflow-x:\s*auto/);
      expect(css).toMatch(/menu-shortcut-face \{[\s\S]*border-radius:\s*14px/);
      expect(css).toMatch(/nav-link--sheet \{[\s\S]*border-radius:\s*12px/);
      expect(css).toMatch(/nav-link--sheet \{[\s\S]*background:\s*var\(--(?:biz|ads)-surface-2\)/);
    }
  });

  it('lets the dialog body scroll the whole menu instead of compressing groups', () => {
    expect(bizShell).toContain('PhoneMenuBody');
    expect(bizShell).not.toMatch(/biz-menu-sheet[^"]*h-full[^"]*overflow-y-auto/);
    expect(adsShell).toContain('PhoneMenuBody');
    expect(adsShell).not.toMatch(/ads-menu-sheet flex min-h-0 flex-1/);
  });
});
