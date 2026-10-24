import { describe, expect, it } from 'vitest';
import {
  cancelAiRequest,
  hasActiveAiRequest,
  hasAnyActiveAiRequest,
  startAiRequest,
} from './aiRequestCoordinator';

describe('AI request coordinator', () => {
  it('deduplicates a logical conversation request', async () => {
    const key = 'test-dedupe-' + crypto.randomUUID();
    let release!: (value: string) => void;
    const pending = new Promise<string>((resolve) => { release = resolve; });

    const first = startAiRequest(key, async () => pending);
    const duplicate = startAiRequest(key, async () => 'duplicate');

    expect(first.started).toBe(true);
    expect(duplicate.started).toBe(false);
    expect(duplicate.promise).toBe(first.promise);
    expect(hasActiveAiRequest(key)).toBe(true);

    release('finished');
    await expect(first.promise).resolves.toBe('finished');
    expect(hasActiveAiRequest(key)).toBe(false);
  });

  it('cancels only when an explicit action requests it', async () => {
    const key = 'test-cancel-' + crypto.randomUUID();
    const request = startAiRequest(key, (signal) => new Promise<string>((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(new DOMException('Cancelled', 'AbortError')), { once: true });
    }));

    cancelAiRequest(key);
    await expect(request.promise).rejects.toMatchObject({ name: 'AbortError' });
    expect(hasActiveAiRequest(key)).toBe(false);
  });

  it('frees the conversation at once on a cancel: the next question starts while the old one winds down', async () => {
    const key = 'test-free-' + crypto.randomUUID();
    let windDown!: () => void;
    const old = startAiRequest(key, (signal) => new Promise<string>((resolve) => {
      signal.addEventListener('abort', () => { windDown = () => resolve('cancelled'); }, { once: true });
    }));

    cancelAiRequest(key);
    expect(hasActiveAiRequest(key)).toBe(false);
    let finishNext!: (value: string) => void;
    const next = startAiRequest(key, () => new Promise<string>((resolve) => { finishNext = resolve; }));
    expect(next.started).toBe(true);

    // The cancelled one settling later does not release the slot the new one holds.
    windDown();
    await old.promise;
    expect(hasActiveAiRequest(key)).toBe(true);
    finishNext('answered');
    await next.promise;
    expect(hasActiveAiRequest(key)).toBe(false);
  });

  it('says whether any answer is on its way, in any conversation', async () => {
    const key = 'test-any-' + crypto.randomUUID();
    expect(hasAnyActiveAiRequest()).toBe(false);
    let release!: () => void;
    const request = startAiRequest(key, () => new Promise<void>((resolve) => { release = resolve; }));
    expect(hasAnyActiveAiRequest()).toBe(true);
    release();
    await request.promise;
    expect(hasAnyActiveAiRequest()).toBe(false);
  });
});
