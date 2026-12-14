// @vitest-environment jsdom
//
// jsdom has no real Service Worker implementation, so navigator.serviceWorker
// and the registration/worker objects are minimal fakes built on real
// EventTarget instances — real event dispatch/listening, not a mock of this
// module's own reactions to it. What's under test is THIS module's logic
// (when it decides an update is available, the message/reload sequencing),
// not the browser's Service Worker machinery itself.
//
// serviceWorker.ts keeps update-availability state at module scope (by
// design — like networkStatus.ts, it's meant to be one shared, app-wide
// store), so each test resets the module registry and re-imports it fresh
// rather than relying on the previous test's registration having settled.
// Unlike networkStatus.ts, this module has no cross-module singleton
// (queryClient, onlineManager) to lose track of by doing that — it only
// touches `navigator`/`window`, which vi.resetModules() leaves untouched.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

class FakeServiceWorker extends EventTarget {
  state: string;
  postMessage = vi.fn();
  constructor(state: string) {
    super();
    this.state = state;
  }
  setState(state: string) {
    this.state = state;
    this.dispatchEvent(new Event('statechange'));
  }
}

class FakeRegistration extends EventTarget {
  waiting: FakeServiceWorker | null = null;
  installing: FakeServiceWorker | null = null;
  update = vi.fn(() => Promise.resolve(this));
}

class FakeServiceWorkerContainer extends EventTarget {
  controller: FakeServiceWorker | null = null;
  register = vi.fn();
}

let fakeContainer: FakeServiceWorkerContainer;
let serviceWorkerModule: typeof import('./serviceWorker');

beforeEach(async () => {
  vi.resetModules();
  fakeContainer = new FakeServiceWorkerContainer();
  // Default: resolves with a plain registration, so a test that only cares
  // about the registration call itself doesn't also need to stub this.
  fakeContainer.register.mockReturnValue(Promise.resolve(new FakeRegistration()));
  Object.defineProperty(navigator, 'serviceWorker', {
    value: fakeContainer,
    configurable: true,
  });
  serviceWorkerModule = await import('./serviceWorker');
});

afterEach(() => {
  vi.restoreAllMocks();
});

/** Flushes the microtask queue so a resolved registration promise's .then() chain has run. */
function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

describe('registerServiceWorker', () => {
  it('registers /sw.js after window load', () => {
    serviceWorkerModule.registerServiceWorker();
    window.dispatchEvent(new Event('load'));
    expect(fakeContainer.register).toHaveBeenCalledWith('/sw.js');
  });

  it('does not throw when serviceWorker is unsupported', () => {
    Object.defineProperty(navigator, 'serviceWorker', { value: undefined, configurable: true });
    expect(() => serviceWorkerModule.registerServiceWorker()).not.toThrow();
  });

  it('fails open when registration rejects', async () => {
    fakeContainer.register.mockReturnValue(Promise.reject(new Error('boom')));
    expect(() => {
      serviceWorkerModule.registerServiceWorker();
      window.dispatchEvent(new Event('load'));
    }).not.toThrow();
    await flush(); // let the rejected promise's .catch() run without an unhandled rejection
  });
});

describe('update detection', () => {
  it('reports an update available when the registration already has a waiting worker', async () => {
    const registration = new FakeRegistration();
    registration.waiting = new FakeServiceWorker('installed');
    fakeContainer.register.mockReturnValue(Promise.resolve(registration));

    serviceWorkerModule.registerServiceWorker();
    window.dispatchEvent(new Event('load'));
    await flush();

    expect(serviceWorkerModule.isUpdateAvailable()).toBe(true);
  });

  it('reports an update available when a newly installed worker finishes installing over an existing controller', async () => {
    const registration = new FakeRegistration();
    fakeContainer.register.mockReturnValue(Promise.resolve(registration));
    fakeContainer.controller = new FakeServiceWorker('activated'); // an existing controller = this is an update, not a first install

    serviceWorkerModule.registerServiceWorker();
    window.dispatchEvent(new Event('load'));
    await flush();

    const installing = new FakeServiceWorker('installing');
    registration.installing = installing;
    registration.dispatchEvent(new Event('updatefound'));
    installing.setState('installed');

    expect(serviceWorkerModule.isUpdateAvailable()).toBe(true);
  });

  it('does NOT report an update for a first-ever install (no existing controller)', async () => {
    const registration = new FakeRegistration();
    fakeContainer.register.mockReturnValue(Promise.resolve(registration));
    fakeContainer.controller = null; // nothing controlling this page yet — first install

    serviceWorkerModule.registerServiceWorker();
    window.dispatchEvent(new Event('load'));
    await flush();

    const installing = new FakeServiceWorker('installing');
    registration.installing = installing;
    registration.dispatchEvent(new Event('updatefound'));
    installing.setState('installed');

    expect(serviceWorkerModule.isUpdateAvailable()).toBe(false);
  });

  it('notifies subscribers only when the availability value actually changes', async () => {
    const registration = new FakeRegistration();
    registration.waiting = new FakeServiceWorker('installed');
    fakeContainer.register.mockReturnValue(Promise.resolve(registration));

    const seen: boolean[] = [];
    const unsubscribe = serviceWorkerModule.subscribeToUpdateAvailable((available) => seen.push(available));

    serviceWorkerModule.registerServiceWorker();
    window.dispatchEvent(new Event('load'));
    await flush();

    unsubscribe();
    expect(seen).toEqual([true]);
  });
});

describe('checkForServiceWorkerUpdate', () => {
  it('calls registration.update after register and surfaces an already-waiting worker', async () => {
    const registration = new FakeRegistration();
    const waiting = new FakeServiceWorker('installed');
    registration.waiting = waiting;
    registration.update = vi.fn(() => Promise.resolve(registration));
    fakeContainer.register.mockReturnValue(Promise.resolve(registration));

    serviceWorkerModule.registerServiceWorker();
    window.dispatchEvent(new Event('load'));
    await flush();

    serviceWorkerModule.checkForServiceWorkerUpdate();
    expect(registration.update).toHaveBeenCalledTimes(1);
    expect(serviceWorkerModule.isUpdateAvailable()).toBe(true);
  });

  it('fails open when no registration exists yet', () => {
    expect(() => serviceWorkerModule.checkForServiceWorkerUpdate()).not.toThrow();
  });
});

describe('applyUpdate', () => {
  it('posts SKIP_WAITING to the waiting worker and reloads once the new worker takes control', async () => {
    const registration = new FakeRegistration();
    const waiting = new FakeServiceWorker('installed');
    registration.waiting = waiting;
    fakeContainer.register.mockReturnValue(Promise.resolve(registration));

    serviceWorkerModule.registerServiceWorker();
    window.dispatchEvent(new Event('load'));
    await flush();

    // jsdom's window.location.reload is non-configurable, so it can't be
    // spied on directly — replacing the whole `location` object is the
    // documented workaround.
    const originalLocation = window.location;
    const reloadSpy = vi.fn();
    delete (window as { location?: Location }).location;
    (window as unknown as { location: unknown }).location = { ...originalLocation, reload: reloadSpy };

    serviceWorkerModule.applyUpdate();
    expect(waiting.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
    expect(reloadSpy).not.toHaveBeenCalled(); // not yet — only after controllerchange actually fires

    fakeContainer.dispatchEvent(new Event('controllerchange'));
    expect(reloadSpy).toHaveBeenCalledTimes(1);

    (window as unknown as { location: unknown }).location = originalLocation;
  });

  it('falls back to a splash-suppressed reload when nothing is waiting', () => {
    const originalLocation = window.location;
    const reloadSpy = vi.fn();
    delete (window as { location?: Location }).location;
    (window as unknown as { location: unknown }).location = { ...originalLocation, reload: reloadSpy };

    expect(() => serviceWorkerModule.applyUpdate()).not.toThrow();
    expect(reloadSpy).toHaveBeenCalledTimes(1);

    (window as unknown as { location: unknown }).location = originalLocation;
  });
});
