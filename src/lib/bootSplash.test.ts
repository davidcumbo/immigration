// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hideBootSplash } from './bootSplash';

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
  it('shows the header mark and the name HIMMIH TRIP', () => {
    const splash = /<div id="boot-splash"[^>]*>([\s\S]*?)<\/div>/.exec(html)?.[1] ?? '';
    expect(splash).toContain('src="/src/assets/images/himmih-icon-hd.png"');
    expect(splash).toContain('<p>HIMMIH TRIP</p>');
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
    delete document.documentElement.dataset.theme;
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
  it('shows the screen only for a home-screen launch, and never longer than 8 s', () => {
    run(false);
    expect(document.documentElement.hasAttribute('data-standalone-boot')).toBe(false);
    run(true);
    expect(document.documentElement.getAttribute('data-standalone-boot')).toBe('1');
    vi.advanceTimersByTime(8000);
    expect(document.getElementById('boot-splash')).toBeNull();
  });
  it('is faded out and removed once the app has painted', () => {
    run(true);
    hideBootSplash();
    expect(document.getElementById('boot-splash')?.classList.contains('boot-splash-hidden')).toBe(true);
    vi.advanceTimersByTime(250);
    expect(document.getElementById('boot-splash')).toBeNull();
  });
});
