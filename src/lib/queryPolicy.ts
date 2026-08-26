/**
 * Central React Query policy.
 *
 * Keep query timing and persistence decisions here so new screens inherit the
 * same performance and privacy guarantees instead of inventing local defaults.
 */
export const QUERY_TIMING = Object.freeze({
  realtimeStaleTime: 0,
  minimumRefetchInterval: 30_000,
  frequentlyChangingStaleTime: 60_000,
  standardStaleTime: 5 * 60_000,
  stableStaleTime: 10 * 60_000,
  defaultGcTime: 30 * 60_000,
});

/**
 * Only anonymous/public data may survive a browser restart. This array is
 * frozen at runtime and exposed as readonly so feature code cannot expand the
 * allowlist dynamically.
 */
export const PERSISTED_PUBLIC_QUERY_ROOTS = Object.freeze([
  'feed',
  'blog-posts',
  'turismo-posts',
  'turismo-stories-strip',
  'community',
  'profile-market-items-preview',
] as const);

const persistedPublicQueryRoots = new Set<string>(PERSISTED_PUBLIC_QUERY_ROOTS);

export function isPersistablePublicQueryKey(queryKey: readonly unknown[]): boolean {
  const root = queryKey[0];
  return typeof root === 'string' && persistedPublicQueryRoots.has(root);
}

/** Normalizes nullable or malformed API results without allocating for arrays. */
export function normalizeQueryArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? value as T[] : [];
}