import { useEffect, useMemo, useState } from 'react';
import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query';
import { publicContentQueryOptions } from '../lib/queryOptions';
import { INFINITE_QUERY_MAX_PAGES } from '../lib/queryPolicy';
import { runSearch, type SearchEntityType } from '../lib/searchClient';
import {
  DIRECTORY_PAGE_SIZE,
  DIRECTORY_SEARCH_DEBOUNCE_MS,
  browsePage,
  directoryPages,
  initialDirectoryParam,
  isDirectorySearch,
  searchPage,
  type DirectoryPage,
  type DirectoryPageParam,
} from '../lib/directoryList';

/** `value`, once it has stopped changing for `delayMs`. */
export function useDebouncedValue<T>(value: T, delayMs: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);
  return settled;
}

export interface DirectorySearchFilters {
  country?: string | null;
  city?: string | null;
  category?: string | null;
}

export interface UseDirectoryListOptions<T extends { id: string }> {
  /**
   * The directory's key, with every BROWSE filter in it (e.g. the property type chosen):
   * a different filter is a different list. The search text and `searchFilters` are added here.
   */
  queryKey: readonly unknown[];
  /** What the reader typed. Searched on the server once it is long enough; until then, browsing. */
  search: string;
  /** The search index's type for this directory (`business`, `accommodation`, ...). */
  searchType: SearchEntityType;
  /** Filters the search index understands, passed with the search. */
  searchFilters?: DirectorySearchFilters;
  /** One page of the table, in the directory's own order, its filters applied by the database. */
  browse: (range: { from: number; to: number }) => Promise<T[]>;
  /** The full rows for the ids a search ranked (any order: the hook restores the rank). */
  hydrate: (ids: string[]) => Promise<T[]>;
  pageSize?: number;
  enabled?: boolean;
}

/**
 * A directory, a page at a time — browsing or searching on the server. See lib/directoryList.ts.
 */
export function useDirectoryList<T extends { id: string }>({
  queryKey,
  search,
  searchType,
  searchFilters,
  browse,
  hydrate,
  pageSize = DIRECTORY_PAGE_SIZE,
  enabled = true,
}: UseDirectoryListOptions<T>) {
  const term = useDebouncedValue(search.trim(), DIRECTORY_SEARCH_DEBOUNCE_MS);
  const searching = isDirectorySearch(term);

  const query = useInfiniteQuery({
    ...publicContentQueryOptions(),
    queryKey: [...queryKey, 'directory', searching ? term.toLowerCase() : '', searching ? searchFilters ?? null : null],
    initialPageParam: initialDirectoryParam(searching),
    queryFn: async ({ pageParam, signal }: { pageParam: DirectoryPageParam; signal: AbortSignal }): Promise<DirectoryPage<T>> => {
      if (pageParam.mode === 'search') {
        const response = await runSearch({
          q: term,
          types: [searchType],
          limit: pageSize,
          cursor: pageParam.cursor,
          country: searchFilters?.country ?? null,
          city: searchFilters?.city ?? null,
          category: searchFilters?.category ?? null,
          signal,
        });
        const ids = response.results.filter((result) => result.type === searchType).map((result) => result.id);
        const rows = ids.length > 0 ? await hydrate(ids) : [];
        return searchPage(ids, rows, response.nextCursor);
      }
      const rows = await browse({ from: pageParam.offset, to: pageParam.offset + pageSize - 1 });
      return browsePage(rows, pageParam.offset, pageSize);
    },
    getNextPageParam: (lastPage: DirectoryPage<T>) => lastPage.next ?? undefined,
    maxPages: INFINITE_QUERY_MAX_PAGES.directory,
    // Keep cards while the debounced SEARCH TEXT is catching up — but not when the
    // browse/filter identity changes (that flashed the previous entity set on open).
    placeholderData: searching ? keepPreviousData : undefined,
    enabled,
  });

  const pages = useMemo(() => directoryPages(query.data?.pages ?? []), [query.data]);
  const items = useMemo(() => pages.flat(), [pages]);
  const { fetchNextPage, hasNextPage, isFetchingNextPage, isFetchNextPageError, refetch } = query;

  return {
    items,
    /** The same rows, page by page as they arrived — for ordering within a page. */
    pages,
    /** The reader's text is being searched on the server (rather than the table browsed). */
    searching,
    /** Nothing to show yet at all (a first visit). */
    isLoading: query.isLoading,
    /** The cards shown are the previous answer; the one for the current text is on its way. */
    isUpdating: query.isPlaceholderData,
    isError: query.isError,
    hasMore: Boolean(hasNextPage),
    isFetchingMore: isFetchingNextPage,
    loadMore: () => {
      if (hasNextPage && !isFetchingNextPage) void fetchNextPage();
    },
    // A failed "Ver mais" asks for that page again; refetching would re-read every page shown.
    retry: () => { void (isFetchNextPageError ? fetchNextPage() : refetch()); },
  };
}
