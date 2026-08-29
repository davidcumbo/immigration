// Exercises the REAL indexedDbStorage.ts module against fake-indexeddb — an
// in-memory reimplementation of the real IndexedDB API, not a mock of this
// module's own functions. jsdom itself has no IndexedDB implementation
// (a long-standing, well-known gap), and Node has none either, so a fake
// engine underneath is the only way to test the real transaction/error
// handling rather than a second copy of it. A fresh IDBFactory per test keeps
// tests isolated from each other's data.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IDBFactory, IDBObjectStore } from 'fake-indexeddb';
import {
  idbGetItem,
  idbGetItemSize,
  idbRemoveItem,
  idbSetItem,
  isIndexedDbSupported,
  __testing,
} from './indexedDbStorage';

const originalIndexedDb = globalThis.indexedDB;

beforeEach(() => {
  // A fresh in-memory database per test — otherwise fake-indexeddb's default
  // instance would carry state (and open connections) across tests.
  globalThis.indexedDB = new IDBFactory();
});

afterEach(() => {
  globalThis.indexedDB = originalIndexedDb;
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('isIndexedDbSupported', () => {
  it('is true when indexedDB is present', () => {
    expect(isIndexedDbSupported()).toBe(true);
  });

  it('is false when indexedDB is undefined', () => {
    // Deliberately simulating an environment without IndexedDB.
    delete (globalThis as { indexedDB?: IDBFactory }).indexedDB;
    expect(isIndexedDbSupported()).toBe(false);
  });
});

describe('round trip', () => {
  it('returns null for a key that was never set', async () => {
    expect(await idbGetItem('missing')).toBeNull();
  });

  it('stores and retrieves a value', async () => {
    await idbSetItem('k1', 'hello world');
    expect(await idbGetItem('k1')).toBe('hello world');
  });

  it('overwrites a value on a second set', async () => {
    await idbSetItem('k1', 'first');
    await idbSetItem('k1', 'second');
    expect(await idbGetItem('k1')).toBe('second');
  });

  it('removes a value', async () => {
    await idbSetItem('k1', 'value');
    await idbRemoveItem('k1');
    expect(await idbGetItem('k1')).toBeNull();
  });

  it('removing a key that was never set does not throw', async () => {
    await expect(idbRemoveItem('never-set')).resolves.toBeUndefined();
  });

  it('keys are independent of one another', async () => {
    await idbSetItem('a', 'A');
    await idbSetItem('b', 'B');
    expect(await idbGetItem('a')).toBe('A');
    expect(await idbGetItem('b')).toBe('B');
  });
});

describe('idbGetItemSize', () => {
  it('returns null when nothing is stored', async () => {
    expect(await idbGetItemSize('missing')).toBeNull();
  });

  it('returns the byte length of the stored string', async () => {
    await idbSetItem('k1', 'abcd');
    expect(await idbGetItemSize('k1')).toBe(4);
  });
});

describe('fails open when IndexedDB is unavailable', () => {
  beforeEach(() => {
    // Deliberately simulating an environment without IndexedDB.
    delete (globalThis as { indexedDB?: IDBFactory }).indexedDB;
  });

  it('idbGetItem resolves to null rather than rejecting', async () => {
    await expect(idbGetItem('k')).resolves.toBeNull();
  });

  it('idbSetItem resolves rather than rejecting', async () => {
    await expect(idbSetItem('k', 'v')).resolves.toBeUndefined();
  });

  it('idbRemoveItem resolves rather than rejecting', async () => {
    await expect(idbRemoveItem('k')).resolves.toBeUndefined();
  });
});

describe('fails open on a broken transaction', () => {
  it('idbSetItem resolves (not rejects) when the store throws synchronously (e.g. quota exceeded)', async () => {
    // A real QuotaExceededError surfaces exactly this way: put() throws
    // synchronously inside the transaction rather than the request firing
    // onerror. Simulated by making the underlying store's put() throw.
    const putSpy = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => {
      throw new Error('QuotaExceededError (simulated)');
    });

    await expect(idbSetItem('k', 'v')).resolves.toBeUndefined();
    expect(putSpy).toHaveBeenCalled();
    // Nothing was actually persisted.
    putSpy.mockRestore();
    expect(await idbGetItem('k')).toBeNull();
  });

  it('idbGetItem resolves to null (not rejects) when the store throws synchronously', async () => {
    const getSpy = vi.spyOn(IDBObjectStore.prototype, 'get').mockImplementation(() => {
      throw new Error('simulated transaction failure');
    });

    await expect(idbGetItem('k')).resolves.toBeNull();
    getSpy.mockRestore();
  });
});

describe('withTimeout (internal)', () => {
  it('resolves with the value when the promise settles before the timeout', async () => {
    await expect(__testing.withTimeout(Promise.resolve('ok'), 'test')).resolves.toBe('ok');
  });

  it('rejects once the timeout elapses if the promise never settles', async () => {
    vi.useFakeTimers();
    const hung = new Promise(() => {}); // never resolves or rejects
    const result = __testing.withTimeout(hung, 'test');
    const assertion = expect(result).rejects.toThrow(/timed out/);
    await vi.advanceTimersByTimeAsync(__testing.OPERATION_TIMEOUT_MS + 1);
    await assertion;
  });
});
