import { describe, expect, it } from 'vitest';
import { readSource } from '../../test/readSource';

/**
 * Every page's search is the Especialistas one — the avatar, the field, the round blue control —
 * except the platform's own search page (the owner, 2026-10-29).
 */
describe('one search bar across the platform', () => {
  it('PageFilterBar draws the specialists\' DirectorySearchBar, with no card, its filters behind the funnel', () => {
    const bar = readSource('src/components/ui/PageFilters.tsx');
    const body = bar.slice(bar.indexOf('export function PageFilterBar'));
    expect(body).toContain('<DirectorySearchBar');
    expect(body).not.toContain("'ui-card flex flex-col gap-3 p-4'");
    expect(body).toContain('<FilterDialog');
  });

  it.each([
    'src/pages/EventsPage.tsx', 'src/pages/CountriesPage.tsx', 'src/pages/RelationshipsPage.tsx',
    'src/pages/CommunityPage.tsx', 'src/pages/ScholarshipsPage.tsx', 'src/pages/BlogPage.tsx', 'src/pages/AccommodationsPage.tsx',
    'src/components/community/CommunityEventsTab.tsx', 'src/components/community/CommunityMembersTab.tsx',
    'src/pages/SpecialistsPage.tsx', 'src/pages/ServicesPage.tsx', 'src/pages/EducationPage.tsx', 'src/pages/JobsPage.tsx',
  ])('%s searches with that bar', (file) => {
    expect(readSource(file)).toMatch(/<(PageFilterBar|DirectorySearchBar)\b/);
  });

  it('Meus Grupos uses the header lupa that expands like the group-topic chat bar', () => {
    const page = readSource('src/pages/MyGroups.tsx');
    const header = readSource('src/components/ui/PageHeader.tsx');
    expect(page).not.toContain('<PageFilterBar');
    expect(page).toContain('search={{');
    expect(page).toContain('showSearch');
    expect(header).toContain('variant="filled"');
    expect(header).toContain('search.onOpenChange(true)');
    expect(header).toContain('<Search size={20}');
  });

  it('the search page keeps its own field', () => {
    const search = readSource('src/pages/SearchPage.tsx');
    expect(search).toContain('variant="filled"');
    expect(search).not.toContain('<DirectorySearchBar');
  });
});
