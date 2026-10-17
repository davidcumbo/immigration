import { beforeEach, describe, expect, it, vi } from 'vitest';

// A query builder that records each call and resolves to the rows given.
const calls: Array<[string, unknown[]]> = [];
let rows: unknown[] = [];
const builder: Record<string, unknown> = {};
for (const method of ['select', 'eq', 'in', 'order', 'range']) {
  builder[method] = (...args: unknown[]) => { calls.push([method, args]); return builder; };
}
builder.then = (resolve: (value: unknown) => unknown) => resolve({ data: rows, error: null });
vi.mock('./supabase', () => ({ supabase: { from: (table: string) => { calls.push(['from', [table]]); return builder; } } }));
vi.mock('./specialistsDirectory', () => ({
  fetchReviewSummaries: async () => new Map([['b1', { rating: 4.5, reviews: 2 }]]),
}));

import { SERVICE_COLUMNS, fetchServicesByIds, fetchServicesPage } from './servicesDirectory';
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
    expect(PAGE).toContain('browse: fetchServicesPage,');
    expect(PAGE).not.toContain("'5.0'");
    expect(PAGE).toContain('{service.rating !== null && (');
    expect(PAGE).toContain('{service.businessVerified && (');
    expect(PAGE).toContain('<DirectoryFooter {...directory} />');
    // The owner, 2026-10-17: "os serviços devem estar em forma duma lista com cards de altura reduzida".
    expect(PAGE).toContain('<article key={service.id} className="service-row">');
    expect(PAGE).toMatch(/className=\{`service-list transition-opacity/);
    const CSS = readSource('src/components/services/services.css');
    expect(CSS).toMatch(/\.service-list \{ display: flex; flex-direction: column; gap: 8px; \}/);
    // Black, bold letters on the blue (AGENTS.md).
    expect(CSS).toMatch(/\.service-row-book \{[^}]*color: #000000;[^}]*background: #1d9bf0;/);
  });
});
