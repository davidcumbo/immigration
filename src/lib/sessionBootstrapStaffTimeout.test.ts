import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * Staff own-Profile / Settings failures after African locales looked like a language bug
 * (Lingala errorGeneric on the retry screen). Root cause: session_bootstrap filtered
 * security_barrier profiles_private, which seq-scans for staff and hits 57014.
 * Migration 20261208170000 switches the profile leg to a PK helper.
 */
const MIGRATION = readFileSync(
  'supabase/migrations/20261208170000_session_bootstrap_own_profile_pk.sql',
  'utf8',
);

describe('session_bootstrap staff timeout fix', () => {
  it('adds a SECURITY DEFINER PK helper and stops reading profiles_private in bootstrap', () => {
    expect(MIGRATION).toMatch(/session_bootstrap_own_profile/);
    expect(MIGRATION).toMatch(/security definer/i);
    expect(MIGRATION).toMatch(/from public\.profiles p/);
    expect(MIGRATION).toMatch(/p\.id = \(select auth\.uid\(\)\)/);
    expect(MIGRATION).toMatch(/'profile', public\.session_bootstrap_own_profile\(\)/);
    expect(MIGRATION).not.toMatch(/from public\.profiles_private/);
  });
});
