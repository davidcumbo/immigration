/**
 * Phase 6 classification: KEEP, not redundant with the TanStack Query
 * persister.
 *
 * The `turismo-posts` query this seeds IS also persisted via IndexedDB
 * (queryClient.ts; the Home strip's `turismo-stories-strip` no longer is, see
 * PERSISTED_PUBLIC_QUERY_ROOTS), but that restore is asynchronous
 * — `PersistQueryClientProvider` renders with `isRestoring: true` for at
 * least one tick while it reads from IndexedDB. This module is a plain,
 * SYNCHRONOUS localStorage read, used purely to seed `initialData` on the
 * very first render (see TurismoStories.tsx / StoriesCoverflow.tsx), before
 * the async persister has had any chance to resolve. Removing it would mean
 * every fresh mount briefly renders empty while the IndexedDB read completes,
 * even on a device that visited seconds ago.
 */
export const REELS_CACHE_KEY = 'edx_reels_cache';
const CACHE_EXPIRY = 1000 * 60 * 15; // 15 minutes

export const saveReelsToCache = (items: any[]) => {
  try {
    const cacheData = {
      items: items.slice(0, 10), // Cache first 10 for performance
      timestamp: Date.now()
    };
    localStorage.setItem(REELS_CACHE_KEY, JSON.stringify(cacheData));
  } catch (e) {
    console.error('Failed to save reels cache', e);
  }
};

export const getReelsFromCache = () => {
  try {
    const cached = localStorage.getItem(REELS_CACHE_KEY);
    if (!cached) return null;

    const { items, timestamp } = JSON.parse(cached);
    if (Date.now() - timestamp > CACHE_EXPIRY) {
      localStorage.removeItem(REELS_CACHE_KEY);
      return null;
    }
    return items;
  } catch (e) {
    return null;
  }
};
