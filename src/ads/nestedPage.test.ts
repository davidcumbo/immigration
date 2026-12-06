import { describe, expect, it } from 'vitest';
import { isAdsNestedPage } from './nestedPage';

describe('isAdsNestedPage', () => {
  it('hides shell chrome on campaign object pages', () => {
    expect(isAdsNestedPage('/campaigns/new')).toBe(true);
    expect(isAdsNestedPage('/campaigns/c1')).toBe(true);
    expect(isAdsNestedPage('/campaigns/c1/edit')).toBe(true);
  });

  it('keeps shell chrome on lists and hubs', () => {
    expect(isAdsNestedPage('/')).toBe(false);
    expect(isAdsNestedPage('/campaigns')).toBe(false);
    expect(isAdsNestedPage('/billing')).toBe(false);
    expect(isAdsNestedPage('/ad-sets')).toBe(false);
  });
});
