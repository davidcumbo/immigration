import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';

/** Switching organizations must not flash the previous org's products. */
describe('Organization page opens without a stale product grid', () => {
  const page = readSource('src/pages/OrganizationPage.tsx');

  it('does not keep the previous org products as placeholder data', () => {
    expect(page).not.toContain('placeholderData: keepPreviousData');
    expect(page).not.toMatch(/from '@tanstack\/react-query'[\s\S]*keepPreviousData/);
  });
});

