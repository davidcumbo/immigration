import { beforeEach, describe, expect, it, vi } from 'vitest';

// A query builder that records each call and resolves to the rows given.
const calls: Array<[string, unknown[]]> = [];
let rows: unknown[] = [];
const builder: Record<string, unknown> = {};
for (const method of ['select', 'eq', 'in', 'is', 'not', 'or', 'order', 'range', 'contains', 'lte', 'filter']) {
  builder[method] = (...args: unknown[]) => { calls.push([method, args]); return builder; };
}
builder.then = (resolve: (value: unknown) => unknown) => resolve({ data: rows, error: null });
vi.mock('./supabase', () => ({ supabase: { from: (table: string) => { calls.push(['from', [table]]); return builder; } } }));
vi.mock('./specialistsDirectory', () => ({
  fetchReviewSummaries: async () => new Map([['b1', { rating: 4.5, reviews: 2 }]]),
}));

import { DEFAULT_SERVICE_FILTERS, SERVICE_COLUMNS, fetchServicesByIds, fetchServicesPage, matchesServiceFilters } from './servicesDirectory';
import { readSource } from '../test/readSource';

const business = (over: Record<string, unknown> = {}) => ({
  id: 'b1', owner_id: 'u1', business_name: 'Ana Advogada', name: null, is_verified: false, logo_url: null, status: 'active', deactivated_until: null, ...over,
});
const row = (over: Record<string, unknown> = {}) => ({
  id: 's1',
  business_id: 'b1',
  title: 'Consulta',
  description: '',
  session_minutes: 60,
  turnaround_value: null,
  turnaround_unit: null,
  price: 50,
  currency: 'EUR',
  confirmation: 'manual',
  video_mode: 'off',
  status: 'active',
  paused: false,
  created_at: '2026-10-01T10:00:00.000Z',
  business_profiles: business(),
  ...over,
});

beforeEach(() => {
  calls.length = 0;
  rows = [];
});

describe('what /services reads', () => {
  it('only the columns a card draws, and the business the service belongs to', () => {
    expect(SERVICE_COLUMNS).not.toContain('*');
    expect(SERVICE_COLUMNS).toContain('business_profiles!inner');
    expect(SERVICE_COLUMNS).toContain('session_minutes');
    expect(SERVICE_COLUMNS).not.toMatch(/\brating\b/);
  });

  it('lists only listed services: active, not paused, not archived, of a business that is listed (A13)', async () => {
    rows = [row()];
    await fetchServicesPage({ from: 24, to: 47 });
    expect(calls).toContainEqual(['eq', ['status', 'active']]);
    expect(calls).toContainEqual(['eq', ['paused', false]]);
    expect(calls).toContainEqual(['is', ['archived_at', null]]);
    expect(calls).toContainEqual(['eq', ['business_profiles.status', 'active']]);
    // Only what can be booked now: a specialist without a schedule is hidden until they set one.
    expect(calls).toContainEqual(['filter', ['takes_bookings', 'eq', true]]);
    // One profile per person: a business nobody owns has no profile for its card to open.
    expect(calls).toContainEqual(['not', ['business_profiles.owner_id', 'is', null]]);
    const deactivation = calls.find(([method]) => method === 'or');
    expect(deactivation?.[1][0]).toMatch(/^deactivated_until\.is\.null,deactivated_until\.lt\./);
    expect(deactivation?.[1][1]).toEqual({ referencedTable: 'business_profiles' });
  });

  it('a page is newest first and read by range; a search reads the ranked ids, under the same rule', async () => {
    rows = [row()];
    await fetchServicesPage({ from: 24, to: 47 });
    expect(calls).toContainEqual(['order', ['created_at', { ascending: false, nullsFirst: false }]]);
    expect(calls).toContainEqual(['range', [24, 47]]);
    calls.length = 0;
    await fetchServicesByIds(['s1', 's2']);
    expect(calls).toContainEqual(['in', ['id', ['s1', 's2']]]);
    expect(calls).toContainEqual(['eq', ['paused', false]]);
    expect(calls).toContainEqual(['filter', ['takes_bookings', 'eq', true]]);
  });

  // The owner, 2026-10-17: "com filtros completos".
  it('the filters the database can apply, it applies — the session length included', async () => {
    rows = [row()];
    await fetchServicesPage({ from: 0, to: 23 }, {
      ...DEFAULT_SERVICE_FILTERS, sort: 'price_asc', category: 'Imigração', location: 'Lisboa', currency: 'EUR', maxPrice: 250, maxDuration: 60, verifiedOnly: true,
    });
    expect(calls).toContainEqual(['contains', ['business_profiles.categories', ['Imigração']]]);
    expect(calls).toContainEqual(['eq', ['business_profiles.address', 'Lisboa']]);
    expect(calls).toContainEqual(['eq', ['currency', 'EUR']]);
    expect(calls).toContainEqual(['lte', ['price', 250]]);
    expect(calls).toContainEqual(['lte', ['session_minutes', 60]]);
    expect(calls).toContainEqual(['eq', ['business_profiles.is_verified', true]]);
    expect(calls).toContainEqual(['order', ['price', { ascending: true, nullsFirst: false }]]);
    // The listing rule still holds under every filter.
    expect(calls).toContainEqual(['eq', ['paused', false]]);
  });

  it('every filter applies to what was read, the session length and the rating included', async () => {
    rows = [row({ business_profiles: business({ business_name: 'Ana', is_verified: true, categories: ['Imigração'], address: 'Lisboa' }) })];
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
  });
});

describe('a service card shows nothing that does not exist', () => {
  it('maps the row through the shared parser, with bookable unknown for a directory row (E27)', async () => {
    rows = [row()];
    const [listing] = await fetchServicesPage({ from: 0, to: 23 });
    expect(listing).toMatchObject({ id: 's1', sessionMinutes: 60, price: 50, currency: 'EUR', videoMode: 'off', bookable: null, businessId: 'b1', businessOwnerId: 'u1' });
  });

  it('refuses a business without an owner: the read asked for one, and a card has no profile to open', async () => {
    rows = [row({ business_profiles: business({ owner_id: null }) })];
    await expect(fetchServicesPage({ from: 0, to: 23 })).rejects.toThrow('unexpected owner_id');
  });

  it('the business rating is its reviews, or none', async () => {
    rows = [row(), row({ id: 's2', business_id: 'b2', business_profiles: business({ id: 'b2', business_name: 'Sem avaliações', is_verified: true }) })];
    const [rated, unrated] = await fetchServicesPage({ from: 0, to: 23 });
    expect(rated).toMatchObject({ rating: 4.5, reviews: 2, businessVerified: false });
    expect(unrated).toMatchObject({ rating: null, reviews: 0, businessVerified: true });
  });

  it('refuses a row the contract does not describe, rather than showing half of it', async () => {
    rows = [row({ session_minutes: 61 })];
    await expect(fetchServicesPage({ from: 0, to: 23 })).rejects.toThrow('unexpected session_minutes');
  });

  it('the page: server search, the rating only with reviews, "verified" only for a verified business', () => {
    const PAGE = readSource('src/pages/ServicesPage.tsx');
    expect(PAGE).toContain("searchType: 'service',");
    expect(PAGE).toContain('browse: (range) => fetchServicesPage(range, filters),');
    expect(PAGE).not.toContain("'5.0'");
    expect(PAGE).toContain('{service.rating !== null && <> · {service.rating.toFixed(1)} ({service.reviews})</>}');
    expect(PAGE).toContain('{service.businessVerified && (');
    expect(PAGE).toContain('<DirectoryFooter {...directory} />');
    // One profile per person: the picture and the name open the owner's profile, the name its services.
    expect(PAGE).toContain('<Link to={`/profile/${service.businessOwnerId}`}');
    expect(PAGE).toContain('<Link to={`/profile/${service.businessOwnerId}?tab=services`}');
    expect(PAGE).not.toContain('/specialists/');
    // The price and the length are the service's own, formatted once for every screen.
    expect(PAGE).toContain('formatServicePrice(service.price, service.currency, locale, t(\'serviceFree\'))');
    expect(PAGE).toContain('formatSession(service.sessionMinutes, locale)');
    // The owner, 2026-10-17: "os serviços devem estar em forma duma lista com cards de altura reduzida" — and
    // 2026-11-01, the list rows of Settings: one card, a row per service (listRows.css), the price and "Marcar" at its end.
    expect(PAGE).toContain('<article key={service.id} className="ui-list-row">');
    expect(PAGE).toContain('<button type="button" onClick={() => openBooking(service.businessId, service.id)} className="ui-pill ui-pill--primary" data-guide="service-book">');
    // The owner, 2026-10-17: "o input de pesquisa deve ser exactamente como o de especialistas"; "ponha o
    // botão de filtro lá no canto superior direito, com filtros completos".
    expect(PAGE).toContain('search={{');
    expect(PAGE).toContain('showSearch');
    expect(PAGE).not.toContain('<DirectorySearchBar');
    expect(readSource('src/pages/SpecialistsPage.tsx')).toContain('search={{');
    expect(PAGE).not.toContain('PageFilterBar');
    expect(PAGE).toContain("<FilterDialog title={t('filters')} triggerLabel={t('filters')}>");
    for (const key of ['sort', 'category', 'location', 'currency', 'maxPrice', 'maxDuration', 'minRating', 'verifiedOnly']) {
      expect(PAGE).toContain(`setFilter('${key}'`);
    }
    expect(PAGE).toMatch(/className=\{`ui-card transition-opacity/);
    // The book control is the platform's primary pill: black, bold letters on the blue (AGENTS.md; surface.css).
    expect(readSource('src/components/ui/surface.css')).toMatch(/body \.ui-pill--primary \{[^}]*color: #000000;[^}]*background: var\(--color-accent\);/);
  });
});
