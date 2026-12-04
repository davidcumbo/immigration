import { beforeEach, describe, expect, it, vi } from 'vitest';

// A query builder that records each call and resolves to the rows given.
const calls: Array<[string, unknown[]]> = [];
let rows: unknown[] = [];
const builder: Record<string, unknown> = {};
for (const method of ['select', 'eq', 'in', 'ilike', 'order', 'range']) {
  builder[method] = (...args: unknown[]) => { calls.push([method, args]); return builder; };
}
builder.maybeSingle = () => { calls.push(['maybeSingle', []]); return Promise.resolve({ data: rows[0] ?? null, error: null }); };
builder.then = (resolve: (value: unknown) => unknown) => resolve({ data: rows, error: null });
vi.mock('./supabase', () => ({ supabase: { from: (table: string) => { calls.push(['from', [table]]); return builder; } } }));

import { SCHOLARSHIP_COLUMNS, fetchScholarshipsPage, matchesLevel } from './scholarshipsDirectory';
import { ACCOMMODATION_CARD_COLUMNS, ACCOMMODATION_PAGE_COLUMNS, fetchAccommodationsPage, matchesType } from './accommodationsDirectory';
import { readSource } from '../test/readSource';

beforeEach(() => { calls.length = 0; rows = []; });

describe('scholarships, a page at a time', () => {
  const PAGE = readSource('src/pages/ScholarshipsPage.tsx');

  it('reads the columns a card and the details draw, soonest deadline first', async () => {
    expect(SCHOLARSHIP_COLUMNS).not.toContain('*');
    await fetchScholarshipsPage({ from: 0, to: 23 }, 'mestrado');
    expect(calls).toContainEqual(['ilike', ['education_level', '%mestrado%']]);
    expect(calls).toContainEqual(['order', ['deadline', { ascending: true, nullsFirst: false }]]);
    expect(calls).toContainEqual(['range', [0, 23]]);
  });

  it('only a level the filter offers reaches the pattern — never other text', async () => {
    await fetchScholarshipsPage({ from: 0, to: 23 }, '%_anything');
    expect(calls.some(([method]) => method === 'ilike')).toBe(false);
    await fetchScholarshipsPage({ from: 0, to: 23 }, 'all');
    expect(calls.some(([method]) => method === 'ilike')).toBe(false);
  });

  it('the level still applies to what a search found', () => {
    expect(matchesLevel({ education_level: 'Mestrado e Doutoramento' }, 'mestrado')).toBe(true);
    expect(matchesLevel({ education_level: 'Licenciatura' }, 'mestrado')).toBe(false);
    expect(matchesLevel({ education_level: 'Licenciatura' }, 'all')).toBe(true);
  });

  it('the page searches on the server and opens a linked scholarship by its id', () => {
    expect(PAGE).toContain("searchType: 'scholarship',");
    expect(PAGE).toContain('queryFn: () => fetchScholarship(scholarshipId!),');
    expect(PAGE).not.toContain(".select('*')");
    expect(PAGE).toContain('<DirectoryFooter {...directory} />');
  });
});

describe('accommodations, a page at a time', () => {
  const PAGE = readSource('src/pages/AccommodationsPage.tsx');

  it('never reads the owner\'s contacts — no screen shows them', () => {
    for (const columns of [ACCOMMODATION_CARD_COLUMNS, ACCOMMODATION_PAGE_COLUMNS]) {
      expect(columns).not.toMatch(/contact_email|contact_phone|\*/);
    }
  });

  it('active listings, the type filter only for a known type', async () => {
    await fetchAccommodationsPage({ from: 24, to: 47 }, 'studio');
    expect(calls).toContainEqual(['eq', ['status', 'active']]);
    expect(calls).toContainEqual(['eq', ['property_type', 'studio']]);
    expect(calls).toContainEqual(['range', [24, 47]]);
    calls.length = 0;
    await fetchAccommodationsPage({ from: 0, to: 23 }, 'castle');
    expect(calls.some(([method, args]) => method === 'eq' && args[0] === 'property_type')).toBe(false);
    expect(matchesType({ property_type: 'studio' }, 'studio')).toBe(true);
    expect(matchesType({ property_type: 'house' }, 'studio')).toBe(false);
  });

  it('the page: server search, a listing by its id, nothing invented on the card', () => {
    expect(PAGE).toContain("searchType: 'accommodation',");
    expect(PAGE).toContain('? fetchAccommodation(accId!)');
    // There is no area column: every card used to say 85m².
    expect(PAGE).not.toContain('85m²');
    // A listing without photos is not shown with a stock photo of somewhere else.
    expect(PAGE).not.toContain('images.unsplash.com/photo-1522708323590');
    expect(PAGE).not.toContain("select(`*, profiles:owner_id(full_name, avatar_url)`)");
  });
});

