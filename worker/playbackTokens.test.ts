import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import worker from './index';
import { resetCircuitBreaker, resetRedisClient } from './cache/redis';

/**
 * Playback-token minting, end to end through the Worker — the one place watching a video
 * reaches the database. What is pinned here:
 *
 *   - a public video costs the database a constant number of calls per batch, not one per
 *     video, and nothing at all for the shared half once it is cached;
 *   - the cache can only shorten the route to a "yes" the slow path would also have given:
 *     a blocked author, a non-public Short, or ANY failure falls back to the per-viewer
 *     check, and never to "allowed".
 */
const USER_ID = 'a2f6b4d0-1111-4a11-9999-abcdefabcdef';
const AUTHOR = 'b3a7c5e1-2222-4b22-8888-fedcbafedcba';
const part = (value: unknown) => btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const TOKEN = `${part({ alg: 'ES256', kid: 'legacy-test', typ: 'JWT' })}.${part({ sub: USER_ID, exp: 4_102_444_800 })}.AA`;
const IDS = Array.from({ length: 6 }, (_, i) => `0000000${i}-aaaa-4aaa-8aaa-aaaaaaaaaaaa`);

interface Backend {
  /** Ids the viewer-independent facts say are public. `null` makes that call fail. */
  publicIds: string[] | null;
  /** Authors the viewer has a block relation with. `null` makes that call fail. */
  blocked: string[] | null;
  /** Ids the per-viewer check (shorts_get_one) grants. */
  viewerGranted: string[];
  /** Video stories that are live. `null` makes the read fail. */
  liveStories: string[] | null;
}

function makeEnv() {
  const store = new Map<string, string>();
  return {
    SUPABASE_URL: 'https://db.test',
    SUPABASE_ANON_KEY: 'anon',
    SIGNING_SECRET: 'test-secret-123',
    CACHE_KV: {
      get: async (key: string) => { const raw = store.get(key); return raw ? JSON.parse(raw) : null; },
      put: async (key: string, value: string) => { store.set(key, value); },
      delete: async (key: string) => { store.delete(key); },
    },
    RATE_LIMITER: {
      idFromName: (name: string) => name,
      get: () => ({ fetch: async () => Response.json({ allowed: true }) }),
    },
  } as any;
}

/** PostgREST RPC args: POST JSON body, or GET query (replica-safe reads use `{a,b}` arrays). */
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
    out[key] = raw;
  }
  return out;
}

/** Stubs Supabase and records which database calls the Worker made. */
function stubBackend(backend: Backend) {
  const calls: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes('/auth/v1/user')) return Response.json({ id: USER_ID });
    const body = rpcArgs(url, init);
    if (url.includes('/rpc/shorts_playback_facts')) {
      calls.push('facts');
      if (backend.publicIds === null) return new Response('{"message":"not found"}', { status: 404 });
      return Response.json(((body.p_ids as string[]) ?? []).filter((id) => backend.publicIds!.includes(id))
        .map((id) => ({ id, author_user_id: AUTHOR })));
    }
    if (url.includes('/rpc/rec_blocked_among')) {
      calls.push('blocks');
      if (backend.blocked === null) return new Response('{}', { status: 500 });
      return Response.json(((body.p_ids as string[]) ?? []).filter((id) => backend.blocked!.includes(id)));
    }
    if (url.includes('/rpc/shorts_get_one')) {
      calls.push('get_one');
      return Response.json(backend.viewerGranted.includes(body.p_short_id as string) ? [{ id: body.p_short_id }] : []);
    }
    if (url.includes('/rest/v1/turismo_posts')) {
      calls.push('stories');
      if (backend.liveStories === null) return new Response('{}', { status: 500 });
      return Response.json(backend.liveStories.filter((id) => url.includes(id)).map((id) => ({ id, user_id: AUTHOR })));
    }
    throw new Error(`unexpected ${url}`);
  }));
  return calls;
}

async function mint(env: unknown, kind: 'shorts' | 'stories', ids: string[]) {
  const response = await worker.fetch(
    new Request(`https://immitrip.com/api/${kind}/playback-token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` },
      body: JSON.stringify(kind === 'shorts' ? { short_ids: ids } : { story_ids: ids }),
    }),
    env as any, { waitUntil: vi.fn() } as any,
  );
  const body = await response.json() as { tokens: Record<string, unknown> };
  return { status: response.status, granted: Object.keys(body.tokens ?? {}).sort() };
}

beforeEach(() => { resetCircuitBreaker(); resetRedisClient(); });
afterEach(() => vi.unstubAllGlobals());

describe('Shorts tokens — the database is not asked once per video any more', () => {
  it('mints a whole window of public Shorts with two calls instead of six', async () => {
    const env = makeEnv();
    const calls = stubBackend({ publicIds: IDS, blocked: [], viewerGranted: [], liveStories: [] });
    const result = await mint(env, 'shorts', IDS);
    expect(result.granted).toEqual([...IDS].sort());
    expect(calls).toEqual(['facts', 'blocks']);
  });

  it('serves the next viewer from the cache: only the per-viewer block check remains', async () => {
    const env = makeEnv();
    stubBackend({ publicIds: IDS, blocked: [], viewerGranted: [], liveStories: [] });
    await mint(env, 'shorts', IDS);

    const calls = stubBackend({ publicIds: IDS, blocked: [], viewerGranted: [], liveStories: [] });
    const result = await mint(env, 'shorts', IDS);
    expect(result.granted).toHaveLength(6);
    expect(calls).toEqual(['blocks']);
  });

  it('never grants a blocked author from the cache — it defers to the per-viewer check', async () => {
    const env = makeEnv();
    const calls = stubBackend({ publicIds: IDS, blocked: [AUTHOR], viewerGranted: [], liveStories: [] });
    const result = await mint(env, 'shorts', [IDS[0]]);
    expect(result.granted).toEqual([]);
    expect(calls).toEqual(['facts', 'blocks', 'get_one']);
  });

  it('leaves a non-public Short to the per-viewer check, which may still grant it', async () => {
    // A followers-only Short, or a draft its author is previewing: not a shared fact.
    const env = makeEnv();
    const calls = stubBackend({ publicIds: [IDS[0]], blocked: [], viewerGranted: [IDS[1]], liveStories: [] });
    const result = await mint(env, 'shorts', [IDS[0], IDS[1], IDS[2]]);
    expect(result.granted).toEqual([IDS[0], IDS[1]].sort());
    // One facts call, one block call, then the slow path for the two it could not decide.
    expect(calls).toEqual(['facts', 'blocks', 'get_one', 'get_one']);
  });

  it('falls back to the per-viewer check when the facts function is not there', async () => {
    // The Worker deployed before the migration, or the function dropped: still works.
    const env = makeEnv();
    const calls = stubBackend({ publicIds: null, blocked: [], viewerGranted: [IDS[0]], liveStories: [] });
    const result = await mint(env, 'shorts', [IDS[0], IDS[1]]);
    expect(result.granted).toEqual([IDS[0]]);
    expect(calls.filter((c) => c === 'get_one')).toHaveLength(2);
  });

  it('decides nothing from the cache when the block check does not answer', async () => {
    const env = makeEnv();
    const calls = stubBackend({ publicIds: IDS, blocked: null, viewerGranted: [], liveStories: [] });
    const result = await mint(env, 'shorts', [IDS[0]]);
    // Public per the facts, but with no block answer it is the slow path's call — and the
    // slow path says no.
    expect(result.granted).toEqual([]);
    expect(calls).toEqual(['facts', 'blocks', 'get_one']);
  });

  it('does not keep asking the database about a Short that is gone', async () => {
    const env = makeEnv();
    stubBackend({ publicIds: [], blocked: [], viewerGranted: [], liveStories: [] });
    await mint(env, 'shorts', [IDS[0]]);
    const calls = stubBackend({ publicIds: [], blocked: [], viewerGranted: [], liveStories: [] });
    await mint(env, 'shorts', [IDS[0]]);
    // The shared "not public" answer came from the cache; only the per-viewer check ran.
    expect(calls).toEqual(['get_one']);
  });
});

/**
 * The shared facts cannot tell a Short that does not exist from one that is only not public, so
 * every unknown id falls to the per-viewer lookup. Those lookups are charged to the viewer's own
 * hourly budget: random ids cannot buy a database call each without limit.
 */
describe('Shorts tokens — the per-viewer lookup is bounded', () => {
  /** A limiter that records each check's bucket and cost, refusing the buckets named. */
  function limiter(refuse: string[] = []) {
    const checks: Array<{ name: string; cost: number }> = [];
    const binding = {
      idFromName: (name: string) => name,
      get: (name: string) => ({
        fetch: async (_input: string, init: RequestInit) => {
          const { cost } = JSON.parse(String(init.body)) as { cost: number };
          checks.push({ name, cost });
          return Response.json({ allowed: !refuse.some((bucket) => name.startsWith(`${bucket}:`)) });
        },
      }),
    };
    return { binding, checks };
  }

  it('charges the budget once per batch, by the number of ids it has to look up', async () => {
    const env = makeEnv();
    const { binding, checks } = limiter();
    env.RATE_LIMITER = binding;
    stubBackend({ publicIds: [IDS[0]], blocked: [], viewerGranted: [IDS[1]], liveStories: [] });
    const result = await mint(env, 'shorts', IDS.slice(0, 4));
    expect(result.granted).toEqual([IDS[0], IDS[1]].sort());
    expect(checks.filter((check) => check.name === `shorts-token-lookup:${USER_ID}`)).toEqual([
      { name: `shorts-token-lookup:${USER_ID}`, cost: 3 },
    ]);
  });

  it('asks the database nothing more once the budget is spent — undecided ids get no token', async () => {
    const env = makeEnv();
    const { binding } = limiter(['shorts-token-lookup']);
    env.RATE_LIMITER = binding;
    const calls = stubBackend({ publicIds: [IDS[0]], blocked: [], viewerGranted: IDS, liveStories: [] });
    const result = await mint(env, 'shorts', IDS);
    // The public Short is still granted from the shared facts; nothing else is looked up.
    expect(result.status).toBe(200);
    expect(result.granted).toEqual([IDS[0]]);
    expect(calls.filter((call) => call === 'get_one')).toEqual([]);
  });

  it('looks up a repeated id once, and charges it once', async () => {
    const env = makeEnv();
    const { binding, checks } = limiter();
    env.RATE_LIMITER = binding;
    const calls = stubBackend({ publicIds: [], blocked: [], viewerGranted: [IDS[1]], liveStories: [] });
    const result = await mint(env, 'shorts', Array(30).fill(IDS[1]));
    expect(result.granted).toEqual([IDS[1]]);
    expect(calls.filter((call) => call === 'get_one')).toEqual(['get_one']);
    expect(checks.filter((check) => check.name === `shorts-token-lookup:${USER_ID}`)).toEqual([
      { name: `shorts-token-lookup:${USER_ID}`, cost: 1 },
    ]);
  });

  it('spends nothing from the budget when every id was decided by the shared facts', async () => {
    const env = makeEnv();
    const { binding, checks } = limiter();
    env.RATE_LIMITER = binding;
    stubBackend({ publicIds: IDS, blocked: [], viewerGranted: [], liveStories: [] });
    expect((await mint(env, 'shorts', IDS)).granted).toHaveLength(IDS.length);
    expect(checks.some((check) => check.name.startsWith('shorts-token-lookup:'))).toBe(false);
  });
});

describe('Story tokens', () => {
  it('reads a strip of stories once, then serves later viewers from the cache', async () => {
    const env = makeEnv();
    const first = stubBackend({ publicIds: [], blocked: [], viewerGranted: [], liveStories: IDS });
    expect((await mint(env, 'stories', IDS)).granted).toHaveLength(6);
    expect(first).toEqual(['stories', 'blocks']);

    const second = stubBackend({ publicIds: [], blocked: [], viewerGranted: [], liveStories: IDS });
    expect((await mint(env, 'stories', IDS)).granted).toHaveLength(6);
    expect(second).toEqual(['blocks']);
  });

  it('still refuses a blocked author when the story itself came from the cache', async () => {
    const env = makeEnv();
    stubBackend({ publicIds: [], blocked: [], viewerGranted: [], liveStories: IDS });
    await mint(env, 'stories', [IDS[0]]);
    stubBackend({ publicIds: [], blocked: [AUTHOR], viewerGranted: [], liveStories: IDS });
    expect((await mint(env, 'stories', [IDS[0]])).granted).toEqual([]);
  });

  it('grants nothing when the read fails — there is no "allowed by default"', async () => {
    const env = makeEnv();
    stubBackend({ publicIds: [], blocked: [], viewerGranted: [], liveStories: null });
    expect((await mint(env, 'stories', IDS)).granted).toEqual([]);
  });

  it('grants nothing when the block check does not answer — not even the unblocked stories', async () => {
    const env = makeEnv();
    const calls = stubBackend({ publicIds: [], blocked: null, viewerGranted: [], liveStories: IDS });
    expect((await mint(env, 'stories', IDS)).granted).toEqual([]);
    expect(calls).toEqual(['stories', 'blocks']);
  });

  it('grants nothing for a story that is expired, a draft, or deleted', async () => {
    const env = makeEnv();
    stubBackend({ publicIds: [], blocked: [], viewerGranted: [], liveStories: [IDS[0]] });
    expect((await mint(env, 'stories', [IDS[0], IDS[1]])).granted).toEqual([IDS[0]]);
  });
});
