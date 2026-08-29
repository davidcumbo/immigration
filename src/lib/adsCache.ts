/**
 * Phase 6 classification: KEEP, legacy but still live.
 *
 * Public, non-sensitive ad-preview content (admin's Stories/publicity
 * panel — src/components/Stories.tsx). Same synchronous-instant-paint
 * rationale as reelsCache.ts: a plain localStorage TTL cache is not
 * redundant with the async IndexedDB-backed React Query persister because it
 * serves a different moment (before that restore resolves, not after).
 */
export const ADS_CACHE_KEY = 'edx_ads_cache';
const CACHE_EXPIRY = 1000 * 60 * 20; // 20 minutes

export const saveAdsToCache = (items: any[]) => {
  try {
    const cacheData = {
      items: items.slice(0, 5), // Cache the first few for quick display
      timestamp: Date.now()
    };
    localStorage.setItem(ADS_CACHE_KEY, JSON.stringify(cacheData));
  } catch (e) {
    console.error('Failed to save ads cache', e);
  }
};

export const getAdsFromCache = () => {
  try {
    const cached = localStorage.getItem(ADS_CACHE_KEY);
    if (!cached) return null;

    const { items, timestamp } = JSON.parse(cached);
    if (Date.now() - timestamp > CACHE_EXPIRY) {
      localStorage.removeItem(ADS_CACHE_KEY);
      return null;
    }
    return items;
  } catch (e) {
    return null;
  }
};
