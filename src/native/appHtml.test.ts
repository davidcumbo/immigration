import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { APP_CONTENT_SECURITY_POLICY, transformAppHtml } from '../../vite/appHtml';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const INDEX_HTML = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

function directives(policy: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const directive of policy.split(';')) {
    const [name, ...sources] = directive.trim().split(/\s+/);
    if (name) out.set(name, sources);
  }
  return out;
}

/** worker/index.ts's CONTENT_SECURITY_POLICY array, read from the source. */
function sitePolicy(): Map<string, string[]> {
  const source = fs.readFileSync(path.join(ROOT, 'worker/index.ts'), 'utf8');
  const start = source.indexOf('const CONTENT_SECURITY_POLICY = [');
  const end = source.indexOf('].join("; ");', start);
  expect(start).toBeGreaterThan(0);
  expect(end).toBeGreaterThan(start);
  const lines = [...source.slice(start, end).matchAll(/^\s*"([^"]+)",\s*$/gm)].map((m) => m[1]);
  expect(lines.length).toBeGreaterThan(10);
  return directives(lines.join('; '));
}

describe('the app document', () => {
  const html = transformAppHtml(INDEX_HTML);

  it('keeps what the app needs: charset first, then the policy, the viewport, the root and the entry', () => {
    const head = html.indexOf('<head>');
    const charset = html.indexOf('<meta charset="UTF-8" />');
    const csp = html.indexOf('<meta http-equiv="Content-Security-Policy"');
    expect(head).toBeGreaterThan(0);
    expect(charset).toBeGreaterThan(head);
    expect(csp).toBeGreaterThan(charset);
    // Nothing but whitespace between the charset and the policy: a meta policy governs only what follows it.
    expect(html.slice(charset + '<meta charset="UTF-8" />'.length, csp).trim()).toBe('');
    expect(html).toContain('<meta name="viewport"');
    expect(html).toContain('<div id="root"></div>');
    expect(html).toContain('<script type="module" src="/src/main.tsx"></script>');
    expect(html).toContain('<title>');
    // UI Inter is self-hosted via the CSS bundle — no Google Fonts preconnect.
    expect(html).not.toContain('rel="preconnect" href="https://fonts.googleapis.com"');
    expect(html).not.toContain('rel="preconnect" href="https://fonts.gstatic.com"');
    expect(html).toContain(`content="${APP_CONTENT_SECURITY_POLICY}"`);
  });

  it('carries nothing the phone has no use for', () => {
    for (const absent of [
      'boot-splash', 'boot-recovery', 'himmih-splash-mark', 'rel="manifest"', 'rel="canonical"', 'rel="icon"', 'apple-touch-icon',
      'application/ld+json', 'og:', 'twitter:', 'name="robots"', 'mobile-web-app-capable', '<!--', '/src/assets/images/himmih-icon-hd.png',
    ]) {
      expect(html, absent).not.toContain(absent);
    }
    expect(html).not.toMatch(/<style>/);
  });

  it('refuses an index.html whose charset is not where the policy must follow', () => {
    expect(() => transformAppHtml('<html><head><title>x</title></head></html>')).toThrow(/charset/);
  });
});

describe('the app policy against the site policy (worker/index.ts)', () => {
  const app = directives(APP_CONTENT_SECURITY_POLICY);
  const site = sitePolicy();

  it('names every host the site names, for every directive the phone enforces', () => {
    for (const [name, sources] of site) {
      if (name === 'frame-ancestors' || name === 'upgrade-insecure-requests') continue;
      const ours = app.get(name);
      expect(ours, `${name} is missing from the app policy`).toBeDefined();
      for (const source of sources) {
        expect(ours, `${name}: ${source} is in the site policy but not the app's`).toContain(source);
      }
    }
  });

  it("names the site wherever 'self' used to mean it, and nothing a meta cannot carry", () => {
    for (const name of ['img-src', 'media-src', 'connect-src', 'frame-src']) {
      expect(app.get(name)).toContain('https://immitrip.com');
      expect(app.get(name)).toContain('https://www.immitrip.com');
    }
    expect(app.get('connect-src')).toContain('wss://immitrip.com');
    expect(app.has('frame-ancestors')).toBe(false);
    expect(app.has('upgrade-insecure-requests')).toBe(false);
    expect(app.get('script-src')).not.toContain("'unsafe-inline'");
    expect(app.get('script-src')).not.toContain("'unsafe-eval'");
    expect(app.get('object-src')).toEqual(["'none'"]);
  });
});
