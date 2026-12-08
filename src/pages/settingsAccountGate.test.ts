import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';

/**
 * Settings used to gate on `if (!profile) return <SettingsSkeleton />` with no loading/error
 * escape. After an 8s auth failsafe cleared `loading` while session_bootstrap still hung,
 * Definições stayed on the skeleton forever (own Profile had the same hang via MISSING join).
 */
const SETTINGS = readSource('src/pages/SettingsPage.tsx');

describe('Settings account gate', () => {
  it('keeps the skeleton only while the account is still loading', () => {
    expect(SETTINGS).toMatch(/accountLoading && !profile/);
    expect(SETTINGS).toMatch(/return <SettingsSkeleton \/>/);
  });

  it('offers retry instead of a forever skeleton when the account row is missing', () => {
    expect(SETTINGS).toMatch(/role="alert"/);
    expect(SETTINGS).toMatch(/t\('tryAgain'\)/);
    expect(SETTINGS).toMatch(/refreshProfile\(\)/);
    // The old forever gate must not remain as a bare !profile → skeleton.
    expect(SETTINGS).not.toMatch(/if \(!profile\) \{\s*return <SettingsSkeleton \/>/);
  });
});
