import { describe, expect, it } from 'vitest';
import { algoliaQuotaKvKey, bumpAlgoliaSearchCount, readAlgoliaQuota } from './quota';
import type { QuotaKv } from './quota';

function memoryKv(): QuotaKv & { store: Map<string, string> } {
  const store = new Map<string, string>();
  return {
    store,
    async get(key) {
      return store.get(key) ?? null;
    },
    async put(key, value) {
      store.set(key, value);
    },
  };
}

describe('Algolia quota KV', () => {
  it('starts at zero and bumps search count', async () => {
    const kv = memoryKv();
    const empty = await readAlgoliaQuota(kv, Date.UTC(2026, 10, 11));
    expect(empty.searchesUsed).toBe(0);
    expect(empty.monthKey).toBe('2026-11');
    expect(algoliaQuotaKvKey('2026-11')).toBe('himmi:v1:algolia:quota:2026-11');

    const after = await bumpAlgoliaSearchCount(kv, 3, Date.UTC(2026, 10, 11));
    expect(after.searchesUsed).toBe(3);
    expect(JSON.parse(kv.store.get(algoliaQuotaKvKey('2026-11'))!).searchesUsed).toBe(3);
  });

  it('survives missing KV without throwing', async () => {
    const state = await readAlgoliaQuota(null);
    expect(state.searchesUsed).toBe(0);
    await expect(bumpAlgoliaSearchCount(undefined, 1)).resolves.toMatchObject({ searchesUsed: 0 });
  });
});
