import { describe, expect, it } from 'vitest';
import {
  DOMAIN_QUERY_OPTIONS,
  financialQueryOptions,
  publicContentQueryOptions,
  referenceQueryOptions,
  realtimeQueryOptions,
  sensitiveQueryOptions,
  socialQueryOptions,
} from './queryOptions';
import { QUERY_TIMING } from './queryPolicy';

/**
 * These assert the actual ORDERING relationships the brief specifies —
 * reference is the most tolerant of staleness, financial the least — rather
 * than pinning exact millisecond values that would make every factory brittle
 * against unrelated tuning.
 */
describe('domain query option factories', () => {
  it('every factory disables window-focus refetch', () => {
    for (const factory of Object.values(DOMAIN_QUERY_OPTIONS)) {
      expect(factory().refetchOnWindowFocus).toBe(false);
    }
  });

  it('orders staleTime from most to least tolerant of staleness', () => {
    const order = [
      referenceQueryOptions().staleTime,
      publicContentQueryOptions().staleTime,
      socialQueryOptions().staleTime,
      sensitiveQueryOptions().staleTime,
      realtimeQueryOptions().staleTime,
      financialQueryOptions().staleTime,
    ];
    for (let i = 1; i < order.length; i++) {
      expect(order[i]).toBeLessThanOrEqual(order[i - 1]);
    }
    // The two ends of the spectrum must be strictly different, or the ordering
    // above would be vacuously true.
    expect(referenceQueryOptions().staleTime).toBeGreaterThan(financialQueryOptions().staleTime);
  });

  it('realtime and financial data is always considered stale', () => {
    expect(realtimeQueryOptions().staleTime).toBe(0);
    expect(financialQueryOptions().staleTime).toBe(0);
  });

  it('reference data alone skips reconnect revalidation', () => {
    expect(referenceQueryOptions().refetchOnReconnect).toBe(false);
    for (const factory of [publicContentQueryOptions, socialQueryOptions, realtimeQueryOptions, sensitiveQueryOptions, financialQueryOptions]) {
      expect(factory().refetchOnReconnect).toBe(true);
    }
  });

  it('reference and realtime data skip mount revalidation', () => {
    expect(referenceQueryOptions().refetchOnMount).toBe(false);
    expect(realtimeQueryOptions().refetchOnMount).toBe(false);
    for (const factory of [publicContentQueryOptions, socialQueryOptions, sensitiveQueryOptions, financialQueryOptions]) {
      expect(factory().refetchOnMount).toBe(true);
    }
  });

  it('sensitive and financial data use a short gcTime, so it leaves memory quickly', () => {
    expect(sensitiveQueryOptions().gcTime).toBe(QUERY_TIMING.sensitiveGcTime);
    expect(financialQueryOptions().gcTime).toBe(QUERY_TIMING.sensitiveGcTime);
    expect(sensitiveQueryOptions().gcTime).toBeLessThan(referenceQueryOptions().gcTime);
  });

  it('reference gcTime comfortably exceeds its own staleTime', () => {
    // A gcTime shorter than staleTime would evict a query before it could ever
    // be considered stale, defeating the point of the long staleTime.
    expect(referenceQueryOptions().gcTime).toBeGreaterThan(referenceQueryOptions().staleTime);
  });

  it('DOMAIN_QUERY_OPTIONS exposes exactly the six documented domains', () => {
    expect(Object.keys(DOMAIN_QUERY_OPTIONS).sort()).toEqual(
      ['financial', 'publicContent', 'realtime', 'reference', 'sensitive', 'social'].sort(),
    );
  });
});
