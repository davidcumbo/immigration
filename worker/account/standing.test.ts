import { describe, expect, it } from 'vitest';
import { ACCOUNT_STANDING_ROUTE, REMOVED_POSTS_CAP, appealUsedQuery, handleAccountStanding, removedPostsQuery, type AccountStandingDeps } from './standing';

const USER = '7c1e2a40-1111-4111-8111-111111111111';

function deps(overrides: Partial<AccountStandingDeps> = {}): AccountStandingDeps & { queries: string[] } {
  const queries: string[] = [];
  return {
    queries,
    getBearerToken: (request) => request.headers.get('Authorization')?.replace('Bearer ', '') ?? null,
    getUserId: async (token) => (token === 'good' ? USER : token === 'odd' ? 'not-a-uuid' : null),
    allowRateLimit: async () => true,
    callUserSelect: async (query) => {
      queries.push(query);
      if (query.startsWith('trust_appeals')) return { ok: true, status: 200, data: [] };
      return { ok: true, status: 200, data: [{ id: 'a' }, { id: 'b' }] };
    },
    json: (data, status = 200, extra = {}) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', ...extra } }),
    ...overrides,
  };
}

const get = (token: string | null = 'good', method = 'GET') => new Request(`https://immitrip.com${ACCOUNT_STANDING_ROUTE}`, {
  method,
  headers: token ? { Authorization: `Bearer ${token}` } : {},
});

describe('handleAccountStanding', () => {
  it('counts the member\'s own refused posts, read as the member, never cached', async () => {
    const d = deps();
    const response = await handleAccountStanding(get(), d);
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(await response.json()).toEqual({ ok: true, standing: { removed_posts: 2, removed_posts_capped: false, trust: null, appeal_used: false } });
    expect(d.queries).toEqual([removedPostsQuery(USER), appealUsedQuery(USER)]);
    expect(removedPostsQuery(USER)).toBe(`posts?select=id&author_id=eq.${USER}&status=eq.rejected&limit=${REMOVED_POSTS_CAP}`);
  });

  it('says when the count hit the cap', async () => {
    const d = deps({
      callUserSelect: async (query) => query.startsWith('trust_appeals')
        ? { ok: true, status: 200, data: [] }
        : { ok: true, status: 200, data: Array.from({ length: REMOVED_POSTS_CAP }, (_, i) => ({ id: String(i) })) },
    });
    expect(await (await handleAccountStanding(get(), d)).json()).toEqual({
      ok: true,
      standing: { removed_posts: REMOVED_POSTS_CAP, removed_posts_capped: true, trust: null, appeal_used: false },
    });
  });

  it('says when the one appeal was already used', async () => {
    const d = deps({
      callUserSelect: async (query) => query.startsWith('trust_appeals')
        ? { ok: true, status: 200, data: [{ status: 'pending' }] }
        : { ok: true, status: 200, data: [] },
    });
    const body = await (await handleAccountStanding(get(), d)).json() as { standing: { appeal_used: boolean } };
    expect(body.standing.appeal_used).toBe(true);
  });

  it('includes the trust snapshot when the RPC is wired', async () => {
    const d = deps({
      callUserRpc: async () => ({
        ok: true,
        status: 200,
        data: {
          level: 1,
          points: 10,
          strikes: 0,
          last_violation_at: null,
          restricted_dm: false,
          restrictions: [],
        },
      }),
    });
    const body = await (await handleAccountStanding(get(), d)).json() as { standing: { trust: { level: number } } };
    expect(body.standing.trust.level).toBe(1);
  });

  it('needs a session with a real id, a quiet account and GET', async () => {
    expect((await handleAccountStanding(get(null), deps())).status).toBe(401);
    expect((await handleAccountStanding(get('stale'), deps())).status).toBe(401);
    const odd = deps();
    expect((await handleAccountStanding(get('odd'), odd)).status).toBe(401);
    expect(odd.queries).toEqual([]);
    const limited = deps({ allowRateLimit: async () => false });
    expect((await handleAccountStanding(get(), limited)).status).toBe(429);
    expect(limited.queries).toEqual([]);
    expect((await handleAccountStanding(get('good', 'POST'), deps())).status).toBe(405);
  });

  it('fails closed when the read fails or answers an odd shape', async () => {
    expect((await handleAccountStanding(get(), deps({ callUserSelect: async () => ({ ok: false, status: 500, data: null }) }))).status).toBe(503);
    expect((await handleAccountStanding(get(), deps({ callUserSelect: async () => ({ ok: true, status: 200, data: { count: 3 } }) }))).status).toBe(503);
  });
});
