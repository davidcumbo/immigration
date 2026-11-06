import { describe, expect, it } from 'vitest';
import { handleAccountExitHold, holdOfRefusal, parseHold, functionMissing, type AccountExitHoldDeps } from './exitHold';

const UNTIL = '2026-11-20T15:00:00+00:00';

function deps(overrides: Partial<AccountExitHoldDeps> = {}): AccountExitHoldDeps & { calls: string[]; limited: string[] } {
  const calls: string[] = [];
  const limited: string[] = [];
  return {
    calls,
    limited,
    getBearerToken: (request) => request.headers.get('Authorization')?.replace('Bearer ', '') ?? null,
    getUserId: async (token) => (token === 'good' ? 'user-1' : null),
    allowRateLimit: async (key, kind) => {
      limited.push(`${kind}:${key}`);
      return true;
    },
    callUserRpc: async (fn, args, token) => {
      calls.push(`${fn}:${JSON.stringify(args)}:${token}`);
      return { ok: true, status: 200, data: { count: 2, until: UNTIL } };
    },
    json: (data, status = 200, extra = {}) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', ...extra } }),
    ...overrides,
  };
}

const get = (token: string | null = 'good') => new Request('https://immitrip.com/api/account/exit-hold', {
  method: 'GET',
  headers: token ? { Authorization: `Bearer ${token}` } : {},
});

describe('parseHold', () => {
  it('reads what the database writes and normalises the end to ISO UTC', () => {
    expect(parseHold({ count: 2, until: UNTIL })).toEqual({ count: 2, until: '2026-11-20T15:00:00.000Z' });
    expect(parseHold({ count: 0, until: null })).toEqual({ count: 0, until: null });
  });

  it('refuses every other shape', () => {
    for (const bad of [
      null, undefined, 'x', 3, [], {},
      { count: -1, until: null },
      { count: 1.5, until: UNTIL },
      { count: '2', until: UNTIL },
      { count: 100_001, until: UNTIL },
      { count: 2, until: null },
      { count: 0, until: UNTIL },
      { count: 2, until: 'not a date' },
      { count: 2, until: 12 },
      { count: 2 },
    ]) {
      expect(parseHold(bad)).toBeNull();
    }
  });
});

describe('holdOfRefusal', () => {
  const refusal = (details: unknown, status = 409, hint: unknown = 'confirmed_services') => ({
    ok: false, status, data: { code: String(status), message: 'Confirmed services must finish first.', hint, details },
  });

  it('is the 409 the database raises, with its numbers', () => {
    expect(holdOfRefusal(refusal(JSON.stringify({ count: 3, until: UNTIL })))).toEqual({ hold: { count: 3, until: '2026-11-20T15:00:00.000Z' } });
  });

  it('is still the refusal when the numbers cannot be read: the member is held', () => {
    expect(holdOfRefusal(refusal('not json'))).toEqual({ hold: null });
    expect(holdOfRefusal(refusal(undefined))).toEqual({ hold: null });
    expect(holdOfRefusal(refusal(JSON.stringify({ count: -4, until: UNTIL })))).toEqual({ hold: null });
  });

  it('is nothing else: another status, another hint, no body', () => {
    expect(holdOfRefusal(refusal('{}', 403))).toBeNull();
    expect(holdOfRefusal(refusal('{}', 409, 'account_blocked'))).toBeNull();
    expect(holdOfRefusal({ ok: false, status: 409, data: null })).toBeNull();
    expect(holdOfRefusal({ ok: false, status: 409, data: 'confirmed_services' })).toBeNull();
    expect(holdOfRefusal({ ok: true, status: 200, data: { ok: true } })).toBeNull();
  });
});

describe('functionMissing', () => {
  it('is a 404 or a PostgREST schema-cache miss', () => {
    expect(functionMissing({ ok: false, status: 404, data: {} })).toBe(true);
    expect(functionMissing({ ok: false, status: 400, data: { code: 'PGRST202' } })).toBe(true);
    expect(functionMissing({ ok: false, status: 500, data: { code: 'XX000' } })).toBe(false);
    expect(functionMissing({ ok: false, status: 500, data: null })).toBe(false);
  });
});

describe('handleAccountExitHold', () => {
  it('asks the database about the caller alone and says how many and until when, never cached', async () => {
    const d = deps();
    const response = await handleAccountExitHold(get(), d);
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(await response.json()).toEqual({ count: 2, until: '2026-11-20T15:00:00.000Z' });
    expect(d.calls).toEqual(['account_exit_hold_self:{}:good']);
    expect(d.limited).toEqual(['account_exit_hold:user-1']);
  });

  it('says nothing is held with count 0 and no end', async () => {
    const d = deps({ callUserRpc: async () => ({ ok: true, status: 200, data: { count: 0, until: null } }) });
    expect(await (await handleAccountExitHold(get(), d)).json()).toEqual({ count: 0, until: null });
  });

  it('needs a session the auth service knows, before it asks anything', async () => {
    for (const token of [null, 'stale']) {
      const d = deps();
      expect((await handleAccountExitHold(get(token), d)).status).toBe(401);
      expect(d.calls).toEqual([]);
      expect(d.limited).toEqual([]);
    }
  });

  it('is rate limited per account', async () => {
    const d = deps({ allowRateLimit: async () => false });
    const response = await handleAccountExitHold(get(), d);
    expect(response.status).toBe(429);
    expect(d.calls).toEqual([]);
  });

  it('is 404 while its function is not there, so the screen then shows nothing special', async () => {
    const d = deps({ callUserRpc: async () => ({ ok: false, status: 404, data: { code: 'PGRST202' } }) });
    const response = await handleAccountExitHold(get(), d);
    expect(response.status).toBe(404);
    expect(((await response.json()) as { code: string }).code).toBe('ACCOUNT_EXIT_HOLD_OFF');
  });

  it('is 503 when the database fails or answers a shape it should not — never "nothing is held"', async () => {
    for (const answer of [
      { ok: false, status: 500, data: { code: 'XX000' } },
      { ok: true, status: 200, data: { count: 'two', until: UNTIL } },
      { ok: true, status: 200, data: null },
      { ok: true, status: 200, data: { count: 2, until: null } },
    ]) {
      const d = deps({ callUserRpc: async () => answer });
      const response = await handleAccountExitHold(get(), d);
      expect(response.status).toBe(503);
      expect(((await response.json()) as { code: string }).code).toBe('ACCOUNT_EXIT_HOLD_FAILED');
    }
  });
});
