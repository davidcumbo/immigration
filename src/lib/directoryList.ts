import { SEARCH_MIN_QUERY_LENGTH } from './searchClient';

/**
 * The platform's directories (specialists, services, accommodations, scholarships, the market,
 * journeys), read a page at a time.
 *
 * Each of them used to download its WHOLE table on every visit and search it in the browser.
 * That costs nothing at ten rows and everything at ten thousand: every visit pays for every
 * row, and the search can only ever see what was downloaded. Now:
 *
 *   - browsing (no search text) reads DIRECTORY_PAGE_SIZE rows of the table, its filters
 *     applied by the database, and the next page as the reader scrolls;
 *   - searching asks the platform's search index (GET /api/search: one indexed lookup in
 *     search_documents, the caller's blocks and RLS applied) for the ranked ids, then reads
 *     those rows in full for the cards — a page of them, and the next page by cursor.
 *
 * Pure: hooks/useDirectoryList.ts runs it; the rules are tested in directoryList.test.ts.
 */

export const DIRECTORY_PAGE_SIZE = 24;
/** How long typing pauses before a search is asked for: one request per word, not per letter. */
export const DIRECTORY_SEARCH_DEBOUNCE_MS = 300;

export type DirectoryPageParam =
  | { mode: 'browse'; offset: number }
  | { mode: 'search'; cursor: string | null };

export interface DirectoryPage<T> {
  items: T[];
  /** Where the next page starts, or null at the end. */
  next: DirectoryPageParam | null;
}

/** Whether the reader's text is long enough to be a search (shorter text browses). */
export function isDirectorySearch(term: string): boolean {
  return term.trim().length >= SEARCH_MIN_QUERY_LENGTH;
}

export function initialDirectoryParam(searching: boolean): DirectoryPageParam {
  return searching ? { mode: 'search', cursor: null } : { mode: 'browse', offset: 0 };
}

/** A browse page: a full page means there may be more after it. */
export function browsePage<T>(rows: T[], offset: number, pageSize: number): DirectoryPage<T> {
  return {
    items: rows,
    next: rows.length >= pageSize ? { mode: 'browse', offset: offset + pageSize } : null,
  };
}

/**
 * A search page: the rows read for the ranked ids, put back in the search's order (a row the
 * reader may not see — RLS, a block — simply drops out), and the search's own cursor.
 */
export function searchPage<T extends { id: string }>(
  rankedIds: readonly string[],
  rows: readonly T[],
  nextCursor: string | null,
): DirectoryPage<T> {
  const byId = new Map(rows.map((row) => [row.id, row]));
  const items: T[] = [];
  for (const id of rankedIds) {
    const row = byId.get(id);
    if (row) items.push(row);
  }
  return { items, next: nextCursor ? { mode: 'search', cursor: nextCursor } : null };
}

/**
 * The pages, each as it arrived; a row two pages both carry (the table changed between them)
 * stays in the first. Kept per page so a personal order can be applied WITHIN each page: a page
 * that arrives later never reorders the ones already on screen.
 */
export function directoryPages<T extends { id: string }>(pages: readonly DirectoryPage<T>[]): T[][] {
  const seen = new Set<string>();
  return pages.map((page) => page.items.filter((item) => {
    if (seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  }));
}

/** The pages as one list (see directoryPages). */
export function flattenDirectory<T extends { id: string }>(pages: readonly DirectoryPage<T>[]): T[] {
  return directoryPages(pages).flat();
}
