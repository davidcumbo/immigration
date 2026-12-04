import { describe, expect, it, vi } from 'vitest';
import {
  handleRecSuggest,
  parseRecSuggestParams,
  REC_SUGGEST_ROUTE,
  type RecSuggestDeps,
} from './recSuggest';

const VIEWER = 'b3e7c5e1-2222-4b22-8888-bcdefabcdef0';

function deps(overrides: Partial<RecSuggestDeps> = {}): RecSuggestDeps {
  return {
    getBearerToken: () => 'token',
    getUserId: async () => VIEWER,
    allowRateLimit: async () => true,
    callUserRpc: async () => ({
      ok: true,
      status: 200,
      data: {
        surface: 'people',
        personalized: true,
        items: [{ id: 'c4f8d6f2-3333-4c33-7777-cdefabcdef01', score: 3.5, reason: 'same_city' }],
      },
    }),
    json: (body, status = 200, headers = {}) =>
      new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } }),
    ...overrides,
  };
}

describe('parseRecSuggestParams', () => {
  it('requires a known surface', () => {
    expect(parseRecSuggestParams(new URL('https://immitrip.com/api/rec/suggest'))).toEqual({
      error: 'A valid recommendation surface is required.',
      status: 400,
    });
  });

  it('caps limit and offset', () => {
    expect(parseRecSuggestParams(new URL(`https://immitrip.com${REC_SUGGEST_ROUTE}?surface=people&limit=999&offset=-3`))).toEqual({
      surface: 'people',
      limit: 80,
      offset: 0,
    });
  });
});

describe('handleRecSuggest', () => {
  it('refuses a missing session', async () => {
    const response = await handleRecSuggest(
      new Request(`https://immitrip.com${REC_SUGGEST_ROUTE}?surface=people`),
      new URL(`https://immitrip.com${REC_SUGGEST_ROUTE}?surface=people`),
      deps({ getBearerToken: () => null, getUserId: async () => null }),
    );
    expect(response.status).toBe(401);
  });

  it('answers soft-empty when the RPC fails', async () => {
    const response = await handleRecSuggest(
      new Request(`https://immitrip.com${REC_SUGGEST_ROUTE}?surface=communities`),
      new URL(`https://immitrip.com${REC_SUGGEST_ROUTE}?surface=communities`),
      deps({ callUserRpc: async () => ({ ok: false, status: 500, data: {} }) }),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ surface: 'communities', personalized: false, items: [] });
  });

  it('returns the RPC payload on success', async () => {
    const rpc = vi.fn(async () => ({
      ok: true,
      status: 200,
      data: { surface: 'people', personalized: true, items: [{ id: 'x', reason: 'same_city' }] },
    }));
    const response = await handleRecSuggest(
      new Request(`https://immitrip.com${REC_SUGGEST_ROUTE}?surface=people&limit=8`),
      new URL(`https://immitrip.com${REC_SUGGEST_ROUTE}?surface=people&limit=8`),
      deps({ callUserRpc: rpc }),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      surface: 'people',
      personalized: true,
      items: [{ id: 'x', reason: 'same_city' }],
    });
    expect(rpc).toHaveBeenCalledWith(
      'rec_recommend',
      { p_surface: 'people', p_limit: 8, p_offset: 0 },
      'token',
    );
  });
});
