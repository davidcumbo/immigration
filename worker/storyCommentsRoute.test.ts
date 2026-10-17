import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import worker from './index';
import { resetCircuitBreaker, resetRedisClient } from './cache/redis';

/**
 * GET /api/social/story-comments — a story's thread, shared through one cache entry, with the
 * viewer's blocks applied per request after the cache (stripBlockedFromComments). The block
 * check is the per-viewer part: when it does not answer, the route answers 503 (the client then
 * shows an empty thread) and never the unfiltered thread.
 */
const USER_ID = 'a2f6b4d0-6666-4a11-9999-abcdefabcdef';
const BLOCKED = 'c4f6b4d0-7777-4a11-9999-abcdefabcdef';
const FRIEND = 'd5f6b4d0-8888-4a11-9999-abcdefabcdef';
const STORY_ID = 'e6f6b4d0-9999-4a11-9999-abcdefabcdef';
const part = (value: unknown) => btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const TOKEN = `${part({ alg: 'ES256', kid: 'legacy-test', typ: 'JWT' })}.${part({ sub: USER_ID, exp: 4_102_444_800 })}.AA`;

const THREAD = [
  { id: 'c-1', parent_id: null, author_id: FRIEND, content: 'Que bonito', created_at: '2026-10-16T10:00:00Z', likes_count: 0, full_name: 'Ana', avatar_url: null },
  { id: 'c-2', parent_id: null, author_id: BLOCKED, content: 'Texto bloqueado', created_at: '2026-10-16T10:01:00Z', likes_count: 0, full_name: 'Rui', avatar_url: null },
];

const ENV: any = { SUPABASE_URL: 'https://db.test', SUPABASE_ANON_KEY: 'anon', SIGNING_SECRET: 'test-secret-123' };

function stubUpstream(blockAnswer: string[] | (() => Response)) {
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input);
    if (url.includes('/auth/v1/user')) return Response.json({ id: USER_ID });
    if (url.includes('/rest/v1/rpc/get_story_comments')) return Response.json(THREAD);
    if (url.includes('/rest/v1/rpc/rec_blocked_among')) {
      if (typeof blockAnswer === 'function') return blockAnswer();
      const asked = (JSON.parse(String(init.body)) as { p_ids: string[] }).p_ids;
      return Response.json(asked.filter((id) => blockAnswer.includes(id)));
    }
    throw new Error(`unexpected ${url}`);
  }));
}

function get() {
  return worker.fetch(
    new Request(`https://immitrip.com/api/social/story-comments?storyId=${STORY_ID}`, { headers: { Authorization: `Bearer ${TOKEN}` } }),
    ENV, { waitUntil: vi.fn() } as any,
  );
}

beforeEach(() => {
  resetCircuitBreaker();
  resetRedisClient();
  vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => vi.unstubAllGlobals());

describe('GET /api/social/story-comments — blocks', () => {
  it('leaves out a blocked author\'s comments', async () => {
    stubUpstream([BLOCKED]);
    const response = await get();
    expect(response.status).toBe(200);
    expect(((await response.json()) as { comments: Array<{ id: string }> }).comments.map((c) => c.id)).toEqual(['c-1']);
  });

  it.each([
    ['an error from the check', () => new Response('boom', { status: 500 })],
    ['an answer that is not a list of ids', () => Response.json({ blocked: [] })],
    ['a network failure', () => { throw new TypeError('fetch failed'); }],
  ])('%s answers 503 and never the unfiltered thread', async (_label, answer) => {
    stubUpstream(answer);
    const response = await get();
    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain('Texto bloqueado');
  });
});
