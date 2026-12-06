/**
 * POST /api/posts/views — record that feed posts were shown to the viewer.
 * Browser never calls record_post_views_batch / increment_post_views directly
 * (no new supabase.rpc site); the Worker calls them with the viewer's token.
 */

import { readBoundedJson } from './readBoundedJson';

export const POST_VIEWS_ROUTE = '/api/posts/views';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_IDS = 40;
const MAX_BODY_BYTES = 4 * 1024;

export type PostViewsDeps = {
  getBearerToken: (request: Request) => string | null;
  getUserId: (token: string) => Promise<string | null>;
  allowRateLimit: (userId: string, kind: string, windowSeconds: number, max: number) => Promise<boolean>;
  callUserRpc: (
    fn: string,
    args: Record<string, unknown>,
    token: string,
  ) => Promise<{ ok: boolean; status: number; data: unknown }>;
  json: (body: unknown, status?: number, headers?: Record<string, string>) => Response;
  readBoundedJson: typeof readBoundedJson;
};

export function parsePostViewIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const value of raw.slice(0, MAX_IDS)) {
    if (typeof value !== 'string' || !UUID_RE.test(value)) continue;
    const id = value.toLowerCase();
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

export async function handlePostViews(request: Request, deps: PostViewsDeps): Promise<Response> {
  const token = deps.getBearerToken(request);
  const userId = token ? await deps.getUserId(token) : null;
  if (!token || !userId) return deps.json({ error: 'Invalid or expired session.' }, 401);

  if (!(await deps.allowRateLimit(userId, 'post-views', 60, 120))) {
    return deps.json({ error: 'Too many requests.' }, 429);
  }

  const body = await deps.readBoundedJson(request, MAX_BODY_BYTES);
  if (!body || typeof body !== 'object') return deps.json({ error: 'Invalid body.' }, 400);
  const ids = parsePostViewIds((body as { ids?: unknown }).ids);
  if (ids.length === 0) return deps.json({ recorded: 0 });

  const result = await deps.callUserRpc('record_post_views_batch', { p_ids: ids }, token);
  if (!result.ok) return deps.json({ error: 'Could not record views.' }, result.status >= 400 ? result.status : 502);
  const recorded = typeof result.data === 'number' ? result.data : ids.length;
  return deps.json({ recorded });
}
