import { describe, expect, it } from 'vitest';
import { formatVisitDay, placesCountLabel } from './ProfileVisitsPanel';

describe('profile Visitas layout helpers', () => {
  it('formats visit days as D/MM/YYYY', () => {
    expect(formatVisitDay('2025-02-14T12:00:00.000Z')).toMatch(/^14\/02\/2025$/);
    // Day without a leading zero (mock: 5/09/2024).
    expect(formatVisitDay('2024-09-05T12:00:00.000Z')).toMatch(/^5\/09\/2024$/);
    expect(formatVisitDay('not-a-date')).toBe('');
  });

  it('uses singular and plural place counts', () => {
    const t = (key: string) => ({
      visitsPlacesCountOne: '1 local',
      visitsPlacesCount: '{n} locais',
    }[key] ?? key);
    expect(placesCountLabel(1, t)).toBe('1 local');
    expect(placesCountLabel(2, t)).toBe('2 locais');
  });
});
