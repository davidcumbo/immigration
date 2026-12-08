import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/** Surfaces that previously squeezed copy beside Accept / Edit / Unlink / Mark Done. */
const STACKED = [
  'src/business/Invitations.tsx',
  'src/business/partners/PartnerReview.tsx',
  'src/business/partners/PartnersHome.tsx',
  'src/business/pages/Members.tsx',
  'src/business/pages/GetStarted.tsx',
  'src/business/pages/OrganizationSettings.tsx',
  'src/business/pages/Admin.tsx',
  'src/business/adsProduct/AdsHome.tsx',
  'src/business/plans/AdminPlans.tsx',
  'src/business/panfilo/AdminPanfilo.tsx',
  'src/business/market/MarketHome.tsx',
  'src/business/market/OrderView.tsx',
  'src/business/relocation/RelocationCase.tsx',
  'src/ads/pages/GetStarted.tsx',
  'src/ads/pages/Overview.tsx',
] as const;

describe('HIMMIH Business + Ads action rows stack under copy', () => {
  it('keeps biz-action-row / ads-action-row on every previously cramped list surface', () => {
    for (const relative of STACKED) {
      const source = readFileSync(new URL(`../../${relative}`, import.meta.url), 'utf8');
      const stacked = source.includes('biz-action-row') || source.includes('ads-action-row');
      expect(stacked, `${relative} must use biz-action-row or ads-action-row`).toBe(true);
    }
  });

  it('defines the shared column helpers', () => {
    const biz = readFileSync(new URL('./business.css', import.meta.url), 'utf8');
    const ads = readFileSync(new URL('../ads/ads.css', import.meta.url), 'utf8');
    expect(biz).toMatch(/\.biz-action-row\s*\{[^}]*flex-direction:\s*column/s);
    expect(ads).toMatch(/\.ads-action-row\s*\{[^}]*flex-direction:\s*column/s);
  });
});
