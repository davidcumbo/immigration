/**
 * Short-lived in-memory + sessionStorage cache for Search pages.
 * Keyed by query + filters + cursor — never stores the access token.
 * Offline / soft-fail: last good page for a key can be shown without a network round trip.
 */

import type { SearchQueryOptions, SearchResponse } from './searchClient';

const MEMORY_TTL_MS = 60_000;
const STORAGE_KEY = 'himmih:search:v1';
const STORAGE_MAX_ENTRIES = 24;

interface CacheEntry {
  readonly savedAt: number;
  readonly response: SearchResponse;
}

const memory = new Map<string, CacheEntry>();

export function searchCacheKey(options: SearchQueryOptions): string {
  const types = options.types?.length ? [...options.types].sort().join(',') : '';
  return [
    options.q.trim().toLowerCase(),
    types,
    options.country ?? '',
    options.city ?? '',
    options.category ?? '',
    options.limit ?? '',
    options.cursor ?? '',
  ].join('|');
}

export function readSearchCache(key: string, now = Date.now()): SearchResponse | null {
  const mem = memory.get(key);
  if (mem && now - mem.savedAt <= MEMORY_TTL_MS) return mem.response;

  if (typeof sessionStorage === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const bag = JSON.parse(raw) as Record<string, CacheEntry>;
    const entry = bag[key];
    if (!entry || typeof entry.savedAt !== 'number' || !entry.response) return null;
    if (now - entry.savedAt > MEMORY_TTL_MS * 5) return null;
    memory.set(key, entry);
    return entry.response;
  } catch {
    return null;
  }
}

export function writeSearchCache(key: string, response: SearchResponse, now = Date.now()): void {
  const entry: CacheEntry = { savedAt: now, response };
  memory.set(key, entry);
  if (typeof sessionStorage === 'undefined') return;
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    const bag = (raw ? JSON.parse(raw) : {}) as Record<string, CacheEntry>;
    bag[key] = entry;
    const keys = Object.keys(bag);
    if (keys.length > STORAGE_MAX_ENTRIES) {
      keys
        .map((k) => ({ k, t: bag[k]?.savedAt ?? 0 }))
        .sort((a, b) => a.t - b.t)
        .slice(0, keys.length - STORAGE_MAX_ENTRIES)
        .forEach(({ k }) => { delete bag[k]; });
    }
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(bag));
  } catch {
    // Quota / private mode — memory cache still works.
  }
}

/** Test helper. */
export function clearSearchCacheForTests(): void {
  memory.clear();
  if (typeof sessionStorage !== 'undefined') {
    try { sessionStorage.removeItem(STORAGE_KEY); } catch { /* ignore */ }
  }
}
