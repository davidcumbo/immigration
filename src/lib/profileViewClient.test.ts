import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchProfileView } from './profileViewClient';

describe('fetchProfileView', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('fetches /api/profile/view with the id and the caller\'s bearer token', async () => {
    const fetchMock = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) =>
      new Response(JSON.stringify({ profile: { id: 'p-1' } }), { status: 200 }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await fetchProfileView('p-1', 'token-abc');

    expect(result).toEqual({ profile: { id: 'p-1' } });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe('/api/profile/view?id=p-1');
    expect((init as RequestInit).headers).toEqual({ Authorization: 'Bearer token-abc' });
  });

  it('returns null (fail-open) on a non-2xx response, never throws', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('nope', { status: 500 })));
    await expect(fetchProfileView('p-1', 'token-abc')).resolves.toBeNull();
  });

  it('returns null (fail-open) on a network error, never throws', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('network down'); }));
    await expect(fetchProfileView('p-1', 'token-abc')).resolves.toBeNull();
  });

  it('de-duplicates concurrent callers for the same (profileId, token) into one network call', async () => {
    let resolveFetch!: (r: Response) => void;
    const fetchMock = vi.fn(() => new Promise<Response>((resolve) => { resolveFetch = resolve; }));
    vi.stubGlobal('fetch', fetchMock);

    const first = fetchProfileView('p-1', 'token-abc');
    const second = fetchProfileView('p-1', 'token-abc');
    expect(fetchMock).toHaveBeenCalledTimes(1);

    resolveFetch(new Response(JSON.stringify({ profile: { id: 'p-1' } }), { status: 200 }));
    const [a, b] = await Promise.all([first, second]);
    expect(a).toEqual(b);
  });

  it('does NOT de-duplicate across different profile ids or different callers', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ profile: null }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    await Promise.all([
      fetchProfileView('p-1', 'token-abc'),
      fetchProfileView('p-2', 'token-abc'),
      fetchProfileView('p-1', 'token-different-user'),
    ]);

    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('issues a fresh request after a previous call has settled', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ profile: null }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    await fetchProfileView('p-1', 'token-abc');
    await fetchProfileView('p-1', 'token-abc');

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
