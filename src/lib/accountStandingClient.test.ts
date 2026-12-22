import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ACCOUNT_STANDING_ROUTE as WORKER_ROUTE } from '../../worker/account/standing';

const mocks = vi.hoisted(() => ({ getSession: vi.fn() }));
vi.mock('./supabase', () => ({ supabase: { auth: { getSession: mocks.getSession } } }));

import { ACCOUNT_STANDING_ROUTE, fetchAccountStanding, parseStandingAnswer } from './accountStandingClient';

const answer = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('the account standing client', () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    mocks.getSession.mockReset().mockResolvedValue({ data: { session: { user: { id: 'u1' }, access_token: 'tok' } } });
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('names the Worker\'s route', () => {
    expect(ACCOUNT_STANDING_ROUTE).toBe(WORKER_ROUTE);
  });

  it('reads with the live token, never cached, and checks the answer', async () => {
    fetchMock.mockResolvedValue(answer(200, { ok: true, standing: { removed_posts: 3, removed_posts_capped: false, trust: null } }));
    expect(await fetchAccountStanding()).toEqual({
      status: 'ok',
      standing: { removedPosts: 3, removedPostsCapped: false, trust: null, appealUsed: false },
    });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toMatch(/\/api\/account\/standing$/);
    expect(init.cache).toBe('no-store');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer tok');
  });

  it('fails closed on anything else', async () => {
    fetchMock.mockResolvedValue(answer(503, {}));
    expect(await fetchAccountStanding()).toEqual({ status: 'failed' });
    fetchMock.mockResolvedValue(answer(200, { ok: true, standing: { removed_posts: '3' } }));
    expect(await fetchAccountStanding()).toEqual({ status: 'failed' });
    fetchMock.mockRejectedValue(new TypeError('offline'));
    expect(await fetchAccountStanding()).toEqual({ status: 'failed' });
    mocks.getSession.mockResolvedValue({ data: { session: null } });
    expect(await fetchAccountStanding()).toEqual({ status: 'failed' });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('parses only a whole number of removals', () => {
    expect(parseStandingAnswer({ standing: { removed_posts: 0 } })).toEqual({
      removedPosts: 0,
      removedPostsCapped: false,
      trust: null,
      appealUsed: false,
    });
    expect(parseStandingAnswer({ standing: { removed_posts: -1 } })).toBeNull();
    expect(parseStandingAnswer({ standing: { removed_posts: 1.5 } })).toBeNull();
    expect(parseStandingAnswer(null)).toBeNull();
  });
});
