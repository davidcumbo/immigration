import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';

/** Empregos search is the group-topic lupa on PageHeader (the owner, 2026-12-06). */
describe('the jobs page search', () => {
  const jobs = readSource('src/pages/JobsPage.tsx');
  it('uses PageHeader.search with filters behind the funnel, and no DirectorySearchBar', () => {
    expect(readSource('src/pages/SpecialistsPage.tsx')).toContain('search={{');
    expect(jobs).toContain('search={{');
    expect(jobs).toContain('showSearch');
    expect(jobs).not.toContain('<DirectorySearchBar');
    expect(jobs).toContain("<FilterDialog title={t('filters')} triggerLabel={t('filters')}>");
    expect(jobs).not.toContain('<PageFilterBar');
  });
});
