/**
 * Article recommendations — Worker mediates Yes/No on specialist articles.
 * RPCs: article_recommend_set / clear / get. Missing migration → 404 ARTICLE_RECOMMEND_OFF.
 */

import { callUserRpc, type SupabaseRpcEnv } from './supabaseRpc';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type ArticleRecommendEnv = SupabaseRpcEnv;

export interface ArticleRecommendState {
  articleId: string;
  yesCount: number;
  noCount: number;
  mine: boolean | null;
  isNews: boolean;
  authorId: string | null;
}

function isState(value: unknown): value is ArticleRecommendState {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  return typeof row.articleId === 'string'
    && typeof row.yesCount === 'number'
    && typeof row.noCount === 'number'
    && (row.mine === null || typeof row.mine === 'boolean')
    && typeof row.isNews === 'boolean'
    && (row.authorId === null || typeof row.authorId === 'string');
}

function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

function offResponse(): Response {
  return json({ error: 'Article recommendations are not available yet.', code: 'ARTICLE_RECOMMEND_OFF' }, 404);
}

function mapRpcFailure(status: number, data: unknown): Response {
  const message = typeof data === 'object' && data && 'message' in data
    ? String((data as { message?: unknown }).message || '')
    : String(data || '');
  if (status === 404 || /PGRST202|does not exist|Could not find the function/i.test(message)) return offResponse();
  if (status === 401 || /Authentication required/i.test(message)) {
    return json({ error: 'Invalid or expired session.', code: 'UNAUTHORIZED' }, 401);
  }
  if (status === 403 || /42501|FORBIDDEN/i.test(message)) {
    return json({ error: 'You cannot recommend this article.', code: 'FORBIDDEN' }, 403);
  }
  if (/P0002|NOT_FOUND/i.test(message)) {
    return json({ error: 'Article not found.', code: 'NOT_FOUND' }, 404);
  }
  if (/22023|INVALID_INPUT/i.test(message)) {
    return json({ error: 'Invalid request.', code: 'INVALID_INPUT' }, 400);
  }
  console.error(JSON.stringify({ msg: 'article_recommend_rpc_failed', status, err: message.slice(0, 240) }));
  return json({ error: 'Could not save the recommendation.', code: 'SERVER_ERROR' }, 502);
}

async function invoke(
  env: ArticleRecommendEnv,
  token: string,
  fn: string,
  args: Record<string, unknown>,
  asGet: boolean,
): Promise<Response> {
  const result = await callUserRpc(fn, args, token, env, { get: asGet });
  if (!result.ok) return mapRpcFailure(result.status, result.data);
  if (!isState(result.data)) {
    return json({ error: 'Could not read the recommendation.', code: 'SERVER_ERROR' }, 502);
  }
  return json(result.data);
}

export async function handleArticleRecommendGet(
  request: Request,
  env: ArticleRecommendEnv,
  getUserId: (token: string | null, env: ArticleRecommendEnv) => Promise<string | null>,
): Promise<Response> {
  const url = new URL(request.url);
  const articleId = url.searchParams.get('articleId');
  if (!articleId || !UUID_RE.test(articleId)) {
    return json({ error: 'Invalid request.', code: 'INVALID_INPUT' }, 400);
  }

  const auth = request.headers.get('Authorization') || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : null;
  const userId = await getUserId(token, env);
  if (!userId || !token) return json({ error: 'Invalid or expired session.', code: 'UNAUTHORIZED' }, 401);

  try {
    return await invoke(env, token, 'article_recommend_get', { p_article_id: articleId }, true);
  } catch (error) {
    console.error(JSON.stringify({ msg: 'article_recommend_get_throw', err: String((error as Error)?.message || error).slice(0, 200) }));
    return json({ error: 'Could not read the recommendation.', code: 'SERVER_ERROR' }, 502);
  }
}

export async function handleArticleRecommendPost(
  request: Request,
  env: ArticleRecommendEnv,
  getUserId: (token: string | null, env: ArticleRecommendEnv) => Promise<string | null>,
  readBoundedJson: <T>(request: Request, maxBytes: number) => Promise<T>,
): Promise<Response> {
  const auth = request.headers.get('Authorization') || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : null;
  const userId = await getUserId(token, env);
  if (!userId || !token) return json({ error: 'Invalid or expired session.', code: 'UNAUTHORIZED' }, 401);

  let body: { articleId?: unknown; recommend?: unknown };
  try {
    body = await readBoundedJson<{ articleId?: unknown; recommend?: unknown }>(request, 1024);
  } catch (error) {
    return json(
      { error: error instanceof RangeError ? 'Request body too large.' : 'Invalid request body.', code: 'INVALID_INPUT' },
      error instanceof RangeError ? 413 : 400,
    );
  }

  const articleId = body.articleId;
  if (typeof articleId !== 'string' || !UUID_RE.test(articleId)) {
    return json({ error: 'Invalid request.', code: 'INVALID_INPUT' }, 400);
  }

  // null clears the answer; true/false sets Sim/Não.
  if (body.recommend !== null && typeof body.recommend !== 'boolean') {
    return json({ error: 'Invalid request.', code: 'INVALID_INPUT' }, 400);
  }

  try {
    if (body.recommend === null) {
      return await invoke(env, token, 'article_recommend_clear', { p_article_id: articleId }, false);
    }
    return await invoke(
      env,
      token,
      'article_recommend_set',
      { p_article_id: articleId, p_recommend: body.recommend },
      false,
    );
  } catch (error) {
    console.error(JSON.stringify({ msg: 'article_recommend_post_throw', err: String((error as Error)?.message || error).slice(0, 200) }));
    return json({ error: 'Could not save the recommendation.', code: 'SERVER_ERROR' }, 502);
  }
}
