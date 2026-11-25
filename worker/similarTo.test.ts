import { describe, expect, it, vi } from 'vitest';
import { handleSimilarTo, parseSimilarToParams, SIMILAR_TO_ROUTE, type SimilarToDeps } from './similarTo';

const SEED = 'a2f6b4d0-1111-4a11-9999-abcdefabcdef';
const VIEWER = 'b3e7c5e1-2222-4b22-8888-bcdefabcdef0';

function deps(overrides: Partial<SimilarToDeps> = {}): SimilarToDeps {
  return {
    getBearerToken: () => 'token',
    getUserId: async () => VIEWER,
    allowRateLimit: async () => true,
    callUserRpc: async () => ({
      ok: true,
      status: 200,
      data: {
        seed: SEED,
        items: [{ id: 'c4f8d6f2-3333-4c33-7777-cdefabcdef01', score: 3.5, reason: 'mutual_companions', display: { fullName: 'Ana' } }],
      },
    }),
    json: (body, status = 200, headers = {}) =>
      new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } }),
    ...overrides,
  };
}

describe('parseSimilarToParams', () => {
  it('requires a uuid seed', () => {
    expect(parseSimilarToParams(new URL('https://immitrip.com/api/rec/similar-to'))).toEqual({
      error: 'A valid seed profile id is required.',
      status: 400,
    });
  });

  it('caps limit between 1 and 24', () => {
    expect(parseSimilarToParams(new URL(`https://immitrip.com${SIMILAR_TO_ROUTE}?seed=${SEED}&limit=99`))).toEqual({
      seed: SEED,
      limit: 24,
    });
  });
});

describe('handleSimilarTo', () => {
  it('refuses a missing session', async () => {
    const response = await handleSimilarTo(
      new Request(`https://immitrip.com${SIMILAR_TO_ROUTE}?seed=${SEED}`),
      new URL(`https://immitrip.com${SIMILAR_TO_ROUTE}?seed=${SEED}`),
      deps({ getBearerToken: () => null, getUserId: async () => null }),
    );
    expect(response.status).toBe(401);
  });

  it('answers soft-empty when the RPC fails', async () => {
    const response = await handleSimilarTo(
      new Request(`https://immitrip.com${SIMILAR_TO_ROUTE}?seed=${SEED}`),
      new URL(`https://immitrip.com${SIMILAR_TO_ROUTE}?seed=${SEED}`),
      deps({ callUserRpc: async () => ({ ok: false, status: 500, data: {} }) }),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ seed: SEED, items: [] });
  });

  it('returns the RPC payload on success', async () => {
    const rpc = vi.fn(async () => ({
      ok: true,
      status: 200,
      data: { seed: SEED, items: [{ id: 'x', reason: 'same_city' }] },
    }));
    const response = await handleSimilarTo(
      new Request(`https://immitrip.com${SIMILAR_TO_ROUTE}?seed=${SEED}&limit=8`),
      new URL(`https://immitrip.com${SIMILAR_TO_ROUTE}?seed=${SEED}&limit=8`),
      deps({ callUserRpc: rpc }),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ seed: SEED, items: [{ id: 'x', reason: 'same_city' }] });
    expect(rpc).toHaveBeenCalledWith('rec_similar_to_seed', { p_seed: SEED, p_limit: 8 }, 'token');
  });
});
