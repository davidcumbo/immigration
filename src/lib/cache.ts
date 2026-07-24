type CacheEntry<T> = {
  data: T;
  timestamp: number;
};

const CACHE_TTL = 5 * 60 * 1000; // 5 minutes cache
const memoryCache: Record<string, CacheEntry<any>> = {};

export const cacheService = {
  set: <T>(key: string, data: T) => {
    memoryCache[key] = {
      data,
      timestamp: Date.now(),
    };
  },
  get: <T>(key: string): T | null => {
    const entry = memoryCache[key];
    if (!entry) return null;
    
    const isExpired = Date.now() - entry.timestamp > CACHE_TTL;
    if (isExpired) {
      delete memoryCache[key];
      return null;
    }
    
    return entry.data as T;
  },
  clear: (key?: string) => {
    if (key) {
      delete memoryCache[key];
    } else {
      Object.keys(memoryCache).forEach(k => delete memoryCache[k]);
    }
  }
};
