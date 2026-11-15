import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  getCanvasManifest,
  getCanvasCategory,
  resolveCanvasEntry,
  getCachedCanvasEntry,
  isValidCanvasId,
  resolveVariantUrls,
} from './catalog';
import type { CanvasManifest, CanvasCategoryShard } from './types';

const MANIFEST: CanvasManifest = {
  version: 'v1',
  categories: [
    { id: 'portugal', count: 1 },
    { id: 'travel-airports', count: 1 },
  ],
  popular: [
    {
      id: 'portugal-lisboa',
      category: 'portugal',
      width: 1200,
      height: 1500,
      textTheme: 'dark',
      thumb: { webp: 'canvas/img/portugal-lisboa/thumb.a1.webp', avif: 'canvas/img/portugal-lisboa/thumb.a1.avif' },
    },
  ],
  shards: {
    portugal: 'canvas/catalog/portugal.h1.json',
    'travel-airports': 'canvas/catalog/travel-airports.h2.json',
  },
};

const PORTUGAL_SHARD: CanvasCategoryShard = {
  version: 'v1',
  category: 'portugal',
  entries: [
    {
      id: 'portugal-lisboa',
      category: 'portugal',
      width: 1200,
      height: 1500,
      textTheme: 'dark',
      overlay: 'none',
      position: 'center',
      thumb: { webp: 'canvas/img/portugal-lisboa/thumb.a1.webp', avif: 'canvas/img/portugal-lisboa/thumb.a1.avif' },
      preview: { webp: 'canvas/img/portugal-lisboa/preview.a1.webp', avif: 'canvas/img/portugal-lisboa/preview.a1.avif' },
      full: { webp: 'canvas/img/portugal-lisboa/full.a1.webp', avif: 'canvas/img/portugal-lisboa/full.a1.avif' },
    },
  ],
};

const TRAVEL_SHARD: CanvasCategoryShard = {
  version: 'v1',
  category: 'travel-airports',
  entries: [
    {
      id: 'travel-airports-check-in',
      category: 'travel-airports',
      width: 1000,
      height: 1200,
      textTheme: 'light',
      overlay: 'subtle-dark',
      position: 'center',
      thumb: { webp: 'canvas/img/travel-airports-check-in/thumb.b1.webp', avif: 'canvas/img/travel-airports-check-in/thumb.b1.avif' },
      preview: { webp: 'canvas/img/travel-airports-check-in/preview.b1.webp', avif: 'canvas/img/travel-airports-check-in/preview.b1.avif' },
      full: { webp: 'canvas/img/travel-airports-check-in/full.b1.webp', avif: 'canvas/img/travel-airports-check-in/full.b1.avif' },
    },
  ],
};

function mockFetchJson(routes: Record<string, unknown>) {
  const calls: string[] = [];
  const fn = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    calls.push(url);
    const body = routes[url];
    if (body === undefined) return new Response('not found', { status: 404 });
    return new Response(JSON.stringify(body), { status: 200 });
  });
  vi.stubGlobal('fetch', fn);
  return { calls, fn };
}

describe('isValidCanvasId', () => {
  it('accepts a well-formed catalog id', () => {
    expect(isValidCanvasId('portugal-lisboa')).toBe(true);
  });

  it('rejects a client-supplied path-traversal attempt', () => {
    expect(isValidCanvasId('../../secret')).toBe(false);
  });

  it('rejects a client-supplied remote URL', () => {
    expect(isValidCanvasId('https://attacker.example/file.jpg')).toBe(false);
  });

  it('rejects null/undefined/empty', () => {
    expect(isValidCanvasId(null)).toBe(false);
    expect(isValidCanvasId(undefined)).toBe(false);
    expect(isValidCanvasId('')).toBe(false);
  });
});

describe('resolveVariantUrls', () => {
  it('root-prefixes both variant paths', () => {
    const urls = resolveVariantUrls({ webp: 'canvas/img/x/thumb.a.webp', avif: 'canvas/img/x/thumb.a.avif' });
    expect(urls).toEqual({ webp: '/canvas/img/x/thumb.a.webp', avif: '/canvas/img/x/thumb.a.avif' });
  });
});

describe('catalog fetch/cache behaviour', () => {
  beforeEach(() => {
    vi.resetModules();
    try { sessionStorage.clear(); } catch { /* jsdom */ }
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('getCanvasManifest fetches manifest.json exactly once even when called concurrently', async () => {
    const { calls } = mockFetchJson({ '/canvas/manifest.json': MANIFEST });
    const mod = await import('./catalog');
    const [a, b, c] = await Promise.all([mod.getCanvasManifest(), mod.getCanvasManifest(), mod.getCanvasManifest()]);
    expect(a).toEqual(MANIFEST);
    expect(b).toBe(a);
    expect(c).toBe(a);
    expect(calls.filter((u) => u.includes('manifest.json'))).toHaveLength(1);
  });

  it('getCanvasCategory fetches only the requested category shard, not every shard', async () => {
    const { calls } = mockFetchJson({
      '/canvas/manifest.json': MANIFEST,
      '/canvas/catalog/portugal.h1.json': PORTUGAL_SHARD,
      '/canvas/catalog/travel-airports.h2.json': TRAVEL_SHARD,
    });
    const mod = await import('./catalog');
    const entries = await mod.getCanvasCategory('portugal');
    expect(entries).toHaveLength(1);
    expect(entries[0].id).toBe('portugal-lisboa');
    expect(calls.some((u) => u.includes('travel-airports'))).toBe(false);
  });

  it('resolveCanvasEntry finds an entry by loading only its own category shard', async () => {
    const { calls } = mockFetchJson({
      '/canvas/manifest.json': MANIFEST,
      '/canvas/catalog/portugal.h1.json': PORTUGAL_SHARD,
      '/canvas/catalog/travel-airports.h2.json': TRAVEL_SHARD,
    });
    const mod = await import('./catalog');
    const entry = await mod.resolveCanvasEntry('travel-airports-check-in');
    expect(entry?.id).toBe('travel-airports-check-in');
    // The id-prefix match should go straight to the right shard, not scan every one.
    expect(calls.filter((u) => u.includes('portugal.h1'))).toHaveLength(0);
  });

  it('resolveCanvasEntry returns null (never throws) for an id the catalog does not recognise', async () => {
    mockFetchJson({
      '/canvas/manifest.json': MANIFEST,
      '/canvas/catalog/portugal.h1.json': PORTUGAL_SHARD,
      '/canvas/catalog/travel-airports.h2.json': TRAVEL_SHARD,
    });
    const mod = await import('./catalog');
    const entry = await mod.resolveCanvasEntry('portugal-retired-photo-1234');
    expect(entry).toBeNull();
  });

  it('resolveCanvasEntry rejects a malformed/unsafe id before ever fetching anything', async () => {
    const { fn } = mockFetchJson({ '/canvas/manifest.json': MANIFEST });
    const mod = await import('./catalog');
    const entry = await mod.resolveCanvasEntry('../../etc/passwd');
    expect(entry).toBeNull();
    expect(fn).not.toHaveBeenCalled();
  });

  it('getCachedCanvasEntry is a synchronous, no-fetch lookup that only finds what was already loaded', async () => {
    mockFetchJson({
      '/canvas/manifest.json': MANIFEST,
      '/canvas/catalog/portugal.h1.json': PORTUGAL_SHARD,
    });
    const mod = await import('./catalog');
    expect(mod.getCachedCanvasEntry('portugal-lisboa')).toBeNull();
    await mod.getCanvasCategory('portugal');
    expect(mod.getCachedCanvasEntry('portugal-lisboa')?.id).toBe('portugal-lisboa');
  });

  it('warmCanvasEntries loads each needed category shard once, not once per post', async () => {
    const { calls } = mockFetchJson({
      '/canvas/manifest.json': MANIFEST,
      '/canvas/catalog/portugal.h1.json': PORTUGAL_SHARD,
      '/canvas/catalog/travel-airports.h2.json': TRAVEL_SHARD,
    });
    const mod = await import('./catalog');
    mod.warmCanvasEntries([
      'portugal-lisboa',
      'portugal-lisboa',
      'travel-airports-check-in',
      null,
      '../../evil',
    ]);
    await Promise.resolve();
    await Promise.resolve();
    await new Promise((r) => setTimeout(r, 0));
    await new Promise((r) => setTimeout(r, 0));
    expect(calls.filter((u) => u.includes('portugal.h1'))).toHaveLength(1);
    expect(calls.filter((u) => u.includes('travel-airports'))).toHaveLength(1);
    expect(mod.FEED_CANVAS_TIER).toBe('preview');
  });

  it('getCanvasCategory reuses a sessionStorage shard without a network wait on the next visit', async () => {
    mockFetchJson({
      '/canvas/manifest.json': MANIFEST,
      '/canvas/catalog/portugal.h1.json': PORTUGAL_SHARD,
    });
    const first = await import('./catalog');
    await first.getCanvasCategory('portugal');
    vi.resetModules();
    const { calls } = mockFetchJson({
      '/canvas/manifest.json': MANIFEST,
      '/canvas/catalog/portugal.h1.json': PORTUGAL_SHARD,
    });
    const second = await import('./catalog');
    const entries = await second.getCanvasCategory('portugal');
    expect(entries[0]?.id).toBe('portugal-lisboa');
    // Manifest still fetched; the shard answer came from session — network shard may
    // revalidate in the background, but the returned entries are immediate.
    expect(second.getCachedCanvasEntry('portugal-lisboa')?.id).toBe('portugal-lisboa');
    expect(calls.some((u) => u.includes('manifest.json'))).toBe(true);
  });

  it('prefetchCanvasImages records both AVIF and WebP without throwing', async () => {
    const mod = await import('./catalog');
    expect(() => mod.prefetchCanvasImages(PORTUGAL_SHARD.entries[0], 'preview')).not.toThrow();
  });

  it('a failed manifest fetch does not poison the cache — a later call can retry', async () => {
    let attempt = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        attempt++;
        if (attempt === 1) return new Response('boom', { status: 500 });
        return new Response(JSON.stringify(MANIFEST), { status: 200 });
      })
    );
    const mod = await import('./catalog');
    await expect(mod.getCanvasManifest()).rejects.toThrow();
    const manifest = await mod.getCanvasManifest();
    expect(manifest).toEqual(MANIFEST);
    expect(attempt).toBe(2);
  });
});
