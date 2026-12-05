import { describe, expect, it } from 'vitest';
import { normalizeViralExplorerRows, parseViralExplorersLimit } from './viralExplorers';

describe('viral explorers feed', () => {
  it('caps the limit', () => {
    expect(parseViralExplorersLimit(new URL('https://x/api/feed/viral-explorers?limit=3'))).toBe(3);
    expect(parseViralExplorersLimit(new URL('https://x/api/feed/viral-explorers?limit=99'))).toBe(12);
  });

  it('keeps ranked rows with visits and drops empties', () => {
    const rows = normalizeViralExplorerRows({
      items: [
        {
          id: '34a2f6b5-f65c-4a50-ab5e-e6bcaf3ea5bc',
          full_name: 'Thabo Nkosi',
          username: 'thabo_za',
          avatar_url: '/a.jpg',
          visit_count: 4,
          country_code: 'za',
          country_name: 'África do Sul',
        },
        {
          id: 'bad',
          full_name: 'Nope',
          visit_count: 0,
        },
      ],
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id: '34a2f6b5-f65c-4a50-ab5e-e6bcaf3ea5bc',
      visit_count: 4,
      country_code: 'ZA',
    });
  });
});
