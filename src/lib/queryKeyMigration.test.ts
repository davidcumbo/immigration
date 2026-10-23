import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { queryKeys } from './queryKeys';
import { readSource } from '../test/readSource';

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
    // The query DEFINITION moved into lib/interactiveMenuQuery.ts in Phase 4
    // (shared with BusinessPage.tsx, which had a duplicate copy of the same
    // fetch), leaving only the post-save invalidation at the call site.
    //
    // That call site then moved again: the interactive menu was a card on the
    // old Dashboard and is now a row in the Professional Hub's My Page section,
    // so the invalidation lives there. Dashboard holds no menu key at all now —
    // asserted separately below.
    file: 'src/components/hub/MyPageSection.tsx',
    keyExpression: 'queryKeys.business.interactiveMenu(business.id)',
    totalExpectedOccurrences: 1, // invalidation only; definition is in the shared module
  },
  // The profile's saved list (`queryKeys.profiles.saved(effectiveId)`) left ProfilePage with the
  // saved tab: Guardados is its own page under `queryKeys.savedItems`, see savedCollections.test.ts.
  {
    file: 'src/pages/ProfilePage.tsx',
    keyExpression: 'queryKeys.profiles.saved(effectiveId)',
    totalExpectedOccurrences: 0,
  },
];

/** Every production source file under src: the checks that must hold across the whole app. */
function productionSources(dir: string = path.join(process.cwd(), 'src')): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return productionSources(full);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [full] : [];
  });
}

describe('the booking keys that were replaced are gone from the factory and from every caller', () => {
  it('the factory no longer offers forUser, forBusiness, forConversation or business.services', () => {
    expect('forUser' in queryKeys.bookings).toBe(false);
    expect('forBusiness' in queryKeys.bookings).toBe(false);
    expect('forConversation' in queryKeys.bookings).toBe(false);
    expect('services' in queryKeys.business).toBe(false);
  });

  it('no production source still builds one of them', () => {
    const REMOVED = /queryKeys\.(bookings\.(forUser|forBusiness|forConversation)|business\.services)\(/;
    const offenders = productionSources()
      .filter((file) => REMOVED.test(fs.readFileSync(file, 'utf8')))
      .map((file) => path.relative(process.cwd(), file));
    expect(offenders).toEqual([]);
  });
});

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
    const source = readSource('src/pages/InPersonCommunityPage.tsx');
    expect(source).not.toContain("invalidateQueries({ queryKey: ['my-in-person-community']");
    expect(source).toContain('queryKeys.community.myInPerson(user?.id)');
  });
});

describe('the shared interactive-menu query is genuinely shared', () => {
  const SHARED = readSource('src/lib/interactiveMenuQuery.ts');
  // The owner-side consumer moved: the interactive menu used to be edited from
  // a card on Dashboard.tsx, and is now a row in the Professional Hub's My Page
  // section. The public-display consumer is the profile's menu tab (the
  // specialist's page is the profile since 2026-10-22).
  const MY_PAGE = readSource('src/components/hub/MyPageSection.tsx');
  const DASHBOARD = readSource('src/pages/Dashboard.tsx');
  const PROFILE_PAGE = readSource('src/pages/ProfilePage.tsx');

  it('owns the only definition of the query key and fetch', () => {
    expect(SHARED).toContain('queryKeys.business.interactiveMenu(');
    expect(SHARED).toContain("from('interactive_menus')");
  });

  it('is what both consumers actually call', () => {
    expect(MY_PAGE).toContain('interactiveMenuQueryOptions(business.id)');
    expect(PROFILE_PAGE).toContain('interactiveMenuQueryOptions(specialist?.id)');
  });

  it('the dashboard no longer reads the menu at all', () => {
    // Its card became a My Page row; a reappearance here would mean the
    // duplicate owner-side surface has grown back.
    expect(DASHBOARD).not.toContain('interactiveMenuQueryOptions');
  });

  it('left no duplicate READ behind in either consumer', () => {
    // Both used to run their own interactive_menus + menu_services +
    // menu_packages SELECTs. Neither should any more — that duplication is
    // what this module removed.
    //
    // Scoped to reads on purpose: both files still upsert/delete these tables
    // from their save handlers, which is correct and untouched by Phase 4
    // (a read-migration phase). Asserting against `.from('x')` outright would
    // fail on those legitimate writes.
    for (const [name, source] of [['MyPageSection', MY_PAGE], ['ProfilePage', PROFILE_PAGE]] as const) {
      expect(source, `${name} still SELECTs interactive_menus directly`)
        .not.toMatch(/from\('interactive_menus'\)\s*\r?\n?\s*\.select/);
      expect(source, `${name} still SELECTs menu_services directly`)
        .not.toMatch(/from\('menu_services'\)\.select/);
      expect(source, `${name} still SELECTs menu_packages directly`)
        .not.toMatch(/from\('menu_packages'\)\.select/);
    }
  });

  it('no longer routes the menu through the bespoke businessCache', () => {
    expect(PROFILE_PAGE).not.toContain('businessCache');
  });
});

describe('the factory produces exactly what each migrated site assumes', () => {
  it('business.interactiveMenu is NOT viewer-scoped', () => {
    // A business's public menu is shared by anyone authorised to see it, so it is keyed by the
    // business id alone. Asserting the shape here means a future change to viewer-scope it would be
    // an intentional API change to review, not a silently broken invalidation.
    expect(queryKeys.business.interactiveMenu('biz-1')).toEqual(['business', 'interactive-menu', 'biz-1']);
  });

  it('profiles.saved, the booking lists and community.myInPerson ARE viewer-scoped', () => {
    const saved = queryKeys.profiles.saved('user-1');
    const bookings = queryKeys.bookings.list('user-1', 'customer', 'upcoming');
    const inPerson = queryKeys.community.myInPerson('user-1');
    for (const key of [saved, bookings, inPerson]) {
      expect(key).toContain('viewer');
      expect(key).toContain('user-1');
    }
  });
});
