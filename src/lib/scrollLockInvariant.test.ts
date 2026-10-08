import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';

/**
 * The scroll lock has ONE implementation (src/lib/scrollLock.ts). Before 2026-10-08 fourteen
 * dialogs, sheets and viewers each saved and restored `document.body.style.overflow`; with two
 * open at once the restores ran out of order and the page stayed frozen until the app was
 * reopened. This test refuses the pattern coming back anywhere under src/.
 */
const ROOT = path.resolve(__dirname, '..', '..');
const SRC = path.join(ROOT, 'src');
const LOCK_MODULE = path.join(SRC, 'lib', 'scrollLock.ts');

function* sourceFiles(dir: string): Generator<string> {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === 'test') continue;
      yield* sourceFiles(full);
    } else if (/\.(ts|tsx)$/.test(entry.name) && !/\.test\.(ts|tsx)$/.test(entry.name)) {
      yield full;
    }
  }
}

const FORBIDDEN = [
  { name: 'inline overflow write on <body>/<html>', pattern: /document\.(?:body|documentElement)\.style\.overflow\s*=/ },
  { name: 'inline overflow write through a style property set', pattern: /\.style\.setProperty\(\s*['"]overflow['"]/ },
  { name: 'a hand-rolled lock attribute', pattern: /setAttribute\(\s*['"]data-scroll-locked['"]/ },
  { name: 'a CSS class that freezes the body', pattern: /classList\.(?:add|toggle)\(\s*['"](?:overflow-hidden|no-scroll|scroll-locked)['"]/ },
];

describe('the scroll lock has exactly one implementation', () => {
  it('no file under src/ writes the body overflow or a lock attribute itself', () => {
    const offenders: string[] = [];
    for (const file of sourceFiles(SRC)) {
      if (path.resolve(file) === LOCK_MODULE) continue;
      const source = fs.readFileSync(file, 'utf8');
      for (const { name, pattern } of FORBIDDEN) {
        if (pattern.test(source)) offenders.push(`${path.relative(ROOT, file).replace(/\\/g, '/')}: ${name}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('every surface that used to lock the page now holds the counted lock', () => {
    const sites = [
      'src/components/ui/Modal.tsx',
      'src/components/ui/PageFilters.tsx',
      'src/components/menu/ControlCenter.tsx',
      'src/components/shorts/ShortViewerModal.tsx',
      'src/components/shorts/ShortPathDrawer.tsx',
      'src/components/NewsPreviewModal.tsx',
      'src/components/ComplianceGate.tsx',
      'src/pages/EducationPage.tsx',
      'src/pages/MyJourneyPage.tsx',
      'src/pages/ChatGroupPage.tsx',
      'src/components/journey/JourneyPrepTab.tsx',
      'src/components/Stories.tsx',
      'src/components/TurismoStories.tsx',
    ];
    for (const site of sites) expect(readSource(site), site).toMatch(/useScrollLock\(/);
    for (const shell of ['src/business/ui.tsx', 'src/ads/ui.tsx']) expect(readSource(shell), shell).toMatch(/acquireScrollLock\(/);
  });

  it('a lock effect never depends on an onClose callback — only on whether the surface is open', () => {
    // A lock keyed on an inline arrow re-ran on every parent render; two such effects in one
    // commit swapped their "previous" values and left the page frozen after a normal close.
    for (const site of ['src/components/ui/Modal.tsx', 'src/components/shorts/ShortViewerModal.tsx', 'src/components/shorts/ShortPathDrawer.tsx', 'src/components/NewsPreviewModal.tsx', 'src/components/menu/ControlCenter.tsx']) {
      const source = readSource(site);
      const lockCall = /useScrollLock\(([^)]*)\)/.exec(source)?.[1] ?? '';
      expect(lockCall, site).not.toMatch(/onClose/);
    }
  });

  it('the route-change sweep and the guard are wired', () => {
    expect(readSource('src/components/RouteScrollRestoration.tsx')).toContain('releaseOrphanScrollLocks()');
    expect(readSource('src/socialMain.tsx')).toContain('installScrollLockGuard(');
  });

  it('a dialog hosted above the routes closes on navigation, and the messages dock is not a dialog', () => {
    const host = readSource('src/components/saved/SaveToCollectionHost.tsx');
    expect(host).toContain('useLocation()');
    expect(host).toMatch(/setSheetItem\(null\);\s*\}, \[pathname\]\)/);
    const dock = readSource('src/components/DesktopMessagesDock.tsx');
    expect(dock).toContain('role="complementary"');
    expect(dock).not.toContain('role="dialog"');
    expect(dock).not.toMatch(/hidden[^'"]*md:flex/);
  });
});
