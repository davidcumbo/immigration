/**
 * POST /api/posts/audio-listen — unique listener for a voice post.
 * Browser never calls record_post_audio_listen directly (no new supabase.rpc site).
 */

export const POST_AUDIO_LISTEN_ROUTE = '/api/posts/audio-listen';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_BODY_BYTES = 2 * 1024;

export type PostAudioListenDeps = {
  getBearerToken: (request: Request) => string | null;
  getUserId: (token: string) => Promise<string | null>;
  allowRateLimit: (userId: string, kind: string, windowSeconds: number, max: number) => Promise<boolean>;
  callUserRpc: (
    fn: string,
    args: Record<string, unknown>,
    token: string,
  ) => Promise<{ ok: boolean; status: number; data: unknown }>;
  json: (body: unknown, status?: number, headers?: Record<string, string>) => Response;
  readBoundedJson: (request: Request, maxBytes: number) => Promise<unknown>;
};

export function parsePostAudioListenId(raw: unknown): string | null {
  if (typeof raw !== 'string' || !UUID_RE.test(raw)) return null;
  return raw.toLowerCase();
}

export async function handlePostAudioListen(request: Request, deps: PostAudioListenDeps): Promise<Response> {
  const token = deps.getBearerToken(request);
  const userId = token ? await deps.getUserId(token) : null;
  if (!token || !userId) return deps.json({ error: 'Invalid or expired session.' }, 401);

  if (!(await deps.allowRateLimit(userId, 'post-audio-listen', 60, 60))) {
    return deps.json({ error: 'Too many requests.' }, 429);
  }

  const body = await deps.readBoundedJson(request, MAX_BODY_BYTES);
  if (!body || typeof body !== 'object') return deps.json({ error: 'Invalid body.' }, 400);
  const postId = parsePostAudioListenId((body as { postId?: unknown }).postId);
  if (!postId) return deps.json({ error: 'Invalid post id.' }, 400);

  const result = await deps.callUserRpc('record_post_audio_listen', { p_post_id: postId }, token);
  if (!result.ok) {
    return deps.json({ error: 'Could not record listen.' }, result.status >= 400 ? result.status : 502);
  }
  const listens = typeof result.data === 'number' ? result.data : 0;
  return deps.json({ listens });
}
