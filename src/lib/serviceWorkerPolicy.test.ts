import { describe, expect, it } from 'vitest';
import {
  CACHE_VERSIONS,
  isBypassedPath,
  isHashedAssetPath,
  isObsoleteOwnedCache,
  isSpaFallbackForAsset,
  keysToEvict,
  MAX_RUNTIME_CACHE_ENTRIES,
  ownedCacheNames,
  PRECACHE_PATHS,
  runtimeCacheName,
  shellCacheName,
} from './serviceWorkerPolicy';

describe('isBypassedPath — /api and friends must never be cached', () => {
  it.each([
    '/api/feed',
    '/api/public/blog',
    '/media/avatar.jpg',
    '/private/documents/1',
    '/shorts-media/token',
  ])('bypasses %s', (path) => {
    expect(isBypassedPath(path)).toBe(true);
  });

  it.each([
    '/',
    '/messages',
    '/assets/index-abc123.js',
    '/covers/paris.webp',
    '/apiary', // must not match on a bare prefix substring
  ])('does not bypass %s', (path) => {
    expect(isBypassedPath(path)).toBe(false);
  });
});

describe('isHashedAssetPath — Vite content-hashed output only', () => {
  it('matches a hashed JS chunk', () => {
    expect(isHashedAssetPath('/assets/index-a1b2c3.js')).toBe(true);
  });

  it('matches a hashed CSS file', () => {
    expect(isHashedAssetPath('/assets/index-a1b2c3.css')).toBe(true);
  });

  it('does not match a non-hashed path under /assets/', () => {
    expect(isHashedAssetPath('/assets/logo.png')).toBe(false);
  });

  it('does not match a JS-looking path outside /assets/', () => {
    expect(isHashedAssetPath('/sw.js')).toBe(false);
  });

  it('never matches an /api path even if it ends in .js', () => {
    expect(isHashedAssetPath('/api/assets/thing.js')).toBe(false);
  });
});

describe('isSpaFallbackForAsset — a 200 is not proof the chunk exists', () => {
  // Cloudflare Pages answers an unknown /assets/ path with index.html and HTTP
  // 200, so status alone cannot tell a real chunk from a missing one. Caching
  // the fallback under the chunk's URL is what turned one bad fetch into a
  // permanent reload loop on 2026-09-10.
  it('flags HTML served for a .js request', () => {
    expect(isSpaFallbackForAsset('/assets/index-a1b2c3.js', 'text/html; charset=utf-8')).toBe(true);
  });

  it('flags HTML served for a .css request', () => {
    expect(isSpaFallbackForAsset('/assets/index-a1b2c3.css', 'text/html')).toBe(true);
  });

  it('accepts a real script response', () => {
    expect(isSpaFallbackForAsset('/assets/index-a1b2c3.js', 'application/javascript')).toBe(false);
  });

  it('accepts a real stylesheet response', () => {
    expect(isSpaFallbackForAsset('/assets/index-a1b2c3.css', 'text/css; charset=utf-8')).toBe(false);
  });

  it('is case-insensitive about the header', () => {
    expect(isSpaFallbackForAsset('/assets/index-a1b2c3.js', 'TEXT/HTML')).toBe(true);
  });

  it('treats a missing content-type as cacheable rather than guessing', () => {
    expect(isSpaFallbackForAsset('/assets/index-a1b2c3.js', null)).toBe(false);
  });

  it('never applies to a navigation response, which is HTML by design', () => {
    expect(isSpaFallbackForAsset('/eventos', 'text/html')).toBe(false);
  });
});

describe('cache naming', () => {
  it('shell and runtime cache names are distinct and versioned', () => {
    expect(shellCacheName()).toBe(`immitrip-shell-${CACHE_VERSIONS.shell}`);
    expect(runtimeCacheName()).toBe(`immitrip-runtime-${CACHE_VERSIONS.runtime}`);
    expect(shellCacheName()).not.toBe(runtimeCacheName());
  });

  it('ownedCacheNames contains exactly the shell and runtime names', () => {
    expect(ownedCacheNames()).toEqual([shellCacheName(), runtimeCacheName()]);
  });
});

describe('isObsoleteOwnedCache — activate cleanup must only ever touch its own caches', () => {
  it('is false for the current shell/runtime cache names', () => {
    expect(isObsoleteOwnedCache(shellCacheName())).toBe(false);
    expect(isObsoleteOwnedCache(runtimeCacheName())).toBe(false);
  });

  it('is true for an old versioned cache this Service Worker used to own', () => {
    expect(isObsoleteOwnedCache('immitrip-shell-v0')).toBe(true);
    expect(isObsoleteOwnedCache('immitrip-runtime-v0')).toBe(true);
  });

  it('is false for a cache this Service Worker has never owned — never delete what it does not own', () => {
    expect(isObsoleteOwnedCache('some-other-feature-cache')).toBe(false);
    expect(isObsoleteOwnedCache('workbox-precache-v2')).toBe(false);
  });

  it('respects an explicit versions override rather than only the current default', () => {
    const oldVersions = { shell: 'v1', runtime: 'v1' };
    const newVersions = { shell: 'v2', runtime: 'v1' };
    expect(isObsoleteOwnedCache(shellCacheName(oldVersions), newVersions)).toBe(true);
    expect(isObsoleteOwnedCache(runtimeCacheName(oldVersions), newVersions)).toBe(false);
  });
});

describe('keysToEvict — bounded runtime cache', () => {
  it('evicts nothing while under the cap', () => {
    const keys = Array.from({ length: 5 }, (_, i) => `k${i}`);
    expect(keysToEvict(keys, 10)).toEqual([]);
  });

  it('evicts exactly enough oldest entries to make room for one more', () => {
    const keys = Array.from({ length: 10 }, (_, i) => `k${i}`);
    const evicted = keysToEvict(keys, 10);
    expect(evicted).toEqual(['k0']);
  });

  it('evicts the OLDEST entries (front of the array), not arbitrary ones', () => {
    const keys = ['oldest', 'middle', 'newest'];
    expect(keysToEvict(keys, 3)).toEqual(['oldest']);
  });

  it('uses the default cap when none is given', () => {
    const keys = Array.from({ length: MAX_RUNTIME_CACHE_ENTRIES }, (_, i) => `k${i}`);
    expect(keysToEvict(keys)).toEqual(['k0']);
  });

  it('never evicts more than necessary even far past the cap', () => {
    // Only ever called once per put() in sw.ts, so it should never need to
    // catch up more than one entry at a time — but must still behave
    // sanely (evict enough, not everything) if it ever did.
    const keys = Array.from({ length: 15 }, (_, i) => `k${i}`);
    expect(keysToEvict(keys, 10)).toEqual(['k0', 'k1', 'k2', 'k3', 'k4', 'k5']);
  });
});

describe('PRECACHE_PATHS', () => {
  it('includes the offline fallback page and its script, not the app shell itself', () => {
    expect(PRECACHE_PATHS).toContain('/offline.html');
    expect(PRECACHE_PATHS).toContain('/offline.js');
    // The shell (index.html) is seeded separately in sw.ts's install handler
    // from a live fetch, not listed here as a static path to addAll().
    expect(PRECACHE_PATHS).not.toContain('/index.html');
  });

  it('contains no hashed asset path — those are runtime-cached on first use, never precached', () => {
    for (const path of PRECACHE_PATHS) {
      expect(isHashedAssetPath(path)).toBe(false);
    }
  });
});
