// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BOOT_SPLASH_MIN_FEED_ITEMS, hideBootSplash } from './bootSplash';
import {
  BOOT_SPLASH_SESSION_KEY,
  BOOT_SPLASH_SESSION_VALUE,
  BOOT_SPLASH_SUPPRESS_ONCE_KEY,
  markBootSplashShown,
  suppressBootSplashOnce,
} from './bootSplashSession';

const html = readFileSync(resolve(__dirname, '../../index.html'), 'utf8');
const switchScript = readFileSync(resolve(__dirname, '../../public/boot-splash.js'), 'utf8');
const headers = readFileSync(resolve(__dirname, '../../public/_headers'), 'utf8');

describe('index.html launch screen', () => {
  it('has no executable inline script, which the CSP (no unsafe-inline) would block', () => {
    const inline = [...html.matchAll(/<script(?![^>]*\bsrc=)([^>]*)>/g)]
      .filter(([, attrs]) => !/type="application\/ld\+json"/.test(attrs));
    expect(inline).toEqual([]);
    expect(headers).toMatch(/script-src 'self'(?![^;]*unsafe-inline)/);
  });
  it('loads the switch after the theme-color tag it updates and before the body paints', () => {
    const meta = html.indexOf('<meta name="theme-color"');
    const script = html.indexOf('<script src="/boot-splash.js"></script>');
    expect(meta).toBeGreaterThan(-1);
    expect(script).toBeGreaterThan(meta);
    expect(script).toBeLessThan(html.search(/^\s*<body>/m));
    expect(headers).toMatch(/\/boot-splash\.js\n\s+Cache-Control: public, max-age=0, must-revalidate/);
  });
  it('shows the header mark and four bouncing dots while waiting — no bottom brand strip', () => {
    expect(html).toContain('boot-splash-mark');
    expect(html).toContain('href="/icons/himmih-splash-mark.png"');
    expect(html).toContain('src="/icons/himmih-splash-mark.png"');
    expect(html).toContain('rel="preload"');
    expect(html).toContain('boot-splash-dots');
    expect(html).toContain('#boot-splash[data-boot-waiting] .boot-splash-dots');
    expect(html).toContain('@keyframes boot-splash-dot');
    expect(html).toMatch(/boot-splash-dots[\s\S]*?<span><\/span><span><\/span><span><\/span><span><\/span>/);
    // Full-bleed like /compose: no foot brand strip, no progress bar leftovers.
    expect(html).not.toContain('<p>HIMMIH TRIP</p>');
    expect(html).not.toMatch(/#boot-splash p\s*\{/);
    expect(html).toMatch(/html\[data-standalone-boot\] #boot-splash[\s\S]*?min-height:\s*100svh/);
    expect(html).toMatch(/html\[data-standalone-boot\] #boot-splash[\s\S]*?box-shadow:\s*0 100px 0 100px #000000/);
    // Mark stays still (flex centre, no absolute translate); dots stay small.
    expect(html).toMatch(/#boot-splash \.boot-splash-mark \{[\s\S]*?transform:\s*none/);
    expect(html).not.toMatch(/#boot-splash \.boot-splash-mark \{[\s\S]*?translate\(-50%/);
    expect(html).toMatch(/#boot-splash \.boot-splash-dots span \{[\s\S]*?width:\s*7px/);
    expect(html).toMatch(/translateY\(-3px\)/);
    expect(html).not.toContain('boot-splash-progress');
    expect(html).not.toContain('boot-splash-passport');
    expect(html).not.toContain('boot-splash-passport-fan.js');
  });
});

describe('public/boot-splash.js', () => {
  const run = (standalone: boolean) => {
    vi.stubGlobal('matchMedia', () => ({ matches: standalone }));
    new Function(switchScript)();
  };
  beforeEach(() => {
    vi.useFakeTimers();
    document.head.innerHTML = '<meta name="theme-color" content="#000000">';
    document.body.innerHTML = '<div id="boot-splash"></div>';
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    localStorage.clear();
    sessionStorage.clear();
    delete document.documentElement.dataset.theme;
    delete document.documentElement.dataset.mode;
    document.documentElement.removeAttribute('data-standalone-boot');
  });

  it('applies the saved light theme before the first paint', () => {
    localStorage.setItem('theme', 'light');
    run(true);
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(document.querySelector('meta[name="theme-color"]')?.getAttribute('content')).toBe('#F5F5F2');
  });
  it('defaults to dark, like ThemeContext', () => {
    localStorage.setItem('theme', 'something-else');
    run(true);
    expect(document.documentElement.dataset.theme).toBe('dark');
  });
  it('shows the screen only for a home-screen launch; safety ceiling is 20s (Home dismisses sooner on ≥2 posts)', () => {
    run(false);
    expect(document.documentElement.hasAttribute('data-standalone-boot')).toBe(false);
    run(true);
    expect(document.documentElement.getAttribute('data-standalone-boot')).toBe('1');
    // Must still be up at 1.5s — otherwise the member lands on cards still painting.
    vi.advanceTimersByTime(1500);
    expect(document.getElementById('boot-splash')).not.toBeNull();
    vi.advanceTimersByTime(20000 - 1500);
    expect(document.getElementById('boot-splash')).toBeNull();
    expect(sessionStorage.getItem(BOOT_SPLASH_SESSION_KEY)).toBe(BOOT_SPLASH_SESSION_VALUE);
  });
  it('is faded out and removed once the app has painted', () => {
    run(true);
    hideBootSplash();
    expect(document.getElementById('boot-splash')?.classList.contains('boot-splash-hidden')).toBe(true);
    vi.advanceTimersByTime(250);
    expect(document.getElementById('boot-splash')).toBeNull();
  });
  it('skips the airplane splash when suppress-once was set before a mid-session reload', () => {
    sessionStorage.setItem(BOOT_SPLASH_SUPPRESS_ONCE_KEY, '1');
    run(true);
    expect(document.documentElement.hasAttribute('data-standalone-boot')).toBe(false);
    expect(sessionStorage.getItem(BOOT_SPLASH_SUPPRESS_ONCE_KEY)).toBeNull();
  });
  it('skips the airplane splash when bootSplashSession=shown (F5 / same session)', () => {
    sessionStorage.setItem(BOOT_SPLASH_SESSION_KEY, BOOT_SPLASH_SESSION_VALUE);
    run(true);
    expect(document.documentElement.hasAttribute('data-standalone-boot')).toBe(false);
  });
  it('keeps storage keys identical to bootSplashSession.ts', () => {
    expect(switchScript).toContain(`'${BOOT_SPLASH_SESSION_KEY}'`);
    expect(switchScript).toContain(`'${BOOT_SPLASH_SUPPRESS_ONCE_KEY}'`);
    expect(switchScript).toContain(`'${BOOT_SPLASH_SESSION_VALUE}'`);
    expect(switchScript).not.toMatch(/localStorage\.getItem\('bootSplash/);
  });
  it('paints html/body with the splash canvas (compose safe-area pattern)', () => {
    expect(switchScript).toContain('paintSplashCanvas');
    expect(switchScript).toContain("pink: '#FDE7F0'");
    expect(switchScript).toContain('root.style.backgroundColor = splashBg');
    expect(switchScript).toContain('document.body.style.backgroundColor = splashBg');
    localStorage.setItem('theme', 'pink');
    run(true);
    expect(document.documentElement.style.backgroundColor).toBe('rgb(253, 231, 240)');
  });
  it('arms waiting dots and starts mark decode on the first standalone frame', () => {
    expect(switchScript).toContain("setAttribute('data-boot-waiting', '1')");
    expect(switchScript).toContain('/icons/himmih-splash-mark.png');
    expect(switchScript).toContain('mark.decode');
    document.body.innerHTML = '<div id="boot-splash"></div>';
    run(true);
    expect(document.getElementById('boot-splash')?.getAttribute('data-boot-waiting')).toBe('1');
  });
});

describe('bootSplashSession mid-session reload', () => {
  afterEach(() => {
    sessionStorage.clear();
  });

  it('suppressBootSplashOnce marks shown and sets the one-shot token', () => {
    suppressBootSplashOnce();
    expect(sessionStorage.getItem(BOOT_SPLASH_SUPPRESS_ONCE_KEY)).toBe('1');
    expect(sessionStorage.getItem(BOOT_SPLASH_SESSION_KEY)).toBe(BOOT_SPLASH_SESSION_VALUE);
  });

  it('hideBootSplash persists shown so the next reload in this tab never re-arms', () => {
    document.body.innerHTML = '<div id="boot-splash"></div>';
    document.documentElement.setAttribute('data-standalone-boot', '1');
    hideBootSplash();
    expect(sessionStorage.getItem(BOOT_SPLASH_SESSION_KEY)).toBe(BOOT_SPLASH_SESSION_VALUE);
  });

  it('markBootSplashShown uses sessionStorage only (never localStorage)', () => {
    markBootSplashShown();
    expect(sessionStorage.getItem(BOOT_SPLASH_SESSION_KEY)).toBe(BOOT_SPLASH_SESSION_VALUE);
    expect(localStorage.getItem(BOOT_SPLASH_SESSION_KEY)).toBeNull();
  });
});

describe('boot splash home-feed hold', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    sessionStorage.clear();
    document.body.innerHTML = '<div id="boot-splash"><div class="boot-splash-dots"></div></div>';
    document.documentElement.setAttribute('data-standalone-boot', '1');
  });
  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = '';
    document.documentElement.removeAttribute('data-standalone-boot');
    sessionStorage.clear();
    vi.resetModules();
  });

  it(`holds until ${BOOT_SPLASH_MIN_FEED_ITEMS} posts are reported ready, then fades`, async () => {
    vi.useRealTimers();
    vi.resetModules();
    const mod = await import('./bootSplash');
    mod.armBootSplashUntilHomeReady();
    expect(mod.bootSplashHoldArmed()).toBe(true);
    expect(document.getElementById('boot-splash')?.getAttribute('data-boot-waiting')).toBe('1');
    mod.reportHomeFeedBootReady(1);
    expect(mod.bootSplashHoldArmed()).toBe(true);
    document.documentElement.style.backgroundColor = 'rgb(0, 0, 0)';
    mod.reportHomeFeedBootReady(BOOT_SPLASH_MIN_FEED_ITEMS);
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
    });
    expect(document.getElementById('boot-splash')?.classList.contains('boot-splash-hidden')).toBe(true);
    // Canvas paint must still be present during the fade — clearing it early flashes Layout.
    expect(document.documentElement.style.backgroundColor).toBe('rgb(0, 0, 0)');
    expect(mod.bootSplashHoldArmed()).toBe(false);
    expect(sessionStorage.getItem(BOOT_SPLASH_SESSION_KEY)).toBe(BOOT_SPLASH_SESSION_VALUE);
    await new Promise((r) => setTimeout(r, mod.BOOT_SPLASH_FADE_MS + 20));
    expect(document.getElementById('boot-splash')).toBeNull();
    expect(document.documentElement.style.backgroundColor).toBe('');
    expect(document.documentElement.hasAttribute('data-standalone-boot')).toBe(false);
  });

  it('releases early when the feed settles without enough posts', async () => {
    vi.resetModules();
    const mod = await import('./bootSplash');
    mod.armBootSplashUntilHomeReady();
    mod.releaseBootSplashHold();
    expect(document.getElementById('boot-splash')?.classList.contains('boot-splash-hidden')).toBe(true);
  });

  it('never re-arms after splash was already shown this session', async () => {
    vi.resetModules();
    sessionStorage.setItem(BOOT_SPLASH_SESSION_KEY, BOOT_SPLASH_SESSION_VALUE);
    const mod = await import('./bootSplash');
    mod.armBootSplashUntilHomeReady();
    expect(mod.bootSplashHoldArmed()).toBe(false);
    expect(document.getElementById('boot-splash')?.getAttribute('data-boot-waiting')).toBeNull();
  });

  it('native Capacitor (no #boot-splash) holds OS splash until Home is ready — never firstPaint on arm', async () => {
    vi.useRealTimers();
    vi.resetModules();
    const { installNativeBridge, resetNativeBridge } = await import('./nativeBridge');
    const firstPaint = vi.fn();
    installNativeBridge({ firstPaint } as never);
    document.body.innerHTML = '';
    document.documentElement.removeAttribute('data-standalone-boot');
    const mod = await import('./bootSplash');
    mod.armBootSplashUntilHomeReady();
    expect(mod.bootSplashHoldArmed()).toBe(true);
    expect(firstPaint).not.toHaveBeenCalled();
    mod.reportHomeFeedBootReady(BOOT_SPLASH_MIN_FEED_ITEMS);
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
    });
    expect(firstPaint).toHaveBeenCalledTimes(1);
    resetNativeBridge();
  });
});
