// @vitest-environment jsdom
//
// Driven with @tanstack/react-query's own MutationObserver against a real
// QueryClient — the same no-React-rendering approach feedQuery.test.ts already
// uses via InfiniteQueryObserver — rather than @testing-library/react, which
// is not a dependency of this project and no other test file here uses.
// jsdom is needed for the storage shim queryClient.ts relies on transitively
// through its imports (see setupStorage.ts).
//
// This exercises the REAL onMutate/cancelQueries/onError lifecycle via
// buildToggleMutationOptions, not a re-implementation of it — the only way to
// actually catch a race in the real cancelQueries ordering.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MutationObserver, QueryClient } from '@tanstack/react-query';
import {
  REPOST_TOGGLE_CONFIG,
  SAVE_TOGGLE_CONFIG,
  STAMP_TOGGLE_CONFIG,
  __testing,
  buildToggleMutationOptions,
  mergeFeedInteractions,
  type ToggleConfig,
} from './feedInteractionMutations';
import { queryKeys } from './queryKeys';
import { FEED_QUERY_KEY } from './feedQuery';
import { supabase } from './supabase';
import { socialApi } from './socialApi';

const VIEWER_A = '11111111-1111-4111-8111-111111111111';
const VIEWER_B = '22222222-2222-4222-8222-222222222222';
const POST_ID = 'post-1';

function makeFeedData(items: any[]) {
  return { pages: [{ items, nextPage: undefined, nextTurismoCursor: null }], pageParams: [0] };
}

function makeInteractions(overrides: Partial<{ stamped: string[]; reposted: string[]; saved: string[] }> = {}) {
  return {
    stamped: new Set(overrides.stamped ?? []),
    reposted: new Set(overrides.reposted ?? []),
    saved: new Set(overrides.saved ?? []),
  };
}

/** A resolver a test controls directly, to hold a mutation "in flight" on purpose. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => { resolve = res; });
  return { promise, resolve };
}

/**
 * `observer.mutate()` does not apply `onMutate`'s optimistic write
 * synchronously: onMutate itself starts with `await cancelQueries(...)`, so
 * the write happens after at least one microtask tick even when nothing is
 * actually in flight to cancel. Flushing the microtask queue (a macrotask via
 * setTimeout is deep enough to clear any chain of them) is what lets a test
 * observe the optimistic state before the mocked network call resolves.
 */
function flushMicrotasks(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/** Fires a mutation through a fresh MutationObserver and waits for it to settle. */
function runMutation(
  queryClient: QueryClient,
  config: ToggleConfig,
  viewerId: string | null,
  variables: { postId: string; isActive: boolean },
) {
  const observer = new MutationObserver(queryClient, buildToggleMutationOptions(queryClient, viewerId, config));
  return observer.mutate(variables);
}

/** Starts a mutation without awaiting it, so a test can inspect the optimistic window. */
function startMutation(
  queryClient: QueryClient,
  config: ToggleConfig,
  viewerId: string | null,
  variables: { postId: string; isActive: boolean },
) {
  const observer = new MutationObserver(queryClient, buildToggleMutationOptions(queryClient, viewerId, config));
  const settled = observer.mutate(variables);
  return { observer, settled };
}

let queryClient: QueryClient;

beforeEach(() => {
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });

  queryClient.setQueryData(
    FEED_QUERY_KEY,
    makeFeedData([{ id: POST_ID, type: 'post', likes: 5, reposts: 2, isStamped: false, isReposted: false, isSaved: false }]),
  );
  queryClient.setQueryData(queryKeys.feedInteractions.forViewer(VIEWER_A, 1), makeInteractions());
  vi.spyOn(socialApi, 'stamp').mockResolvedValue(undefined);
  vi.spyOn(socialApi, 'repost').mockResolvedValue(undefined);
  vi.spyOn(socialApi, 'save').mockResolvedValue(undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
  queryClient.clear();
});

describe('withToggled (pure)', () => {
  it('adds the post id when turning a flag on', () => {
    const result = __testing.withToggled(makeInteractions(), 'stamped', POST_ID, true);
    expect(result?.stamped.has(POST_ID)).toBe(true);
  });

  it('removes the post id when turning a flag off', () => {
    const result = __testing.withToggled(makeInteractions({ stamped: [POST_ID] }), 'stamped', POST_ID, false);
    expect(result?.stamped.has(POST_ID)).toBe(false);
  });

  it('returns undefined unchanged rather than inventing a partial entry', () => {
    expect(__testing.withToggled(undefined, 'stamped', POST_ID, true)).toBeUndefined();
  });

  it('does not mutate the Set it was given (React Query needs a new reference to notice)', () => {
    const before = makeInteractions();
    const beforeSet = before.stamped;
    __testing.withToggled(before, 'stamped', POST_ID, true);
    expect(before.stamped).toBe(beforeSet);
    expect(beforeSet.has(POST_ID)).toBe(false);
  });
});

describe('useToggleStamp — optimistic success', () => {
  it('flips the interaction flag immediately, before the mutation resolves', async () => {
    const { promise, resolve } = deferred<{ success: true; state: boolean }>();
    vi.mocked(socialApi.stamp).mockReturnValueOnce(promise);

    const { settled } = startMutation(queryClient, STAMP_TOGGLE_CONFIG, VIEWER_A, { postId: POST_ID, isActive: false });
    await flushMicrotasks();

    // Optimistic write already landed, even though the "network" call above
    // has not resolved yet.
    const state = queryClient.getQueryData<any>(queryKeys.feedInteractions.forViewer(VIEWER_A, 1));
    expect(state.stamped.has(POST_ID)).toBe(true);

    resolve({ success: true, state: true });
    await settled;
  });

  it('increments the public like counter on the feed page, in the same tick as the flag', async () => {
    vi.spyOn(supabase, 'from').mockReturnValue({ insert: async () => ({ error: null }) } as any);

    await runMutation(queryClient, STAMP_TOGGLE_CONFIG, VIEWER_A, { postId: POST_ID, isActive: false });

    const feed = queryClient.getQueryData<any>(FEED_QUERY_KEY);
    expect(feed.pages[0].items[0].likes).toBe(6);
  });
});

describe('useToggleStamp — rollback on failure', () => {
  it('restores both the flag and the counter when the server rejects the write', async () => {
    vi.mocked(socialApi.stamp).mockRejectedValueOnce(new Error('boom'));

    await expect(
      runMutation(queryClient, STAMP_TOGGLE_CONFIG, VIEWER_A, { postId: POST_ID, isActive: false }),
    ).rejects.toBeTruthy();

    const state = queryClient.getQueryData<any>(queryKeys.feedInteractions.forViewer(VIEWER_A, 1));
    expect(state.stamped.has(POST_ID)).toBe(false);

    const feed = queryClient.getQueryData<any>(FEED_QUERY_KEY);
    expect(feed.pages[0].items[0].likes).toBe(5);
  });

  it('treats a 23505 unique-violation insert as success, not a rollback (idempotent retap)', async () => {
    vi.spyOn(supabase, 'from').mockReturnValue({
      insert: async () => ({ error: { code: '23505', message: 'duplicate' } }),
    } as any);

    await runMutation(queryClient, STAMP_TOGGLE_CONFIG, VIEWER_A, { postId: POST_ID, isActive: false });

    const state = queryClient.getQueryData<any>(queryKeys.feedInteractions.forViewer(VIEWER_A, 1));
    expect(state.stamped.has(POST_ID)).toBe(true);
  });
});

describe('counters never go negative', () => {
  it('clamps at zero rather than going negative on an unlike from a zero count', async () => {
    queryClient.setQueryData(
      FEED_QUERY_KEY,
      makeFeedData([{ id: POST_ID, type: 'post', likes: 0, reposts: 0, isStamped: true, isReposted: false, isSaved: false }]),
    );
    vi.spyOn(supabase, 'from').mockReturnValue({
      delete: () => ({ eq: () => ({ eq: async () => ({ error: null }) }) }),
    } as any);

    await runMutation(queryClient, STAMP_TOGGLE_CONFIG, VIEWER_A, { postId: POST_ID, isActive: true });

    const feed = queryClient.getQueryData<any>(FEED_QUERY_KEY);
    expect(feed.pages[0].items[0].likes).toBe(0);
  });
});

describe('rapid toggle race — like, then unlike before the first settles', () => {
  it('converges on the LAST user intent, not on whichever network call finishes first', async () => {
    // NOTE on what this test does and does not prove: it demonstrates the
    // observable outcome (the final state matches the last tap), which holds
    // here because neither mutation rewrites the cache again on success — the
    // module's documented "no refetch on success" design. It does NOT by
    // itself exercise cancelQueries; verified by deliberately removing the
    // cancelQueries call and re-running this file, which still passed. The
    // scenario cancelQueries actually guards — a BACKGROUND QUERY REFETCH
    // resolving after an optimistic write — is covered by the dedicated test
    // below instead.
    const first = deferred<{ success: true; state: boolean }>();
    const second = deferred<{ success: true; state: boolean }>();
    let call = 0;
    vi.mocked(socialApi.stamp).mockImplementation(
      () => (++call === 1 ? first.promise : second.promise),
    );

    // Tap like...
    const { settled: likeSettled } = startMutation(
      queryClient, STAMP_TOGGLE_CONFIG, VIEWER_A, { postId: POST_ID, isActive: false },
    );
    await flushMicrotasks();
    expect(
      (queryClient.getQueryData<any>(queryKeys.feedInteractions.forViewer(VIEWER_A, 1))).stamped.has(POST_ID),
    ).toBe(true);

    // ...then unlike, before the like's own network call has resolved.
    const { settled: unlikeSettled } = startMutation(
      queryClient, STAMP_TOGGLE_CONFIG, VIEWER_A, { postId: POST_ID, isActive: true },
    );
    await flushMicrotasks();
    expect(
      (queryClient.getQueryData<any>(queryKeys.feedInteractions.forViewer(VIEWER_A, 1))).stamped.has(POST_ID),
    ).toBe(false);

    first.resolve({ success: true, state: true });
    second.resolve({ success: true, state: false });
    await Promise.allSettled([likeSettled, unlikeSettled]);

    const finalState = queryClient.getQueryData<any>(queryKeys.feedInteractions.forViewer(VIEWER_A, 1));
    expect(finalState.stamped.has(POST_ID)).toBe(false);
  });

  it('cancelQueries stops a slow BACKGROUND REFETCH from overwriting an optimistic tap', async () => {
    // The actual scenario cancelQueries exists for: sensitiveQueryOptions sets
    // refetchOnMount/refetchOnReconnect true, so a real background refetch of
    // feed-interactions can be in flight — e.g. the viewer just reconnected —
    // at the exact moment they tap like. Simulated here with a QueryObserver
    // driving a real fetch that resolves to the STALE (pre-tap) server answer,
    // landing AFTER the optimistic write.
    const key = queryKeys.feedInteractions.forViewer(VIEWER_A, 1);
    const staleServerAnswer = deferred<any>();

    // Start a real background fetch that will resolve to "not stamped" — the
    // server's answer from before the user's tap.
    const backgroundFetch = queryClient.fetchQuery({
      queryKey: key,
      queryFn: () => staleServerAnswer.promise,
    });

    vi.spyOn(supabase, 'from').mockReturnValue({ insert: async () => ({ error: null }) } as any);

    // Tap like while that background fetch is still in flight. onMutate's
    // cancelQueries should cancel it before writing the optimistic value.
    const mutationSettled = runMutation(queryClient, STAMP_TOGGLE_CONFIG, VIEWER_A, {
      postId: POST_ID, isActive: false,
    });
    await flushMicrotasks();

    // The stale fetch resolves AFTER the optimistic write landed. If it were
    // not cancelled, this resolution would overwrite the cache with the
    // pre-tap "not stamped" answer.
    staleServerAnswer.resolve(makeInteractions());
    await Promise.allSettled([backgroundFetch, mutationSettled]);

    const finalState = queryClient.getQueryData<any>(key);
    expect(finalState.stamped.has(POST_ID)).toBe(true);
  });
});

describe('viewer isolation', () => {
  it("never writes to a different viewer's cached interaction state", async () => {
    queryClient.setQueryData(queryKeys.feedInteractions.forViewer(VIEWER_B, 1), makeInteractions());
    vi.spyOn(supabase, 'from').mockReturnValue({ insert: async () => ({ error: null }) } as any);

    await runMutation(queryClient, STAMP_TOGGLE_CONFIG, VIEWER_A, { postId: POST_ID, isActive: false });

    const viewerBState = queryClient.getQueryData<any>(queryKeys.feedInteractions.forViewer(VIEWER_B, 1));
    expect(viewerBState.stamped.has(POST_ID)).toBe(false);
  });

  it('rejects rather than silently no-op-ing when there is no viewer at all', async () => {
    await expect(
      runMutation(queryClient, STAMP_TOGGLE_CONFIG, null, { postId: POST_ID, isActive: false }),
    ).rejects.toThrow('AUTH_REQUIRED');
  });
});

describe('useToggleRepost', () => {
  it('moves the repost counter, independent of the stamp counter', async () => {
    vi.spyOn(supabase, 'from').mockReturnValue({ insert: async () => ({ error: null }) } as any);

    await runMutation(queryClient, REPOST_TOGGLE_CONFIG, VIEWER_A, { postId: POST_ID, isActive: false });

    const feed = queryClient.getQueryData<any>(FEED_QUERY_KEY);
    expect(feed.pages[0].items[0].reposts).toBe(3);
    expect(feed.pages[0].items[0].likes).toBe(5); // untouched
  });
});

describe('useToggleSave', () => {
  it("invalidates the viewer's saved-items list on settle (the one exception to no-refetch)", async () => {
    vi.spyOn(supabase, 'from').mockReturnValue({ insert: async () => ({ error: null }) } as any);
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

    await runMutation(queryClient, SAVE_TOGGLE_CONFIG, VIEWER_A, { postId: POST_ID, isActive: false });

    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: queryKeys.savedItems.allForViewer(VIEWER_A) });
  });

  it('does NOT move a public counter — saves have none', async () => {
    vi.spyOn(supabase, 'from').mockReturnValue({ insert: async () => ({ error: null }) } as any);

    await runMutation(queryClient, SAVE_TOGGLE_CONFIG, VIEWER_A, { postId: POST_ID, isActive: false });

    const feed = queryClient.getQueryData<any>(FEED_QUERY_KEY);
    expect(feed.pages[0].items[0].likes).toBe(5);
    expect(feed.pages[0].items[0].reposts).toBe(2);
  });
});

describe('mergeFeedInteractions — identity preservation (Phase 8, React.memo on PostCard)', () => {
  const postA = { id: 'a', type: 'post', isStamped: false, isReposted: false, isSaved: false };
  const postB = { id: 'b', type: 'post', isStamped: false, isReposted: false, isSaved: false };
  const adRow = { id: 'ad-1', type: 'ad' };

  it('returns the exact same array when there is no interaction state at all', () => {
    const items = [postA, postB];
    expect(mergeFeedInteractions(items, undefined)).toBe(items);
  });

  it("reuses a post's own reference when none of its flags actually change", () => {
    const state = { stamped: new Set<string>(), reposted: new Set<string>(), saved: new Set<string>() };
    const [resultA] = mergeFeedInteractions([postA], state);
    expect(resultA).toBe(postA);
  });

  it("creates a new object ONLY for the post whose flags changed, reusing every other item's reference", () => {
    const state = { stamped: new Set(['a']), reposted: new Set<string>(), saved: new Set<string>() };
    const [resultA, resultB] = mergeFeedInteractions([postA, postB], state);

    expect(resultA).not.toBe(postA);
    expect(resultA.isStamped).toBe(true);
    expect(resultB).toBe(postB); // untouched post keeps its identity
  });

  it('always passes non-post items through untouched, whatever the interaction state says', () => {
    const state = { stamped: new Set(['ad-1']), reposted: new Set<string>(), saved: new Set<string>() };
    const [result] = mergeFeedInteractions([adRow], state);
    expect(result).toBe(adRow);
  });

  it('sets all three flags independently on the same changed item', () => {
    const state = { stamped: new Set(['a']), reposted: new Set(['a']), saved: new Set(['a']) };
    const [result] = mergeFeedInteractions([postA], state);
    expect(result).toEqual({ ...postA, isStamped: true, isReposted: true, isSaved: true });
  });
});
