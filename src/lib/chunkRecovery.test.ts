// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  DEPLOY_UPDATE_EVENT,
  DEPLOY_UPDATE_FLAG,
  moduleUrlFromPreloadError,
  resetChunkRecoveryForTests,
  signalDeployUpdateAvailable,
  tryLazyRetryChunk,
} from './chunkRecovery';

describe('chunkRecovery — lazy-retry before update pill', () => {
  beforeEach(() => {
    sessionStorage.clear();
    resetChunkRecoveryForTests();
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('extracts a failed module URL from Vite preload errors', () => {
    expect(
      moduleUrlFromPreloadError(
        new Error('Failed to fetch dynamically imported module: https://immitrip.com/assets/Feed-abc123.js'),
      ),
    ).toBe('https://immitrip.com/assets/Feed-abc123.js');
    expect(moduleUrlFromPreloadError(new Error('no url here'))).toBeNull();
  });

  it('retries a chunk once per URL, then refuses a second retry', () => {
    const url = 'https://example.test/assets/Profile-deadbeef.js';
    const err = new Error(`Failed to fetch dynamically imported module: ${url}`);
    expect(tryLazyRetryChunk(err)).toBe(true);
    expect(tryLazyRetryChunk(err)).toBe(false);
  });

  it('signals the update pill without reloading', () => {
    let signaled = false;
    window.addEventListener(DEPLOY_UPDATE_EVENT, () => {
      signaled = true;
    });
    signalDeployUpdateAvailable();
    expect(signaled).toBe(true);
    expect(sessionStorage.getItem(DEPLOY_UPDATE_FLAG)).toBe('1');
  });

  it('source never calls location.reload (owner: Atualizar only)', () => {
    const src = readFileSync(join(__dirname, 'chunkRecovery.ts'), 'utf8');
    expect(src).toContain('tryLazyRetryChunk');
    expect(src).toContain('preventDefault');
    expect(src).not.toContain('location.reload');
    expect(src).not.toContain('reloadWithoutBootSplash');
  });
});
