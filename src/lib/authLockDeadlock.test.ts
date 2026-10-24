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
import { afterEach, describe, expect, it } from 'vitest';
import { createClient } from '@supabase/supabase-js';

const STORAGE_KEY = 'auth-lock-test';
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function clientWithStoredSession() {
  const store = new Map<string, string>();
  store.set(STORAGE_KEY, JSON.stringify({
    access_token: 'access-token',
    refresh_token: 'refresh-token',
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    user: { id: '11111111-1111-4111-8111-111111111111', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' },
  }));
  return createClient('https://project.supabase.co', 'anon-key', {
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
    global: { fetch: async () => new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } }) },
  });
}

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
    const root = join(process.cwd(), 'src');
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
    walk(root);
    expect(offenders).toEqual([]);
  });
});
