
export const FEED_CACHE_KEY = 'edx_feed_cache';
const CACHE_EXPIRY = 1000 * 60 * 10; // 10 minutes

export const saveFeedToCache = (items: any[]) => {
  try {
    const cacheData = {
      items: items.slice(0, 10), // Only cache the first 10 items for performance
      timestamp: Date.now()
    };
    localStorage.setItem(FEED_CACHE_KEY, JSON.stringify(cacheData));
  } catch (e) {
    console.error('Failed to save feed cache', e);
  }
};

export const getFeedFromCache = () => {
  try {
    const cached = localStorage.getItem(FEED_CACHE_KEY);
    if (!cached) return null;

    const { items, timestamp } = JSON.parse(cached);
    if (Date.now() - timestamp > CACHE_EXPIRY) {
      localStorage.removeItem(FEED_CACHE_KEY);
      return null;
    }
    return items;
  } catch (e) {
    return null;
  }
};
