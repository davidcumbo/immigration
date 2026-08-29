// @vitest-environment jsdom
//
// queryClient.ts reads window.localStorage at module load time (to build the
// persister), which is why it was previously undocumented as testable in the
// default node environment. The jsdom Storage shim installed in
// src/test/setupStorage.ts (see sessionIsolation.test.ts) makes it available,
// so this imports the REAL module and inspects the REAL QueryClient instance
// rather than mirroring its values in a second copy that can drift.

import { describe, expect, it } from 'vitest';
import { queryClient } from './queryClient';
import { QUERY_TIMING } from './queryPolicy';
import { smartQueryRetry } from './queryRetry';

describe('global QueryClient defaults', () => {
  const queryDefaults = queryClient.getDefaultOptions().queries!;
  const mutationDefaults = queryClient.getDefaultOptions().mutations!;

  it('uses the frequently-changing staleTime as a safe floor, not the old 10-minute one', () => {
    expect(queryDefaults.staleTime).toBe(QUERY_TIMING.frequentlyChangingStaleTime);
    expect(queryDefaults.staleTime).toBeLessThan(QUERY_TIMING.stableStaleTime);
  });

  it('keeps the 30-minute gcTime', () => {
    expect(queryDefaults.gcTime).toBe(QUERY_TIMING.defaultGcTime);
  });

  it('enables reconnect revalidation — the trigger that must not be globally off', () => {
    // This is the one line reversed from the pre-Phase-2 defaults that most
    // directly serves the offline-tolerance goal: reconnecting after a network
    // drop is precisely when a cache has accumulated the most drift.
    expect(queryDefaults.refetchOnReconnect).toBe(true);
  });

  it('enables mount revalidation for stale queries, without forcing fresh ones to refetch', () => {
    // React Query's own semantics for `true` (vs. `'always'`): refetch on
    // mount only if the query is actually past its staleTime. Asserted here
    // because getting this wrong (`'always'`) would refetch on every single
    // navigation regardless of freshness — a real request-volume regression
    // dressed up as a bug fix.
    expect(queryDefaults.refetchOnMount).toBe(true);
    expect(queryDefaults.refetchOnMount).not.toBe('always');
  });

  it('keeps window-focus refetch disabled — noisy on mobile, no proportional benefit', () => {
    expect(queryDefaults.refetchOnWindowFocus).toBe(false);
  });

  it('classifies retries through the shared smart-retry predicate, not a fixed count', () => {
    expect(queryDefaults.retry).toBe(smartQueryRetry);
    expect(typeof queryDefaults.retry).toBe('function');
  });

  it('mutations do not retry by default', () => {
    expect(mutationDefaults.retry).toBe(0);
  });
});

describe('persistence', () => {
  it('exports an IndexedDB-backed async persister', async () => {
    const { indexedDbPersister } = await import('./queryClient');
    expect(indexedDbPersister).toBeDefined();
    expect(typeof indexedDbPersister.persistClient).toBe('function');
    expect(typeof indexedDbPersister.restoreClient).toBe('function');
    expect(typeof indexedDbPersister.removeClient).toBe('function');
  });

  it('composes the buster from CACHE_SCHEMA_VERSION and the build id, not just the build id alone', async () => {
    const { PERSISTENCE_BUSTER, APP_BUILD_VERSION } = await import('./queryClient');
    const { CACHE_SCHEMA_VERSION } = await import('./queryPolicy');
    expect(PERSISTENCE_BUSTER).toBe(`${CACHE_SCHEMA_VERSION}:${APP_BUILD_VERSION}`);
  });
});
