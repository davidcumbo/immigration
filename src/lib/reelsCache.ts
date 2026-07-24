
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
