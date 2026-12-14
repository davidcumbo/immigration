import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEPLOY_UPDATE_FLAG } from './chunkRecovery';

const applyUpdate = vi.fn();
const reloadWithoutBootSplash = vi.fn();
let updateAvailable = false;

vi.mock('./serviceWorker', () => ({
  applyUpdate: () => applyUpdate(),
  isUpdateAvailable: () => updateAvailable,
  subscribeToUpdateAvailable: () => () => {},
}));

vi.mock('./bootSplashSession', () => ({
  reloadWithoutBootSplash: () => reloadWithoutBootSplash(),
}));

vi.mock('./deployFreshness', () => ({
  isDeployUpdateAvailable: () => false,
  subscribeToDeployUpdate: () => () => {},
}));

import { performAppUpdate } from './appUpdate';

const memoryStore = new Map<string, string>();
const sessionStub = {
  getItem: (key: string) => memoryStore.get(key) ?? null,
  setItem: (key: string, value: string) => { memoryStore.set(key, String(value)); },
  removeItem: (key: string) => { memoryStore.delete(key); },
  clear: () => { memoryStore.clear(); },
};

describe('performAppUpdate', () => {
  beforeEach(() => {
    applyUpdate.mockReset();
    reloadWithoutBootSplash.mockReset();
    updateAvailable = false;
    memoryStore.clear();
    vi.stubGlobal('sessionStorage', sessionStub);
    sessionStub.setItem(DEPLOY_UPDATE_FLAG, '1');
  });

  afterEach(() => {
    memoryStore.clear();
    vi.unstubAllGlobals();
  });

  it('clears deploy flag, drops owned caches, and applies waiting SW', async () => {
    updateAvailable = true;
    const deleted: string[] = [];
    vi.stubGlobal('caches', {
      keys: async () => ['immitrip-shell-v1', 'immitrip-runtime-v1', 'other-cache'],
      delete: async (name: string) => {
        deleted.push(name);
        return true;
      },
    });

    await performAppUpdate();

    expect(sessionStorage.getItem(DEPLOY_UPDATE_FLAG)).toBeNull();
    expect(deleted.sort()).toEqual(['immitrip-runtime-v1', 'immitrip-shell-v1']);
    expect(applyUpdate).toHaveBeenCalledTimes(1);
    expect(reloadWithoutBootSplash).not.toHaveBeenCalled();
  });

  it('reloads without splash when no waiting worker', async () => {
    updateAvailable = false;
    vi.stubGlobal('caches', {
      keys: async () => [],
      delete: async () => true,
    });

    await performAppUpdate();

    expect(applyUpdate).not.toHaveBeenCalled();
    expect(reloadWithoutBootSplash).toHaveBeenCalledTimes(1);
  });
});
