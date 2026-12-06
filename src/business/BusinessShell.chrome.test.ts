/**
 * Locks: visão-geral shell topbar only on Overview; product pages keep rail;
 * immersive object pages hide both.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const shell = fs.readFileSync(path.join(process.cwd(), 'src/business/BusinessShell.tsx'), 'utf8');
const advocacia = fs.readFileSync(path.join(process.cwd(), 'src/business/advocacia/AdvocaciaShell.tsx'), 'utf8');
const ads = fs.readFileSync(path.join(process.cwd(), 'src/ads/AdsManagerShell.tsx'), 'utf8');

describe('Business / Ads page-only header chrome', () => {
  it('BusinessShell hides the visão-geral topbar off Overview and keeps rail except immersive', () => {
    expect(shell).toContain('hidesBusinessShellTopbar');
    expect(shell).toContain('hidesBusinessShellRail');
    expect(shell).toContain('business-shell-topbar');
    expect(shell).toContain('business-page-menu');
    expect(shell).toMatch(/!hideShellTopbar && \([\s\S]*business-shell-topbar/);
    expect(shell).toMatch(/!hideShellRail && <Rail/);
  });

  it('AdvocaciaShell owns its section tabs as page chrome', () => {
    expect(advocacia).toContain('AdvocaciaTabsNav');
    expect(advocacia).toContain('advocacia-page-header');
    expect(advocacia).toContain('advocacia-back-overview');
  });

  it('AdsManagerShell hides sticky header off Overview; sidebar only on immersive', () => {
    expect(ads).toContain('hidesAdsShellTopbar');
    expect(ads).toContain('hidesAdsShellSidebar');
    expect(ads).toContain('ads-shell-topbar');
    expect(ads).toContain('ads-page-menu');
    expect(ads).toMatch(/!hideShellSidebar && \([\s\S]*aside/);
  });
});
