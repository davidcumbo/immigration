import { beforeEach, describe, expect, it, vi } from 'vitest';

// A query builder that records each call and resolves to the rows given.
const calls: Array<[string, unknown[]]> = [];
let rows: unknown[] = [];
const builder: Record<string, unknown> = {};
for (const method of ['select', 'eq', 'in', 'order', 'range', 'contains', 'lte']) {
  builder[method] = (...args: unknown[]) => { calls.push([method, args]); return builder; };
}
builder.then = (resolve: (value: unknown) => unknown) => resolve({ data: rows, error: null });
vi.mock('./supabase', () => ({ supabase: { from: (table: string) => { calls.push(['from', [table]]); return builder; } } }));
vi.mock('./specialistsDirectory', () => ({
  fetchReviewSummaries: async () => new Map([['b1', { rating: 4.5, reviews: 2 }]]),
}));

import { DEFAULT_SERVICE_FILTERS, SERVICE_COLUMNS, durationMinutes, fetchServicesByIds, fetchServicesPage, matchesServiceFilters } from './servicesDirectory';
import { readSource } from '../test/readSource';

const row = (over: Record<string, unknown> = {}) => ({
  id: 's1', business_id: 'b1', title: 'Consulta', name: null, price: 50, currency: 'Euro', duration: '60',
  business_profiles: { id: 'b1', business_name: 'Ana Advogada', name: null, is_verified: false, logo_url: null },
  ...over,
});

beforeEach(() => { calls.length = 0; rows = []; });

describe('what /services reads', () => {
  it('only the columns a card draws, and only services of a page the reader may see', () => {
    expect(SERVICE_COLUMNS).not.toContain('*');
    expect(SERVICE_COLUMNS).toContain('business_profiles!inner');
    expect(SERVICE_COLUMNS).not.toMatch(/\brating\b/);
  });

  it('a page of active services, newest first, by range', async () => {
    rows = [row()];
    await fetchServicesPage({ from: 24, to: 47 });
    expect(calls).toContainEqual(['eq', ['status', 'active']]);
    expect(calls).toContainEqual(['order', ['created_at', { ascending: false, nullsFirst: false }]]);
    expect(calls).toContainEqual(['range', [24, 47]]);
  });

  // The owner, 2026-10-17: "com filtros completos".
  it('the filters the database can apply, it applies', async () => {
    rows = [row()];
    await fetchServicesPage({ from: 0, to: 23 }, { ...DEFAULT_SERVICE_FILTERS, sort: 'price_asc', category: 'Imigração', location: 'Lisboa', currency: 'Euro', maxPrice: 250, verifiedOnly: true });
    expect(calls).toContainEqual(['contains', ['business_profiles.categories', ['Imigração']]]);
    expect(calls).toContainEqual(['eq', ['business_profiles.address', 'Lisboa']]);
    expect(calls).toContainEqual(['eq', ['currency', 'Euro']]);
    expect(calls).toContainEqual(['lte', ['price', 250]]);
    expect(calls).toContainEqual(['eq', ['business_profiles.is_verified', true]]);
    expect(calls).toContainEqual(['order', ['price', { ascending: true, nullsFirst: false }]]);
  });

  it('every filter applies to what was read, the duration and the rating included', async () => {
    rows = [row({ business_profiles: { id: 'b1', business_name: 'Ana', name: null, is_verified: true, logo_url: null, categories: ['Imigração'], address: 'Lisboa' } })];
    const [service] = await fetchServicesPage({ from: 0, to: 23 });
    expect(service).toMatchObject({ businessCategories: ['Imigração'], businessLocation: 'Lisboa' });
    const f = DEFAULT_SERVICE_FILTERS;
    expect(matchesServiceFilters(service, f)).toBe(true);
    expect(matchesServiceFilters(service, { ...f, maxDuration: 30 })).toBe(false);
    expect(matchesServiceFilters(service, { ...f, maxDuration: 60 })).toBe(true);
    expect(matchesServiceFilters(service, { ...f, minRating: 4 })).toBe(true);
    expect(matchesServiceFilters(service, { ...f, minRating: 4.6 })).toBe(false);
    expect(matchesServiceFilters(service, { ...f, maxPrice: 40 })).toBe(false);
    expect(matchesServiceFilters(service, { ...f, category: 'Arrendamento' })).toBe(false);
    expect(matchesServiceFilters(service, { ...f, location: 'Porto' })).toBe(false);
    expect(matchesServiceFilters(service, { ...f, currency: 'USD' })).toBe(false);
    expect(durationMinutes('1h30')).toBe(90);
    expect(durationMinutes('45 min')).toBe(45);
    expect(durationMinutes(null)).toBeNull();
  });

  it('a search reads the ranked ids, active only', async () => {
    rows = [row()];
    await fetchServicesByIds(['s1', 's2']);
    expect(calls).toContainEqual(['in', ['id', ['s1', 's2']]]);
    expect(calls).toContainEqual(['eq', ['status', 'active']]);
  });
});

describe('a service card shows nothing that does not exist', () => {
  it('the business rating is its reviews, or none', async () => {
    rows = [row(), row({ id: 's2', business_id: 'b2', business_profiles: { id: 'b2', business_name: 'Sem avaliações', name: null, is_verified: true, logo_url: null } })];
    const [rated, unrated] = await fetchServicesPage({ from: 0, to: 23 });
    expect(rated).toMatchObject({ rating: 4.5, reviews: 2, businessVerified: false });
    expect(unrated).toMatchObject({ rating: null, reviews: 0, businessVerified: true });
  });

  it('a service without a title shows its name', async () => {
    rows = [row({ title: '  ', name: 'Sessão' })];
    const [service] = await fetchServicesPage({ from: 0, to: 23 });
    expect(service.title).toBe('Sessão');
  });

  it('the page: server search, the rating only with reviews, "verified" only for a verified business', () => {
    const PAGE = readSource('src/pages/ServicesPage.tsx');
    expect(PAGE).toContain("searchType: 'service',");
    expect(PAGE).toContain('browse: (range) => fetchServicesPage(range, filters),');
    expect(PAGE).not.toContain("'5.0'");
    expect(PAGE).toContain('{service.rating !== null && (');
    expect(PAGE).toContain('{service.businessVerified && (');
    expect(PAGE).toContain('<DirectoryFooter {...directory} />');
    // The owner, 2026-10-17: "os serviços devem estar em forma duma lista com cards de altura reduzida".
    expect(PAGE).toContain('<article key={service.id} className="service-row">');
    // The owner, 2026-10-17: "o input de pesquisa deve ser exactamente como o de especialistas"; "ponha o
    // botão de filtro lá no canto superior direito, com filtros completos".
    expect(PAGE).toContain('<DirectorySearchBar');
    expect(readSource('src/pages/SpecialistsPage.tsx')).toContain('<DirectorySearchBar');
    expect(PAGE).not.toContain('PageFilterBar');
    expect(PAGE).toContain("<FilterDialog title={t('filters')} triggerLabel={t('filters')}>");
    for (const key of ['sort', 'category', 'location', 'currency', 'maxPrice', 'maxDuration', 'minRating', 'verifiedOnly']) {
      expect(PAGE).toContain(`setFilter('${key}'`);
    }
    expect(PAGE).toMatch(/className=\{`service-list transition-opacity/);
    const CSS = readSource('src/components/services/services.css');
    expect(CSS).toMatch(/\.service-list \{ display: flex; flex-direction: column; gap: 8px; \}/);
    // Black, bold letters on the blue (AGENTS.md).
    expect(CSS).toMatch(/\.service-row-book \{[^}]*color: #000000;[^}]*background: #1d9bf0;/);
  });
});
