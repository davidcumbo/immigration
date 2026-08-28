/**
 * Test-only Web Storage shim.
 *
 * jsdom 30 no longer ships its own localStorage; it defers to Node's built-in,
 * which is unavailable unless the process was started with
 * `--localstorage-file`. The result is a jsdom `window` with no `localStorage`
 * at all, so any module that touches storage at import time (queryClient.ts
 * builds its persister from `window.localStorage`) fails to load.
 *
 * This installs a faithful in-memory Storage instead of stubbing individual
 * methods, because the code under test does not just get/set: purgeAllUserData
 * walks the store with `length` and `key(i)` to find prefixed entries. A shim
 * that only implemented getItem/setItem/removeItem would let that loop silently
 * find nothing and every purge assertion would pass without testing anything.
 *
 * Node-environment tests are left untouched — they have no `window`.
 */

class MemoryStorage implements Storage {
  private store = new Map<string, string>();

  get length(): number {
    return this.store.size;
  }

  key(index: number): string | null {
    return Array.from(this.store.keys())[index] ?? null;
  }

  getItem(key: string): string | null {
    return this.store.has(key) ? (this.store.get(key) as string) : null;
  }

  setItem(key: string, value: string): void {
    // Real Storage coerces both arguments to strings.
    this.store.set(String(key), String(value));
  }

  removeItem(key: string): void {
    this.store.delete(String(key));
  }

  clear(): void {
    this.store.clear();
  }

  [name: string]: any;
}

function install(target: typeof globalThis & Record<string, unknown>, property: 'localStorage' | 'sessionStorage') {
  if (target[property]) return;
  Object.defineProperty(target, property, {
    value: new MemoryStorage(),
    writable: false,
    configurable: true,
  });
}

if (typeof window !== 'undefined') {
  const scope = globalThis as typeof globalThis & Record<string, unknown>;
  install(scope, 'localStorage');
  install(scope, 'sessionStorage');
  // jsdom's `window` and the test file's `globalThis` are the same object here,
  // but assign explicitly so a future jsdom that separates them still works.
  install(window as unknown as typeof globalThis & Record<string, unknown>, 'localStorage');
  install(window as unknown as typeof globalThis & Record<string, unknown>, 'sessionStorage');
}
