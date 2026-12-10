import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('./dataUsage', () => ({ dataSaverOn: () => false }));
vi.mock('./freshAccessToken', () => ({
  freshAccessToken: vi.fn(async () => 'tok'),
}));
vi.mock('./profileViewClient', () => ({
  fetchProfileView: vi.fn(async () => ({
    profile: { id: 'p1', full_name: 'Ada' },
    posts: [{ id: 'post1' }],
    postsCount: 1,
    reposts: [],
    businessProfile: null,
  })),
}));

import { cancelProfilePrefetch, prefetchProfileViewData, scheduleProfilePrefetch } from './prefetchProfileView';
import { fetchProfileView } from './profileViewClient';
import { queryKeys } from './queryKeys';

describe('prefetchProfileView', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it('waits 200ms on intent before fetching /api/profile/view', async () => {
    vi.useFakeTimers();
    const setQueryData = vi.fn();
    const queryClient = { setQueryData } as never;
    scheduleProfilePrefetch(queryClient, 'p1', 'viewer');
    expect(fetchProfileView).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(199);
    expect(fetchProfileView).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await Promise.resolve();
    await Promise.resolve();
    expect(fetchProfileView).toHaveBeenCalledWith('p1', 'tok');
  });

  it('cancel before 200ms prevents the fetch', async () => {
    vi.useFakeTimers();
    const queryClient = { setQueryData: vi.fn() } as never;
    scheduleProfilePrefetch(queryClient, 'p2', 'viewer');
    cancelProfilePrefetch('p2');
    await vi.advanceTimersByTimeAsync(500);
    expect(fetchProfileView).not.toHaveBeenCalled();
  });

  it('seeds profile detail + posts cache for instant open', async () => {
    const setQueryData = vi.fn();
    const queryClient = { setQueryData } as never;
    await prefetchProfileViewData(queryClient, 'p1', 'viewer');
    expect(setQueryData).toHaveBeenCalledWith(queryKeys.profiles.detail('p1'), expect.objectContaining({ id: 'p1' }));
    expect(setQueryData).toHaveBeenCalledWith(
      queryKeys.profiles.posts('p1'),
      expect.objectContaining({ total: 1 }),
    );
  });
});
