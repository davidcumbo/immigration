import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  fetchPublicAccommodation,
  fetchPublicBlogPost,
  fetchPublicEvent,
  fetchPublicJob,
  fetchPublicSpecialistProfile,
} from './publicSeoDetail';

/**
 * Client-side fetchers for the five public SEO detail endpoints. The contract that matters
 * here: never throw, treat a 404 (hidden or absent — indistinguishable, see the Worker's own
 * tests) as `null`, and never attach a caller identity to a request whose whole point is being
 * identical for every visitor.
 */

afterEach(() => vi.unstubAllGlobals());

describe.each([
  // A profile id or a legacy page id: the same path either way, the Worker resolves it. `v=2`
  // names the envelope's shape in the address, so the edge never answers it with an older row.
  ['specialist', () => fetchPublicSpecialistProfile('u-1'), '/api/public/specialist?id=u-1&v=2'],
  ['blog article', () => fetchPublicBlogPost('moving-to-portugal'), '/api/public/blog?slug=moving-to-portugal'],
  ['job', () => fetchPublicJob('j-1'), '/api/public/job?id=j-1'],
  ['accommodation', () => fetchPublicAccommodation('a-1'), '/api/public/accommodation?id=a-1'],
  ['event', () => fetchPublicEvent('e-1'), '/api/public/event?id=e-1'],
] as const)('%s detail fetcher', (_label, callFetcher, expectedPath) => {
  it('calls the expected public path with no Authorization header', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    await callFetcher();

    expect(fetchMock).toHaveBeenCalledWith(expectedPath);
    // Called with the URL only, no init object — so no headers of any kind.
    expect(fetchMock.mock.calls[0]).toHaveLength(1);
  });

  it('returns null, not an error, for a 404 (hidden or absent — same response either way)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('not found', { status: 404 })));
    await expect(callFetcher()).resolves.toBeNull();
  });

  it('returns null for any other error status', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('error', { status: 500 })));
    await expect(callFetcher()).resolves.toBeNull();
  });

  it('never throws, even when the network fails outright', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline'); }));
    await expect(callFetcher()).resolves.toBeNull();
  });

});

describe.each([
  ['blog article', () => fetchPublicBlogPost('moving-to-portugal')],
  ['job', () => fetchPublicJob('j-1')],
  ['accommodation', () => fetchPublicAccommodation('a-1')],
  ['event', () => fetchPublicEvent('e-1')],
] as const)('%s detail fetcher', (_label, callFetcher) => {
  it('returns the parsed payload on success', async () => {
    const payload = { id: 'x', title: 'Hello' };
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(payload), { status: 200 })));
    await expect(callFetcher()).resolves.toEqual(payload);
  });
});

describe('specialist detail fetcher', () => {
  const envelope = {
    profile: {
      id: 'u-1', full_name: 'Ana Silva', avatar_url: '/media/avatars/u-1/a.webp', poster_url: null, poster_background_id: null,
      bio: null, profession: null, country: null, current_city: null, created_at: '2026-03-25T08:39:39+00:00', companions_count: 3,
    },
    specialist: {
      id: 'b-1', owner_id: 'u-1', public_id: 'ana', status: 'active', categories: ['lawyer'], category: null, address: 'Lisboa',
      continent_id: null, country_id: null, is_verified: false, has_menu: false, rating: null, reviews: 0,
    },
  };

  it('returns the { profile, specialist } envelope', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(envelope), { status: 200 })));
    await expect(fetchPublicSpecialistProfile('u-1')).resolves.toEqual(envelope);
  });

  it('reads any other 200 body as no public profile — an earlier Worker’s page row, a stray payload', async () => {
    for (const body of [{ id: 'b-1', business_name: 'Consultoria EDX', logo_url: '/media/x.png' }, { id: 'x', title: 'Hello' }, null]) {
      vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { status: 200 })));
      await expect(fetchPublicSpecialistProfile('u-1')).resolves.toBeNull();
    }
  });
});

describe('URL construction', () => {
  it('percent-encodes an id that contains special characters', async () => {
    const fetchMock = vi.fn(async () => new Response('null', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    await fetchPublicJob('has space&amp');

    expect(fetchMock).toHaveBeenCalledWith('/api/public/job?id=has%20space%26amp');
  });
});
