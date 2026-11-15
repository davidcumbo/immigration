import { useQuery } from '@tanstack/react-query';
import { getCachedCanvasEntry, getCanvasCategory, getCanvasManifest, resolveCanvasEntry } from '../lib/canvas/catalog';
import { referenceQueryOptions } from '../lib/queryOptions';
import type { CanvasBackground, CanvasManifest } from '../lib/canvas/types';

/**
 * The Canvas catalog's index/popular list — the only thing fetched when the picker
 * first opens. `referenceQueryOptions()` is the same "effectively immutable between
 * deploys" profile already used for reference/static data (countries, categories):
 * fitting here too, since manifest.json is small, unhashed, and short-cached at the
 * HTTP layer (see public/_headers) rather than re-fetched aggressively at this layer.
 */
export function useCanvasManifest() {
  return useQuery<CanvasManifest>({
    queryKey: ['canvas', 'manifest'],
    queryFn: getCanvasManifest,
    ...referenceQueryOptions(),
  });
}

/** One category's full shard, loaded only once that category tab is opened. */
export function useCanvasCategory(category: string | null) {
  return useQuery<CanvasBackground[]>({
    queryKey: ['canvas', 'category', category],
    queryFn: () => getCanvasCategory(category as string),
    enabled: !!category,
    ...referenceQueryOptions(),
  });
}

/** Resolves a single background_id (e.g. a post/story's stored value) to its full
 *  catalog entry — used by every RENDER site (StoryText, the post cover), as opposed
 *  to the picker's own category browsing above. Returns undefined while loading, null
 *  for an id the catalog doesn't recognise (never throws into the render tree). */
export function useCanvasEntry(id: string | null | undefined) {
  const cached = id ? getCachedCanvasEntry(id) : null;
  return useQuery<CanvasBackground | null>({
    queryKey: ['canvas', 'entry', id],
    queryFn: () => resolveCanvasEntry(id as string),
    enabled: !!id,
    // Warm/session hydrate fills entryCache before React Query — paint without a flicker.
    placeholderData: cached ?? undefined,
    ...referenceQueryOptions(),
  });
}
