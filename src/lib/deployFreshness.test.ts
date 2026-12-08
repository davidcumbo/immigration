// @vitest-environment jsdom
/**
 * Deploy freshness — telling "the app is old" apart from "the app is broken".
 *
 * The incident these cover: four deploys inside an hour, and a phone that had already used
 * its one automatic reload landing on "Something went wrong" with a healthy app one reload
 * away.
 */
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AUTO_RELOAD_LIMIT,
  AUTO_RELOAD_MIN_GAP_MS,
  AUTO_RELOAD_WINDOW_MS,
  completeNavigationOnNewVersion,
  deployedEntry,
  entryFromHtml,
  loadedEntry,
  mayAutoReload,
  newerVersionIsDeployed,
  newerVersionKnown,
  page,
  reloadIfNewerVersion,
  resetDeployFreshnessForTests,
  watchForNewerVersion,
} from './deployFreshness';
import { ErrorBoundary } from '../components/ErrorBoundary';
import { startAiRequest } from './aiRequestCoordinator';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const html = (entry: string) =>
  `<!doctype html><html><head><script type="module" crossorigin src="/assets/${entry}"></script></head><body><div id="root"></div></body></html>`;
const OLD = 'main-AAAA1111.js';
const NEW = 'main-BBBB2222.js';

function bootedFrom(entry: string) {
  document.head.innerHTML = `<script type="module" src="/assets/${entry}"></script>`;
}
function deployed(entry: string | null, ok = true) {
  vi.stubGlobal('fetch', vi.fn(async () =>
    entry === null ? Promise.reject(new TypeError('offline')) : new Response(html(entry), { status: ok ? 200 : 503 })));
}

let reload: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  sessionStorage.clear();
  resetDeployFreshnessForTests();
  reload = vi.spyOn(page, 'reload').mockImplementation(() => {});
  bootedFrom(OLD);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('identifying a deployment', () => {
  it('reads the entry script out of index.html', () => {
    expect(entryFromHtml(html(NEW))).toBe(`assets/${NEW}`);
    expect(entryFromHtml('<html><body>Just a moment…</body></html>')).toBeNull();
  });

  it('reads the entry this page was booted from', () => {
    expect(loadedEntry()).toBe(`assets/${OLD}`);
  });

  it('asks the network, never a cache', async () => {
    deployed(NEW);
    await deployedEntry();
    const [url, init] = (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(String(url)).toMatch(/^\/index\.html\?fresh=\d+$/);
    expect(init).toMatchObject({ cache: 'no-store' });
  });
});

describe('newerVersionIsDeployed — only ever true on positive evidence', () => {
  it('is true when index.html names a different entry', async () => {
    deployed(NEW);
    await expect(newerVersionIsDeployed()).resolves.toBe(true);
  });

  it('is false when it names the same one', async () => {
    deployed(OLD);
    await expect(newerVersionIsDeployed()).resolves.toBe(false);
  });

  it('is false when the question cannot be answered', async () => {
    deployed(null); // offline
    await expect(newerVersionIsDeployed()).resolves.toBe(false);
    deployed(NEW, false); // server error
    await expect(newerVersionIsDeployed()).resolves.toBe(false);
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>challenge page</html>')));
    await expect(newerVersionIsDeployed()).resolves.toBe(false);
  });

  it('is false, without asking, on a page that has no recognisable entry', async () => {
    document.head.innerHTML = '';
    const spy = vi.fn();
    vi.stubGlobal('fetch', spy);
    await expect(newerVersionIsDeployed()).resolves.toBe(false);
    expect(spy).not.toHaveBeenCalled();
  });
});

describe('the reload budget — nothing here can loop', () => {
  it('allows a few reloads, then stops', () => {
    let now = 1_000_000;
    for (let i = 0; i < AUTO_RELOAD_LIMIT; i++) {
      expect(mayAutoReload(now)).toBe(true);
      now += AUTO_RELOAD_MIN_GAP_MS + 1;
    }
    expect(mayAutoReload(now)).toBe(false);
  });

  it('refuses two reloads in quick succession even with budget left', () => {
    expect(mayAutoReload(1_000_000)).toBe(true);
    expect(mayAutoReload(1_000_000 + AUTO_RELOAD_MIN_GAP_MS - 1)).toBe(false);
  });

  it('gives the budget back once the window has passed', () => {
    let now = 1_000_000;
    for (let i = 0; i < AUTO_RELOAD_LIMIT; i++) { mayAutoReload(now); now += AUTO_RELOAD_MIN_GAP_MS + 1; }
    expect(mayAutoReload(now)).toBe(false);
    expect(mayAutoReload(now + AUTO_RELOAD_WINDOW_MS + 1)).toBe(true);
  });

  it('refuses outright when there is nowhere to keep count', () => {
    expect(mayAutoReload(1_000_000, null)).toBe(false);
  });
});

describe('recovery', () => {
  it('reloads onto the new version', async () => {
    deployed(NEW);
    await expect(reloadIfNewerVersion()).resolves.toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('does not reload when the app is simply broken', async () => {
    deployed(OLD);
    await expect(reloadIfNewerVersion()).resolves.toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });

  it('stops reloading when reloading is not helping', async () => {
    deployed(NEW);
    vi.useFakeTimers();
    for (let i = 0; i < AUTO_RELOAD_LIMIT; i++) {
      await reloadIfNewerVersion();
      vi.advanceTimersByTime(AUTO_RELOAD_MIN_GAP_MS + 1);
    }
    await expect(reloadIfNewerVersion()).resolves.toBe(false);
    expect(reload).toHaveBeenCalledTimes(AUTO_RELOAD_LIMIT);
  });
});

describe('prevention', () => {
  it('does nothing on a navigation while the app is current', () => {
    expect(completeNavigationOnNewVersion()).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });

  it('notices a deploy when the tab comes back, and upgrades on the NEXT navigation', async () => {
    deployed(NEW);
    const stop = watchForNewerVersion();
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.waitFor(() => expect(newerVersionKnown()).toBe(true));
    // Noticing alone must not reload: the person may be in the middle of writing.
    expect(reload).not.toHaveBeenCalled();
    expect(completeNavigationOnNewVersion()).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);
    stop();
  });

  it('never reloads under an AI answer still on its way: the navigation after it settles upgrades', async () => {
    deployed(NEW);
    const stop = watchForNewerVersion();
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.waitFor(() => expect(newerVersionKnown()).toBe(true));
    let answer!: () => void;
    const turn = startAiRequest('test-deploy-' + crypto.randomUUID(), () => new Promise<void>((resolve) => { answer = resolve; }));

    expect(completeNavigationOnNewVersion()).toBe(false);
    expect(reload).not.toHaveBeenCalled();

    answer();
    await turn.promise;
    expect(completeNavigationOnNewVersion()).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);
    stop();
  });

  it('does not ask again once it knows, nor more often than every two minutes', async () => {
    deployed(OLD);
    const stop = watchForNewerVersion();
    document.dispatchEvent(new Event('visibilitychange'));
    document.dispatchEvent(new Event('visibilitychange'));
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(fetch).toHaveBeenCalledTimes(1);
    stop();
  });
});

describe('the root error boundary', () => {
  let host: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;
  const Crash = () => { throw new Error('Importing a module script failed.'); };
  beforeEach(() => {
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => { act(() => root.unmount()); host.remove(); });
  const mount = async () => {
    await act(async () => { root.render(React.createElement(ErrorBoundary, null, React.createElement(Crash))); });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  };

  it('reloads onto the new version instead of showing the error screen', async () => {
    deployed(NEW);
    await mount();
    expect(reload).toHaveBeenCalledTimes(1);
    expect(host.textContent).not.toContain('Something went wrong');
  });

  it('shows the error screen when no newer version exists — a real fault stays visible', async () => {
    deployed(OLD);
    await mount();
    expect(reload).not.toHaveBeenCalled();
    expect(host.textContent).toContain('Something went wrong');
    expect(host.querySelector('button')?.textContent).toBe('Reload Page');
    // Platform empty-state card (not a bare English strip on black).
    expect(host.querySelector('[data-error-boundary="root"] .ui-empty')).toBeTruthy();
    expect(host.querySelector('button')?.className).toMatch(/bg-accent/);
    expect(host.querySelector('button')?.className).toMatch(/text-black/);
  });

  it('shows the error screen when offline rather than reloading into nothing', async () => {
    deployed(null);
    await mount();
    expect(reload).not.toHaveBeenCalled();
    expect(host.textContent).toContain('Something went wrong');
    expect(host.querySelector('[data-error-boundary="root"]')).toBeTruthy();
  });
});

describe('a chunk that fails after the one free reload is spent', () => {
  it('reloads when a newer version is out — the second deploy of a session is not a fault', async () => {
    deployed(NEW);
    sessionStorage.setItem('vite-chunk-reload-once', '1');
    const stop = watchForNewerVersion();
    window.dispatchEvent(new Event('vite:preloadError'));
    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    stop();
  });

  it('leaves the FIRST failure of a session to the existing free reload', async () => {
    deployed(NEW);
    const spy = fetch as unknown as ReturnType<typeof vi.fn>;
    const stop = watchForNewerVersion();
    window.dispatchEvent(new Event('vite:preloadError'));
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(spy).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
    stop();
  });

  it('does not reload when the chunk failed and nothing newer is deployed', async () => {
    deployed(OLD);
    sessionStorage.setItem('vite-chunk-reload-once', '1');
    const stop = watchForNewerVersion();
    window.dispatchEvent(new Event('vite:preloadError'));
    await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(reload).not.toHaveBeenCalled();
    stop();
  });
});
