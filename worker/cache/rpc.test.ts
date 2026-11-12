/**
 * The caller side of the shared-read semaphore (worker/cache/rpc.ts).
 *
 * callSharedServiceRpc is the only way the Worker reaches a service-role shared read: through the
 * RateLimiter object when it is bound — which then holds the key, so no credential travels with the
 * call — and straight to PostgREST with the service key only where it is not (tests, local dev).
 * It resolves on a non-2xx, so a full queue is an answer the route can number, not an exception.
 * callJsonRpc keeps forwarding the caller's token, and only the token.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { callJsonRpc, callSharedServiceRpc } from './rpc';

const SERVICE_KEY = 'service-role-key-value';
const BODY = { p_service_id: 'aaaaaaaa-1111-4111-8111-bbbbbbbbbbbb', p_week_start: '2026-10-19' };

type Seen = { name: string; url: string; init: RequestInit };

/** A RATE_LIMITER binding whose object answers `answer` and records what it was sent. */
function semaphore(answer: () => Response) {
  const seen: Seen[] = [];
  const namespace = {
    idFromName: (name: string) => name,
    get: (name: string) => ({
      fetch: async (url: string, init: RequestInit) => {
        seen.push({ name, url, init });
        return answer();
      },
    }),
  } as unknown as DurableObjectNamespace;
  return { namespace, seen };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('callSharedServiceRpc', () => {
  it('goes through the one semaphore object with the function and the body, and no credential at all', async () => {
    const { namespace, seen } = semaphore(() => Response.json({ bookable: true }));
    const upstream = vi.fn();
    vi.stubGlobal('fetch', upstream);
    const result = await callSharedServiceRpc(
      { SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY, RATE_LIMITER: namespace },
      'booking_slots_shared',
      BODY,
    );
    expect(result).toEqual({ ok: true, status: 200, data: { bookable: true } });
    expect(upstream).not.toHaveBeenCalled();
    expect(seen).toHaveLength(1);
    expect(seen[0].name).toBe('shared-read-rpc:v1:booking_slots_shared');
    expect(seen[0].url).toBe('https://rpc-coordinator/shared-read-rpc');
    expect(JSON.parse(String(seen[0].init.body))).toEqual({ functionName: 'booking_slots_shared', body: BODY });
    const headers = new Headers(seen[0].init.headers);
    expect(headers.get('Authorization')).toBeNull();
    expect(headers.get('apikey')).toBeNull();
    expect(JSON.stringify(seen[0].init)).not.toContain(SERVICE_KEY);
  });

  it('resolves on a non-2xx — a full queue or a timeout is an answer, not an exception', async () => {
    for (const [status, body] of [[503, { error: 'RPC queue full.' }], [504, { error: 'RPC upstream timeout.' }], [422, { hint: 'booking_range_invalid' }]] as const) {
      const { namespace } = semaphore(() => Response.json(body, { status }));
      expect(await callSharedServiceRpc({ SUPABASE_URL: 'https://db.test', RATE_LIMITER: namespace }, 'booking_slots_shared', BODY))
        .toEqual({ ok: false, status, data: body });
    }
    const { namespace } = semaphore(() => new Response('upstream said nothing useful', { status: 502 }));
    expect(await callSharedServiceRpc({ SUPABASE_URL: 'https://db.test', RATE_LIMITER: namespace }, 'booking_slots_shared', BODY))
      .toEqual({ ok: false, status: 502, data: null });
  });

  it('without the binding calls PostgREST directly with the service key, and refuses without one', async () => {
    const upstream = vi.fn(async () => Response.json({ hint: 'booking_range_invalid' }, { status: 422 }));
    vi.stubGlobal('fetch', upstream);
    const result = await callSharedServiceRpc({ SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY }, 'booking_slots_shared', BODY);
    expect(result).toEqual({ ok: false, status: 422, data: { hint: 'booking_range_invalid' } });
    const [url, init] = upstream.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain('https://db.test/rest/v1/rpc/booking_slots_shared?');
    expect(url).toContain('p_service_id=');
    expect(url).toContain('p_week_start=');
    const headers = new Headers(init.headers);
    expect(headers.get('apikey')).toBe(SERVICE_KEY);
    expect(headers.get('Authorization')).toBe(`Bearer ${SERVICE_KEY}`);
    expect(init.method).toBe('GET');
    expect(init.body).toBeUndefined();

    upstream.mockClear();
    expect(await callSharedServiceRpc({ SUPABASE_URL: 'https://db.test' }, 'booking_slots_shared', BODY)).toEqual({ ok: false, status: 503, data: null });
    expect(upstream).not.toHaveBeenCalled();
  });
});

describe('callJsonRpc', () => {
  it('without the binding calls PostgREST directly with the anon key and the caller token', async () => {
    const upstream = vi.fn(async () => Response.json({ posts: [] }));
    vi.stubGlobal('fetch', upstream);
    expect(await callJsonRpc({ SUPABASE_URL: 'https://db.test', SUPABASE_ANON_KEY: 'anon' }, 'caller-jwt', 'get_cached_feed_page', { p_page: 0 }, 'feed_page'))
      .toEqual({ posts: [] });
    const [url, init] = upstream.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://db.test/rest/v1/rpc/get_cached_feed_page?p_page=0');
    const headers = new Headers(init.headers);
    expect(headers.get('apikey')).toBe('anon');
    expect(headers.get('Authorization')).toBe('Bearer caller-jwt');
    expect(init.method).toBe('GET');
    expect(init.body).toBeUndefined();
  });

  it('forwards the caller’s token to the semaphore, and throws on a non-2xx', async () => {
    const { namespace, seen } = semaphore(() => Response.json({ posts: [] }));
    const env = { SUPABASE_URL: 'https://db.test', SUPABASE_ANON_KEY: 'anon', RATE_LIMITER: namespace };
    expect(await callJsonRpc(env, 'caller-jwt', 'get_cached_feed_page', { p_page: 0 }, 'feed_page')).toEqual({ posts: [] });
    expect(new Headers(seen[0].init.headers).get('Authorization')).toBe('Bearer caller-jwt');
    expect(JSON.parse(String(seen[0].init.body))).toEqual({ functionName: 'get_cached_feed_page', body: { p_page: 0 } });

    const full = semaphore(() => Response.json({ error: 'RPC queue full.' }, { status: 503 }));
    await expect(callJsonRpc({ ...env, RATE_LIMITER: full.namespace }, 'caller-jwt', 'get_cached_feed_page', {}, 'feed_page'))
      .rejects.toThrow('feed_page_rpc_503');
  });
});
