import { describe, expect, it, vi } from 'vitest';
import { applyAuthDenyEvent, parseAuthDenyEvent } from './authDenyEvents';
import { authDenyUserKey } from '../auth/denylist';

const U1 = '11111111-1111-4111-8111-111111111111';
const U2 = '22222222-2222-4222-8222-222222222222';

function fakeKv() {
  const store = new Map<string, string>();
  return {
    store,
    get: vi.fn(async (key: string) => store.get(key) ?? null),
    put: vi.fn(async (key: string, value: string) => { store.set(key, value); }),
    delete: vi.fn(async (key: string) => { store.delete(key); }),
  };
}

describe('authDenyEvents', () => {
  it('parses deny/clear uuid lists and refuses junk', () => {
    expect(parseAuthDenyEvent({ v: 1, kind: 'auth_deny', deny: [U1], clear: [U2] })).toEqual({
      deny: [U1],
      clear: [U2],
    });
    expect(parseAuthDenyEvent({ v: 1, kind: 'auth_deny', deny: ['not-a-uuid'], clear: [] })).toBeNull();
    expect(parseAuthDenyEvent({ v: 1, kind: 'auth_deny', deny: [], clear: [] })).toBeNull();
  });

  it('applies deny and clear to CACHE_KV', async () => {
    const kv = fakeKv();
    const outcome = await applyAuthDenyEvent({ CACHE_KV: kv }, { deny: [U1], clear: [U2] });
    expect(outcome).toEqual({ denied: 1, cleared: 1, failed: 0 });
    expect(kv.store.has(authDenyUserKey(U1))).toBe(true);
    expect(kv.store.has(authDenyUserKey(U2))).toBe(false);
  });
});
