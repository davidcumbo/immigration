import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  BOOT_SPLASH_SHOWN_KEY,
  BOOT_SPLASH_SUPPRESS_ONCE_KEY,
} from './bootSplashSession';

/**
 * Splash must appear only on cold start (owner, 2026-12-10).
 * Mid-session document reloads must set the suppress token first.
 */
const ROOT = join(__dirname, '../..');

function read(rel: string): string {
  return readFileSync(join(ROOT, rel), 'utf8');
}

describe('splash once on cold start — locks', () => {
  it('boot-splash.js and bootSplashSession share the same storage keys', () => {
    const js = read('public/boot-splash.js');
    expect(js).toContain(`'${BOOT_SPLASH_SHOWN_KEY}'`);
    expect(js).toContain(`'${BOOT_SPLASH_SUPPRESS_ONCE_KEY}'`);
    expect(js).toMatch(/skipSplash/);
  });

  it('does not redesign the splash markup or pink canvas', () => {
    const html = read('index.html');
    expect(html).toContain('src="/src/assets/images/himmih-icon-hd.png"');
    expect(html).toContain('<p>HIMMIH TRIP</p>');
    expect(html).toMatch(/boot-splash-dots[\s\S]*?<span><\/span><span><\/span><span><\/span><span><\/span>/);
    expect(html).toContain('background: #FDE7F0');
  });

  it('every intentional full reload suppresses the airplane splash first', () => {
    const deploy = read('src/lib/deployFreshness.ts');
    expect(deploy).toContain('suppressBootSplashOnce');
    expect(deploy).toMatch(/reload:\s*\(\)\s*=>\s*\{[\s\S]*suppressBootSplashOnce\(\);[\s\S]*window\.location\.reload\(\)/);

    const chunk = read('src/lib/chunkRecovery.ts');
    expect(chunk).toContain('reloadWithoutBootSplash');
    expect(chunk).not.toMatch(/sessionStorage\.setItem\(CHUNK_RELOAD_KEY[\s\S]{0,80}window\.location\.reload\(\)/);

    const sw = read('src/lib/serviceWorker.ts');
    expect(sw).toContain('reloadWithoutBootSplash');

    const err = read('src/components/ErrorBoundary.tsx');
    expect(err).toContain('reloadWithoutBootSplash');
    expect(err).not.toMatch(/onClick=\{\(\)\s*=>\s*window\.location\.reload\(\)\}/);
  });

  it('armBootSplashUntilHomeReady refuses a second show in-session', () => {
    const splash = read('src/lib/bootSplash.ts');
    expect(splash).toContain('hasShownSplashRef');
    expect(splash).toContain('splashAlreadyShownThisSession');
    expect(splash).toContain('noteSplashConsumed');
  });

  it('AuthContext never flips sessionLoading back to true after boot', () => {
    const auth = read('src/lib/AuthContext.tsx');
    const sets = [...auth.matchAll(/setSessionLoading\(([^)]*)\)/g)].map((m) => m[1].trim());
    expect(sets.length).toBeGreaterThan(0);
    expect(sets.every((arg) => arg === 'false')).toBe(true);
  });
});
