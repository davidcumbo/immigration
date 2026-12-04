import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  handleGroupStories,
  isGroupStoriesPage,
  parseGroupStoriesQuery,
  type GroupStoriesDeps,
} from './stories';

const GROUP = '33333333-3333-4333-8333-333333333333';
const USER = '11111111-1111-4111-8111-111111111111';
const ENV = { SUPABASE_URL: 'https://db.test', SUPABASE_ANON_KEY: 'anon-key' };
const STORY = {
  id: '44444444-4444-4444-8444-444444444444',
  user_id: USER,
  media_url: '/media/stories/a.webp',
  description: null,
  created_at: '2026-12-04T10:00:00Z',
  expires_at: '2026-12-06T10:00:00Z',
  reactions_count: 0,
  views_count: 0,
  full_name: 'Ana',
  avatar_url: null,
  media_type: 'image',
  video_path: null,
  poster_path: null,
  duration_seconds: null,
  width: 720,
  height: 1280,
  background_id: null,
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function deps(overrides: Partial<GroupStoriesDeps> = {}): GroupStoriesDeps & { limits: string[] } {
  const limits: string[] = [];
  return {
    getBearerToken: (request) => {
      const auth = request.headers.get('Authorization') || '';
      return auth.startsWith('Bearer ') ? auth.slice(7) : null;
    },
    getUserId: async (token) => (token === 'user-token' ? USER : null),
    allowRateLimit: async (userId, kind) => { limits.push(`${kind}:${userId}`); return true; },
    json: (body, status = 200, headers = {}) => new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers },
    }),
    clientIp: () => '203.0.113.9',
    limits,
    ...overrides,
  };
}

const get = (query: string, token: string | null = 'user-token') => {
  const request = new Request(`https://immitrip.com/api/groups/stories?${query}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  return { request, url: new URL(request.url) };
};

describe('the inputs of a group stories page', () => {
  it('takes a valid id and an optional bounded limit', () => {
    expect(parseGroupStoriesQuery(new URL(`https://x/api/groups/stories?id=${GROUP.toUpperCase()}`)))
      .toEqual({ id: GROUP, limit: 8 });
    expect(parseGroupStoriesQuery(new URL(`https://x/api/groups/stories?id=${GROUP}&limit=6`)))
      .toEqual({ id: GROUP, limit: 6 });
  });

  it('refuses a bad id or a limit outside 1..12', () => {
    for (const query of [
      'id=x',
      `id=${GROUP}&limit=0`,
      `id=${GROUP}&limit=13`,
      `id=${GROUP}&limit=1.5`,
      `id=${GROUP}&limit=abc`,
    ]) {
      expect(parseGroupStoriesQuery(new URL(`https://x/api/groups/stories?${query}`))).toBeNull();
    }
  });
});

describe('the shape of a group stories page', () => {
  it('accepts only a list of story rows with id, author and media', () => {
    expect(isGroupStoriesPage([STORY])).toBe(true);
    expect(isGroupStoriesPage([])).toBe(true);
    expect(isGroupStoriesPage([{ id: 'x' }])).toBe(false);
    expect(isGroupStoriesPage({ stories: [STORY] })).toBe(false);
  });
});

describe('GET /api/groups/stories', () => {
  it('asks the database once as the viewer and answers privately', async () => {
    const calls: Array<{ url: string; auth: string; method: string }> = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({
        url: String(input),
        auth: (init?.headers as Record<string, string>).Authorization,
        method: String(init?.method || 'GET'),
      });
      return new Response(JSON.stringify([STORY]), { status: 200 });
    }));
    const d = deps();
    const { request, url } = get(`id=${GROUP}&limit=6`);
    const response = await handleGroupStories(request, url, ENV, d);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ stories: [STORY] });
    expect(calls).toHaveLength(1);
    expect(calls[0].method).toBe('GET');
    expect(calls[0].url).toContain('/rest/v1/rpc/group_stories_page');
    expect(calls[0].url).toContain(`p_group_id=${GROUP}`);
    expect(calls[0].url).toContain('p_limit=6');
    expect(calls[0].auth).toBe('Bearer user-token');
    expect(d.limits).toEqual([`group-stories-burst:${USER}`, `group-stories:${USER}`]);
    expect(response.headers.get('Cache-Control')).toContain('private');
  });

  it('reads as the anon key when nobody is signed in', async () => {
    const calls: Array<{ auth: string }> = [];
    vi.stubGlobal('fetch', vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ auth: (init?.headers as Record<string, string>).Authorization });
      return new Response(JSON.stringify([]), { status: 200 });
    }));
    const d = deps();
    const { request, url } = get(`id=${GROUP}`, null);
    const response = await handleGroupStories(request, url, ENV, d);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ stories: [] });
    expect(calls[0].auth).toBe('Bearer anon-key');
    expect(d.limits[0]).toBe('group-stories-burst:ip:203.0.113.9');
    expect(response.headers.get('Cache-Control')).toContain('public');
  });

  it('refuses a bad query without touching the database', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const { request, url } = get('id=nope');
    expect((await handleGroupStories(request, url, ENV, deps())).status).toBe(400);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('answers 503 when the database body is not the page', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: 'x' }), { status: 200 })));
    const { request, url } = get(`id=${GROUP}`);
    expect((await handleGroupStories(request, url, ENV, deps())).status).toBe(503);
  });
});
