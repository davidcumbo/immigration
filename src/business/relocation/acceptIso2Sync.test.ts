import { describe, expect, it } from 'vitest';

/**
 * Contract: journey country free-text must become ISO2 before writing
 * organization_relocation_cases.origin_country / destination_country.
 * Writing a country UUID (paths_resolve_country) fails the ^[A-Z]{2}$ check and
 * aborts relocation_case_respond — the member sees the 503 invite error.
 *
 * Enforced in SQL by business_relocation_iso2 + sync (20261208003100).
 */

const CASE_COUNTRY_ISO2 = /^[A-Z]{2}$/;

function assertCaseCountry(value: string | null): boolean {
  return value === null || CASE_COUNTRY_ISO2.test(value);
}

describe('relocation accept ISO2 sync contract', () => {
  it('rejects country UUIDs that would break the case check constraint', () => {
    const uuid = 'a1b2c3d4-e5f6-7890-abcd-ef1234567890';
    expect(assertCaseCountry(uuid)).toBe(false);
    expect(assertCaseCountry('PT')).toBe(true);
    expect(assertCaseCountry('AO')).toBe(true);
    expect(assertCaseCountry(null)).toBe(true);
  });

  it('documents that sync must map journey names through ISO2, not paths_resolve_country UUIDs', () => {
    // Mirrors business_relocation_iso2: resolve → path_country_codes.iso2.
    const journeyDestination = 'Portugal';
    const resolvedAsUuid = '11111111-1111-4111-8111-111111111111';
    const iso2 = 'PT';
    expect(assertCaseCountry(resolvedAsUuid)).toBe(false);
    expect(assertCaseCountry(iso2)).toBe(true);
    expect(journeyDestination).not.toMatch(CASE_COUNTRY_ISO2);
  });
});
