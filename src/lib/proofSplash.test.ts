// @vitest-environment jsdom
/**
 * PROOF_SPLASH Tests A–D — automated locks (owner gate before merge).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BOOT_SPLASH_SESSION_KEY,
  BOOT_SPLASH_SESSION_VALUE,
  BOOT_SPLASH_SUPPRESS_ONCE_KEY,
  suppressBootSplashOnce,
} from './bootSplashSession';
import {
  completeNavigationOnNewVersion,
  markDeployUpdateAvailable,
  mayIdleAutoReloadNow,
  resetDeployFreshnessForTests,
  setLastActivityForTests,
  IDLE_AUTO_RELOAD_MS,
} from './deployFreshness';

const ROOT = join(__dirname, '../..');
function read(rel: string): string {
  return readFileSync(join(ROOT, rel), 'utf8');
}

describe('PROOF_SPLASH Test A — deploy while browsing → toast, no reload', () => {
  beforeEach(() => {
    resetDeployFreshnessForTests();
  });

  it('completeNavigationOnNewVersion never reloads', () => {
    markDeployUpdateAvailable();
    expect(completeNavigationOnNewVersion()).toBe(true);
    const body = read('src/lib/deployFreshness.ts');
    const fn = body.slice(body.indexOf('export function completeNavigationOnNewVersion'));
    const slice = fn.slice(0, fn.indexOf('export function resetDeployFreshnessForTests'));
    expect(slice).not.toMatch(/page\.reload\(|location\.reload/);
  });

  it('UpdateAvailableBanner copy is Nova versão + Atualizar, sticky under the site navbar', () => {
    const banner = read('src/components/UpdateAvailableBanner.tsx');
    expect(banner).toContain('Nova versão disponível');
    expect(banner).toContain('Atualizar');
    expect(banner).toContain('data-testid="update-available-banner"');
    // In-flow sticky under `.site-navbar`, never a fixed strip under the status bar.
    expect(banner).toContain('sticky');
    expect(banner).toContain('top-[calc(2rem+env(safe-area-inset-top,0px))]');
    expect(banner).not.toMatch(/fixed inset-x-0/);
    expect(banner).toContain('performAppUpdate');
    expect(banner).toContain('data-updating');
    const app = read('src/App.tsx');
    expect(app).toMatch(/UpdateAvailableBanner/);
    // Banners live inside Layout `<main>`, not at the App root above the router.
    const appRoot = app.slice(app.indexOf('export default function App'));
    expect(appRoot).not.toMatch(/<UpdateAvailableBanner/);
    expect(appRoot).not.toMatch(/<OfflineIndicator/);
  });
});


describe('PROOF_SPLASH Test B — Atualizar reload suppresses splash, same URL', () => {
  afterEach(() => {
    sessionStorage.clear();
  });

  it('suppress sets shown + suppress-once before reload helper', () => {
    suppressBootSplashOnce();
    expect(sessionStorage.getItem(BOOT_SPLASH_SESSION_KEY)).toBe(BOOT_SPLASH_SESSION_VALUE);
    expect(sessionStorage.getItem(BOOT_SPLASH_SUPPRESS_ONCE_KEY)).toBe('1');
    const deploy = read('src/lib/deployFreshness.ts');
    expect(deploy).toContain('export function applyDeployUpdate');
    expect(deploy).toContain('reloadWithoutBootSplash');
    // location.reload keeps the current URL — never navigates to Feed top.
    expect(deploy).toMatch(/reloadWithoutBootSplash\(\)/);
  });
});

describe('PROOF_SPLASH Test C — kill + reopen shows splash once', () => {
  it('boot-splash.js shows when sessionStorage empty; safety ceiling 20s (Home holds for ≥2 posts)', () => {
    const js = read('public/boot-splash.js');
    expect(js).toContain("sessionStorage.setItem('bootSplashSession', 'shown')");
    expect(js).toContain('20000');
    expect(js).not.toMatch(/\}, 1500\);/);
    expect(js).toContain("getItem('bootSplashSession') === 'shown'");
    // Kill clears sessionStorage — empty → show path (data-standalone-boot).
    expect(js).toContain("setAttribute('data-standalone-boot', '1')");
  });
});

describe('PROOF_SPLASH Test D — F5 mid-session skips splash', () => {
  it('boot-splash.js skips when bootSplashSession=shown (same session)', () => {
    const js = read('public/boot-splash.js');
    expect(js).toMatch(/if \(sessionStorage\.getItem\('bootSplashSession'\) === 'shown'\)/);
    expect(js).toContain('skipSplash');
    // Instant remove / no data-standalone-boot — not animated.
    expect(js).toMatch(/if \(skipSplash\)[\s\S]*hidden\.remove\(\)/);
  });
});

describe('PROOF_SPLASH — idle auto-reload exception + shell allowlists', () => {
  beforeEach(() => {
    resetDeployFreshnessForTests();
    markDeployUpdateAvailable();
  });

  it('idle exception requires ≥5 min + scrollY=0 + no modal + no playing video', () => {
    expect(IDLE_AUTO_RELOAD_MS).toBe(5 * 60 * 1000);
    setLastActivityForTests(Date.now());
    expect(mayIdleAutoReloadNow()).toBe(false);
    setLastActivityForTests(Date.now() - IDLE_AUTO_RELOAD_MS - 1);
    Object.defineProperty(window, 'scrollY', { value: 0, configurable: true });
    expect(mayIdleAutoReloadNow()).toBe(true);
    Object.defineProperty(window, 'scrollY', { value: 120, configurable: true });
    expect(mayIdleAutoReloadNow()).toBe(false);
  });

  it('allowlists name the exact files', () => {
    // Exact allowlist files (owner condition 3):
    expect(read('src/ads/shellIsolation.test.ts')).toContain("'src/lib/bootSplashSession.ts'");
    expect(read('src/business/shellIsolation.test.ts')).toContain("'src/lib/bootSplashSession.ts'");
  });
});
