/**
 * Client for Worker-mediated article recommendations (Sim/Não on specialist articles).
 * No direct database calls — POST/GET /api/articles/recommend only.
 */

import { supabase } from './supabase';
import { platformUrl } from './platform';
import { WorkerApiError, type WorkerErrorCode } from './socialApi';

export interface ArticleRecommendState {
  articleId: string;
  yesCount: number;
  noCount: number;
  mine: boolean | null;
  isNews: boolean;
  authorId: string | null;
}

function workerError(payload: Record<string, unknown>, res: Response): WorkerApiError {
  return new WorkerApiError(
    typeof payload.error === 'string' ? payload.error : 'Request failed.',
    res.status,
    (typeof payload.code === 'string' ? payload.code : 'SERVER_ERROR') as WorkerErrorCode,
  );
}

async function authedFetch(path: string, init: RequestInit): Promise<Response> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new WorkerApiError('You must be signed in.', 401, 'UNAUTHORIZED');
  return fetch(platformUrl(path), {
    ...init,
    headers: {
      ...(init.headers || {}),
      Authorization: `Bearer ${token}`,
    },
  });
}

export async function fetchArticleRecommend(articleId: string): Promise<ArticleRecommendState> {
  const res = await authedFetch(`/api/articles/recommend?articleId=${encodeURIComponent(articleId)}`, {
    method: 'GET',
  });
  const payload = await res.json().catch(() => ({})) as Record<string, unknown>;
  if (!res.ok) throw workerError(payload, res);
  return payload as unknown as ArticleRecommendState;
}

/** `recommend: null` clears the answer. */
export async function setArticleRecommend(
  articleId: string,
  recommend: boolean | null,
): Promise<ArticleRecommendState> {
  const res = await authedFetch('/api/articles/recommend', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ articleId, recommend }),
  });
  const payload = await res.json().catch(() => ({})) as Record<string, unknown>;
  if (!res.ok) throw workerError(payload, res);
  return payload as unknown as ArticleRecommendState;
}
