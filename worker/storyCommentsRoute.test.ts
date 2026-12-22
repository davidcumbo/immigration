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

/** What the per-account limiter answers, and the buckets it was asked about. */
let limiterAllows = true;
let limiterChecks: string[] = [];
/** Every upstream request, as its URL followed by its body. */
let upstreamCalls: string[] = [];

/**
 * PostgREST RPC args from a Worker fetch: POST JSON body, or GET query (replica-safe reads).
 * Array parameters arrive as Postgres literals (`{a,b}`), not JSON.
 */
function rpcArgs(url: string, init?: RequestInit): Record<string, unknown> {
  if (init?.body != null && String(init.body).length > 0) {
    return JSON.parse(String(init.body)) as Record<string, unknown>;
  }
  const q = url.includes('?') ? new URL(url).searchParams : null;
  if (!q) return {};
  const out: Record<string, unknown> = {};
  for (const [key, raw] of q.entries()) {
    if (raw.startsWith('{') && raw.endsWith('}') && !raw.includes(':')) {
      const inner = raw.slice(1, -1);
      out[key] = inner === '' ? [] : inner.split(',');
      continue;
    }
    if (/^-?\d+$/.test(raw)) { out[key] = Number(raw); continue; }
    out[key] = raw;
  }
  return out;
}

/**
 * The RATE_LIMITER binding: the per-account limiter, and the shared-read coordinator, which is
 * forwarded to PostgREST with the caller's headers so the tests below see the upstream call.
 */
const RATE_LIMITER = {
  idFromName: (name: string) => name,
  get: (name: string) => ({
    fetch: async (input: string, init: RequestInit) => {
      if (input.endsWith('/shared-read-rpc')) {
        const { functionName, body } = JSON.parse(String(init.body)) as { functionName: string; body: unknown };
        return fetch(`https://db.test/rest/v1/rpc/${functionName}`, { method: 'POST', headers: init.headers, body: JSON.stringify(body) });
      }
      limiterChecks.push(name);
      return Response.json({ allowed: limiterAllows });
    },
  }),
};

const ENV: any = { SUPABASE_URL: 'https://db.test', SUPABASE_ANON_KEY: 'anon', SIGNING_SECRET: 'test-secret-123', RATE_LIMITER };

function stubUpstream(blockAnswer: string[] | (() => Response)) {
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input);
    upstreamCalls.push(`${url} ${typeof init.body === 'string' ? init.body : ''}`);
    if (url.includes('/auth/v1/user')) return Response.json({ id: USER_ID });
    if (url.includes('/rest/v1/rpc/get_story_comments')) return Response.json(THREAD);
    if (url.includes('/rest/v1/comments?')) return Response.json([]);
    if (url.includes('/rest/v1/rpc/rec_blocked_among')) {
      if (typeof blockAnswer === 'function') return blockAnswer();
      const asked = (rpcArgs(url, init).p_ids as string[] | undefined) ?? [];
      return Response.json(asked.filter((id) => blockAnswer.includes(id)));
    }
    throw new Error(`unexpected ${url}`);
  }));
}

function get(storyId: string = STORY_ID) {
  return worker.fetch(
    new Request(`https://immitrip.com/api/social/story-comments?storyId=${encodeURIComponent(storyId)}`, { headers: { Authorization: `Bearer ${TOKEN}` } }),
    ENV, { waitUntil: vi.fn() } as any,
  );
}

beforeEach(() => {
  resetCircuitBreaker();
  resetRedisClient();
  limiterAllows = true;
  limiterChecks = [];
  upstreamCalls = [];
  vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => vi.unstubAllGlobals());

describe('GET /api/social/story-comments — blocks', () => {
  it('adds the author\'s own shadowbanned comment after the shared thread', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const url = String(input);
      upstreamCalls.push(`${url} ${typeof init.body === 'string' ? init.body : ''}`);
      if (url.includes('/auth/v1/user')) return Response.json({ id: USER_ID });
      if (url.includes('/rest/v1/rpc/get_story_comments')) return Response.json(THREAD);
      if (url.includes('/rest/v1/comments?')) {
        return Response.json([{
          id: 'c-own',
          parent_id: null,
          author_id: USER_ID,
          content: 'só eu vejo',
          media_url: null,
          created_at: '2026-10-16T10:02:00Z',
          likes_count: 0,
        }]);
      }
      if (url.includes('/rest/v1/rpc/rec_blocked_among')) return Response.json([]);
      throw new Error(`unexpected ${url}`);
    }));
    const response = await get();
    expect(response.status).toBe(200);
    expect(((await response.json()) as { comments: Array<{ id: string }> }).comments.map((c) => c.id)).toEqual(['c-1', 'c-2', 'c-own']);
  });

  it('lets the author read comments on their own shadowbanned story', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const url = String(input);
      upstreamCalls.push(`${url} ${typeof init.body === 'string' ? init.body : ''}`);
      if (url.includes('/auth/v1/user')) return Response.json({ id: USER_ID });
      if (url.includes('/rest/v1/rpc/get_story_comments')) return Response.json([]);
      if (url.includes('/rest/v1/turismo_posts?')) return Response.json([{ id: STORY_ID }]);
      if (url.includes('/rest/v1/comments?') && url.includes('story_id=eq.')) {
        return Response.json([{
          id: 'c-story',
          parent_id: null,
          author_id: FRIEND,
          content: 'ainda visível para o autor',
          media_url: null,
          created_at: '2026-10-16T10:03:00Z',
          likes_count: 0,
        }]);
      }
      if (url.includes('/rest/v1/comments?')) return Response.json([]);
      if (url.includes('/rest/v1/rpc/rec_blocked_among')) return Response.json([]);
      throw new Error(`unexpected ${url}`);
    }));
    const response = await get();
    expect(response.status).toBe(200);
    expect(((await response.json()) as { comments: Array<{ id: string }> }).comments.map((c) => c.id)).toEqual(['c-story']);
  });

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

/**
 * Every cache miss of this route queues on the one shared-read Durable Object, and the story id
 * is the cache key: what one account may make that queue do is bounded per account.
 */
describe('GET /api/social/story-comments — one account cannot starve the shared-read queue', () => {
  it('answers 429 once the account is over its limit, without reading the thread', async () => {
    stubUpstream([]);
    limiterAllows = false;
    const response = await get();
    expect(response.status).toBe(429);
    expect(response.headers.get('Retry-After')).toBe('60');
    expect(upstreamCalls.some((url) => url.includes('/rest/v1/'))).toBe(false);
  });

  it('checks a per-minute and a per-hour window for the account', async () => {
    stubUpstream([]);
    expect((await get()).status).toBe(200);
    expect(limiterChecks.sort()).toEqual([`story-comments-burst:${USER_ID}`, `story-comments:${USER_ID}`]);
  });

  it('refuses an id that is not a story id before the limiter or the thread is asked', async () => {
    stubUpstream([]);
    expect((await get('not-a-story')).status).toBe(400);
    expect(limiterChecks).toEqual([]);
    expect(upstreamCalls.some((url) => url.includes('/rest/v1/'))).toBe(false);
  });

  it('reads the thread under one spelling of the id, however it was sent', async () => {
    stubUpstream([]);
    expect((await get(STORY_ID.toUpperCase())).status).toBe(200);
    const thread = upstreamCalls.find((call) => call.includes('get_story_comments'));
    expect(thread).toContain(STORY_ID);
    expect(thread).not.toContain(STORY_ID.toUpperCase());
  });
});
