import { useCallback, useEffect, useMemo, useState } from 'react';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useAuth } from '../lib/AuthContext';
import { queryKeys, type ViewerId } from '../lib/queryKeys';
import { sensitiveQueryOptions } from '../lib/queryOptions';
import {
  addToCollection,
  createCollection,
  deleteCollection,
  ensureSaved,
  fetchCollectionMemberIds,
  fetchSavedCollections,
  fetchSavedEntry,
  fetchSavedItemsByIds,
  fetchSavedItemsPage,
  fetchSavedMarketItemIds,
  fetchSavedSummary,
  removeFromCollection,
  renameCollection,
  saveMarketItem,
  setCollectionCover,
  unsaveItems,
  unsaveMarketItem,
  type SavedCollection,
} from '../lib/savedCollections';
import { dismissSavePrompt, promptSaveToCollection } from '../lib/savePrompt';
import { presentSavedItem, type SavedFilter, type SavedItemRef, type SavedItemView } from '../lib/savedItems';
import { fetchPlaybackTokens, isPlaybackTokenUsable, type ShortPlaybackToken } from '../lib/shortsClient';

/**
 * React Query bindings for Guardados. Every key lives under
 * `queryKeys.savedItems.allForViewer(viewer)`, so a write invalidates that one prefix and the
 * grid, the collection tiles, their mosaics and any open "Guardar em" sheet all refresh together.
 */

function useViewerId(): string | undefined {
  const { session } = useAuth();
  return session?.user?.id;
}

/** After any write: this viewer's Guardados, plus the feed's bookmark flags when posts changed. */
export function invalidateSaved(queryClient: QueryClient, viewerId: ViewerId, { feed = false } = {}) {
  void queryClient.invalidateQueries({ queryKey: queryKeys.savedItems.allForViewer(viewerId) });
  if (feed) void queryClient.invalidateQueries({ queryKey: queryKeys.feedInteractions.allForViewer(viewerId) });
}

function savedCollectionsQuery(viewerId: ViewerId) {
  return {
    ...sensitiveQueryOptions(),
    queryKey: queryKeys.savedItems.collections(viewerId),
    queryFn: fetchSavedCollections,
  };
}

/**
 * The viewer's collections. `enabled: false` asks for nothing: the "Guardar em" sheet is mounted
 * above the routes for every session (SaveToCollectionHost) and reads them only while it is open.
 */
export function useSavedCollections({ enabled = true }: { enabled?: boolean } = {}) {
  const viewerId = useViewerId();
  return useQuery({
    ...savedCollectionsQuery(viewerId),
    enabled: enabled && !!viewerId,
  });
}

/**
 * A pointerdown handler for the post-save snackbar's "Guardar na coleção": the sheet's list is
 * asked for as the finger lands, so the sheet opens drawn. Not when the snackbar appears — that
 * cost a read for every save (every Shorts save among them), and most are never followed by it.
 */
export function usePrefetchSavedCollections(): () => void {
  const viewerId = useViewerId();
  const queryClient = useQueryClient();
  return useCallback(() => {
    if (viewerId) void queryClient.prefetchQuery(savedCollectionsQuery(viewerId));
  }, [queryClient, viewerId]);
}

export function useSavedSummary() {
  const viewerId = useViewerId();
  return useQuery({
    ...sensitiveQueryOptions(),
    queryKey: queryKeys.savedItems.summary(viewerId),
    queryFn: () => fetchSavedSummary(viewerId as string),
    enabled: !!viewerId,
  });
}

/** The rows behind a set of tiles (mosaics, covers), fetched together. */
export function useSavedItemsByIds(ids: readonly string[]) {
  const viewerId = useViewerId();
  const stableIds = useMemo(() => Array.from(new Set(ids)).sort(), [ids]);
  return useQuery({
    ...sensitiveQueryOptions(),
    queryKey: queryKeys.savedItems.byIds(viewerId, stableIds),
    queryFn: () => fetchSavedItemsByIds(stableIds),
    enabled: !!viewerId && stableIds.length > 0,
  });
}

/** Short ids among some views, for their poster tokens. */
export function shortIdsOf(views: Iterable<SavedItemView>): string[] {
  const ids: string[] = [];
  for (const view of views) if (view.type === 'short' && view.targetId) ids.push(view.targetId);
  return ids;
}

/** The tiles behind a set of covers and mosaics: rows by id, drawn as views, with Short posters. */
export function useSavedViewsByIds(ids: readonly string[]) {
  const viewerId = useViewerId();
  const query = useSavedItemsByIds(ids);
  const viewsById = useMemo(() => {
    const map = new Map<string, SavedItemView>();
    for (const row of query.data ?? []) map.set(row.id, presentSavedItem(row, viewerId));
    return map;
  }, [query.data, viewerId]);
  const tokens = useShortPosterTokens(useMemo(() => shortIdsOf(viewsById.values()), [viewsById]));
  return { viewsById, tokens, isLoading: query.isLoading };
}

/** "Todos os guardados" (`scope` = 'all') or one collection, newest first, 30 at a time. */
export function useSavedItems(scope: string, filter: SavedFilter) {
  const viewerId = useViewerId();
  return useInfiniteQuery({
    ...sensitiveQueryOptions(),
    queryKey: queryKeys.savedItems.list(viewerId, scope, filter),
    queryFn: ({ pageParam }) => fetchSavedItemsPage({
      viewerId: viewerId as string,
      collectionId: scope === 'all' ? null : scope,
      filter,
      cursor: pageParam,
    }),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
    // 40 pages of 30: far past what anyone scrolls in one visit, and a hard ceiling on memory.
    maxPages: 40,
    enabled: !!viewerId && !!scope,
  });
}

export function useCollectionMemberIds(collectionId: string | null) {
  const viewerId = useViewerId();
  return useQuery({
    ...sensitiveQueryOptions(),
    queryKey: queryKeys.savedItems.members(viewerId, collectionId ?? ''),
    queryFn: () => fetchCollectionMemberIds(collectionId as string),
    enabled: !!viewerId && !!collectionId,
  });
}

/** Where one saved thing is — its row and its collections. Null when it is not saved. */
export function useSavedEntry(ref: SavedItemRef | null) {
  const viewerId = useViewerId();
  return useQuery({
    ...sensitiveQueryOptions(),
    queryKey: queryKeys.savedItems.entry(viewerId, ref?.type ?? '', ref?.targetId ?? ''),
    queryFn: () => fetchSavedEntry(viewerId as string, ref as SavedItemRef),
    enabled: !!viewerId && !!ref,
  });
}

/**
 * Signed poster URLs for saved Shorts. Tokens are minted in batches of at most 30 (the Worker's
 * per-request cap) and cached by shortsClient, so re-rendering a grid costs no request.
 */
export function useShortPosterTokens(shortIds: readonly string[]) {
  const [tokens, setTokens] = useState<Record<string, ShortPlaybackToken>>({});
  const key = useMemo(() => Array.from(new Set(shortIds)).sort().join(','), [shortIds]);

  useEffect(() => {
    const ids = key ? key.split(',').filter((id) => !isPlaybackTokenUsable(tokens[id])) : [];
    if (ids.length === 0) return;
    let cancelled = false;
    const batches: string[][] = [];
    for (let i = 0; i < ids.length; i += 30) batches.push(ids.slice(i, i + 30));
    Promise.all(batches.map((batch) => fetchPlaybackTokens(batch).catch(() => ({}))))
      .then((results) => {
        if (cancelled) return;
        setTokens((current) => Object.assign({}, current, ...results));
      });
    return () => { cancelled = true; };
    // `tokens` is deliberately absent: it is what this effect fills, and re-running on it
    // would re-request whatever the Worker declined to mint (an unpublished Short).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return tokens;
}

// ── writes ────────────────────────────────────────────────────────────────────────────────

export function useCreateCollection() {
  const viewerId = useViewerId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (name: string) => createCollection(name),
    // Seed the list before the refetch lands: callers navigate straight into the new
    // collection, which would otherwise read as "no longer exists" for one round trip.
    onSuccess: (created) => {
      queryClient.setQueryData<SavedCollection[]>(queryKeys.savedItems.collections(viewerId), (current) =>
        current && !current.some((c) => c.id === created.id) ? [...current, created] : current,
      );
    },
    onSettled: () => invalidateSaved(queryClient, viewerId),
  });
}

export function useRenameCollection() {
  const viewerId = useViewerId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ collectionId, name }: { collectionId: string; name: string }) => renameCollection(collectionId, name),
    onSettled: () => invalidateSaved(queryClient, viewerId),
  });
}

export function useSetCollectionCover() {
  const viewerId = useViewerId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ collectionId, savedItemId }: { collectionId: string; savedItemId: string | null }) =>
      setCollectionCover(collectionId, savedItemId),
    onSettled: () => invalidateSaved(queryClient, viewerId),
  });
}

export function useDeleteCollection() {
  const viewerId = useViewerId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (collectionId: string) => deleteCollection(collectionId),
    onSettled: () => invalidateSaved(queryClient, viewerId),
  });
}

export function useAddToCollection() {
  const viewerId = useViewerId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ collectionId, savedItemIds }: { collectionId: string; savedItemIds: string[] }) =>
      addToCollection(collectionId, savedItemIds),
    onSettled: () => invalidateSaved(queryClient, viewerId),
  });
}

export function useRemoveFromCollection() {
  const viewerId = useViewerId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ collectionId, savedItemIds }: { collectionId: string; savedItemIds: string[] }) =>
      removeFromCollection(collectionId, savedItemIds),
    onSettled: () => invalidateSaved(queryClient, viewerId),
  });
}

export function useUnsaveItems() {
  const viewerId = useViewerId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (savedItemIds: string[]) => unsaveItems(viewerId as string, savedItemIds),
    // The feed's bookmark flags are a separate cache; un-saving a post here must clear them.
    onSettled: () => invalidateSaved(queryClient, viewerId, { feed: true }),
  });
}

/** Which market products are in the viewer's cart — the bookmark state of a whole grid in one read. */
export function useSavedMarketItemIds() {
  const viewerId = useViewerId();
  const query = useQuery({
    ...sensitiveQueryOptions(),
    queryKey: queryKeys.savedItems.marketIds(viewerId),
    queryFn: () => fetchSavedMarketItemIds(viewerId as string),
    enabled: !!viewerId,
  });
  const ids = useMemo(() => new Set(query.data ?? []), [query.data]);
  return { ids, count: query.data?.length ?? 0, isLoading: query.isLoading };
}

/**
 * The market's bookmark: saving puts the product in the cart (creating it on the first one) and
 * raises the "Guardado · Guardar na coleção" prompt like every other save button; un-saving
 * takes it out of the cart with it. The grid's ids are updated at once, before the refetch.
 */
export function useToggleMarketSaved() {
  const viewerId = useViewerId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ itemId, saved, cartName }: { itemId: string; saved: boolean; cartName: string }) => {
      if (saved) {
        await unsaveMarketItem(viewerId as string, itemId);
        return { saved: false, collectionId: null as string | null };
      }
      const result = await saveMarketItem(itemId, cartName);
      return { saved: true, collectionId: result.collectionId };
    },
    onSuccess: (result, { itemId }) => {
      // The ids are what the cart holds: a save at the 20-collection cap (no cart) adds nothing.
      queryClient.setQueryData<string[]>(queryKeys.savedItems.marketIds(viewerId), (current) => {
        const rest = (current ?? []).filter((id) => id !== itemId);
        return result.saved && result.collectionId ? [itemId, ...rest] : rest;
      });
      if (result.saved) promptSaveToCollection({ type: 'market_item', targetId: itemId });
      else dismissSavePrompt({ type: 'market_item', targetId: itemId });
    },
    onSettled: () => invalidateSaved(queryClient, viewerId),
  });
}

/** Saves the thing if it is not saved yet, then puts it in the collection. */
export function useSaveIntoCollection() {
  const viewerId = useViewerId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ ref, collectionId }: { ref: SavedItemRef; collectionId: string }) => {
      const entry = await ensureSaved(viewerId as string, ref);
      await addToCollection(collectionId, [entry.savedItemId]);
    },
    onSettled: (_data, _error, variables) =>
      invalidateSaved(queryClient, viewerId, { feed: variables.ref.type === 'post' }),
  });
}
