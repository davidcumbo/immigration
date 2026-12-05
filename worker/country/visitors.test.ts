import { describe, expect, it } from 'vitest';
import {
  normalizeCountryVisitorRows,
  parseCountryVisitorsQuery,
} from './visitors';

describe('parseCountryVisitorsQuery', () => {
  it('requires ISO2 and clamps limit', () => {
    expect(parseCountryVisitorsQuery(new URL('https://x/api/country/visitors?code=pt'))).toEqual({
      code: 'PT',
      limit: 48,
    });
    expect(parseCountryVisitorsQuery(new URL('https://x/?code=FR&limit=10'))?.limit).toBe(10);
    expect(parseCountryVisitorsQuery(new URL('https://x/?code=FR&limit=999'))?.limit).toBe(96);
    expect(parseCountryVisitorsQuery(new URL('https://x/?code=nope'))).toBeNull();
  });
});

describe('normalizeCountryVisitorRows', () => {
  it('keeps visitors with place and avatar', () => {
    const { items, total } = normalizeCountryVisitorRows({
      total: 2,
      items: [{
        id: '34a2f6b5-f65c-4a50-ab5e-e6bcaf3ea5bc',
        full_name: 'Ana',
        username: 'ana',
        avatar_url: '/media/a.jpg',
        place_name: 'Lisboa',
        visited_at: '2026-12-01T12:00:00Z',
      }],
    });
    expect(items).toHaveLength(1);
    expect(items[0]?.place_name).toBe('Lisboa');
    expect(total).toBe(2);
  });

  it('drops bad ids and empty places', () => {
    expect(normalizeCountryVisitorRows({
      items: [
        { id: 'nope', place_name: 'X', visited_at: '2026-01-01T00:00:00Z' },
        { id: '34a2f6b5-f65c-4a50-ab5e-e6bcaf3ea5bc', place_name: '', visited_at: '2026-01-01T00:00:00Z' },
      ],
    }).items).toEqual([]);
  });
});
