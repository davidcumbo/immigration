/**
 * Contract locks for the hybrid search MVP brief — cheap invariants that must not drift.
 */
import { describe, expect, it } from 'vitest';
import { SEARCH_DEFAULT_LIMIT } from '../api';
import {
  ALGOLIA_FREE_MONTHLY_SEARCH_LIMIT,
  ALGOLIA_PUBLIC_TYPES,
  ALGOLIA_QUOTA_ALERT_RATIO,
  ALGOLIA_TIMEOUT_MS,
  ALGOLIA_USERS_PUBLIC_CAP,
} from './types';
import { ALGOLIA_INDEX, ALGOLIA_RETRIEVE } from './algoliaIndexes';
import { ALGOLIA_RESULT_CACHE_TTL_SECONDS } from './resultCache';

describe('hybrid search MVP contract', () => {
  it('pages at most 10 results', () => {
    expect(SEARCH_DEFAULT_LIMIT).toBe(10);
  });

  it('falls back when Algolia exceeds 800ms', () => {
    expect(ALGOLIA_TIMEOUT_MS).toBe(800);
  });

  it('indexes only the four public Free surfaces', () => {
    expect([...ALGOLIA_PUBLIC_TYPES].sort()).toEqual(['country', 'event', 'post', 'profile'].sort());
    expect(Object.values(ALGOLIA_INDEX).sort()).toEqual([
      'destinations_public',
      'events_public',
      'posts_public',
      'users_public',
    ].sort());
  });

  it('never retrieves private/sensitive field names from Algolia', () => {
    const forbidden = ['email', 'phone', 'password', 'document', 'message', 'case', 'iban', 'ssn'];
    for (const field of ALGOLIA_RETRIEVE) {
      expect(forbidden.some((bad) => field.toLowerCase().includes(bad))).toBe(false);
    }
  });

  it('caps Free plan users and alerts at 70% of monthly searches', () => {
    expect(ALGOLIA_USERS_PUBLIC_CAP).toBe(20_000);
    expect(ALGOLIA_FREE_MONTHLY_SEARCH_LIMIT).toBe(10_000);
    expect(ALGOLIA_QUOTA_ALERT_RATIO).toBe(0.7);
  });

  it('keeps edge result cache short-lived', () => {
    expect(ALGOLIA_RESULT_CACHE_TTL_SECONDS).toBeLessThanOrEqual(120);
    expect(ALGOLIA_RESULT_CACHE_TTL_SECONDS).toBeGreaterThan(0);
  });
});
