import { describe, expect, it } from 'vitest';
import { normalizeViralExplorers } from './viralExplorersFeed';

describe('normalizeViralExplorers', () => {
  it('keeps ranked visitors and drops invalid rows', () => {
    const people = normalizeViralExplorers({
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
          id: 'not-a-uuid',
          full_name: 'Nope',
          visit_count: 9,
        },
        {
          id: '45b3f6b5-f65c-4a50-ab5e-e6bcaf3ea5bd',
          full_name: 'Zero',
          visit_count: 0,
        },
      ],
    });
    expect(people).toHaveLength(1);
    expect(people[0]).toMatchObject({
      id: '34a2f6b5-f65c-4a50-ab5e-e6bcaf3ea5bc',
      fullName: 'Thabo Nkosi',
      username: 'thabo_za',
      visitCount: 4,
      countryCode: 'ZA',
    });
  });
});
