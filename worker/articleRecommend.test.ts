import { describe, expect, it, vi, beforeEach } from 'vitest';
import { handleArticleRecommendGet, handleArticleRecommendPost } from './articleRecommend';

const ARTICLE = '11111111-1111-4111-8111-111111111111';
const USER = '22222222-2222-4222-8222-222222222222';

const rpc = vi.hoisted(() => ({
  callUserRpc: vi.fn(),
}));

vi.mock('./supabaseRpc', () => ({
  callUserRpc: (...args: unknown[]) => rpc.callUserRpc(...args),
}));

const env = {
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_ANON_KEY: 'anon',
};

const state = {
  articleId: ARTICLE,
  yesCount: 3,
  noCount: 1,
  mine: true,
  isNews: false,
  authorId: '33333333-3333-4333-8333-333333333333',
};

async function getUserId(token: string | null): Promise<string | null> {
  return token === 'tok' ? USER : null;
}

async function readJson<T>(request: Request): Promise<T> {
  return request.json() as Promise<T>;
}

beforeEach(() => {
  rpc.callUserRpc.mockReset();
});

describe('article recommend Worker routes', () => {
  it('GET returns state for a signed-in viewer', async () => {
    rpc.callUserRpc.mockResolvedValue({ ok: true, status: 200, data: state });
    const res = await handleArticleRecommendGet(
      new Request(`https://x/api/articles/recommend?articleId=${ARTICLE}`, {
        headers: { Authorization: 'Bearer tok' },
      }),
      env,
      getUserId,
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(state);
    expect(rpc.callUserRpc).toHaveBeenCalledWith(
      'article_recommend_get',
      { p_article_id: ARTICLE },
      'tok',
      env,
      { get: true },
    );
  });

  it('POST sets Sim and refuses a missing session', async () => {
    const denied = await handleArticleRecommendPost(
      new Request('https://x/api/articles/recommend', {
        method: 'POST',
        body: JSON.stringify({ articleId: ARTICLE, recommend: true }),
      }),
      env,
      getUserId,
      readJson,
    );
    expect(denied.status).toBe(401);

    rpc.callUserRpc.mockResolvedValue({ ok: true, status: 200, data: state });
    const res = await handleArticleRecommendPost(
      new Request('https://x/api/articles/recommend', {
        method: 'POST',
        headers: { Authorization: 'Bearer tok', 'Content-Type': 'application/json' },
        body: JSON.stringify({ articleId: ARTICLE, recommend: true }),
      }),
      env,
      getUserId,
      readJson,
    );
    expect(res.status).toBe(200);
    expect(rpc.callUserRpc).toHaveBeenCalledWith(
      'article_recommend_set',
      { p_article_id: ARTICLE, p_recommend: true },
      'tok',
      env,
      { get: false },
    );
  });

  it('maps a missing RPC to ARTICLE_RECOMMEND_OFF', async () => {
    rpc.callUserRpc.mockResolvedValue({
      ok: false,
      status: 404,
      data: { message: 'Could not find the function public.article_recommend_get' },
    });
    const res = await handleArticleRecommendGet(
      new Request(`https://x/api/articles/recommend?articleId=${ARTICLE}`, {
        headers: { Authorization: 'Bearer tok' },
      }),
      env,
      getUserId,
    );
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ code: 'ARTICLE_RECOMMEND_OFF' });
  });
});
