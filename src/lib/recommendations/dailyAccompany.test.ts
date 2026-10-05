import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchDailyAccompanyCount } from './accompany';
const mocks = vi.hoisted(() => ({ from: vi.fn(), select: vi.fn(), eq: vi.fn(), gte: vi.fn(), lt: vi.fn() }));
vi.mock('../supabase', () => ({ supabase: { from: mocks.from } }));
beforeEach(() => {
  vi.clearAllMocks(); mocks.from.mockReturnValue(mocks); mocks.select.mockReturnValue(mocks);
  mocks.eq.mockReturnValue(mocks); mocks.gte.mockReturnValue(mocks);
  mocks.lt.mockResolvedValue({ count: 2, error: null });
});
describe('daily accompany count', () => {
  it('counts outgoing additions for this viewer only within the requested day', async () => {
    expect(await fetchDailyAccompanyCount('viewer', 'start', 'end')).toBe(2);
    expect(mocks.from).toHaveBeenCalledWith('user_follows');
    expect(mocks.select).toHaveBeenCalledWith('followed_id', { count: 'exact', head: true });
    expect(mocks.eq).toHaveBeenCalledWith('follower_id', 'viewer');
    expect(mocks.gte).toHaveBeenCalledWith('created_at', 'start');
    expect(mocks.lt).toHaveBeenCalledWith('created_at', 'end');
  });
  it('propagates failed and missing counts instead of inventing zero additions', async () => {
    mocks.lt.mockResolvedValue({ count: null, error: new Error('denied') });
    await expect(fetchDailyAccompanyCount('viewer', 'start', 'end')).rejects.toThrow('denied');
    mocks.lt.mockResolvedValue({ count: null, error: null });
    await expect(fetchDailyAccompanyCount('viewer', 'start', 'end')).rejects.toThrow('unavailable');
  });
});
