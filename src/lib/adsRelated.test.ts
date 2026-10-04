import { describe, expect, it } from 'vitest';
import {
  AD_RELATEDNESS_WEIGHTS,
  adAdvertiserHost,
  adKeywords,
  adMatchesViewer,
  rankRelatedAds,
  scoreAdRelatedness,
} from './adsRelevance';
import type { Advertisement } from './adsRelevance';

/**
 * The related-ads sidebar on an ad's detail page ranks the live inventory against the ad
 * being viewed. The ranking is pure, so it is asserted directly here rather than through
 * the component — what matters is that the ORDER is defensible, not that a card renders.
 */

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
    placement: 'shorts',
    target_continent: null,
    target_country: null,
    target_group_id: null,
    created_at: '2026-08-01T00:00:00Z',
    ...overrides,
  };
}

describe('adKeywords', () => {
  it('strips accents so an accented word matches its unaccented spelling', () => {
    expect(adKeywords({ title: 'Saúde Capilar', content: null })).toContain('saude');
  });

  it('drops stopwords and anything shorter than four characters', () => {
    const words = adKeywords({ title: 'O melhor para a sua viagem', content: null });
    expect(words.has('melhor')).toBe(false);
    expect(words.has('para')).toBe(false);
    expect(words.has('sua')).toBe(false);
    expect(words.has('viagem')).toBe(true);
  });

  it('reads the body as well as the title', () => {
    expect(adKeywords({ title: 'Oferta', content: 'transplante capilar' })).toContain('transplante');
  });
});

describe('adAdvertiserHost', () => {
  it('normalizes away www so the same company is recognised', () => {
    expect(adAdvertiserHost({ link_url: 'https://www.insparya.pt/clinica' })).toBe('insparya.pt');
    expect(adAdvertiserHost({ link_url: 'https://insparya.pt' })).toBe('insparya.pt');
  });

  it('returns null for a missing or unparseable link rather than throwing', () => {
    expect(adAdvertiserHost({ link_url: null })).toBeNull();
    expect(adAdvertiserHost({ link_url: 'not a url' })).toBeNull();
    expect(adAdvertiserHost({ link_url: '   ' })).toBeNull();
  });
});

describe('scoreAdRelatedness', () => {
  it('scores the same advertiser above any single other signal', () => {
    const current = ad({ link_url: 'https://acme.com/a', target_country: 'Portugal' });
    const sameCompany = ad({ id: 'x', link_url: 'https://acme.com/b' });
    const sameCountry = ad({ id: 'y', target_country: 'Portugal' });

    expect(scoreAdRelatedness(current, sameCompany)).toBeGreaterThan(
      scoreAdRelatedness(current, sameCountry)
    );
  });

  it('does not treat two nulls as a shared trait', () => {
    // Both have no country, no continent, no group. The only points either may collect are
    // placement/type/untargeted-reach — never the geo or group weights.
    const score = scoreAdRelatedness(ad(), ad({ id: 'other' }));
    const ceiling =
      AD_RELATEDNESS_WEIGHTS.samePlacement +
      AD_RELATEDNESS_WEIGHTS.sameType +
      AD_RELATEDNESS_WEIGHTS.untargetedReach;
    expect(score).toBe(ceiling);
  });

  it('caps how far shared wording alone can carry a candidate', () => {
    const words = 'transplante capilar clinica lisboa porto coimbra faro braga';
    const current = ad({ content: words });
    const wordy = ad({ id: 'wordy', content: words, placement: 'cover', type: 'text' });

    // Eight words overlap; only maxKeywordMatches of them may count.
    expect(scoreAdRelatedness(current, wordy)).toBe(
      AD_RELATEDNESS_WEIGHTS.maxKeywordMatches * AD_RELATEDNESS_WEIGHTS.sharedKeyword +
        AD_RELATEDNESS_WEIGHTS.untargetedReach
    );
  });

  it('gives an unrelated, fully targeted candidate nothing', () => {
    const current = ad({ target_country: 'Portugal', placement: 'shorts', type: 'image' });
    const unrelated = ad({ id: 'u', target_country: 'Brasil', placement: 'cover', type: 'text' });
    expect(scoreAdRelatedness(current, unrelated)).toBe(0);
  });
});

describe('rankRelatedAds', () => {
  const current = ad({
    id: 'current',
    title: 'Transplante capilar',
    link_url: 'https://insparya.pt/oferta',
    target_country: 'Portugal',
    target_continent: 'Europa',
  });

  it('never includes the ad being viewed', () => {
    const ranked = rankRelatedAds(current, [current, ad({ id: 'other' })]);
    expect(ranked.map((entry) => entry.id)).not.toContain('current');
  });

  it('puts the same advertiser first', () => {
    const ranked = rankRelatedAds(current, [
      ad({ id: 'far', target_country: 'Brasil', placement: 'cover' }),
      ad({ id: 'geo', target_country: 'Portugal' }),
      ad({ id: 'company', link_url: 'https://www.insparya.pt/outra' }),
    ]);
    expect(ranked[0].id).toBe('company');
  });

  it('breaks ties on recency', () => {
    const ranked = rankRelatedAds(current, [
      ad({ id: 'older', target_country: 'Portugal', created_at: '2026-01-01T00:00:00Z' }),
      ad({ id: 'newer', target_country: 'Portugal', created_at: '2026-08-20T00:00:00Z' }),
    ]);
    expect(ranked.map((entry) => entry.id)).toEqual(['newer', 'older']);
  });

  it('honours the limit', () => {
    const pool = Array.from({ length: 12 }, (_, index) => ad({ id: `ad-${index}` }));
    expect(rankRelatedAds(current, pool, 4)).toHaveLength(4);
  });

  it('returns an empty list when the pool holds nothing else', () => {
    expect(rankRelatedAds(current, [current])).toEqual([]);
  });

  it('survives rows with a null created_at instead of ordering them randomly', () => {
    const ranked = rankRelatedAds(current, [
      ad({ id: 'nodate', target_country: 'Portugal', created_at: null }),
      ad({ id: 'dated', target_country: 'Portugal', created_at: '2026-08-20T00:00:00Z' }),
    ]);
    expect(ranked).toHaveLength(2);
    expect(ranked[0].id).toBe('dated');
  });
});

// The legacy Shorts overlay's matcher (shortsAds.ts), kept until that system is retired. HIMMIH
// Ads delivery v2 targets by ISO codes in src/lib/ads/targeting.ts instead.
describe('adMatchesViewer (legacy Shorts ads)', () => {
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
