import { describe, expect, it } from 'vitest';
import { adForFeedSlot, FEED_AD_DISPLAY } from './feedAds';
import { adMatchesViewer } from './adsRelevance';
import type { Advertisement } from './adsRelevance';

function ad(overrides: Partial<Advertisement> = {}): Advertisement {
  return {
    id: 'base',
    type: 'image',
    title: null,
    content: null,
    image_url: null,
    link_url: null,
    code_ref: null,
    cta_label: null,
    display_seconds: null,
    placement: 'feed',
    target_continent: null,
    target_country: null,
    target_group_id: null,
    created_at: '2026-08-01T00:00:00Z',
    ...overrides,
  };
}

describe('adForFeedSlot', () => {
  const ads = [ad({ id: 'a' }), ad({ id: 'b' }), ad({ id: 'c' })];

  it('never places a slot at or before the very first item', () => {
    expect(adForFeedSlot(ads, 0)).toBeUndefined();
    for (let count = 1; count < FEED_AD_DISPLAY.everyNthItem; count++) {
      expect(adForFeedSlot(ads, count)).toBeUndefined();
    }
  });

  it('places the first slot right after the Nth real item', () => {
    expect(adForFeedSlot(ads, FEED_AD_DISPLAY.everyNthItem)?.id).toBe('a');
  });

  it('cycles through the ad pool on each subsequent slot', () => {
    const n = FEED_AD_DISPLAY.everyNthItem;
    expect(adForFeedSlot(ads, n * 2)?.id).toBe('b');
    expect(adForFeedSlot(ads, n * 3)?.id).toBe('c');
    // Pool has 3 ads; the 4th slot wraps back to the first.
    expect(adForFeedSlot(ads, n * 4)?.id).toBe('a');
  });

  it('returns undefined for a count between slots', () => {
    expect(adForFeedSlot(ads, FEED_AD_DISPLAY.everyNthItem + 1)).toBeUndefined();
  });

  it('returns undefined when there is no ad inventory at all', () => {
    expect(adForFeedSlot([], FEED_AD_DISPLAY.everyNthItem)).toBeUndefined();
  });

  it('is deterministic — the same count always yields the same ad', () => {
    const n = FEED_AD_DISPLAY.everyNthItem * 2;
    expect(adForFeedSlot(ads, n)?.id).toBe(adForFeedSlot(ads, n)?.id);
  });
});

describe('adMatchesViewer', () => {
  it('matches everyone when the ad has no targeting at all', () => {
    expect(adMatchesViewer(ad(), null, null)).toBe(true);
    expect(adMatchesViewer(ad(), 'Europa', 'Portugal')).toBe(true);
  });

  it('rejects a viewer outside the targeted country', () => {
    expect(adMatchesViewer(ad({ target_country: 'Portugal' }), 'Europa', 'Brasil')).toBe(false);
  });

  it('accepts a viewer inside the targeted country', () => {
    expect(adMatchesViewer(ad({ target_country: 'Portugal' }), 'Europa', 'Portugal')).toBe(true);
  });

  it('rejects a viewer with no profile country when the ad targets one', () => {
    expect(adMatchesViewer(ad({ target_country: 'Portugal' }), null, null)).toBe(false);
  });

  it('rejects a viewer outside the targeted continent even if the country is unset', () => {
    expect(adMatchesViewer(ad({ target_continent: 'Europa' }), 'América', 'Brasil')).toBe(false);
  });
});
