import { describe, expect, it } from 'vitest';
import {
  cancelAiRequest,
  getActiveAiRequest,
  hasActiveAiRequest,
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
    expect(getActiveAiRequest(key)).toBe(first.promise);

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
});