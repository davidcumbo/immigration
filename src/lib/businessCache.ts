/**
 * Phase 6 classification: KEEP, and out of scope for the IndexedDB migration
 * entirely — this is an in-memory `Map`, never localStorage/IndexedDB. It
 * does not survive a reload by design (a per-session request memoization
 * cache, not a persistence layer), so it carries none of the privacy or
 * quota concerns this phase's audit is about. The `interactive_menus` reads
 * this used to serve were migrated to a shared TanStack Query hook in Phase 4
 * (see queryKeyMigration.test.ts — "no longer routes the menu through the
 * bespoke businessCache"); this class still backs other, unmigrated reads.
 */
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
