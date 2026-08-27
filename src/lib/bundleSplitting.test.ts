import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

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

const APP_SOURCE = fs.readFileSync(path.join(process.cwd(), 'src/App.tsx'), 'utf8');
const NAV_SOURCE = fs.readFileSync(path.join(process.cwd(), 'src/components/Navigation.tsx'), 'utf8');
const VITE_CONFIG_SOURCE = fs.readFileSync(path.join(process.cwd(), 'vite.config.ts'), 'utf8');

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
  it('no page component other than Feed is imported eagerly at the top of App.tsx', () => {
    // Only Feed (the Home component) may be a plain, non-lazy import from `./pages/` or
    // `./components/` — every other route-level page must go through lazy().
    const importBlock = APP_SOURCE.slice(0, APP_SOURCE.indexOf('export default'));
    const eagerPageImports = Array.from(
      importBlock.matchAll(/^import \{[^}]*\} from '\.\/(pages|components)\/(\w+)';/gm)
    ).map((m) => m[2]);
    expect(eagerPageImports).not.toContain('DeactivatedPage');
    expect(eagerPageImports).not.toContain('CompleteProfilePage');
  });
});

describe('high-probability next-navigation prefetching', () => {
  it("App.tsx's lazy() calls for Shorts/Specialists/Blog/Events reuse the shared importers", () => {
    expect(APP_SOURCE).toContain("import { routeImporters } from './lib/routePrefetch';");
    expect(APP_SOURCE).toMatch(/const SpecialistsPage = lazy\(routeImporters\['\/specialists'\]\)/);
    expect(APP_SOURCE).toMatch(/const EventsPage = lazy\(routeImporters\['\/eventos'\]\)/);
    expect(APP_SOURCE).toMatch(/const BlogPage = lazy\(routeImporters\['\/blog'\]\)/);
    expect(APP_SOURCE).toMatch(/const ShortsPage = lazy\(routeImporters\['\/shorts'\]\)/);
  });

  it('Navigation.tsx warms a route on hover/focus intent, not on every render', () => {
    expect(NAV_SOURCE).toContain("import { prefetchRoute, prefetchOnIdle } from '../lib/routePrefetch';");
    expect(NAV_SOURCE).toMatch(/onMouseEnter=\{\(\) => prefetchRoute\(item\.path\)\}/);
    expect(NAV_SOURCE).toMatch(/onFocus=\{\(\) => prefetchRoute\(item\.path\)\}/);
  });

  it('Navigation.tsx schedules the idle warm-up once per mount, not per render', () => {
    const effectStart = NAV_SOURCE.indexOf('prefetchOnIdle();');
    expect(effectStart, 'prefetchOnIdle() call not found').toBeGreaterThan(-1);
    const surrounding = NAV_SOURCE.slice(effectStart - 60, effectStart + 40);
    expect(surrounding).toMatch(/useEffect\(\(\) => \{[\s\S]*prefetchOnIdle\(\);[\s\S]*\}, \[\]\)/);
  });
});

describe('the i18n dictionary is its own chunk, not merged into the entry', () => {
  it('vite.config.ts gives LanguageContext.tsx a dedicated manual chunk', () => {
    const manualChunksStart = VITE_CONFIG_SOURCE.indexOf('manualChunks: {');
    const manualChunksEnd = VITE_CONFIG_SOURCE.indexOf('},', manualChunksStart);
    const block = VITE_CONFIG_SOURCE.slice(manualChunksStart, manualChunksEnd);
    expect(block).toContain("'i18n':");
    expect(block).toContain('LanguageContext.tsx');
  });

  it('react-vendor and motion stay in their own existing chunks (no regression)', () => {
    const manualChunksStart = VITE_CONFIG_SOURCE.indexOf('manualChunks: {');
    const manualChunksEnd = VITE_CONFIG_SOURCE.indexOf('},', manualChunksStart);
    const block = VITE_CONFIG_SOURCE.slice(manualChunksStart, manualChunksEnd);
    expect(block).toMatch(/'react-vendor':\s*\['react', 'react-dom', 'react-router-dom'\]/);
    expect(block).toMatch(/'motion':\s*\['framer-motion', 'motion'\]/);
  });
});

describe('the bundle visualizer is opt-in only', () => {
  it('is gated behind ANALYZE=true and never runs in a normal build', () => {
    expect(VITE_CONFIG_SOURCE).toContain("process.env.ANALYZE === 'true'");
  });

  it('writes into dist/, which is fully gitignored', () => {
    const gitignore = fs.readFileSync(path.join(process.cwd(), '.gitignore'), 'utf8');
    expect(gitignore.split(/\r?\n/)).toContain('dist/');
    expect(VITE_CONFIG_SOURCE).toContain("filename: 'dist/bundle-stats.html'");
  });
});
