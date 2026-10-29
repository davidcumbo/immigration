import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';

/** The Empregos search is the Especialistas one (the owner, 2026-10-29). */
describe('the jobs page search', () => {
  const jobs = readSource('src/pages/JobsPage.tsx');
  it('uses the specialists\' search bar, with the filters behind the funnel, and no filter card', () => {
    expect(readSource('src/pages/SpecialistsPage.tsx')).toContain('<DirectorySearchBar');
    expect(jobs).toContain('<DirectorySearchBar');
    expect(jobs).toContain("<FilterDialog title={t('filters')} triggerLabel={t('filters')}>");
    expect(jobs).not.toContain('<PageFilterBar');
  });
});
