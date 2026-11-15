import { describe, expect, it, vi } from 'vitest';

vi.mock('../supabase', () => ({ supabase: { auth: { getSession: vi.fn() } } }));

import { DEFAULT_DELIVERY_CONFIG, parseAdInventory, parseAdUnit } from './inventory';
import { isKnownMinor, viewerLanguages } from './viewerSignals';

/**
 * The inventory is third-party content arriving through a cache. Anything that is not exactly what
 * the database promises is dropped, never rendered — these are the shapes that must not get through.
 */

const UNIT_ID = '11111111-1111-4111-8111-111111111111';
const SET_ID = '22222222-2222-4222-8222-222222222222';
const ACCOUNT_ID = '33333333-3333-4333-8333-333333333333';

function rawUnit(overrides: Record<string, unknown> = {}) {
  return {
    id: UNIT_ID,
    ad_set_id: SET_ID,
    advertiser: {
      id: ACCOUNT_ID,
      name: 'Escola Lisboa',
      verified: true,
      avatarUrl: null,
      pageId: null,
      messageUserId: null,
    },
    format: 'IMAGE',
    headline: 'Estude em Lisboa',
    body: 'Cursos de português',
    cta: 'APPLY_NOW',
    destination_url: 'https://www.escola.example/cursos',
    destination_host: 'something-else.example',
    image: { url: `/media/ads/${ACCOUNT_ID}/44444444-4444-4444-8444-444444444444.webp`, width: 1080, height: 1350 },
    video: null,
    placements: ['FEED', 'STORIES', 'NOT_A_PLACEMENT'],
    billing_event: 'CPM',
    bid_cents: 500,
    frequency_cap_per_day: 3,
    targeting: { destinations: ['pt', 'ES', 'xx1'], viewer_countries: [], languages: ['PT', 'en'], contexts: ['STUDY_ABROAD'] },
    high_risk: true,
    preview: false,
    created_at: '2026-10-03T10:00:00Z',
    ...overrides,
  };
}

describe('parseAdUnit', () => {
  it('turns a valid unit into the client shape, normalising the codes', () => {
    const unit = parseAdUnit(rawUnit(), false)!;
    expect(unit).toMatchObject({
      id: UNIT_ID,
      adSetId: SET_ID,
      advertiser: {
      id: ACCOUNT_ID,
      name: 'Escola Lisboa',
      verified: true,
      avatarUrl: null,
      pageId: null,
      messageUserId: null,
    },
      cta: 'APPLY_NOW',
      placements: ['FEED', 'STORIES'],
      billingEvent: 'CPM',
      bidCents: 500,
      frequencyCapPerDay: 3,
      highRisk: true,
      targeting: { destinations: ['PT', 'ES'], viewerCountries: [], languages: ['pt', 'en'], contexts: ['STUDY_ABROAD'] },
    });
  });

  it('shows the host the link really goes to, not a stored label', () => {
    expect(parseAdUnit(rawUnit(), false)?.destinationHost).toBe('escola.example');
  });

  it('takes a same-origin advertiser avatar and drops anything else', () => {
    const ok = '/media/avatars/82123539-0d8b-4d3c-8e2d-18cd590bda44/ac943839-fd1a-4534-a371-5265c3597613.jpg';
    expect(parseAdUnit(rawUnit({
      advertiser: { id: ACCOUNT_ID, name: 'Escola Lisboa', verified: true, avatar_url: ok },
    }), false)?.advertiser.avatarUrl).toBe(ok);
    expect(parseAdUnit(rawUnit({
      advertiser: { id: ACCOUNT_ID, name: 'Escola Lisboa', verified: true, avatar_url: 'https://evil.example/a.jpg' },
    }), false)?.advertiser.avatarUrl).toBeNull();
  });

  it('keeps the linked page owner for SEND_MESSAGE and drops forged ids', () => {
    const pageId = '55555555-5555-4555-8555-555555555555';
    const ownerId = '66666666-6666-4666-8666-666666666666';
    const parsed = parseAdUnit(rawUnit({
      advertiser: {
        id: ACCOUNT_ID,
        name: 'Escola Lisboa',
        verified: true,
        avatar_url: null,
        page_id: pageId,
        message_user_id: ownerId,
      },
      placements: ['NOTIFICATIONS', 'FEED'],
    }), false);
    expect(parsed?.advertiser.pageId).toBe(pageId);
    expect(parsed?.advertiser.messageUserId).toBe(ownerId);
    expect(parsed?.placements).toEqual(['NOTIFICATIONS', 'FEED']);
    expect(parseAdUnit(rawUnit({
      advertiser: {
        id: ACCOUNT_ID,
        name: 'Escola Lisboa',
        verified: true,
        page_id: 'not-a-uuid',
        message_user_id: 'also-bad',
      },
    }), false)?.advertiser).toMatchObject({ pageId: null, messageUserId: null });
  });

  it('drops a unit whose link is not a safe https address', () => {
    for (const destination_url of ['http://escola.example', 'javascript:alert(1)', 'https://user:pw@escola.example', '//escola.example', null]) {
      expect(parseAdUnit(rawUnit({ destination_url }), false), String(destination_url)).toBeNull();
    }
  });

  it('drops a unit whose image is not a same-origin ad media path', () => {
    for (const url of [
      'https://evil.example/a.jpg',
      '/media/avatars/x.jpg',
      '/media/ads/../../private/x.jpg',
      '/media/ads/acc/x.svg',
      'javascript:alert(1)',
    ]) {
      expect(parseAdUnit(rawUnit({ image: { url, width: 1, height: 1 } }), false), url).toBeNull();
    }
    expect(parseAdUnit(rawUnit({ image: null }), false)).toBeNull();
  });

  it('drops malformed ids, formats, CTAs, placements and bids', () => {
    expect(parseAdUnit(rawUnit({ id: 'not-a-uuid' }), false)).toBeNull();
    expect(parseAdUnit(rawUnit({ ad_set_id: 42 }), false)).toBeNull();
    expect(parseAdUnit(rawUnit({ format: 'CAROUSEL' }), false)).toBeNull();
    // A video ad with no clip is not drawn from its leftover image either.
    expect(parseAdUnit(rawUnit({ format: 'VIDEO' }), false)).toBeNull();
    expect(parseAdUnit(rawUnit({ cta: 'CLICK_HERE_NOW' }), false)).toBeNull();
    expect(parseAdUnit(rawUnit({ placements: ['NOWHERE'] }), false)).toBeNull();
    expect(parseAdUnit(rawUnit({ billing_event: 'CPA' }), false)).toBeNull();
    expect(parseAdUnit(rawUnit({ bid_cents: 0 }), false)).toBeNull();
    expect(parseAdUnit(rawUnit({ headline: '   ' }), false)).toBeNull();
    expect(parseAdUnit(rawUnit({ headline: 'x'.repeat(61) }), false)).toBeNull();
    expect(parseAdUnit(rawUnit({ advertiser: { name: '' } }), false)).toBeNull();
  });

  describe('video ads', () => {
    const clip = `/media/ads/${ACCOUNT_ID}/55555555-5555-4555-8555-555555555555.mp4`;
    const poster = `/media/ads/${ACCOUNT_ID}/66666666-6666-4666-8666-666666666666.jpg`;
    const videoUnit = (video: Record<string, unknown> | null) =>
      rawUnit({ format: 'VIDEO', image: null, video, placements: ['FEED', 'SHORTS'] });

    it('takes the clip and draws its poster wherever a still is shown', () => {
      const unit = parseAdUnit(videoUnit({ url: clip, poster, width: 720, height: 1280, duration_ms: 15000 }), false)!;
      expect(unit.format).toBe('VIDEO');
      expect(unit.video).toEqual({ url: clip, poster, width: 720, height: 1280, durationMs: 15000 });
      expect(unit.image).toEqual({ url: poster, width: 720, height: 1280 });
      expect(unit.placements).toEqual(['FEED', 'SHORTS']);
    });

    it('drops a video whose clip or poster is not a same-origin ad media path', () => {
      for (const [url, still] of [
        ['https://evil.example/a.mp4', poster],
        ['/media/ads/../../private/a.mp4', poster],
        [`/media/ads/${ACCOUNT_ID}/a.mov`, poster],
        ['javascript:alert(1)', poster],
        [clip, 'https://evil.example/p.jpg'],
        [clip, `/media/ads/${ACCOUNT_ID}/p.mp4`],
        [clip, `/media/ads/${ACCOUNT_ID}/p.svg`],
      ]) {
        expect(parseAdUnit(videoUnit({ url, poster: still, width: 720, height: 1280, duration_ms: 15000 }), false), `${url} ${still}`).toBeNull();
      }
    });

    it('drops a video with no poster or a duration that is not a real one', () => {
      expect(parseAdUnit(videoUnit({ url: clip, width: 720, height: 1280, duration_ms: 15000 }), false)).toBeNull();
      for (const duration_ms of [0, -1, 1.5, 10_000_000, '15000', null]) {
        expect(parseAdUnit(videoUnit({ url: clip, poster, width: 720, height: 1280, duration_ms }), false), String(duration_ms)).toBeNull();
      }
    });

    it('never treats an image ad as a video', () => {
      const unit = parseAdUnit(rawUnit({ video: { url: clip, poster, width: 720, height: 1280, duration_ms: 15000 } }), false)!;
      expect(unit.format).toBe('IMAGE');
      expect(unit.video).toBeNull();
    });
  });

  it('marks a unit as a preview only inside a preview inventory', () => {
    expect(parseAdUnit(rawUnit({ preview: true }), false)?.preview).toBe(false);
    expect(parseAdUnit(rawUnit({ preview: true }), true)?.preview).toBe(true);
  });
});

describe('parseAdInventory', () => {
  it('accepts the v2 envelope, drops bad units and duplicates, and keeps the rest', () => {
    const inventory = parseAdInventory({
      version: 2,
      generated_at: '2026-10-04T10:00:00Z',
      preview: false,
      config: { feed_spacing_min: 6, feed_spacing_max: 4, max_ads_per_day: 20, contexts: [{ code: 'FLIGHTS', high_risk: false, panfilo: true }, { code: 'bad code' }] },
      units: [rawUnit(), rawUnit(), rawUnit({ id: 'nope' })],
    })!;
    expect(inventory.units).toHaveLength(1);
    // A max under the min is lifted to the min instead of breaking the spacing.
    expect(inventory.config.feedSpacingMin).toBe(6);
    expect(inventory.config.feedSpacingMax).toBe(6);
    expect(inventory.config.maxAdsPerDay).toBe(20);
    expect(inventory.config.maxAdsPerSession).toBe(DEFAULT_DELIVERY_CONFIG.maxAdsPerSession);
    expect(inventory.config.contexts).toEqual([{ code: 'FLIGHTS', highRisk: false, panfilo: true }]);
  });

  it('refuses anything that is not the v2 envelope', () => {
    expect(parseAdInventory([])).toBeNull();
    expect(parseAdInventory({ version: 1, units: [] })).toBeNull();
    expect(parseAdInventory({ version: 2 })).toBeNull();
    expect(parseAdInventory(null)).toBeNull();
  });
});

describe('reader signals', () => {
  const now = Date.parse('2026-10-04T12:00:00Z');

  it('knows a minor only from a real birth date', () => {
    expect(isKnownMinor('2010-05-01', now)).toBe(true);
    expect(isKnownMinor('2008-10-04', now)).toBe(false); // 18 today
    expect(isKnownMinor('2008-10-05', now)).toBe(true); // 18 tomorrow
    expect(isKnownMinor(null, now)).toBe(false);
    expect(isKnownMinor('not a date', now)).toBe(false);
  });

  it('lists the app language first, then the profile languages, as ISO codes, once each', () => {
    expect(viewerLanguages('pt', {
      preferred_language: 'en',
      language: 'pt',
      spoken_languages: ['Português', 'Mandarim', 'Klingon', 'Inglês'],
    })).toEqual(['pt', 'en', 'zh']);
    expect(viewerLanguages('fr', null)).toEqual(['fr']);
  });
});
