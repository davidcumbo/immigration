import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { SUPPORTED_LANGUAGES } from './i18n/language';
import { readSource } from '../test/readSource';

/**
 * The Home JS bundle audit found the main entry chunk at ~1.25MB raw, mostly because
 * LanguageContext.tsx (a ~490KB flat { en, pt, fr, es } dictionary) and two rare-path pages
 * (DeactivatedPage, CompleteProfilePage) were bundled eagerly alongside app-shell code that
 * genuinely does belong in the entry (Feed, Navigation, the context providers).
 *
 * This file asserts, against source, that the specific fixes stay in place — the same
 * source-text approach the rest of this suite uses for App.tsx/Feed.tsx (see
 * publicRouteNarrowing.test.ts, authGate.test.ts): there is no rendering harness in this
 * project, and "is X still lazy / still chunked" is exactly what a source check can verify.
 */

const APP_SOURCE = readSource('src/App.tsx');
const NAV_SOURCE = readSource('src/components/Navigation.tsx');
const VITE_CONFIG_SOURCE = readSource('vite.config.ts');

describe('DeactivatedPage and CompleteProfilePage are lazy, not eager', () => {
  it('both are declared with lazy(), not a static import', () => {
    expect(APP_SOURCE).toMatch(/const DeactivatedPage = lazy\(/);
    expect(APP_SOURCE).toMatch(/const CompleteProfilePage = lazy\(/);
    expect(APP_SOURCE).not.toMatch(/^import \{ DeactivatedPage \}/m);
    expect(APP_SOURCE).not.toMatch(/^import \{ CompleteProfilePage \}/m);
  });

  it('each render site wraps its lazy component in a local Suspense boundary', () => {
    const deactivatedSite = APP_SOURCE.indexOf('profile?.is_active === false');
    const deactivatedBlock = APP_SOURCE.slice(deactivatedSite, deactivatedSite + 300);
    expect(deactivatedBlock).toMatch(/<Suspense fallback=\{PAGE_FALLBACK\}>[\s\S]*<DeactivatedPage/);

    const completeSite = APP_SOURCE.indexOf("provider === 'google'");
    const completeBlock = APP_SOURCE.slice(completeSite, completeSite + 500);
    expect(completeBlock).toMatch(/<Suspense fallback=\{PAGE_FALLBACK\}>[\s\S]*<CompleteProfilePage/);
  });
});

describe('every route in the tree is code-split', () => {
  it('no page component, including Feed, is imported eagerly at the top of App.tsx', () => {
    // Every route-level page — Feed (Home) included since Phase 8 — must go
    // through lazy(), not a plain import from `./pages/` or `./components/`.
    const importBlock = APP_SOURCE.slice(0, APP_SOURCE.indexOf('export default'));
    const eagerPageImports = Array.from(
      importBlock.matchAll(/^import \{[^}]*\} from '\.\/(pages|components)\/(\w+)';/gm)
    ).map((m) => m[2]);
    expect(eagerPageImports).not.toContain('DeactivatedPage');
    expect(eagerPageImports).not.toContain('CompleteProfilePage');
    expect(eagerPageImports).not.toContain('Feed');
  });

  it('Feed is lazy-loaded through the shared importFeed function, not its own import()', () => {
    // Shares the exact function passed to prefetchHomeOnIdle (routePrefetch.ts)
    // so there is exactly one import('./components/Feed') call site — the same
    // reasoning as the Shorts/Specialists/Blog/Events importers below.
    expect(APP_SOURCE).toContain("import { importFeed, importMyJourneyPage, routeImporters } from './lib/routePrefetch';");
    expect(APP_SOURCE).toMatch(/const Feed = lazy\(importFeed\)/);
  });
});

describe('high-probability next-navigation prefetching', () => {
  it("App.tsx's lazy() calls for Shorts/Specialists/Blog/Events reuse the shared importers", () => {
    expect(APP_SOURCE).toContain("import { importFeed, importMyJourneyPage, routeImporters } from './lib/routePrefetch';");
    expect(APP_SOURCE).toMatch(/const SpecialistsPage = lazy\(routeImporters\['\/specialists'\]\)/);
    expect(APP_SOURCE).toMatch(/const EventsPage = lazy\(routeImporters\['\/eventos'\]\)/);
    expect(APP_SOURCE).toMatch(/const BlogPage = lazy\(routeImporters\['\/blog'\]\)/);
    expect(APP_SOURCE).toMatch(/const ShortsPage = lazy\(routeImporters\['\/shorts'\]\)/);
  });

  it('the Painel de Viagem shares ONE importer with the Home box that warms it, and stays out of the list the idle warm-up downloads', () => {
    expect(APP_SOURCE).toMatch(/const MyJourneyPage = lazy\(importMyJourneyPage\)/);
    expect(readSource('src/lib/routePrefetch.ts')).not.toMatch(/'\/my-journey'\s*:/);
  });

  it('Navigation.tsx warms a route on hover/focus intent, not on every render', () => {
    expect(NAV_SOURCE).toContain("import { prefetchRoute, prefetchOnIdle, prefetchHomeOnIdle } from '../lib/routePrefetch';");
    expect(NAV_SOURCE).toMatch(/onMouseEnter=\{\(\) => prefetchRoute\(item\.path\)\}/);
    expect(NAV_SOURCE).toMatch(/onFocus=\{\(\) => prefetchRoute\(item\.path\)\}/);
  });

  it('Navigation.tsx schedules the idle warm-up once per mount (re-running only if session identity changes)', () => {
    const effectStart = NAV_SOURCE.indexOf('prefetchOnIdle();');
    expect(effectStart, 'prefetchOnIdle() call not found').toBeGreaterThan(-1);
    const surrounding = NAV_SOURCE.slice(effectStart - 220, effectStart + 100);
    expect(surrounding).toMatch(/useEffect\(\(\) => \{[\s\S]*prefetchOnIdle\(\);[\s\S]*prefetchHomeOnIdle\(Boolean\(session\)\);[\s\S]*\}, \[session\]\)/);
  });
});

/**
 * This suite previously asserted the opposite arrangement: that all four
 * languages were pinned into one 'i18n' manual chunk. That kept them out of the
 * entry chunk but still shipped 199KB gzip of dictionary to every visitor, for
 * three languages they cannot read. The dictionaries are now one chunk per
 * language, loaded on demand — so the invariant worth protecting has inverted.
 */
describe('creator education loads one language pack at a time', () => {
  const LOAD_SOURCE = readSource('src/content/creatorEducation/load.ts');
  const PAGE_SOURCE = readSource('src/pages/CreatorEducationPage.tsx');

  it('uses literal import() per delivery language (never a template merge)', () => {
    for (const lang of ['pt', 'en', 'fr', 'es', 'sw'] as const) {
      expect(LOAD_SOURCE).toContain(`import('./${lang}')`);
    }
    expect(LOAD_SOURCE).not.toMatch(/import\(`\.\/\$\{/);
  });

  it('the page awaits loadCreatorEducationGuide instead of the eager aggregate', () => {
    expect(PAGE_SOURCE).toContain('loadCreatorEducationGuide');
    expect(PAGE_SOURCE).not.toMatch(/CREATOR_EDUCATION\[/);
  });
});

describe('Panfilo guide loads one language pack at a time', () => {
  const LOAD_SOURCE = readSource('src/content/panfiloGuide/load.ts');
  const PAGE_SOURCE = readSource('src/pages/PanfiloGuidePage.tsx');

  it('uses literal import() per delivery language (never a template merge)', () => {
    for (const lang of ['pt', 'en', 'fr', 'es', 'sw'] as const) {
      expect(LOAD_SOURCE).toContain(`import('./${lang}')`);
    }
    expect(LOAD_SOURCE).not.toMatch(/import\(`\.\/\$\{/);
  });

  it('the page awaits loadPanfiloGuide instead of the eager aggregate', () => {
    expect(PAGE_SOURCE).toContain('loadPanfiloGuide');
    expect(PAGE_SOURCE).not.toMatch(/PANFILO_GUIDE\[/);
  });
});

describe('only the active language dictionary is on the critical path', () => {
  const LOAD_LOCALE_SOURCE = readSource('src/lib/i18n/loadLocale.ts');
  // The social bootstrap moved out of src/main.tsx (now a host router that picks HIMMIH or
  // HIMMIH Ads before any app code loads) into src/socialMain.tsx.
  const MAIN_SOURCE = readSource('src/socialMain.tsx');
  const LANGUAGE_CONTEXT_SOURCE = readSource('src/lib/LanguageContext.tsx');

  it('no manual chunk merges the locales back together', () => {
    const manualChunksStart = VITE_CONFIG_SOURCE.indexOf('manualChunks: {');
    const manualChunksEnd = VITE_CONFIG_SOURCE.indexOf('},', manualChunksStart);
    // Comment lines are stripped before asserting: the block carries a note
    // explaining WHY the locales must not be listed here, and a bare substring
    // check would match that prose and fail on the explanation itself.
    const block = VITE_CONFIG_SOURCE
      .slice(manualChunksStart, manualChunksEnd)
      .split(/\r?\n/)
      .filter((line) => !line.trim().startsWith('//'))
      .join('\n');

    // Naming any locale here would collapse the four chunks into one and
    // silently restore the original problem.
    expect(block).not.toContain("'i18n':");
    expect(block).not.toContain('LanguageContext');
    expect(block).not.toContain('locales');
  });

  it('each locale is reached by a statically analysable import(), so Rollup can split them', () => {
    // A computed specifier — import(`./locales/${lang}`) — makes Vite collapse
    // every dictionary into one chunk. Importers must stay literal per id.
    for (const lang of SUPPORTED_LANGUAGES) {
      expect(LOAD_LOCALE_SOURCE).toContain(`import('./locales/${lang}')`);
    }
    expect(LOAD_LOCALE_SOURCE).not.toMatch(/import\(`\.\/locales\/\$\{/);
  });

  it('the dictionary is no longer inlined in LanguageContext.tsx', () => {
    expect(LANGUAGE_CONTEXT_SOURCE).not.toMatch(/const translations = \{/);
    // A single key from the old inline dictionary, as a canary against a revert.
    expect(LANGUAGE_CONTEXT_SOURCE).not.toContain('analyzeSituation:');
  });

  it('the social bootstrap resolves the active locale before the first render', () => {
    // Rendering before the dictionary lands would paint empty strings and then
    // repaint — the flash of untranslated content this ordering prevents.
    expect(MAIN_SOURCE).toContain('loadLocale(resolveInitialLanguage())');
    const loadIndex = MAIN_SOURCE.indexOf('loadLocale(resolveInitialLanguage())');
    const renderIndex = MAIN_SOURCE.indexOf('createRoot(');
    expect(loadIndex).toBeGreaterThan(-1);
    expect(renderIndex).toBeGreaterThan(loadIndex);
  });

  it('react-vendor and motion stay in their own existing chunks (no regression)', () => {
    const manualChunksStart = VITE_CONFIG_SOURCE.indexOf('manualChunks: {');
    const manualChunksEnd = VITE_CONFIG_SOURCE.indexOf('},', manualChunksStart);
    const block = VITE_CONFIG_SOURCE.slice(manualChunksStart, manualChunksEnd);
    expect(block).toMatch(/'react-vendor':\s*\['react', 'react-dom', 'react-router-dom'\]/);
    expect(block).toMatch(/'motion':\s*\['motion'\]/);
  });
});

describe('framer-motion was fully consolidated onto motion (Phase 8)', () => {
  it('is not a dependency any more', () => {
    const packageJson = JSON.parse(readSource('package.json'));
    expect(packageJson.dependencies).not.toHaveProperty('framer-motion');
    expect(packageJson.devDependencies ?? {}).not.toHaveProperty('framer-motion');
  });

  it('no source file imports it any more', () => {
    const srcDir = path.join(process.cwd(), 'src');
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        // Excludes this test file itself, whose source necessarily contains
        // the literal strings being searched for.
        else if (/\.tsx?$/.test(entry.name) && !entry.name.endsWith('.test.ts')) {
          const contents = readSource(full);
          if (contents.includes("from 'framer-motion'") || contents.includes('from "framer-motion"')) {
            offenders.push(full);
          }
        }
      }
    };
    walk(srcDir);
    expect(offenders).toEqual([]);
  });
});

describe('the bundle visualizer is opt-in only', () => {
  it('is gated behind ANALYZE=true and never runs in a normal build', () => {
    expect(VITE_CONFIG_SOURCE).toContain("process.env.ANALYZE === 'true'");
  });

  it('writes into dist/, which is fully gitignored', () => {
    const gitignore = readSource('.gitignore');
    expect(gitignore.split(/\r?\n/)).toContain('dist/');
    expect(VITE_CONFIG_SOURCE).toContain("filename: 'dist/bundle-stats.html'");
  });
});
