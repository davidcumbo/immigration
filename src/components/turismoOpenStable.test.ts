import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';

/**
 * Turismo grid open thrash: IntersectionObserver that rebound on every
 * isFetchingNextPage flip remounted mid-open and chained pages while the
 * sentinel stayed in range (owner, 2026-12-09 — same class as Home feed).
 */
describe('TurismoStories opens without fetch-flip observer thrash', () => {
  const page = readSource('src/components/TurismoStories.tsx');

  it('keeps the load-more observer on hasNextPage via fetchNextPageRef', () => {
    expect(page).toContain('fetchNextPageRef');
    expect(page).toContain('fetchingNextRef');
    expect(page).toMatch(
      /observer\.observe\(node\);\s*return \(\) => observer\.disconnect\(\);\s*\}, \[hasNextPage\]/,
    );
    expect(page).not.toMatch(
      /\}, \[hasNextPage, isFetchingNextPage, fetchNextPage\]/,
    );
  });

  it('continues once quietly after a fetch if the sentinel is still on screen', () => {
    expect(page).toContain('wasFetchingNextRef');
    expect(page).toMatch(/rect\.top < window\.innerHeight \+ 200/);
  });
});

describe('Stories publicity admin opens without page/loading observer thrash', () => {
  const page = readSource('src/components/Stories.tsx');

  it('keeps the publicity loader on isFullPage + hasMore via refs', () => {
    expect(page).toContain('fetchPublicityRef');
    expect(page).toContain('pageRef');
    expect(page).toContain('loadingRef');
    expect(page).toMatch(
      /observer\.observe\(node\);\s*return \(\) => observer\.disconnect\(\);\s*\}, \[isFullPage, hasMore\]/,
    );
    expect(page).not.toMatch(/\}, \[isFullPage, hasMore, loading, page\]/);
  });

  it('snaps the publicity viewer on slide id only', () => {
    expect(page).toContain('sortedPublicityRef');
    expect(page).toMatch(/\}, \[selectedPublicity\?\.id\]/);
    expect(page).not.toMatch(/\}, \[selectedPublicity\?\.id, sortedPublicity\]/);
  });
});
