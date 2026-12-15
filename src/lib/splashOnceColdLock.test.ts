import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  BOOT_SPLASH_SESSION_KEY,
  BOOT_SPLASH_SESSION_VALUE,
  BOOT_SPLASH_SUPPRESS_ONCE_KEY,
} from './bootSplashSession';

/**
 * Splash must appear only on cold start (owner, 2026-12-10).
 * Mid-session must never force-reload; Atualizar suppresses splash.
 */
const ROOT = join(__dirname, '../..');

function read(rel: string): string {
  return readFileSync(join(ROOT, rel), 'utf8');
}

describe('splash once on cold start — locks', () => {
  it('boot-splash.js and bootSplashSession share the same sessionStorage keys (never localStorage)', () => {
    const js = read('public/boot-splash.js');
    expect(js).toContain(`'${BOOT_SPLASH_SESSION_KEY}'`);
    expect(js).toContain(`'${BOOT_SPLASH_SESSION_VALUE}'`);
    expect(js).toContain(`'${BOOT_SPLASH_SUPPRESS_ONCE_KEY}'`);
    expect(js).toMatch(/skipSplash/);
    expect(js).toContain('20000');
    expect(js).not.toMatch(/\}, 1500\);/);
    expect(js).not.toMatch(/localStorage\.setItem\('bootSplash/);
  });

  it('keeps the airplane mark and pink canvas, without a bottom brand strip', () => {
    const html = read('index.html');
    expect(html).toContain('src="/icons/himmih-splash-mark.png"');
    expect(html).toContain('href="/icons/himmih-splash-mark.png"');
    expect(html).not.toContain('<p>HIMMIH TRIP</p>');
    expect(html).toMatch(/boot-splash-dots[\s\S]*?<span><\/span><span><\/span><span><\/span><span><\/span>/);
    expect(html).toContain('background: #FDE7F0');
  });

  it('native hold never firstPaints on arm; dismiss clears canvas only after fade', () => {
    const splash = read('src/lib/bootSplash.ts');
    expect(splash).toContain('nativeHold');
    expect(splash).toContain('dismissSplashLayers');
    expect(splash).toContain('BOOT_SPLASH_FADE_MS');
    // clearSplashCanvasPaint must not run before the fade timeout in dismissSplashLayers.
    const dismiss = splash.slice(splash.indexOf('function dismissSplashLayers'));
    const body = dismiss.slice(0, dismiss.indexOf('export function hideBootSplash'));
    expect(body).toMatch(/setTimeout\(\(\) => \{[\s\S]*clearSplashCanvasPaint\(\)/);
    expect(body).not.toMatch(/clearSplashCanvasPaint\(\);\s*el\.classList\.add/);
  });

  it('completeNavigationOnNewVersion never calls location.reload / page.reload', () => {
    const deploy = read('src/lib/deployFreshness.ts');
    const fn = deploy.slice(deploy.indexOf('export function completeNavigationOnNewVersion'));
    const body = fn.slice(0, fn.indexOf('export function resetDeployFreshnessForTests'));
    expect(body).not.toContain('page.reload(');
    expect(body).not.toContain('location.reload');
    expect(body).toContain('notifyUpdateListeners');
  });

  it('chunk recovery lazy-retries first, then signals the update pill — never full-reloads', () => {
    const chunk = read('src/lib/chunkRecovery.ts');
    expect(chunk).toContain('DEPLOY_UPDATE_EVENT');
    expect(chunk).toContain('preventDefault');
    expect(chunk).toContain('tryLazyRetryChunk');
    expect(chunk).toContain('moduleUrlFromPreloadError');
    expect(chunk).not.toContain('location.reload');
    expect(chunk).not.toContain('reloadWithoutBootSplash');
  });

  it('Atualizar paths suppress the airplane splash first', () => {
    const deploy = read('src/lib/deployFreshness.ts');
    expect(deploy).toContain('applyDeployUpdate');
    expect(deploy).toContain('reloadWithoutBootSplash');
    expect(deploy).toMatch(/reload:\s*\(\)\s*=>\s*\{[\s\S]*suppressBootSplashOnce\(\);[\s\S]*window\.location\.reload\(\)/);

    const sw = read('src/lib/serviceWorker.ts');
    expect(sw).toContain('reloadWithoutBootSplash');

    const err = read('src/components/ErrorBoundary.tsx');
    expect(err).toContain('reloadWithoutBootSplash');

    const banner = read('src/components/UpdateAvailableBanner.tsx');
    expect(banner).toContain('performAppUpdate');
    expect(banner).toContain('isAppUpdateAvailable');
    const appUpdate = read('src/lib/appUpdate.ts');
    expect(appUpdate).toContain('applyUpdate');
    expect(appUpdate).toContain('reloadWithoutBootSplash');
    expect(appUpdate).toContain('clearOwnedUpdateCaches');
  });


  it('shell isolation allowlists bootSplashSession for Ads and Business', () => {
    const ads = read('src/ads/shellIsolation.test.ts');
    const biz = read('src/business/shellIsolation.test.ts');
    expect(ads).toContain("'src/lib/bootSplashSession.ts'");
    expect(biz).toContain("'src/lib/bootSplashSession.ts'");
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
