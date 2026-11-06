import { describe, expect, it } from 'vitest';
import { handleAccountDelete, isConfirmed, purgePrefixes, userObjectPrefixes, type AccountDeleteDeps } from './delete';

const UNTIL = '2026-11-20T15:00:00+00:00';

/** `limits` records every allowance spent as kind:account; the hold is asked (and answers "nothing held") unless a test says otherwise. */
function deps(overrides: Partial<AccountDeleteDeps> = {}): AccountDeleteDeps & { calls: string[]; purged: string[]; limits: string[] } {
  const calls: string[] = [];
  const purged: string[] = [];
  const limits: string[] = [];
  return {
    calls,
    purged,
    limits,
    getBearerToken: (request) => request.headers.get('Authorization')?.replace('Bearer ', '') ?? null,
    getUserIdFresh: async (token) => (token === 'good' ? 'user-1' : null),
    readBoundedJson: async (request) => request.json(),
    allowRateLimit: async (key, kind) => {
      limits.push(`${kind}:${key}`);
      return true;
    },
    callUserRpc: async (fn, _args, token) => {
      calls.push(`${fn}:${token}`);
      return fn === 'account_exit_hold_self'
        ? { ok: true, status: 200, data: { count: 0, until: null } }
        : { ok: true, status: 200, data: { ok: true, cleared: 12 } };
    },
    purgeObjects: async (userId) => {
      purged.push(userId);
      return 3;
    },
    json: (data, status = 200, extra = {}) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', ...extra } }),
    ...overrides,
  };
}

const post = (body: unknown, token: string | null = 'good') => new Request('https://immitrip.com/api/account/delete', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  body: JSON.stringify(body),
});

describe('isConfirmed', () => {
  it('is only the literal confirmation', () => {
    expect(isConfirmed({ confirm: true })).toBe(true);
    expect(isConfirmed({ confirm: 'true' })).toBe(false);
    expect(isConfirmed({ confirm: 1 })).toBe(false);
    expect(isConfirmed({})).toBe(false);
    expect(isConfirmed([true])).toBe(false);
    expect(isConfirmed(null)).toBe(false);
  });
});

describe('handleAccountDelete', () => {
  it('deletes as the member, then purges the files', async () => {
    const d = deps();
    const response = await handleAccountDelete(post({ confirm: true }), d);
    expect(response.status).toBe(200);
    expect(d.calls).toEqual(['account_exit_hold_self:good', 'account_delete_self:good']);
    expect(d.limits).toEqual(['account_exit_hold:user-1', 'account_delete:user-1']);
    expect(d.purged).toEqual(['user-1']);
  });

  it('needs a fresh session, a confirmation and a quiet account, in that order', async () => {
    expect((await handleAccountDelete(post({ confirm: true }, null), deps())).status).toBe(401);
    expect((await handleAccountDelete(post({ confirm: true }, 'stale'), deps())).status).toBe(401);
    const d = deps();
    expect((await handleAccountDelete(post({}), d)).status).toBe(400);
    expect(d.calls).toEqual(['account_exit_hold_self:good']);
    const limited = deps({ allowRateLimit: async () => false });
    expect((await handleAccountDelete(post({ confirm: true }), limited)).status).toBe(429);
    expect(limited.calls).toEqual([]);
  });

  it('says the feature is off while the function is missing, fails closed otherwise, and never purges first', async () => {
    const missing = deps({ callUserRpc: async () => ({ ok: false, status: 404, data: { code: 'PGRST202' } }) });
    const off = await handleAccountDelete(post({ confirm: true }), missing);
    expect(off.status).toBe(404);
    expect(await off.json()).toMatchObject({ code: 'ACCOUNT_DELETE_OFF' });
    expect(missing.purged).toEqual([]);
    const broken = deps({ callUserRpc: async () => ({ ok: false, status: 500, data: {} }) });
    expect((await handleAccountDelete(post({ confirm: true }), broken)).status).toBe(503);
    expect(broken.purged).toEqual([]);
  });

  it('still answers ok when the file purge fails: the account is already gone', async () => {
    const d = deps({ purgeObjects: async () => { throw new Error('r2'); } });
    expect((await handleAccountDelete(post({ confirm: true }), d)).status).toBe(200);
  });

  describe('a specialist with confirmed services still to perform', () => {
    const refusal = (details: unknown) => ({
      ok: false,
      status: 409,
      data: { code: '409', message: 'Confirmed services must finish first.', hint: 'confirmed_services', details },
    });
    /** The hold answers nothing held (a service confirmed after the check), and the DATABASE function refuses. */
    const refusedByTheFunction = (details: unknown) => async (fn: string) => (
      fn === 'account_exit_hold_self' ? { ok: true, status: 200, data: { count: 0, until: null } } : refusal(details)
    );

    it('is told at once, from the pre-check, without spending a single attempt to delete', async () => {
      const calls: string[] = [];
      const d = deps({
        callUserRpc: async (fn) => {
          calls.push(fn);
          return { ok: true, status: 200, data: { count: 2, until: UNTIL } };
        },
      });
      for (let click = 0; click < 5; click += 1) {
        const response = await handleAccountDelete(post({ confirm: true }), d);
        expect(response.status).toBe(409);
        expect(await response.json()).toEqual({
          error: 'Confirmed services must finish first.', code: 'CONFIRMED_SERVICES', count: 2, until: '2026-11-20T15:00:00.000Z',
        });
      }
      expect(calls).toEqual(Array(5).fill('account_exit_hold_self'));
      expect(d.limits.filter((entry) => entry.startsWith('account_delete:'))).toEqual([]);
      expect(d.purged).toEqual([]);
    });

    it('asks from its own allowance: when that is spent the answer is 429, and nothing is asked of the database', async () => {
      const d = deps({ allowRateLimit: async (_key, kind) => kind !== 'account_exit_hold' });
      const response = await handleAccountDelete(post({ confirm: true }), d);
      expect(response.status).toBe(429);
      expect(d.calls).toEqual([]);
    });

    it('still bounds the attempts of a member who is not held', async () => {
      const d = deps({ allowRateLimit: async (_key, kind) => kind !== 'account_delete' });
      const response = await handleAccountDelete(post({ confirm: true }), d);
      expect(response.status).toBe(429);
      expect(d.calls).toEqual(['account_exit_hold_self:good']);
      expect(d.purged).toEqual([]);
    });

    it('is told how many and until when when the database function refuses, and NOTHING of theirs is touched', async () => {
      const d = deps({ callUserRpc: refusedByTheFunction(JSON.stringify({ count: 2, until: UNTIL })) });
      const response = await handleAccountDelete(post({ confirm: true }), d);
      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({
        error: 'Confirmed services must finish first.', code: 'CONFIRMED_SERVICES', count: 2, until: '2026-11-20T15:00:00.000Z',
      });
      expect(d.purged).toEqual([]);
    });

    it('is held all the same when the numbers cannot be read', async () => {
      const d = deps({ callUserRpc: refusedByTheFunction('garbage') });
      const response = await handleAccountDelete(post({ confirm: true }), d);
      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({ code: 'CONFIRMED_SERVICES', count: null, until: null });
      expect(d.purged).toEqual([]);
    });

    it('is not mistaken for any other refusal: another 409 is a failure, and files are still not purged', async () => {
      const other = deps({
        callUserRpc: async (fn) => (fn === 'account_exit_hold_self'
          ? { ok: true, status: 200, data: { count: 0, until: null } }
          : { ok: false, status: 409, data: { code: '409', hint: 'something_else' } }),
      });
      const response = await handleAccountDelete(post({ confirm: true }), other);
      expect(response.status).toBe(503);
      expect(await response.json()).toMatchObject({ code: 'ACCOUNT_DELETE_FAILED' });
      expect(other.purged).toEqual([]);
    });

    it('treats a pre-check that cannot be answered as no answer: the function decides', async () => {
      for (const answer of [
        { ok: false, status: 404, data: { code: 'PGRST202' } },
        { ok: false, status: 500, data: {} },
        { ok: true, status: 200, data: { count: 'two', until: UNTIL } },
        { ok: true, status: 200, data: { count: 2, until: null } },
      ]) {
        const d = deps({
          callUserRpc: async (fn) => (fn === 'account_exit_hold_self' ? answer : { ok: true, status: 200, data: { ok: true, cleared: 1 } }),
        });
        const response = await handleAccountDelete(post({ confirm: true }), d);
        expect(response.status).toBe(200);
        expect(d.purged).toEqual(['user-1']);
      }
    });
  });
});

describe('userObjectPrefixes', () => {
  it('covers every upload folder, public and private, and the story media', () => {
    expect(userObjectPrefixes('u1', ['avatars', 'journey'])).toEqual([
      'avatars/u1/', 'private/avatars/u1/', 'journey/u1/', 'private/journey/u1/', 'stories/u1/',
    ]);
  });
});

describe('purgePrefixes', () => {
  it('deletes page after page under each prefix', async () => {
    const deleted: string[][] = [];
    const pages: Record<string, Array<{ keys: string[]; cursor?: string }>> = {
      'avatars/u1/': [{ keys: ['avatars/u1/a.jpg', 'avatars/u1/b.jpg'], cursor: 'c1' }, { keys: ['avatars/u1/c.jpg'] }],
      'stories/u1/': [{ keys: [] }],
    };
    const bucket = {
      list: async ({ prefix, cursor }: { prefix: string; cursor?: string }) => {
        const list = pages[prefix] ?? [{ keys: [] }];
        const index = cursor ? list.findIndex((p) => p.cursor === cursor) + 1 : 0;
        const page = list[index];
        return { objects: page.keys.map((key) => ({ key })), truncated: Boolean(page.cursor), cursor: page.cursor };
      },
      delete: async (keys: string[]) => { deleted.push(keys); },
    } as unknown as R2Bucket;
    expect(await purgePrefixes(bucket, ['avatars/u1/', 'stories/u1/'])).toBe(3);
    expect(deleted).toEqual([['avatars/u1/a.jpg', 'avatars/u1/b.jpg'], ['avatars/u1/c.jpg']]);
  });
});
