// @vitest-environment jsdom

/**
 * The whole app froze until it was closed and reopened (owner, 2026-10-24: Panfilo's "Oi" never left
 * the phone, the Market stayed on its skeletons, even the session pulse stopped).
 *
 * supabase-js holds its auth lock while it waits for every onAuthStateChange listener, and every
 * Supabase call reads the session through that lock. Coming back to the app (hidden → visible)
 * recovers the session under the lock and fires SIGNED_IN; a listener that awaited a Supabase call
 * there queued that call behind itself — with no timeout — and every later call queued behind both.
 * These tests run the REAL client, so they fail if either the trap or the way out changes.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createClient } from '@supabase/supabase-js';
import { REFRESH_TIMEOUT_MS, authUrlPrefix, boundTokenRefresh } from './authBoundedFetch';

const STORAGE_KEY = 'auth-lock-test';
const PROJECT_URL = 'https://project.supabase.co';
const AUTH_PREFIX = authUrlPrefix(PROJECT_URL);
const USER = { id: '11111111-1111-4111-8111-111111111111', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' };

/** Supabase Auth's answer to a refresh: a new session. */
const refreshed = () => new Response(JSON.stringify({
  access_token: 'new-access-token', refresh_token: 'new-refresh-token', token_type: 'bearer', expires_in: 3600,
  expires_at: Math.floor(Date.now() / 1000) + 3600, user: USER,
}), { status: 200, headers: { 'Content-Type': 'application/json' } });

/** A network that answers after `ms` — slow but alive — and counts the refreshes it was sent. */
function slowNetwork(ms: number, answer: (url: string) => Response) {
  const refreshes: number[] = [];
  const impl: typeof fetch = (input, init) => {
    const url = String(input);
    if (url.includes('grant_type=refresh_token')) refreshes.push(Date.now());
    return new Promise<Response>((resolve, reject) => {
      const timer = setTimeout(() => resolve(answer(url)), ms);
      init?.signal?.addEventListener('abort', () => { clearTimeout(timer); reject(new DOMException('The operation was aborted.', 'AbortError')); });
    });
  };
  return { impl, refreshes };
}
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const answering: typeof fetch = async () => new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } });

function clientWithStoredSession(options: { expiresInSeconds?: number; fetch?: typeof fetch; store?: Map<string, string> } = {}) {
  const store = options.store ?? new Map<string, string>();
  store.set(STORAGE_KEY, JSON.stringify({
    access_token: 'access-token',
    refresh_token: 'refresh-token',
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + (options.expiresInSeconds ?? 3600),
    user: { id: '11111111-1111-4111-8111-111111111111', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' },
  }));
  return createClient(PROJECT_URL, 'anon-key', {
    auth: {
      storageKey: STORAGE_KEY,
      storage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => { store.set(key, value); },
        removeItem: (key: string) => { store.delete(key); },
      },
      persistSession: true,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    global: { fetch: options.fetch ?? answering },
  });
}

/** A network that took the request and never answers, nor fails — until the request is aborted. */
const neverAnswers: typeof fetch = (_input, init) => new Promise<Response>((_resolve, reject) => {
  init?.signal?.addEventListener('abort', () => reject(new DOMException('The operation was aborted.', 'AbortError')));
});

/** What the browser does when the member comes back to the app: the client recovers the session under its lock. */
function comeBackToTheApp(client: ReturnType<typeof clientWithStoredSession>): void {
  Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
  void (client.auth as unknown as { _onVisibilityChanged(calledFromInitialize: boolean): Promise<void> })._onVisibilityChanged(false);
}

/** Whether a Supabase call still answers, or is stuck behind the lock. */
async function answersWithin(call: Promise<unknown>, ms: number): Promise<'answered' | 'frozen'> {
  return Promise.race([call.then(() => 'answered' as const), sleep(ms).then(() => 'frozen' as const)]);
}

afterEach(() => {
  Reflect.deleteProperty(document, 'visibilityState');
});

describe('the Supabase auth lock: a listener never waits for a Supabase call', () => {
  // Every table read and every Worker call reads the access token through auth.getSession(), so
  // getSession() stands for all of them here (and keeps this file out of direct-db-audit's count).
  it('the trap: a listener that awaits a Supabase call on SIGNED_IN freezes every later call', async () => {
    const client = clientWithStoredSession();
    await client.auth.initialize();
    client.auth.onAuthStateChange(async (event) => {
      if (event === 'SIGNED_IN') await client.auth.getSession();
    });
    await sleep(20);

    comeBackToTheApp(client);
    await sleep(20);

    expect(await answersWithin(client.auth.getSession(), 300)).toBe('frozen');
    expect(await answersWithin(client.auth.getUser(), 300)).toBe('frozen');
  });

  it('the way out: dispatching the call after the lock (as MyJourneyPage does) keeps every call answering', async () => {
    const client = clientWithStoredSession();
    await client.auth.initialize();
    let loaded = false;
    client.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_IN') {
        setTimeout(() => {
          void client.auth.getSession().then(() => { loaded = true; });
        }, 0);
      }
    });
    await sleep(20);

    comeBackToTheApp(client);
    await sleep(20);

    expect(await answersWithin(client.auth.getSession(), 300)).toBe('answered');
    expect(await answersWithin(client.auth.getUser(), 300)).toBe('answered');
    await sleep(50);
    expect(loaded).toBe(true);
  });

  it('no auth listener anywhere in the app is async — the rule the freeze broke', () => {
    walkForAsyncListeners();
  });
});

describe('the token refresh on resume: one request that never answers must not hold the app', () => {
  afterEach(() => { vi.useRealTimers(); });

  /** Comes back to the app with a token about to expire, so auth-js refreshes it under its lock. */
  async function resume(fetchImpl: typeof fetch, store: Map<string, string>) {
    vi.useFakeTimers();
    const client = clientWithStoredSession({ expiresInSeconds: 30, fetch: fetchImpl, store });
    await vi.advanceTimersByTimeAsync(50);
    comeBackToTheApp(client);
    await vi.advanceTimersByTimeAsync(50);
    let answered = false;
    void client.auth.getSession().then(() => { answered = true; });
    return { client, answered: () => answered };
  }
  const stored = (store: Map<string, string>) => JSON.parse(store.get(STORAGE_KEY) ?? 'null') as { access_token?: string } | null;

  it('the trap: without a deadline, the refresh holds the lock and every call waits for as long as the network stays silent', async () => {
    const { answered } = await resume(neverAnswers, new Map());
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(answered()).toBe(false);
  });

  it('a dead connection: the app answers again within auth-js\'s budget, after at most two refreshes — and the member stays signed in', async () => {
    const store = new Map<string, string>();
    const refreshes: number[] = [];
    const dead: typeof fetch = (input, init) => {
      if (String(input).includes('grant_type=refresh_token')) refreshes.push(Date.now());
      return neverAnswers(input, init);
    };
    const { answered } = await resume(boundTokenRefresh(dead, AUTH_PREFIX), store);
    await vi.advanceTimersByTimeAsync(2 * REFRESH_TIMEOUT_MS + 2_000);
    expect(answered()).toBe(true);
    // Two attempts, the second on a new request one deadline (+ auth-js's 200 ms backoff) later — never five.
    expect(refreshes).toHaveLength(2);
    expect(refreshes[1] - refreshes[0]).toBe(REFRESH_TIMEOUT_MS + 200);
    // A network failure is retryable to auth-js: the stored session is kept, nobody is signed out.
    expect(stored(store)?.access_token).toBe('access-token');
  });

  it('a slow but alive Supabase Auth (6 s): the first refresh succeeds — one request, as before the deadline', async () => {
    const store = new Map<string, string>();
    const network = slowNetwork(6_000, () => refreshed());
    const { answered } = await resume(boundTokenRefresh(network.impl, AUTH_PREFIX), store);
    await vi.advanceTimersByTimeAsync(7_000);
    expect(answered()).toBe(true);
    expect(network.refreshes).toHaveLength(1);
    expect(stored(store)?.access_token).toBe('new-access-token');
  });

  it('headers that arrive but a body that stalls: also cut, retried, and never a sign-out', async () => {
    const store = new Map<string, string>();
    const stalledBody: typeof fetch = async (_input, init) => new Response(new ReadableStream<Uint8Array>({
      start(controller) {
        init?.signal?.addEventListener('abort', () => controller.error(new DOMException('The operation was aborted.', 'AbortError')));
      },
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    const { answered } = await resume(boundTokenRefresh(stalledBody, AUTH_PREFIX), store);
    await vi.advanceTimersByTimeAsync(2 * REFRESH_TIMEOUT_MS + 2_000);
    expect(answered()).toBe(true);
    expect(stored(store)?.access_token).toBe('access-token');
  });

  it('a sign-in is never cut: setSession completes even when GET /user takes 6 s', async () => {
    const store = new Map<string, string>();
    store.delete(STORAGE_KEY);
    vi.useFakeTimers();
    const network = slowNetwork(6_000, () => new Response(JSON.stringify(USER), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    const client = createClient(PROJECT_URL, 'anon-key', {
      auth: {
        storageKey: STORAGE_KEY,
        storage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); }, removeItem: (k: string) => { store.delete(k); } },
        persistSession: true, autoRefreshToken: false, detectSessionInUrl: false,
      },
      global: { fetch: boundTokenRefresh(network.impl, AUTH_PREFIX) },
    });
    // A token that expires in an hour: setSession checks it with GET /user, with no retry.
    const header = btoa(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).replace(/=+$/, '');
    const payload = btoa(JSON.stringify({ sub: USER.id, exp: Math.floor(Date.now() / 1000) + 3600 })).replace(/=+$/, '');
    let result: { error: unknown } | null = null;
    void client.auth.setSession({ access_token: `${header}.${payload}.sig`, refresh_token: 'refresh-token' }).then((r) => { result = r; });
    await vi.advanceTimersByTimeAsync(7_000);
    expect(result).not.toBeNull();
    expect(result!.error).toBeNull();
    expect(store.has(STORAGE_KEY)).toBe(true);
  });

  it('bounds only the refresh — never a sign-in, GET /user, an upload or a table read — and builds the URL as supabase-js does', async () => {
    const seen: Array<AbortSignal | null | undefined> = [];
    const recorder: typeof fetch = async (_input, init) => {
      seen.push(init?.signal);
      return new Response('{}', { status: 200 });
    };
    const bounded = boundTokenRefresh(recorder, AUTH_PREFIX);
    const own = new AbortController();
    const signalOf = async (url: string, init?: RequestInit) => { await bounded(url, init); return seen[seen.length - 1]; };
    expect(await signalOf(`${PROJECT_URL}/auth/v1/token?grant_type=refresh_token`, { method: 'POST' })).toBeInstanceOf(AbortSignal);
    expect(await signalOf(`${PROJECT_URL}/auth/v1/token?grant_type=password`, { method: 'POST' })).toBeUndefined();
    expect(await signalOf(`${PROJECT_URL}/auth/v1/user`)).toBeUndefined();
    expect(await signalOf(`${PROJECT_URL}/auth/v1/verify`, { method: 'POST' })).toBeUndefined();
    expect(await signalOf(`${PROJECT_URL}/rest/v1/products?select=*`)).toBeUndefined();
    expect(await signalOf(`${PROJECT_URL}/storage/v1/object/media/big.mp4`, { method: 'POST' })).toBeUndefined();
    expect(await signalOf(`${PROJECT_URL}/auth/v1/token?grant_type=refresh_token`, { method: 'POST', signal: own.signal })).toBe(own.signal);
    // With or without a trailing slash in the configured URL, the prefix is the one auth-js uses.
    expect(authUrlPrefix('https://project.supabase.co')).toBe('https://project.supabase.co/auth/v1/');
    expect(authUrlPrefix('https://project.supabase.co/')).toBe('https://project.supabase.co/auth/v1/');
    // A doubled slash is kept, exactly as supabase-js keeps it in the URL auth-js calls.
    expect(authUrlPrefix(' https://project.supabase.co// ')).toBe('https://project.supabase.co//auth/v1/');
  });
});

function walkForAsyncListeners(): void {
  const offenders: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name)) {
        const source = readFileSync(path, 'utf8');
        if (/onAuthStateChange\(\s*async\b/.test(source)) offenders.push(path);
      }
    }
  };
  walk(join(process.cwd(), 'src'));
  expect(offenders).toEqual([]);
}
