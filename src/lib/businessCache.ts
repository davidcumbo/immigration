
type CacheEntry<T> = {
  data: T;
  timestamp: number;
};

const CACHE_DURATION = 1000 * 60 * 5; // 5 minutes

class BusinessCache {
  private cache: Map<string, CacheEntry<any>> = new Map();

  set<T>(key: string, data: T) {
    this.cache.set(key, {
      data,
      timestamp: Date.now(),
    });
  }

  get<T>(key: string): T | null {
    const entry = this.cache.get(key);
    if (!entry) return null;

    const isExpired = Date.now() - entry.timestamp > CACHE_DURATION;
    if (isExpired) {
      this.cache.delete(key);
      return null;
    }

    return entry.data as T;
  }

  clear(key?: string) {
    if (key) {
      this.cache.delete(key);
    } else {
      this.cache.clear();
    }
  }
}

export const businessCache = new BusinessCache();
