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

  it('uses a distinct empty copy when the board is idle vs when a search/filter is on', () => {
    // 2026-12-09: idle empty said «corresponde à pesquisa» with no search active.
    expect(jobs).toContain("talentNoJobsIdle");
    expect(jobs).toContain("filtering ? 'talentNoJobs' : 'talentNoJobsIdle'");
    expect(readSource('src/lib/i18n/locales/pt.ts')).toContain('talentNoJobsIdle');
    expect(readSource('src/lib/i18n/locales/en.ts')).toContain('No open jobs right now');
  });
});
