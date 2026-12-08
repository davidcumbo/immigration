import { describe, expect, it } from 'vitest';
import {
  hidesAdsShellSidebar,
  hidesAdsShellTopbar,
  isAdsImmersivePage,
  isAdsOverviewPath,
} from './nestedPage';

describe('Ads shell chrome', () => {
  it('keeps the sticky shell header only on Overview', () => {
    expect(isAdsOverviewPath('/')).toBe(true);
    expect(hidesAdsShellTopbar('/')).toBe(false);
    expect(hidesAdsShellTopbar('/campaigns')).toBe(true);
    expect(hidesAdsShellTopbar('/billing')).toBe(true);
    expect(hidesAdsShellTopbar('/ad-sets')).toBe(true);
    expect(hidesAdsShellTopbar('/reports')).toBe(true);
  });

  it('hides sidebar and header on immersive campaign pages', () => {
    expect(isAdsImmersivePage('/campaigns/new')).toBe(true);
    expect(isAdsImmersivePage('/campaigns/c1')).toBe(true);
    expect(isAdsImmersivePage('/campaigns/c1/edit')).toBe(true);
    expect(hidesAdsShellTopbar('/campaigns/c1')).toBe(true);
    expect(hidesAdsShellSidebar('/campaigns/c1')).toBe(true);
  });

  it('keeps the sidebar on product lists without the sticky header', () => {
    expect(isAdsImmersivePage('/campaigns')).toBe(false);
    expect(isAdsImmersivePage('/billing')).toBe(false);
    expect(hidesAdsShellSidebar('/campaigns')).toBe(false);
    expect(hidesAdsShellSidebar('/')).toBe(false);
  });
});
