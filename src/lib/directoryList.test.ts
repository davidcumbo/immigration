import { describe, expect, it, vi } from 'vitest';

vi.mock('./supabase', () => ({ supabase: {} }));

import {
  DIRECTORY_PAGE_SIZE,
  browsePage,
  flattenDirectory,
  initialDirectoryParam,
  isDirectorySearch,
  searchPage,
} from './directoryList';
import { readSource } from '../test/readSource';

const row = (id: string) => ({ id, name: id });

describe('browsing or searching', () => {
  it('searches on the server only once the text is long enough', () => {
    expect(isDirectorySearch('')).toBe(false);
    expect(isDirectorySearch(' a ')).toBe(false);
    expect(isDirectorySearch('li')).toBe(true);
    expect(initialDirectoryParam(false)).toEqual({ mode: 'browse', offset: 0 });
    expect(initialDirectoryParam(true)).toEqual({ mode: 'search', cursor: null });
  });
});

describe('a browse page', () => {
  it('a full page continues at the next offset; a short one is the end', () => {
    const full = Array.from({ length: 3 }, (_, i) => row(`r${i}`));
    expect(browsePage(full, 6, 3).next).toEqual({ mode: 'browse', offset: 9 });
    expect(browsePage(full.slice(0, 2), 6, 3).next).toBeNull();
  });
});

describe('a search page', () => {
  it('keeps the search\'s ranking, whatever order the rows were read in', () => {
    const page = searchPage(['c', 'a', 'b'], [row('a'), row('b'), row('c')], 'next-cursor');
    expect(page.items.map((item) => item.id)).toEqual(['c', 'a', 'b']);
    expect(page.next).toEqual({ mode: 'search', cursor: 'next-cursor' });
  });

  it('a ranked id the reader may not read (RLS, a block) drops out instead of leaving a hole', () => {
    expect(searchPage(['a', 'gone', 'b'], [row('a'), row('b')], null).items.map((item) => item.id)).toEqual(['a', 'b']);
  });

  it('no cursor is the end', () => {
    expect(searchPage(['a'], [row('a')], null).next).toBeNull();
  });
});

describe('the list', () => {
  it('a row two pages both carry shows once, where it first appeared', () => {
    const items = flattenDirectory([
      { items: [row('a'), row('b')], next: null },
      { items: [row('b'), row('c')], next: null },
    ]);
    expect(items.map((item) => item.id)).toEqual(['a', 'b', 'c']);
  });
});

describe('the hook (hooks/useDirectoryList.ts)', () => {
  const HOOK = readSource('src/hooks/useDirectoryList.ts');

  it('asks the platform search index for the ranked ids, filtered to this directory', () => {
    expect(HOOK).toContain('await runSearch({');
    expect(HOOK).toContain('types: [searchType],');
  });

  it('is bounded like every infinite query, and debounces what the reader types', () => {
    expect(HOOK).toContain('maxPages: INFINITE_QUERY_MAX_PAGES.directory,');
    expect(HOOK).toContain('useDebouncedValue(search.trim(), DIRECTORY_SEARCH_DEBOUNCE_MS)');
    expect(DIRECTORY_PAGE_SIZE).toBeLessThanOrEqual(50);
  });
});
