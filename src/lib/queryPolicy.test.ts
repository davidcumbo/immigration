import { describe, expect, it } from 'vitest';
import {
  PERSISTED_PUBLIC_QUERY_ROOTS,
  QUERY_TIMING,
  isPersistablePublicQueryKey,
  normalizeQueryArray,
} from './queryPolicy';

describe('central query policy', () => {
  it('keeps polling intervals above the database protection floor', () => {
    expect(QUERY_TIMING.minimumRefetchInterval).toBeGreaterThanOrEqual(30_000);
    expect(QUERY_TIMING.defaultGcTime).toBeGreaterThan(QUERY_TIMING.stableStaleTime);
  });

  it('exposes an immutable, public-only persistence allowlist', () => {
    expect(Object.isFrozen(PERSISTED_PUBLIC_QUERY_ROOTS)).toBe(true);
    expect(isPersistablePublicQueryKey(['feed', 'latest'])).toBe(true);
    expect(isPersistablePublicQueryKey(['community', 'public'])).toBe(true);

    for (const privateRoot of [
      'profile',
      'messages',
      'bookings',
      'saved-items',
      'admin',
      'locations',
      'ai-chat',
    ]) {
      expect(isPersistablePublicQueryKey([privateRoot])).toBe(false);
    }
  });

  it('does not persist the Home stories strip: the aggregator seeds it with one viewer\'s block-filtered list', () => {
    expect(isPersistablePublicQueryKey(['turismo-stories-strip'])).toBe(false);
    expect(isPersistablePublicQueryKey(['turismo-posts'])).toBe(true);
  });

  it('normalizes null, undefined and malformed query data to an empty array', () => {
    expect(normalizeQueryArray(null)).toEqual([]);
    expect(normalizeQueryArray(undefined)).toEqual([]);
    expect(normalizeQueryArray({ length: 2 })).toEqual([]);
    expect(normalizeQueryArray('not-an-array')).toEqual([]);
  });

  it('preserves a valid array without an unnecessary copy', () => {
    const rows = [{ id: 'one' }];
    expect(normalizeQueryArray(rows)).toBe(rows);
  });
});