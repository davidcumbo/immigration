import { describe, expect, it } from 'vitest';
import { GUIDE_ROUTE, handleGuide, parseGuideProgress, parseGuideWrite, type GuideDeps } from './guide';

type Call = { fn: string; args: Record<string, unknown>; token: string };

function deps(overrides: Partial<GuideDeps> = {}): GuideDeps & { calls: Call[] } {
  const calls: Call[] = [];
  return {
    calls,
    getBearerToken: (request) => request.headers.get('Authorization')?.replace('Bearer ', '') ?? null,
    getUserId: async (token) => (token === 'good' ? 'user-1' : null),
    readBoundedJson: async (request) => request.json(),
    allowRateLimit: async () => true,
    callUserRpc: async (fn, args, token) => {
      calls.push({ fn, args, token });
      const chapters = fn === 'first_visit_guide_set' ? { [String(args.p_chapter)]: { step: args.p_step, done: args.p_done } } : {};
      return { ok: true, status: 200, data: { enabled: true, chapters } };
    },
    json: (data, status = 200, extra = {}) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', ...extra } }),
    ...overrides,
  };
}

const request = (method: string, body?: unknown, token: string | null = 'good') => new Request(`https://immitrip.com${GUIDE_ROUTE}`, {
  method,
  headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  body: body === undefined ? undefined : JSON.stringify(body),
});

describe('parseGuideWrite', () => {
  it('takes exactly {chapter, step, done}', () => {
    expect(parseGuideWrite({ chapter: 'feed', step: 3, done: false })).toEqual({ chapter: 'feed', step: 3, done: false });
    expect(parseGuideWrite({ chapter: 'events', step: 0, done: true })).toEqual({ chapter: 'events', step: 0, done: true });
  });

  it('refuses an unknown chapter, a step out of range or a missing field', () => {
    expect(parseGuideWrite({ chapter: 'nowhere', step: 0, done: false })).toBeNull();
    expect(parseGuideWrite({ chapter: 'feed', step: -1, done: false })).toBeNull();
    expect(parseGuideWrite({ chapter: 'feed', step: 21, done: false })).toBeNull();
    expect(parseGuideWrite({ chapter: 'feed', step: 1.5, done: false })).toBeNull();
    expect(parseGuideWrite({ chapter: 'feed', step: 1 })).toBeNull();
    expect(parseGuideWrite(null)).toBeNull();
    expect(parseGuideWrite([])).toBeNull();
  });
});

describe('parseGuideProgress', () => {
  it('keeps known chapters and drops names it does not know', () => {
    expect(parseGuideProgress({ enabled: true, chapters: { feed: { step: 7, done: true }, other: { step: 1, done: false } } }))
      .toEqual({ enabled: true, chapters: { feed: { step: 7, done: true } } });
  });

  it('refuses a malformed answer', () => {
    expect(parseGuideProgress({ enabled: 'yes', chapters: {} })).toBeNull();
    expect(parseGuideProgress({ enabled: true, chapters: { feed: { step: 'x', done: true } } })).toBeNull();
    expect(parseGuideProgress({ enabled: true })).toBeNull();
  });
});

describe('handleGuide', () => {
  it('reads as the member, never cached', async () => {
    const d = deps();
    const response = await handleGuide(request('GET'), d);
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(await response.json()).toEqual({ ok: true, guide: { enabled: true, chapters: {} } });
    expect(d.calls).toEqual([{ fn: 'first_visit_guide_get', args: {}, token: 'good' }]);
  });

  it('writes a step as the member', async () => {
    const d = deps();
    const response = await handleGuide(request('PUT', { chapter: 'feed', step: 4, done: false }), d);
    expect(response.status).toBe(200);
    expect(d.calls).toEqual([{ fn: 'first_visit_guide_set', args: { p_chapter: 'feed', p_step: 4, p_done: false }, token: 'good' }]);
  });

  it('refuses a bad body before reaching the database', async () => {
    const d = deps();
    const response = await handleGuide(request('PUT', { chapter: 'feed', step: 99, done: false }), d);
    expect(response.status).toBe(400);
    expect(d.calls).toEqual([]);
  });

  it('answers 413 for a body over the limit', async () => {
    const d = deps({ readBoundedJson: async () => { throw new RangeError('too large'); } });
    expect((await handleGuide(request('PUT', {}), d)).status).toBe(413);
  });

  it('needs a session', async () => {
    expect((await handleGuide(request('GET', undefined, null), deps())).status).toBe(401);
    expect((await handleGuide(request('GET', undefined, 'bad'), deps())).status).toBe(401);
  });

  it('is rate limited per account', async () => {
    const response = await handleGuide(request('GET'), deps({ allowRateLimit: async () => false }));
    expect(response.status).toBe(429);
  });

  it('says GUIDE_OFF while the migration is not applied', async () => {
    const d = deps({ callUserRpc: async () => ({ ok: false, status: 404, data: { code: 'PGRST202' } }) });
    const response = await handleGuide(request('GET'), d);
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ code: 'GUIDE_OFF' });
  });

  it('never passes on an answer it cannot read', async () => {
    const d = deps({ callUserRpc: async () => ({ ok: true, status: 200, data: { enabled: 'maybe' } }) });
    expect((await handleGuide(request('GET'), d)).status).toBe(503);
  });

  it('allows only GET and PUT', async () => {
    expect((await handleGuide(request('DELETE'), deps())).status).toBe(405);
  });
});
