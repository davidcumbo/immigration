import { describe, expect, it, vi, afterEach } from 'vitest';
import {
  callUserRpc,
  callUserSelect,
  callUserWrite,
  rpcArgsAsSearchParams,
  shouldUseReplicaGet,
  REPLICA_SAFE_READ_RPCS,
} from './supabaseRpc';

describe('rpcArgsAsSearchParams', () => {
  it('encodes scalars, Postgres array literals, and omits nulls', () => {
    const params = rpcArgsAsSearchParams({
      p_limit: 12,
      p_flag: true,
      p_ids: ['a', 'b'],
      p_uuids: ['11111111-1111-4111-8111-111111111111'],
      p_skip: undefined,
      p_turismo_cursor: null,
    });
    expect(params.get('p_limit')).toBe('12');
    expect(params.get('p_flag')).toBe('true');
    // PostgREST GET casts to SQL arrays; JSON ["a","b"] 400s as a malformed array literal.
    expect(params.get('p_ids')).toBe('{a,b}');
    expect(params.get('p_uuids')).toBe('{11111111-1111-4111-8111-111111111111}');
    // Omitting null is required: "null" as a query string is an invalid timestamptz.
    expect(params.has('p_turismo_cursor')).toBe(false);
    expect(params.has('p_skip')).toBe(false);
  });
});

describe('shouldUseReplicaGet', () => {
  it('auto-GETs allowlisted reads and keeps writes on POST', () => {
    expect(shouldUseReplicaGet('feed_page_overlay')).toBe(true);
    expect(shouldUseReplicaGet('shorts_playback_facts')).toBe(true);
    expect(REPLICA_SAFE_READ_RPCS.has('shorts_delete')).toBe(false);
    expect(shouldUseReplicaGet('shorts_delete')).toBe(false);
  });

  it('honours explicit get override', () => {
    expect(shouldUseReplicaGet('shorts_delete', { get: true })).toBe(true);
    expect(shouldUseReplicaGet('feed_page_overlay', { get: false })).toBe(false);
  });
});

describe('callUserRpc get / allowlist', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('issues GET with query args against the primary endpoint for a read', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      expect(url).toContain('/rest/v1/rpc/feed_page_overlay?');
      expect(url).toContain('p_post_ids=');
      return Response.json({ stamped: [] });
    });
    vi.stubGlobal('fetch', fetchMock);
    const result = await callUserRpc(
      'feed_page_overlay',
      { p_post_ids: ['11111111-1111-4111-8111-111111111111'], p_author_ids: [] },
      'jwt',
      { SUPABASE_URL: 'https://aqntoiismiwfjnknjhyk.supabase.co', SUPABASE_ANON_KEY: 'anon' },
      { get: true },
    );
    expect(result.ok).toBe(true);
    expect(fetchMock.mock.calls[0][1]?.method).toBe('GET');
    expect(String(fetchMock.mock.calls[0][0])).toMatch(/^https:\/\/aqntoiismiwfjnknjhyk\.supabase\.co\//);
  });

  it('auto-GETs allowlisted reads without an explicit get:true', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      expect(init?.method).toBe('GET');
      return Response.json({ ok: true });
    });
    vi.stubGlobal('fetch', fetchMock);
    await callUserRpc(
      'rec_blocked_among',
      { p_ids: ['11111111-1111-4111-8111-111111111111'] },
      'jwt',
      { SUPABASE_URL: 'https://aqntoiismiwfjnknjhyk.supabase.co', SUPABASE_ANON_KEY: 'anon' },
    );
  });

  it('keeps POST by default for writes', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      expect(init?.method).toBe('POST');
      return Response.json({ ok: true });
    });
    vi.stubGlobal('fetch', fetchMock);
    await callUserRpc(
      'shorts_delete',
      { p_short_id: '11111111-1111-4111-8111-111111111111' },
      'jwt',
      { SUPABASE_URL: 'https://aqntoiismiwfjnknjhyk.supabase.co', SUPABASE_ANON_KEY: 'anon' },
    );
    expect(String(fetchMock.mock.calls[0][0])).toMatch(/^https:\/\/aqntoiismiwfjnknjhyk\.supabase\.co\//);
  });

  it('keeps table reads as GET and table writes as POST on the primary endpoint', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
      Response.json({ ok: true }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const env = {
      SUPABASE_URL: 'https://aqntoiismiwfjnknjhyk.supabase.co',
      SUPABASE_ANON_KEY: 'anon',
    };

    await callUserSelect('profiles?select=id', 'jwt', env);
    await callUserWrite('POST', 'profiles', { display_name: 'Member' }, 'jwt', env);

    expect(fetchMock.mock.calls.map(([url, init]) => [String(url), init?.method])).toEqual([
      ['https://aqntoiismiwfjnknjhyk.supabase.co/rest/v1/profiles?select=id', 'GET'],
      ['https://aqntoiismiwfjnknjhyk.supabase.co/rest/v1/profiles', 'POST'],
    ]);
  });
});
