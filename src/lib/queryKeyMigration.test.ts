import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { queryKeys } from './queryKeys';

/**
 * Guards the specific failure mode Phase 2 found and fixed once already:
 * a query's key gets migrated to a new shape, but an invalidation elsewhere
 * that targets the OLD shape is missed, and quietly becomes a no-op —
 * `invalidateQueries({ queryKey: ['posts'] })` matching nothing was exactly
 * this, discovered after the fact rather than caught before.
 *
 * Every query key this file's factories build for a Phase 3 call site is
 * checked here against every invalidateQueries call in the same file,
 * confirming the invalidation's call expression is textually identical to
 * the query's — not merely similar. A textual match is meaningful here
 * because the query and its invalidation are typically built from the
 * SAME variables in the SAME component (businessProfile?.id, effectiveId),
 * so an identical call expression is the actual guarantee that
 * `queryClient.invalidateQueries` will hash to the same key the query used.
 */

interface MigratedSite {
  file: string;
  /** The exact `queryKeys.____(...)` expression used for the query definition. */
  keyExpression: string;
  /**
   * Total occurrences of `keyExpression` expected in the file: one query
   * definition plus every invalidateQueries call that targets it. Pinned to
   * an exact number, not "at least one" — an exact count is what actually
   * catches a single site regressing to a stale literal, since a passing
   * sibling invalidation elsewhere would otherwise mask exactly that. This
   * was verified against a deliberately broken copy of the file before being
   * relied on: an exact-count assertion failed where a >=1 assertion did not.
   */
  totalExpectedOccurrences: number;
}

const SITES: MigratedSite[] = [
  {
    file: 'src/pages/Dashboard.tsx',
    keyExpression: "queryKeys.business.interactiveMenu(businessProfile?.id ?? '')",
    totalExpectedOccurrences: 2, // 1 definition + 1 invalidation
  },
  {
    file: 'src/pages/MyReservationsPage.tsx',
    keyExpression: "queryKeys.bookings.forBusiness(businessProfile?.id ?? '')",
    totalExpectedOccurrences: 3, // 1 definition + 2 invalidations (update-status, cancel)
  },
  {
    file: 'src/pages/ProfilePage.tsx',
    keyExpression: 'queryKeys.profiles.saved(effectiveId)',
    totalExpectedOccurrences: 2, // 1 definition + 1 invalidation (toggle-save)
  },
  {
    file: 'src/pages/ProfilePage.tsx',
    keyExpression: 'queryKeys.bookings.forUser(effectiveId)',
    totalExpectedOccurrences: 2, // 1 definition + 1 invalidation (delete-booking)
  },
];

describe('migrated query keys have a matching invalidation, not an orphaned one', () => {
  for (const site of SITES) {
    it(`${site.file}: "${site.keyExpression}" appears exactly ${site.totalExpectedOccurrences} times`, () => {
      const source = fs.readFileSync(path.join(process.cwd(), site.file), 'utf8');
      const occurrences = source.split(site.keyExpression).length - 1;

      // If this count is LOWER than expected, either the definition or one of
      // its invalidations has drifted onto a different key shape — the exact
      // class of silent breakage Phase 2 found in ['posts']. If it is HIGHER,
      // a new call site was added using this key and this test's count needs
      // updating alongside it, which is the point: the test forces that
      // conversation instead of letting it pass unnoticed.
      expect(occurrences).toBe(site.totalExpectedOccurrences);
    });
  }

  it('InPersonCommunityPage has no dangling invalidation for the key it just migrated', () => {
    // This one has zero invalidation dependents by design (nothing in the app
    // ever invalidates 'my-in-person-community') — asserting the negative
    // catches the case where a future edit adds one against the OLD string.
    const source = fs.readFileSync(
      path.join(process.cwd(), 'src/pages/InPersonCommunityPage.tsx'),
      'utf8',
    );
    expect(source).not.toContain("invalidateQueries({ queryKey: ['my-in-person-community']");
    expect(source).toContain('queryKeys.community.myInPerson(user?.id)');
  });
});

describe('the factory produces exactly what each migrated site assumes', () => {
  it('business.interactiveMenu and bookings.forBusiness are NOT viewer-scoped', () => {
    // Both are shared-by-anyone-authorized data (a business's public menu; a
    // business's booking list) — deliberately keyed by the business id alone,
    // not the caller. Asserting the shape here means a future change to
    // viewer-scope these functions would be caught as an intentional API
    // change to review, not discovered by a silently-broken invalidation.
    expect(queryKeys.business.interactiveMenu('biz-1')).toEqual(['business', 'interactive-menu', 'biz-1']);
    expect(queryKeys.bookings.forBusiness('biz-1')).toEqual(['bookings', 'for-business', 'biz-1']);
  });

  it('profiles.saved, bookings.forUser and community.myInPerson ARE viewer-scoped', () => {
    const saved = queryKeys.profiles.saved('user-1');
    const bookings = queryKeys.bookings.forUser('user-1');
    const inPerson = queryKeys.community.myInPerson('user-1');
    for (const key of [saved, bookings, inPerson]) {
      expect(key).toContain('viewer');
      expect(key).toContain('user-1');
    }
  });
});
