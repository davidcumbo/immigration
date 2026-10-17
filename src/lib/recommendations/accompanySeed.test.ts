import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../supabase', () => ({ supabase: {} }));

import { seedAccompanyStatuses } from './accompany';
import { queryKeys } from '../queryKeys';

const VIEWER = 'viewer-a';
const status = (userId: string) => queryKeys.accompany.status(VIEWER, userId);

describe('seedAccompanyStatuses', () => {
  it('fills a missing entry and replaces one older than the list\'s request', () => {
    const client = new QueryClient();
    client.setQueryData(status('old'), { following: true }, { updatedAt: 1_000 });

    seedAccompanyStatuses(client, VIEWER, [['new', { following: false }], ['old', { following: false }]], 2_000);

    expect(client.getQueryData(status('new'))).toEqual({ following: false });
    expect(client.getQueryData(status('old'))).toEqual({ following: false });
  });

  it('keeps an entry written after the list was asked for — a tap the list never saw', () => {
    const client = new QueryClient();
    client.setQueryData(status('tapped'), { following: true }, { updatedAt: 3_000 });

    seedAccompanyStatuses(client, VIEWER, [['tapped', { following: false }]], 2_000);

    expect(client.getQueryData(status('tapped'))).toEqual({ following: true });
  });

  it('keeps an entry whose follow is still on its way, however old the entry', async () => {
    const client = new QueryClient();
    client.setQueryData(status('pending'), { following: true }, { updatedAt: 1_000 });
    const follow = client.getMutationCache().build(client, {
      mutationKey: status('pending'),
      mutationFn: () => new Promise<void>(() => { /* the server has not answered */ }),
    });
    void follow.execute(undefined);

    seedAccompanyStatuses(client, VIEWER, [['pending', { following: false }]], 2_000);

    expect(client.getQueryData(status('pending'))).toEqual({ following: true });
  });

  it('keeps an entry waiting to be read back — a follow that settled with no button mounted to re-read it', async () => {
    const client = new QueryClient();
    client.setQueryData(status('settled'), { following: true }, { updatedAt: 1_000 });
    const follow = client.getMutationCache().build(client, {
      mutationKey: status('settled'),
      mutationFn: async () => undefined,
      // As useAccompanyRelationship settles: the status is marked for a re-read, which nothing makes.
      onSettled: () => client.invalidateQueries({ queryKey: status('settled') }),
    });
    await follow.execute(undefined);
    expect(client.isMutating({ mutationKey: status('settled') })).toBe(0);

    // A list asked before the follow settled, answered from before the server took it.
    seedAccompanyStatuses(client, VIEWER, [['settled', { following: false }]], 2_000);

    expect(client.getQueryData(status('settled'))).toEqual({ following: true });
    expect(client.getQueryState(status('settled'))?.isInvalidated).toBe(true);
  });

  it('fills an entry whose own read failed: an error is not an answer', () => {
    const client = new QueryClient();
    client.getQueryCache().build(client, { queryKey: status('failed') }).setState({ status: 'error', error: new Error('down') });

    seedAccompanyStatuses(client, VIEWER, [['failed', { following: true }]], 2_000);

    expect(client.getQueryData(status('failed'))).toEqual({ following: true });
  });

  it('writes only under the viewer it was given', () => {
    const client = new QueryClient();
    seedAccompanyStatuses(client, VIEWER, [['someone', { following: false }]], 2_000);
    expect(client.getQueryData(queryKeys.accompany.status('viewer-b', 'someone'))).toBeUndefined();
  });
});
