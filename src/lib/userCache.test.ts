// sessionIsolation.test.ts already covers purgeAllUserData()'s localStorage
// behavior (namespaced caches, legacy keys) end-to-end under jsdom. This file
// covers the ONE thing that suite cannot, running under jsdom with no real
// IndexedDB: that purgeAllUserData() actually empties the IndexedDB-backed
// React Query persister when IndexedDB IS available, not only that it fails
// open when it isn't (already exercised incidentally by sessionIsolation.test.ts
// itself, since jsdom has no IndexedDB implementation).

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { purgeAllUserData } from './userCache';
import { indexedDbPersister } from './queryClient';
import { idbGetItem } from './indexedDbStorage';

const originalIndexedDb = globalThis.indexedDB;

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
});

afterEach(() => {
  globalThis.indexedDB = originalIndexedDb;
});

describe('purgeAllUserData — IndexedDB persister', () => {
  it('removes a persisted query-cache snapshot', async () => {
    await indexedDbPersister.persistClient({
      timestamp: Date.now(),
      buster: 'test',
      clientState: { queries: [], mutations: [] },
    });
    // Persisted, before the purge.
    expect(await idbGetItem('immih-query-cache-v1')).not.toBeNull();

    await purgeAllUserData();

    expect(await idbGetItem('immih-query-cache-v1')).toBeNull();
  });

  it('does not throw when nothing was ever persisted', async () => {
    await expect(purgeAllUserData()).resolves.toBeUndefined();
  });
});
