import { useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { supabase } from './supabase';
import { queryKeys, type ViewerId } from './queryKeys';
import { FEED_QUERY_KEY } from './feedQuery';

/**
 * Optimistic mutations for the three high-frequency feed interactions:
 * stamp (like), save and repost.
 *
 * WHY THESE EXIST
 * ---------------
 * PostCard used to write straight to Supabase and mirror the result in its own
 * `useState`, with nothing written back to the query cache. That produced two
 * unsynchronised copies of the same truth: the card said "liked", the
 * `feed-interactions` query still said "not liked", and whichever refetched
 * last won. It also meant a like was invisible to any other component reading
 * the same cache.
 *
 * These hooks make the cache the single source of truth and update it
 * optimistically, so the UI is immediate AND consistent.
 *
 * WHAT GETS WRITTEN, AND WHERE
 * ----------------------------
 * A toggle changes two genuinely different things, which live in two different
 * places on purpose (this is the split Phase 4 introduced):
 *
 *   - the VIEWER's own flag  -> `feed-interactions`, viewer-scoped, never persisted
 *   - the PUBLIC counter     -> the feed pages themselves, which ARE persisted
 *
 * Both are updated here. Writing the counter into the persisted feed cache is
 * safe precisely because a count is public information; the flag is not, and
 * is deliberately never written back into those pages.
 *
 * NO REFETCH ON SUCCESS
 * ---------------------
 * There is intentionally no `onSettled` invalidation of `feed-interactions`.
 * A toggle is deterministic — after a successful insert the row exists, after
 * a successful delete it does not — so the optimistic value already equals the
 * server value, and a refetch would spend a request confirming what we know.
 * Rollback on error is what keeps that honest. The one exception is `save`,
 * which also feeds a separate profile list that this mutation cannot compute
 * (see useToggleSave).
 */

export interface FeedInteractionState {
  stamped: Set<string>;
  reposted: Set<string>;
  saved: Set<string>;
}

type InteractionField = keyof FeedInteractionState;

/** Counter fields on a feed post item, paired with the flag they move with. */
const COUNTER_FOR_FIELD: Partial<Record<InteractionField, 'likes' | 'reposts'>> = {
  stamped: 'likes',
  reposted: 'reposts',
  // `saved` has no public counter on the feed item — saves are private.
};

/**
 * Merges viewer interaction flags onto feed post items — Feed.tsx's
 * `feedItemsWithInteractions`, extracted so its identity-preservation
 * behaviour can be unit-tested directly rather than only through a
 * component render.
 *
 * Returns the SAME item reference when a post's flags didn't actually
 * change (Phase 8): a plain `.map()` that always spreads into a new object
 * meant every interaction anywhere in the feed produced a brand new object
 * for every OTHER post too, which is what made `React.memo` on PostCard
 * unable to skip a single re-render — a changed prop reference looks
 * identical to React whether or not anything inside it changed. Non-post
 * items (ads, viral-shorts rows) are always passed through untouched.
 */
export function mergeFeedInteractions<T extends { id: string; type: string }>(
  items: readonly T[],
  interactionState: FeedInteractionState | undefined,
): T[] {
  if (!interactionState) return items as T[];
  return items.map((item) => {
    if (item.type !== 'post') return item;
    const post = item as unknown as { isStamped?: boolean; isReposted?: boolean; isSaved?: boolean };
    const isStamped = interactionState.stamped.has(item.id);
    const isReposted = interactionState.reposted.has(item.id);
    const isSaved = interactionState.saved.has(item.id);
    if (post.isStamped === isStamped && post.isReposted === isReposted && post.isSaved === isSaved) {
      return item;
    }
    return { ...item, isStamped, isReposted, isSaved };
  });
}

/** Snapshot of everything a toggle touches, so onError can put it all back. */
interface InteractionRollback {
  interactions: [readonly unknown[], FeedInteractionState | undefined][];
  feed: unknown;
}

function withToggled(
  current: FeedInteractionState | undefined,
  field: InteractionField,
  postId: string,
  nextValue: boolean,
): FeedInteractionState | undefined {
  // Nothing cached yet (e.g. PostCard rendered outside the feed) — there is no
  // entry to optimistically update, and creating one would invent a partial
  // answer for posts this viewer never loaded.
  if (!current) return current;

  const next = new Set(current[field]);
  if (nextValue) next.add(postId);
  else next.delete(postId);
  return { ...current, [field]: next };
}

/**
 * Applies the flag change to every interaction cache entry for this viewer.
 * Returns the snapshot needed to undo it.
 */
function writeInteractionFlag(
  queryClient: QueryClient,
  viewerId: ViewerId,
  field: InteractionField,
  postId: string,
  nextValue: boolean,
): [readonly unknown[], FeedInteractionState | undefined][] {
  const filter = { queryKey: queryKeys.feedInteractions.allForViewer(viewerId) };
  const snapshot = queryClient.getQueriesData<FeedInteractionState>(filter);
  queryClient.setQueriesData<FeedInteractionState>(filter, (current) =>
    withToggled(current, field, postId, nextValue),
  );
  return snapshot;
}

/**
 * Adjusts a public counter on one post inside the feed's infinite-query pages.
 *
 * Clamped at zero: a stale count plus an unlike can otherwise render "-1",
 * and a negative engagement count is always a display bug rather than real
 * data. Returns the previous feed data for rollback.
 */
function adjustFeedCounter(
  queryClient: QueryClient,
  postId: string,
  counter: 'likes' | 'reposts',
  delta: number,
): unknown {
  const previous = queryClient.getQueryData(FEED_QUERY_KEY);
  queryClient.setQueryData(FEED_QUERY_KEY, (old: any) => {
    if (!old?.pages) return old;
    return {
      ...old,
      pages: old.pages.map((page: any) => ({
        ...page,
        items: (page.items ?? []).map((item: any) =>
          item?.type === 'post' && item.id === postId
            ? { ...item, [counter]: Math.max(0, (item[counter] ?? 0) + delta) }
            : item,
        ),
      })),
    };
  });
  return previous;
}

function restore(
  queryClient: QueryClient,
  rollback: InteractionRollback | undefined,
) {
  if (!rollback) return;
  for (const [key, value] of rollback.interactions) {
    queryClient.setQueryData(key, value);
  }
  queryClient.setQueryData(FEED_QUERY_KEY, rollback.feed);
}

export interface ToggleVariables {
  postId: string;
  /** The state the viewer is toggling AWAY from. */
  isActive: boolean;
}

interface ToggleConfig {
  field: InteractionField;
  /** Performs the write. Must be safe to run when the desired state already holds. */
  apply: (postId: string, viewerId: string, nextValue: boolean) => Promise<void>;
  /** Extra narrow invalidations once the write settles. */
  onSettledExtra?: (queryClient: QueryClient, viewerId: ViewerId) => void;
}

/**
 * Shared optimistic-toggle lifecycle, as a plain mutation-options object.
 *
 * Exported (not just wrapped in a hook) specifically so tests can drive it
 * with `@tanstack/react-query`'s own `MutationObserver` against a real
 * `QueryClient` — the same no-React-rendering approach `feedQuery.test.ts`
 * already uses via `InfiniteQueryObserver` — rather than pulling in
 * `@testing-library/react`, which is not a dependency of this project and
 * every other test file here deliberately does without.
 *
 * `cancelQueries` before the optimistic write is what stops an in-flight
 * interaction refetch — started before the tap — from landing afterwards and
 * overwriting the new value with the pre-tap one.
 */
export function buildToggleMutationOptions(
  queryClient: QueryClient,
  viewerId: ViewerId,
  config: ToggleConfig,
) {
  return {
    mutationFn: async ({ postId, isActive }: ToggleVariables) => {
      if (!viewerId) throw new Error('AUTH_REQUIRED');
      await config.apply(postId, viewerId, !isActive);
    },

    onMutate: async ({ postId, isActive }: ToggleVariables): Promise<InteractionRollback> => {
      const nextValue = !isActive;
      await queryClient.cancelQueries({
        queryKey: queryKeys.feedInteractions.allForViewer(viewerId),
      });

      const interactions = writeInteractionFlag(queryClient, viewerId, config.field, postId, nextValue);

      const counter = COUNTER_FOR_FIELD[config.field];
      const feed = counter
        ? adjustFeedCounter(queryClient, postId, counter, nextValue ? 1 : -1)
        : queryClient.getQueryData(FEED_QUERY_KEY);

      return { interactions, feed };
    },

    onError: (_error: Error, _variables: ToggleVariables, rollback: InteractionRollback | undefined) => {
      restore(queryClient, rollback);
    },

    onSettled: () => {
      config.onSettledExtra?.(queryClient, viewerId);
    },
  };
}

function useInteractionToggle(viewerId: ViewerId, config: ToggleConfig) {
  const queryClient = useQueryClient();
  return useMutation<void, Error, ToggleVariables, InteractionRollback>(
    buildToggleMutationOptions(queryClient, viewerId, config),
  );
}

/**
 * Like / stamp.
 *
 * The insert tolerates 23505 (unique violation) as success: a double-tap, a
 * retry, or two devices racing all mean "the stamp exists", which is exactly
 * the state the caller asked for. That is what makes this toggle safe to
 * repeat — idempotent in effect, without needing an idempotency key.
 */
export const STAMP_TOGGLE_CONFIG: ToggleConfig = {
  field: 'stamped',
  apply: async (postId, viewer, nextValue) => {
    if (!nextValue) {
      const { error } = await supabase
        .from('stamps')
        .delete()
        .eq('post_id', postId)
        .eq('author_id', viewer);
      if (error) throw error;
      return;
    }
    const { error } = await supabase.from('stamps').insert({ post_id: postId, author_id: viewer });
    if (error && error.code !== '23505') throw error;
  },
};

export function useToggleStamp(viewerId: ViewerId) {
  return useInteractionToggle(viewerId, STAMP_TOGGLE_CONFIG);
}

/** Repost. Same idempotency reasoning as the stamp above. */
export const REPOST_TOGGLE_CONFIG: ToggleConfig = {
  field: 'reposted',
  apply: async (postId, viewer, nextValue) => {
    if (!nextValue) {
      const { error } = await supabase
        .from('reposts')
        .delete()
        .eq('post_id', postId)
        .eq('author_id', viewer);
      if (error) throw error;
      return;
    }
    const { error } = await supabase.from('reposts').insert({ post_id: postId, author_id: viewer });
    if (error && error.code !== '23505') throw error;
  },
};

export function useToggleRepost(viewerId: ViewerId) {
  return useInteractionToggle(viewerId, REPOST_TOGGLE_CONFIG);
}

/**
 * Save / bookmark.
 *
 * Unlike the other two this DOES invalidate on settle, because a save also
 * appears in the viewer's saved-items list on their profile — a different
 * query, holding whole joined rows this mutation has no way to synthesise.
 * The invalidation is entity-level (that one viewer's saved list), not a feed
 * or profile root.
 */
export const SAVE_TOGGLE_CONFIG: ToggleConfig = {
  field: 'saved',
  apply: async (postId, viewer, nextValue) => {
    if (!nextValue) {
      const { error } = await supabase
        .from('saved_items')
        .delete()
        .eq('user_id', viewer)
        .eq('post_id', postId)
        .eq('item_type', 'post');
      if (error) throw error;
      return;
    }
    const { error } = await supabase
      .from('saved_items')
      .insert({ user_id: viewer, post_id: postId, item_type: 'post' });
    if (error && error.code !== '23505') throw error;
  },
  onSettledExtra: (queryClient, viewer) => {
    queryClient.invalidateQueries({ queryKey: queryKeys.profiles.saved(viewer) });
  },
};

export function useToggleSave(viewerId: ViewerId) {
  return useInteractionToggle(viewerId, SAVE_TOGGLE_CONFIG);
}

/** Exported for tests — the pure parts of the optimistic update. */
export const __testing = { withToggled, adjustFeedCounter, COUNTER_FOR_FIELD };

export type { ToggleConfig, InteractionRollback };
