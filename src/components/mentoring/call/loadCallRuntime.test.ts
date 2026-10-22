// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let runtimeLoads = 0;
vi.mock('./CallRuntime', () => {
  runtimeLoads += 1;
  return { CallRuntime: () => null };
});
vi.mock('../../../pages/MentoringCallPage', () => ({ MentoringCallPage: () => null }));

beforeEach(() => {
  vi.resetModules();
  runtimeLoads = 0;
  document.head.innerHTML = '';
});
afterEach(() => vi.restoreAllMocks());

describe('the call\'s chunk, fetched once and warmed by the Join button', () => {
  it('is fetched once for the tab, however many times it is asked for', async () => {
    const { loadCallRuntime } = await import('./loadCallRuntime');
    const [a, b] = await Promise.all([loadCallRuntime(), loadCallRuntime()]);
    expect(a).toBe(b);
    await loadCallRuntime();
    expect(runtimeLoads).toBe(1);
  });

  it('a fetch that failed is asked again next time, never failing for the rest of the tab', async () => {
    const { onceUntilFailure } = await import('./loadCallRuntime');
    let attempts = 0;
    const load = onceUntilFailure(async () => {
      attempts += 1;
      if (attempts === 1) throw new Error('offline');
      return 'chunk';
    });
    await expect(load()).rejects.toThrow('offline');
    await expect(load()).resolves.toBe('chunk');
    // Once it worked, it is shared: no third fetch.
    await expect(load()).resolves.toBe('chunk');
    expect(attempts).toBe(2);
  });

  it('warming adds ONE anonymous preconnect to the provider, once, and never throws', async () => {
    const { prefetchCall, REALTIME_API_ORIGIN } = await import('./loadCallRuntime');
    prefetchCall();
    prefetchCall();
    const links = document.head.querySelectorAll(`link[rel="preconnect"][href="${REALTIME_API_ORIGIN}"]`);
    expect(links).toHaveLength(1);
    expect((links[0] as HTMLLinkElement).crossOrigin).toBe('anonymous');
    // The CSP's connect-src names this origin: a preconnect there is allowed (public/_headers, worker/index.ts).
    expect(REALTIME_API_ORIGIN).toBe('https://api.realtime.cloudflare.com');
  });
});
