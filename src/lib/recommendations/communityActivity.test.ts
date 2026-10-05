import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchDailyCommunityJoinCount } from './communityActivity';
const mocks = vi.hoisted(() => ({ from: vi.fn(), select: vi.fn(), eq: vi.fn(), gte: vi.fn(), lt: vi.fn() }));
vi.mock('../supabase', () => ({ supabase: { from: mocks.from } }));
beforeEach(() => {
  vi.clearAllMocks(); mocks.from.mockReturnValue(mocks); mocks.select.mockReturnValue(mocks);
  mocks.eq.mockReturnValue(mocks); mocks.gte.mockReturnValue(mocks);
  mocks.lt.mockResolvedValue({ count: 2, error: null });
});
describe('daily community join count', () => {
  it('counts memberships started for this viewer only within the requested day', async () => {
    expect(await fetchDailyCommunityJoinCount('viewer', 'start', 'end')).toBe(2);
    expect(mocks.from).toHaveBeenCalledWith('group_members');
    expect(mocks.select).toHaveBeenCalledWith('group_id', { count: 'exact', head: true });
    expect(mocks.eq).toHaveBeenCalledWith('user_id', 'viewer');
    expect(mocks.gte).toHaveBeenCalledWith('joined_at', 'start');
    expect(mocks.lt).toHaveBeenCalledWith('joined_at', 'end');
  });
  it('propagates failed and missing counts instead of inventing zero additions', async () => {
    mocks.lt.mockResolvedValue({ count: null, error: new Error('denied') });
    await expect(fetchDailyCommunityJoinCount('viewer', 'start', 'end')).rejects.toThrow('denied');
    mocks.lt.mockResolvedValue({ count: null, error: null });
    await expect(fetchDailyCommunityJoinCount('viewer', 'start', 'end')).rejects.toThrow('unavailable');
  });
});
