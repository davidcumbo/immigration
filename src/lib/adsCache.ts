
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
