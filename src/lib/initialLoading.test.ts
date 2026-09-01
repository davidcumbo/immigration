import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import { shouldShowInitialSkeleton } from './initialLoading';
import { queryKeys } from './queryKeys';

const pending = <T>() => new Promise<T>(() => {});

describe('warm route loading policy', () => {
  it('keeps cached profile content visible during a remount refetch', () => {
    const client = new QueryClient();
    const key = queryKeys.profiles.detail('user-1');
    const cachedProfile = { id: 'user-1', full_name: 'Cached member' };
    client.setQueryData(key, cachedProfile);
    client.invalidateQueries({ queryKey: key });

    const observer = new QueryObserver(client, {
      queryKey: key,
      queryFn: () => pending<typeof cachedProfile>(),
      staleTime: 0,
      refetchOnMount: true,
    });
    const unsubscribe = observer.subscribe(() => {});
    const result = observer.getCurrentResult();

    expect(result.data).toEqual(cachedProfile);
    expect(result.isFetching).toBe(true);
    expect(shouldShowInitialSkeleton(result.data, result.isLoading)).toBe(false);
    unsubscribe();
  });

  it('uses the authenticated profile as visible placeholder during a cold query fetch', () => {
    const client = new QueryClient();
    const authProfile = { id: 'user-1', full_name: 'Authenticated member' };
    const observer = new QueryObserver(client, {
      queryKey: queryKeys.profiles.detail('user-1'),
      queryFn: () => pending<typeof authProfile>(),
      placeholderData: authProfile,
    });
    const unsubscribe = observer.subscribe(() => {});
    const result = observer.getCurrentResult();

    expect(result.data).toEqual(authProfile);
    expect(result.isFetching).toBe(true);
    expect(shouldShowInitialSkeleton(result.data, result.isLoading)).toBe(false);
    unsubscribe();
  });

  it('still shows a skeleton when there is no usable data on a cold load', () => {
    expect(shouldShowInitialSkeleton(undefined, true)).toBe(true);
    expect(shouldShowInitialSkeleton(null, true)).toBe(true);
    expect(shouldShowInitialSkeleton({ id: 'user-1' }, true)).toBe(false);
  });
});
