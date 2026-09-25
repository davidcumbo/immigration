// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://ads.immitrip.com/" }
import { afterEach, expect, it, vi } from 'vitest';
import { removeStaleSocialWorker } from './staleWorker';

afterEach(() => vi.unstubAllGlobals());

it('unregisters this origin’s workers and drops only HIMMIH shell/runtime caches', async () => {
  const unregister = vi.fn(async () => true);
  Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { getRegistrations: async () => [{ unregister }, { unregister }] } });
  const deleted: string[] = [];
  vi.stubGlobal('caches', {
    keys: async () => ['immitrip-shell-v3', 'immitrip-runtime-v2', 'unrelated-cache'],
    delete: async (name: string) => { deleted.push(name); return true; },
  });
  await removeStaleSocialWorker();
  expect(unregister).toHaveBeenCalledTimes(2);
  expect(deleted.sort()).toEqual(['immitrip-runtime-v2', 'immitrip-shell-v3']);
});

it('is a no-op where Service Workers or Cache Storage are unavailable', async () => {
  Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: undefined });
  vi.stubGlobal('caches', undefined);
  await expect(removeStaleSocialWorker()).resolves.toBeUndefined();
});
