import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ADS_HOST, EXCLUDED_PATHS, EXCLUDED_PREFIXES, REWRITE_TARGET, RULE_NAME, expression, matches, rule } from './ads-entry-rewrite.mjs';

const ROOT = process.cwd();
const ads = (p, method) => matches({ host: ADS_HOST, path: p, method });

describe('Ads entry rewrite rule', () => {
  it('rewrites every Ads Manager navigation, including dynamic routes', () => {
    for (const p of ['/', '/overview', '/campaigns', '/campaigns/new', '/campaigns/2f1c6a0e-0b1e-4a4f-9f3a-8d7a2b1c0d9e',
      '/campaigns/2f1c6a0e-0b1e-4a4f-9f3a-8d7a2b1c0d9e/edit', '/ad-sets', '/ads', '/creatives', '/audiences', '/reports',
      '/billing', '/team', '/verification', '/settings', '/help', '/admin', '/get-started', '/auth/callback', '/unknown/route']) {
      expect(ads(p), p).toBe(true);
      expect(ads(p, 'HEAD'), `HEAD ${p}`).toBe(true);
    }
  });

  it('never rewrites assets, API, auth, media or Cloudflare paths', () => {
    for (const p of ['/assets/ads-2lET-KTv.js', '/assets/main-BxYLcp9S.css', '/assets/x.js.map', '/boot-recovery.js', '/favicon.png',
      '/icons/icon-192.png', '/manifest.webmanifest', '/robots.txt', '/sw.js', '/ads.html', '/index.html',
      '/api/ads/session', '/api/ads/sso/exchange', '/api/ads/session/logout', '/api/ads/rpc/ads_report', '/api/ads/billing/deposit',
      '/api/ads/creatives/upload', '/api/ads/stripe/webhook', '/api/public/config', '/api', '/media/ads/x', '/private/x',
      '/shorts-media/x', '/story-media/x', '/cdn-cgi/trace', '/.well-known/acme-challenge/token']) {
      expect(ads(p), p).toBe(false);
    }
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']) expect(ads('/campaigns', method), method).toBe(false);
  });

  it('matches only the exact Ads hostname', () => {
    for (const host of ['immitrip.com', 'www.immitrip.com', 'foo.ads.immitrip.com', 'ads.immitrip.com.evil.example', 'ads-immitrip.com',
      'xads.immitrip.com', 'immi7.pages.dev']) {
      expect(matches({ host, path: '/campaigns' }), host).toBe(false);
    }
  });

  it('excludes every Functions/Worker route Pages sends to the Worker (public/_routes.json)', () => {
    const include = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/_routes.json'), 'utf8')).include;
    for (const route of include) {
      const probe = route.replace(/\*$/, 'probe');
      expect(ads(probe), route).toBe(false);
    }
  });

  it('never shadows a static file: every public/ file has an extension or sits under an excluded prefix', () => {
    const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const full = path.join(dir, entry.name);
      return entry.isDirectory() ? walk(full) : [`/${path.relative(path.join(ROOT, 'public'), full).split(path.sep).join('/')}`];
    });
    const shadowed = walk(path.join(ROOT, 'public')).filter((p) => !p.startsWith('/_') && ads(p));
    expect(shadowed).toEqual([]);
  });

  it('rewrites internally to the extension-less path Pages serves ads.html at, preserving the query', () => {
    const r = rule();
    expect(r.description).toBe(RULE_NAME);
    expect(r.action).toBe('rewrite');
    expect(r.action_parameters).toEqual({ uri: { path: { value: REWRITE_TARGET } } });
    expect(r.action_parameters.uri.query).toBeUndefined();
    expect(REWRITE_TARGET).toBe('/ads');
    expect(fs.existsSync(path.join(ROOT, 'ads.html'))).toBe(true);
  });

  it('the Cloudflare expression carries every clause of the reference semantics', () => {
    const expr = expression();
    expect(expr).toContain(`(http.host eq "${ADS_HOST}")`);
    expect(expr).toContain('(http.request.method in {"GET" "HEAD"})');
    expect(expr).toContain('(http.request.uri.path.extension eq "")');
    for (const prefix of EXCLUDED_PREFIXES) expect(expr).toContain(`not starts_with(http.request.uri.path, "${prefix}")`);
    for (const p of EXCLUDED_PATHS) expect(expr).toContain(`"${p}"`);
    expect(expr).not.toMatch(/matches|wildcard/);
  });
});
