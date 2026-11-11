import { describe, expect, it } from 'vitest';
import {
  ALGOLIA_USERS_PUBLIC_CAP,
  algoliaQuotaBlocksSearch,
  isAlgoliaPublicType,
  requestIsAlgoliaPublicOnly,
} from './types';
import { USERS_PUBLIC_SYNC } from './usersPublicCriteria';

describe('Algolia public allowlist', () => {
  it('accepts only post, profile, event, country', () => {
    expect(isAlgoliaPublicType('post')).toBe(true);
    expect(isAlgoliaPublicType('job')).toBe(false);
    expect(isAlgoliaPublicType('help_request')).toBe(false);
  });

  it('requires every requested type to be public (broad search = false)', () => {
    expect(requestIsAlgoliaPublicOnly(undefined)).toBe(false);
    expect(requestIsAlgoliaPublicOnly([])).toBe(false);
    expect(requestIsAlgoliaPublicOnly(['post', 'event'])).toBe(true);
    expect(requestIsAlgoliaPublicOnly(['post', 'job'])).toBe(false);
  });

  it('blocks Algolia at 70% of the Free monthly search budget', () => {
    expect(algoliaQuotaBlocksSearch({ monthKey: '2026-11', searchesUsed: 6999, recordsIndexed: 0 })).toBe(false);
    expect(algoliaQuotaBlocksSearch({ monthKey: '2026-11', searchesUsed: 7000, recordsIndexed: 0 })).toBe(true);
  });

  it('caps users_public at 20k and excludes load-ramp + forbidden fields', () => {
    expect(USERS_PUBLIC_SYNC.cap).toBe(ALGOLIA_USERS_PUBLIC_CAP);
    expect(USERS_PUBLIC_SYNC.whereSql).toContain("load-ramp%@himmih.internal");
    expect(USERS_PUBLIC_SYNC.whereSql).toContain("jwtprobe%");
    expect(USERS_PUBLIC_SYNC.forbiddenFields).toContain('email');
    expect(USERS_PUBLIC_SYNC.forbiddenFields).toContain('passport_data');
    expect(USERS_PUBLIC_SYNC.allowedFields).not.toContain('email');
  });
});
