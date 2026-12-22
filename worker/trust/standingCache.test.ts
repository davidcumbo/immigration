import { beforeEach, describe, expect, it, vi } from 'vitest';

const cacheGetOrSet = vi.fn();
const cacheSet = vi.fn(async () => true);
const cacheDelete = vi.fn(async () => true);

vi.mock('../cache/cache', () => ({
  cacheGetOrSet: (...args: unknown[]) => cacheGetOrSet(...args),
  cacheSet: (...args: unknown[]) => cacheSet(...args),
  cacheDelete: (...args: unknown[]) => cacheDelete(...args),
}));

import { forgetTrustStanding, trustGateSnapshotCached } from './standingCache';

describe('trustGateSnapshotCached', () => {
  beforeEach(() => {
    cacheGetOrSet.mockReset();
    cacheSet.mockReset();
    cacheSet.mockResolvedValue(true);
    cacheDelete.mockReset();
    cacheDelete.mockResolvedValue(true);
  });

  it('returns the cached snapshot and mirrors can_dm / strikes keys', async () => {
    cacheGetOrSet.mockImplementation(async (_env, options: { load: () => Promise<unknown> }) => {
      return options.load();
    });
    const call = vi.fn(async () => ({
      ok: true,
      data: { level: 2, restricted_dm: false, restricted_comment: false, restricted_post: false, strikes: 1 },
    }));
    const snap = await trustGateSnapshotCached(
      {} as never,
      { userId: '11111111-1111-1111-1111-111111111111', token: 'tok', call },
    );
    expect(snap).toEqual({ level: 2, restrictedDm: false, restrictedComment: false, restrictedPost: false, strikes: 1, unavailable: false });
    expect(call).toHaveBeenCalledWith('trust_my_snapshot', {}, 'tok');
    expect(cacheSet).toHaveBeenCalled();
  });

  it('fails closed to L0 when the RPC cannot answer', async () => {
    cacheGetOrSet.mockImplementation(async (_env, options: { load: () => Promise<unknown> }) => {
      return options.load();
    });
    const call = vi.fn(async () => ({ ok: false, data: null }));
    const snap = await trustGateSnapshotCached(
      {} as never,
      { userId: '11111111-1111-1111-1111-111111111111', token: 'tok', call },
    );
    expect(snap).toEqual({ level: 0, restrictedDm: true, restrictedComment: true, restrictedPost: true, strikes: 0, unavailable: true });
  });

  it('treats restricted_dm true as a DM lock', async () => {
    cacheGetOrSet.mockResolvedValue({ level: 1, restrictedDm: true, restrictedComment: false, restrictedPost: false, strikes: 0, unavailable: false });
    const snap = await trustGateSnapshotCached(
      {} as never,
      {
        userId: '11111111-1111-1111-1111-111111111111',
        token: 'tok',
        call: vi.fn(),
      },
    );
    expect(snap.restrictedDm).toBe(true);
    expect(snap.level).toBe(1);
  });

  it('drops the standing keys for one member', async () => {
    await forgetTrustStanding({} as never, '11111111-1111-1111-1111-111111111111');
    expect(cacheDelete).toHaveBeenCalledTimes(5);
  });
});
