import { describe, expect, it } from 'vitest';
import { dedupeSearchSuggestions, type SearchSuggestion } from './searchClient';

function row(
  partial: Pick<SearchSuggestion, 'type' | 'id' | 'title'> & Partial<SearchSuggestion>,
): SearchSuggestion {
  return {
    thumbnail: null,
    link: `/${partial.type}/${partial.id}`,
    category: null,
    ...partial,
  };
}

describe('dedupeSearchSuggestions', () => {
  it('keeps one row when the same name arrives as profile and business', () => {
    const out = dedupeSearchSuggestions([
      row({ type: 'profile', id: 'user-1', title: 'Janeth Bekombe', thumbnail: '/a.jpg' }),
      row({ type: 'business', id: 'page-1', title: 'Janeth Bekombe', thumbnail: '/a.jpg' }),
      row({ type: 'post', id: 'post-1', title: 'Jantar em Lisboa' }),
    ]);
    expect(out.map((item) => `${item.type}:${item.id}`)).toEqual([
      'business:page-1',
      'post:post-1',
    ]);
  });

  it('folds accent and case differences of the same name', () => {
    const out = dedupeSearchSuggestions([
      row({ type: 'profile', id: 'a', title: 'José Silva' }),
      row({ type: 'profile', id: 'b', title: 'jose silva' }),
    ]);
    expect(out).toHaveLength(1);
    expect(out[0]?.id).toBe('a');
  });

  it('drops exact type:id repeats', () => {
    const twin = row({ type: 'profile', id: 'user-1', title: 'Ana' });
    expect(dedupeSearchSuggestions([twin, twin])).toHaveLength(1);
  });
});
