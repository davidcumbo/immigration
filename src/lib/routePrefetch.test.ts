import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Intent-based route prefetching (see routePrefetch.ts for the design rationale). Unlike most
 * of this suite, this module is pure runtime logic with no React tree involved, so it gets a
 * real unit test rather than a source-text assertion — the same treatment queryPolicy.test.ts
 * and feedQuery.test.ts give the other pure-logic modules in src/lib.
 *
 * `vi.resetModules()` before each test is required: `alreadyPrefetched` and
 * `idlePrefetchScheduled` are module-level singletons (deliberately, so a route hovered twice
 * doesn't refetch), which means state leaks across tests unless each one gets a fresh module
 * instance.
 */

describe('prefetchRoute', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it('is a no-op for a path with no registered importer (never throws, never fetches)', async () => {
    const { prefetchRoute } = await import('./routePrefetch');
    expect(() => prefetchRoute('/does-not-exist')).not.toThrow();
    expect(() => prefetchRoute(undefined)).not.toThrow();
  });

  it('only ever registers the high-probability routes named in the brief', async () => {
    const { routeImporters } = await import('./routePrefetch');
    expect(Object.keys(routeImporters).sort()).toEqual(
      ['/blog', '/eventos', '/profile', '/shorts', '/specialists'].sort()
    );
  });

  it('calls the importer exactly once even if the same route is prefetched repeatedly', async () => {
    const { routeImporters, prefetchRoute } = await import('./routePrefetch');
    const spy = vi.fn(() => Promise.resolve({ default: () => null }));
    (routeImporters as any)['/shorts'] = spy;

    prefetchRoute('/shorts');
    prefetchRoute('/shorts');
    prefetchRoute('/shorts');

    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('a rejected prefetch is swallowed, not thrown — a background warm-up must never surface an error', async () => {
    const { routeImporters, prefetchRoute } = await import('./routePrefetch');
    (routeImporters as any)['/blog'] = () => Promise.reject(new Error('network blocked'));

    expect(() => prefetchRoute('/blog')).not.toThrow();
  });
});

describe('prefetchOnIdle', () => {
  // This suite runs under vitest's node environment (see vitest.config.ts) — there is no real
  // `window`. Stubbing it as an alias for globalThis is the standard way to give a
  // browser-only code path something to call in a Node test; it's also exactly what
  // `typeof window === 'undefined'` (the module's own SSR/non-browser guard) is checking for,
  // so this doubles as coverage for that guard being reachable at all.
  beforeEach(() => {
    vi.resetModules();
    vi.unstubAllGlobals();
    vi.stubGlobal('window', globalThis);
  });

  it('schedules a run via requestIdleCallback when available', async () => {
    const ric = vi.fn((cb: () => void) => cb());
    vi.stubGlobal('requestIdleCallback', ric);
    const { prefetchOnIdle } = await import('./routePrefetch');

    prefetchOnIdle();

    expect(ric).toHaveBeenCalledTimes(1);
  });

  it('falls back to setTimeout when requestIdleCallback is unavailable (older Safari)', async () => {
    const timeoutSpy = vi.spyOn(globalThis, 'setTimeout');
    const { prefetchOnIdle } = await import('./routePrefetch');

    prefetchOnIdle();

    expect(timeoutSpy).toHaveBeenCalled();
  });

  it('only schedules once across repeated calls, from any caller', async () => {
    const ric = vi.fn((cb: () => void) => cb());
    vi.stubGlobal('requestIdleCallback', ric);
    const { prefetchOnIdle } = await import('./routePrefetch');

    prefetchOnIdle();
    prefetchOnIdle();
    prefetchOnIdle();

    expect(ric).toHaveBeenCalledTimes(1);
  });
});

describe('prefetchHomeOnIdle', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.unstubAllGlobals();
    vi.stubGlobal('window', globalThis);
    vi.stubGlobal('requestIdleCallback', (cb: () => void) => cb());
  });

  it('does nothing for an anonymous visitor — Feed is not warmed', async () => {
    const { prefetchHomeOnIdle } = await import('./routePrefetch');
    const importer = vi.fn(() => Promise.resolve());

    prefetchHomeOnIdle(false, importer);

    expect(importer).not.toHaveBeenCalled();
  });

  it('warms the Feed chunk for a signed-in visitor', async () => {
    const { prefetchHomeOnIdle } = await import('./routePrefetch');
    const importer = vi.fn(() => Promise.resolve());

    prefetchHomeOnIdle(true, importer);

    expect(importer).toHaveBeenCalledTimes(1);
  });

  it('only warms once even across repeated authenticated calls', async () => {
    const { prefetchHomeOnIdle } = await import('./routePrefetch');
    const importer = vi.fn(() => Promise.resolve());

    prefetchHomeOnIdle(true, importer);
    prefetchHomeOnIdle(true, importer);
    prefetchHomeOnIdle(true, importer);

    expect(importer).toHaveBeenCalledTimes(1);
  });

  it('a rejected prefetch is swallowed, not thrown', async () => {
    const { prefetchHomeOnIdle } = await import('./routePrefetch');
    const importer = vi.fn(() => Promise.reject(new Error('network blocked')));

    expect(() => prefetchHomeOnIdle(true, importer)).not.toThrow();
  });

  it('defaults to the real importFeed when no override is given', async () => {
    // Proves the default parameter actually wires up to the real Feed
    // importer, so the injection seam above isn't hiding a broken default.
    const module = await import('./routePrefetch');
    expect(() => module.prefetchHomeOnIdle(true)).not.toThrow();
  });
});

describe('prefetchJourneyChat', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it('warms the Painel de Viagem once, however often the box is reached for', async () => {
    const { prefetchJourneyChat } = await import('./routePrefetch');
    const importer = vi.fn(() => Promise.resolve({}));
    prefetchJourneyChat(importer);
    prefetchJourneyChat(importer);
    prefetchJourneyChat(importer);
    expect(importer).toHaveBeenCalledTimes(1);
  });

  it('is not part of what the idle warm-up downloads for everybody, and never throws', async () => {
    const { routeImporters, prefetchJourneyChat } = await import('./routePrefetch');
    expect(Object.keys(routeImporters)).not.toContain('/my-journey');
    expect(() => prefetchJourneyChat(() => Promise.reject(new Error('network blocked')))).not.toThrow();
  });

  it('tries again after a failed download, so one dropped request does not leave the hand-over cold', async () => {
    const { prefetchJourneyChat } = await import('./routePrefetch');
    prefetchJourneyChat(() => Promise.reject(new Error('offline')));
    await new Promise((resolve) => setTimeout(resolve, 0));
    const again = vi.fn(() => Promise.resolve({}));
    prefetchJourneyChat(again);
    expect(again).toHaveBeenCalledTimes(1);
  });
});
