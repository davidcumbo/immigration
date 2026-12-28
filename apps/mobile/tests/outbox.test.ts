import { describe, expect, it } from 'vitest';
import {
  buildOutboxItem,
  nextBackoffMs,
  shouldRetry,
  MAX_ATTEMPTS,
} from '../src/offline/outbox';

describe('outbox', () => {
  it('builds an item with a unique id and a JSON payload', () => {
    const a = buildOutboxItem('like', { postId: 'p1' });
    const b = buildOutboxItem('like', { postId: 'p1' });
    expect(a.id).not.toBe(b.id);
    expect(a.kind).toBe('like');
    expect(JSON.parse(a.payload)).toEqual({ postId: 'p1' });
    expect(a.attempts).toBe(0);
  });

  it('retries until MAX_ATTEMPTS, then stops', () => {
    expect(shouldRetry({ id: '1', kind: 'like', payload: '{}', createdAt: 0, attempts: 0, lastError: null })).toBe(true);
    expect(
      shouldRetry({ id: '1', kind: 'like', payload: '{}', createdAt: 0, attempts: MAX_ATTEMPTS, lastError: 'x' }),
    ).toBe(false);
  });

  it('backs off exponentially and caps at 60s', () => {
    expect(nextBackoffMs(0)).toBe(2000);
    expect(nextBackoffMs(1)).toBe(4000);
    expect(nextBackoffMs(2)).toBe(8000);
    expect(nextBackoffMs(10)).toBe(60000);
  });
});
