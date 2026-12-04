/**
 * Client for the unified search API (`GET /api/search`, `GET /api/search/suggestions`).
 *
 * WHAT THIS REPLACES
 * ------------------
 * SearchPage.tsx used to run TEN parallel `supabase.from(...).select('*')` queries per
 * search, each with an `.or()` chain of dozens of ILIKE patterns. Every call site now goes
 * through one authenticated Worker route that makes exactly ONE database round trip.
 *
 * REQUEST DISCIPLINE
 * ------------------
 * Three separate mechanisms, because they solve three different problems:
 *
 *   debounce            stops a keystroke becoming a request  (callers; see useSearchSuggestions)
 *   in-flight dedupe    stops concurrent identical requests   (this module)
 *   AbortController     cancels a superseded request           (this module)
 *
 * The dedupe map is keyed by the full request URL AND the access token, for the same
 * reason profileViewClient.ts does it: an in-flight response must never be handed to a
 * caller signed in as someone else, and a stale entry for an expired token must not be
 * reused. Entries are cleared as soon as the request settles either way.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { freshAccessToken } from './freshAccessToken';
import { platformUrl } from './platform';
import { readSearchCache, searchCacheKey, writeSearchCache } from './searchResultCache';

export type SearchEntityType =
  | 'profile' | 'post' | 'community_group' | 'business' | 'organization' | 'service' | 'job'
  | 'accommodation' | 'scholarship' | 'event' | 'market_item' | 'short'
  | 'blog_post' | 'help_request' | 'turismo_journey' | 'country';

export type SearchGroup =
  | 'people' | 'communities' | 'opportunities' | 'commerce' | 'places' | 'events' | 'content' | 'help';

export interface SearchResult {
  id: string;
  type: SearchEntityType;
  title: string;
  description?: string;
  thumbnail?: string;
  link: string;
  location?: string;
  category?: string;
  author?: { id: string; name: string; avatar?: string };
  metrics?: Record<string, number>;
  meta?: Record<string, unknown>;
  relevanceScore: number;
  createdAt?: string;
}

export type SearchSource = 'algolia' | 'supabase_fts' | 'hybrid' | 'cache';

export interface SearchResponse {
  results: SearchResult[];
  groups: Array<{ group: SearchGroup; ids: string[] }>;
  intent: string;
  primaryTypes: SearchEntityType[];
  nextCursor: string | null;
  /** Which store answered (telemetry / soft UX). */
  source?: SearchSource;
  /** True when semantic retrieval was unavailable and keyword search answered instead. */
  degraded: boolean;
}

export interface SearchSuggestion {
  type: SearchEntityType;
  id: string;
  title: string;
  thumbnail: string | null;
  link: string;
  category: string | null;
}

export interface SearchQueryOptions {
  q: string;
  types?: readonly SearchEntityType[];
  country?: string | null;
  city?: string | null;
  category?: string | null;
  limit?: number;
  cursor?: string | null;
  signal?: AbortSignal;
}

export const SEARCH_MIN_QUERY_LENGTH = 2;
export const SEARCH_MAX_QUERY_LENGTH = 280;
/** First / every page — matches Worker SEARCH_DEFAULT_LIMIT. */
export const SEARCH_PAGE_SIZE = 10;
/**
 * 300 ms: Algolia Free counts every request; typing must not fire per keystroke.
 * Same window for suggestions and for live query URL updates.
 */
export const SUGGEST_DEBOUNCE_MS = 300;
export const SEARCH_DEBOUNCE_MS = 300;

function buildSearchUrl(path: string, options: SearchQueryOptions): string {
  const params = new URLSearchParams({ q: options.q });
  if (options.types?.length) params.set('type', options.types.join(','));
  if (options.country) params.set('country', options.country);
  if (options.city) params.set('city', options.city);
  if (options.category) params.set('category', options.category);
  if (options.limit) params.set('limit', String(options.limit));
  if (options.cursor) params.set('cursor', options.cursor);
  return `${path}?${params.toString()}`;
}

const inFlight = new Map<string, Promise<unknown>>();

async function dedupedFetch<T>(url: string, token: string, signal?: AbortSignal): Promise<T> {
  const key = `${url}::${token}`;
  const existing = inFlight.get(key) as Promise<T> | undefined;
  if (existing) return existing;

  const request = (async (): Promise<T> => {
    const response = await fetch(platformUrl(url), { headers: { Authorization: `Bearer ${token}` }, signal });
    if (!response.ok) {
      const body = (await response.json().catch(() => ({}))) as { error?: string };
      throw new SearchRequestError(body.error || 'Search failed.', response.status);
    }
    return (await response.json()) as T;
  })();

  inFlight.set(key, request);
  void request.finally(() => inFlight.delete(key));
  return request;
}

export class SearchRequestError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = 'SearchRequestError';
  }
}

export async function runSearch(options: SearchQueryOptions): Promise<SearchResponse> {
  const keyed = { ...options, limit: options.limit ?? SEARCH_PAGE_SIZE };
  const key = searchCacheKey(keyed);
  const cached = readSearchCache(key);
  const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
  if (offline && cached) return { ...cached, source: 'cache', degraded: true };

  const token = await freshAccessToken();
  if (!token) {
    if (cached) return { ...cached, source: 'cache', degraded: true };
    throw new SearchRequestError('Sign in to search.', 401);
  }
  try {
    const response = await dedupedFetch<SearchResponse>(
      buildSearchUrl('/api/search', keyed),
      token,
      options.signal,
    );
    writeSearchCache(key, response);
    return response;
  } catch (error) {
    // Network / 503: last good page beats a hard error on slow African links.
    if (cached) return { ...cached, source: 'cache', degraded: true };
    throw error;
  }
}

/**
 * One name, one row. The projection still emits a specialist as both `profile` and
 * `business` (same display name); the full search folds those in ranking.ts. Autocomplete
 * has no author id on the page row, so we fold by normalised title and keep the stronger
 * person surface (page over profile). Exact type:id repeats are dropped first.
 */
export function dedupeSearchSuggestions(
  items: readonly SearchSuggestion[],
): SearchSuggestion[] {
  const byId = new Map<string, SearchSuggestion>();
  for (const item of items) {
    const idKey = `${item.type}:${item.id}`;
    if (!byId.has(idKey)) byId.set(idKey, item);
  }

  const preference = (type: SearchEntityType): number => (
    type === 'business' ? 2 : type === 'profile' ? 1 : 0
  );

  const out: SearchSuggestion[] = [];
  const titleIndex = new Map<string, number>();
  for (const item of byId.values()) {
    const titleKey = item.title
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .toLowerCase()
      .trim()
      .replace(/\s+/g, ' ');
    if (!titleKey) {
      out.push(item);
      continue;
    }
    const existingIdx = titleIndex.get(titleKey);
    if (existingIdx === undefined) {
      titleIndex.set(titleKey, out.length);
      out.push(item);
      continue;
    }
    const existing = out[existingIdx]!;
    if (preference(item.type) > preference(existing.type)) {
      out[existingIdx] = item;
    }
  }
  return out;
}

export async function fetchSuggestions(
  query: string,
  options: { types?: readonly SearchEntityType[]; limit?: number; signal?: AbortSignal } = {},
): Promise<SearchSuggestion[]> {
  const token = await freshAccessToken();
  if (!token) return [];
  const params = new URLSearchParams({ q: query });
  if (options.types?.length) params.set('type', options.types.join(','));
  if (options.limit) params.set('limit', String(options.limit));
  try {
    const payload = await dedupedFetch<{ suggestions: SearchSuggestion[] }>(
      `/api/search/suggestions?${params.toString()}`,
      token,
      options.signal,
    );
    const raw = Array.isArray(payload.suggestions) ? payload.suggestions : [];
    return dedupeSearchSuggestions(raw);
  } catch {
    // Autocomplete is an enhancement, never a blocker: a failure shows no dropdown rather
    // than an error, and the user can still press Enter to run the real search.
    return [];
  }
}

/**
 * Debounced autocomplete.
 *
 * Typing "porto" must produce ONE request, not five. The debounce timer is reset on every
 * keystroke and the previous request is aborted when a newer one starts, so the partial
 * prefixes never reach the server and a slow response for "por" can never overwrite the
 * results for "porto".
 */
export function useSearchSuggestions(query: string, enabled = true) {
  const [suggestions, setSuggestions] = useState<SearchSuggestion[]>([]);
  const [loading, setLoading] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const trimmed = useMemo(() => query.trim(), [query]);

  useEffect(() => {
    abortRef.current?.abort();

    if (!enabled || trimmed.length < SEARCH_MIN_QUERY_LENGTH) {
      setSuggestions([]);
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);

    const timer = setTimeout(() => {
      void fetchSuggestions(trimmed, { signal: controller.signal })
        .then((next) => {
          if (!controller.signal.aborted) setSuggestions(next);
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    }, SUGGEST_DEBOUNCE_MS);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [trimmed, enabled]);

  return { suggestions, loading };
}
