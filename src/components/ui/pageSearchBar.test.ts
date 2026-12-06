import { describe, expect, it } from 'vitest';
import { readSource } from '../../test/readSource';

/**
 * Platform search buttons match the group-topic lupa (PageHeader.search / ExpandingSearchBar).
 * Busca (/search) and Feed keep their own (the owner, 2026-12-06).
 */
describe('group-topic lupa across the platform', () => {
  it('PageFilterBar is filters-only — no DirectorySearchBar', () => {
    const bar = readSource('src/components/ui/PageFilters.tsx');
    expect(bar).toContain('PageHeader.search');
    expect(bar).toContain('never DirectorySearchBar here');
    const body = bar.slice(bar.indexOf('export function PageFilterBar'));
    expect(body).not.toContain('<DirectorySearchBar');
    expect(body).toContain('<FilterDialog');
  });

  it.each([
    'src/pages/EventsPage.tsx',
    'src/pages/CountriesPage.tsx',
    'src/pages/RelationshipsPage.tsx',
    'src/pages/CommunityPage.tsx',
    'src/pages/ScholarshipsPage.tsx',
    'src/pages/BlogPage.tsx',
    'src/pages/AccommodationsPage.tsx',
    'src/pages/SpecialistsPage.tsx',
    'src/pages/ServicesPage.tsx',
    'src/pages/EducationPage.tsx',
    'src/pages/JobsPage.tsx',
    'src/pages/MyGroups.tsx',
    'src/pages/MarketPage.tsx',
    'src/pages/OrganizationPage.tsx',
  ])('%s uses PageHeader.search (group-topic lupa)', (file) => {
    const src = readSource(file);
    expect(src).toMatch(/search=\{/);
    expect(src).toContain('showSearch');
    expect(src).not.toContain('<DirectorySearchBar');
  });

  it.each([
    'src/components/community/CommunityEventsTab.tsx',
    'src/components/community/CommunityMembersTab.tsx',
  ])('%s uses ExpandingSearchBar', (file) => {
    const src = readSource(file);
    expect(src).toContain('<ExpandingSearchBar');
    expect(src).not.toContain('<DirectorySearchBar');
  });

  it('Meus Grupos and PageHeader keep the filled expanding field', () => {
    const page = readSource('src/pages/MyGroups.tsx');
    const header = readSource('src/components/ui/PageHeader.tsx');
    expect(page).not.toContain('<PageFilterBar');
    expect(page).toContain('search={{');
    expect(page).toContain('showSearch');
    expect(header).toContain('variant="filled"');
    expect(header).toContain('search.onOpenChange(true)');
    expect(header).toContain('<Search size={18}');
  });

  it('open lupa field spans between the bar side controls (not md:w-80)', () => {
    const field = readSource('src/components/ui/PageFilters.tsx');
    const header = readSource('src/components/ui/PageHeader.tsx');
    const surface = readSource('src/components/ui/surface.css');
    const filledBlock = field.slice(field.indexOf('export function SearchField'));
    expect(filledBlock).toContain("!filled && 'md:w-80'");
    expect(header).toContain('ui-bar--search-open');
    expect(header).toContain('ui-bar-side--fit');
    expect(header).toContain('ui-bar-search');
    expect(surface).toContain('.ui-bar-side--fit');
    expect(surface).toContain('.ui-bar:has(input.ui-search-filled) .ui-bar-side');
  });

  it('HIMMIH BUY product search is the front-page PageHeader lupa', () => {
    const controls = readSource('src/components/market/marketControls.tsx');
    const market = readSource('src/pages/MarketPage.tsx');
    expect(controls).toContain('<ExpandingSearchBar'); // organization shop still expands this way
    expect(controls).not.toContain('directory-search');
    expect(controls).not.toContain('market-search-avatar');
    expect(market).toContain('marketSearchPlaceholder');
    expect(market).toContain('search={{');
    expect(market).not.toContain('<MarketSearchBar');
  });

  it('Messages inbox search opens as a lupa then expands', () => {
    const page = readSource('src/pages/MessagesPage.tsx');
    expect(page).toContain('showConversationSearch');
    expect(page).toContain('setShowConversationSearch(true)');
    expect(page).toContain('<Search size={18}');
  });

  it('the search page keeps its own field', () => {
    const search = readSource('src/pages/SearchPage.tsx');
    expect(search).toContain('variant="filled"');
    expect(search).not.toContain('<DirectorySearchBar');
    expect(search).not.toContain('showSearch');
  });

  it('Feed keeps its own search entry (not the group-topic lupa)', () => {
    const feed = readSource('src/components/Feed.tsx');
    expect(feed).not.toContain('showSearch');
    expect(feed).not.toContain('<ExpandingSearchBar');
  });
});
