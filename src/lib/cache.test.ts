import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { cacheService } from './cache';

describe('cacheService', () => {
  beforeEach(() => cacheService.clear());
  afterEach(() => {
    vi.useRealTimers();
    cacheService.clear();
  });

  it('stores and returns a value', () => {
    cacheService.set('k', { a: 1 });
    expect(cacheService.get('k')).toEqual({ a: 1 });
  });

  it('returns null for a missing key', () => {
    expect(cacheService.get('missing')).toBeNull();
  });

  it('expires entries after the 5-minute TTL', () => {
    vi.useFakeTimers();
    cacheService.set('k', 'v');
    expect(cacheService.get('k')).toBe('v');
    vi.advanceTimersByTime(5 * 60 * 1000 + 1);
    expect(cacheService.get('k')).toBeNull();
  });

  it('clear(key) removes only that key', () => {
    cacheService.set('a', 1);
    cacheService.set('b', 2);
    cacheService.clear('a');
    expect(cacheService.get('a')).toBeNull();
    expect(cacheService.get('b')).toBe(2);
  });

  it('clear() with no args wipes everything', () => {
    cacheService.set('a', 1);
    cacheService.set('b', 2);
    cacheService.clear();
    expect(cacheService.get('a')).toBeNull();
    expect(cacheService.get('b')).toBeNull();
  });
});
