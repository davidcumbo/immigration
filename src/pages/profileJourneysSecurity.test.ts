import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Regression test for a real privacy defect found and fixed in Phase 3.
 *
 * ProfilePage's user-journeys query used to fetch EVERY journey for the
 * profile being viewed — drafts included — regardless of who was looking,
 * and relied entirely on a client-side memo (filteredJourneys) to hide
 * unpublished ones from anyone but the owner. The filter ran only in the
 * render: the raw, unfiltered response — another user's unpublished drafts —
 * still reached and sat in every visitor's browser and React Query cache,
 * merely unpainted. A visitor inspecting either one could read draft content
 * the UI never intended to show them.
 *
 * The fix filters server-side, in the query itself, so a draft never leaves
 * the database for a non-owner. This is a source-text check — matching the
 * project's own convention (see bundleSplitting.test.ts,
 * infiniteQueryBounds.test.ts) — because there is no component-rendering
 * harness here, and "does the queryFn apply the filter" is exactly what a
 * source scan can verify.
 */

const PROFILE_PAGE_SOURCE = fs.readFileSync(
  path.join(process.cwd(), 'src/pages/ProfilePage.tsx'),
  'utf8',
);

function extractUserJourneysQueryFn(source: string): string {
  const anchor = "queryKey: queryKeys.profiles.journeys(effectiveId)";
  const anchorIndex = source.indexOf(anchor);
  expect(anchorIndex, 'user-journeys query definition not found').toBeGreaterThan(-1);

  const queryFnStart = source.indexOf('queryFn:', anchorIndex);
  const nextFieldStart = source.indexOf('enabled:', queryFnStart);
  expect(queryFnStart).toBeGreaterThan(-1);
  expect(nextFieldStart).toBeGreaterThan(queryFnStart);

  return source.slice(queryFnStart, nextFieldStart);
}

describe('ProfilePage user-journeys — draft privacy fix', () => {
  const queryFnBlock = extractUserJourneysQueryFn(PROFILE_PAGE_SOURCE);

  it('filters to published journeys when the viewer is not the profile owner', () => {
    expect(queryFnBlock).toMatch(/if\s*\(\s*!isOwnProfile\s*\)/);
    expect(queryFnBlock).toContain("status.eq.published,status.is.null");
  });

  it('does not apply that filter unconditionally', () => {
    // A filter applied outside the isOwnProfile branch would hide the
    // owner's own drafts from themselves — the opposite failure, safe in
    // direction but a real regression the fix must not introduce.
    const filterIndex = queryFnBlock.indexOf('status.eq.published,status.is.null');
    const guardIndex = queryFnBlock.lastIndexOf('!isOwnProfile', filterIndex);
    const guardBlockEnd = queryFnBlock.indexOf('}', guardIndex);
    expect(filterIndex).toBeGreaterThan(guardIndex);
    expect(filterIndex).toBeLessThan(guardBlockEnd);
  });

  it('still selects the full row for the owner (no over-narrowing regression)', () => {
    expect(queryFnBlock).toContain("select(`");
    expect(queryFnBlock).toContain('profiles:user_id');
  });

  it('threads the AbortSignal into the Supabase request', () => {
    expect(queryFnBlock).toContain('({ signal })');
    expect(queryFnBlock).toContain('.abortSignal(signal)');
  });
});
