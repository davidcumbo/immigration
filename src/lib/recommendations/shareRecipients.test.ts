import { describe, expect, it } from 'vitest';
import {
  type Companion,
  filterShareRecipients,
  mergeShareRecipients,
  mutualCompanions,
} from './accompany';

function row(
  id: string,
  opts: Partial<Companion> = {},
): Companion {
  return {
    id,
    fullName: opts.fullName ?? `Name ${id}`,
    username: opts.username ?? `user_${id}`,
    avatarUrl: null,
    profession: null,
    createdAt: '2026-01-01T00:00:00Z',
    accompanying: opts.accompanying ?? false,
  };
}

describe('mutualCompanions', () => {
  it('keeps only companions the viewer also accompanies', () => {
    const rows = [row('a', { accompanying: true }), row('b', { accompanying: false })];
    expect(mutualCompanions(rows).map((r) => r.id)).toEqual(['a']);
  });
});

describe('mergeShareRecipients', () => {
  it('dedupes by id and puts mutuals first', () => {
    const companions = [
      row('mutual', { accompanying: true, fullName: 'Mutual' }),
      row('comp-only', { accompanying: false, fullName: 'Companion' }),
    ];
    const accompanying = [
      row('mutual', { accompanying: true, fullName: 'Mutual dupe' }),
      row('acc-only', { accompanying: true, fullName: 'Accompanied' }),
    ];
    const merged = mergeShareRecipients(companions, accompanying);
    expect(merged.map((r) => r.id)).toEqual(['mutual', 'comp-only', 'acc-only']);
    expect(merged.find((r) => r.id === 'mutual')?.fullName).toBe('Mutual');
  });

  it('marks accompanying rows as accompanying when they only appear there', () => {
    const merged = mergeShareRecipients([], [row('x', { accompanying: false })]);
    expect(merged).toHaveLength(1);
    expect(merged[0].accompanying).toBe(true);
  });
});

describe('filterShareRecipients', () => {
  const rows = [
    row('1', { fullName: 'Ana Silva', username: 'ana' }),
    row('2', { fullName: 'Bruno Costa', username: 'bruno' }),
  ];

  it('returns all rows when the query is empty', () => {
    expect(filterShareRecipients(rows, '  ')).toEqual(rows);
  });

  it('matches name or username case-insensitively', () => {
    expect(filterShareRecipients(rows, 'SIL').map((r) => r.id)).toEqual(['1']);
    expect(filterShareRecipients(rows, 'bru').map((r) => r.id)).toEqual(['2']);
  });
});
