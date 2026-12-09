import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';

/**
 * Opening another member's profile must not paint the previous member's story
 * strip (owner, 2026-12-09 — same open-thrash class as topic chat).
 */
describe('Profile opens without a stale story strip', () => {
  const page = readSource('src/pages/ProfilePage.tsx');

  it('does not keepPreviousData on the profile stories query', () => {
    expect(page).not.toMatch(/profiles\.stories[\s\S]{0,400}placeholderData:\s*keepPreviousData/);
    expect(page).not.toContain('placeholderData: keepPreviousData');
  });
});
