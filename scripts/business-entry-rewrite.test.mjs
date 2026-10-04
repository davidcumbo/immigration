import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BUSINESS_HOST, EXCLUDED_PATHS, EXCLUDED_PREFIXES, REWRITE_TARGET, RULE_REF, expression, matches, rule } from './business-entry-rewrite.mjs';
import { RULE_REF as ADS_RULE_REF, matches as adsMatches } from './ads-entry-rewrite.mjs';

const ROOT = process.cwd();
const biz = (p, method) => matches({ host: BUSINESS_HOST, path: p, method });

describe('Business entry rewrite rule', () => {
  it('rewrites every Business navigation, including dynamic routes', () => {
    for (const p of ['/', '/members', '/organization', '/verification', '/activity', '/new', '/talent', '/talent/jobs/x',
      '/partners', '/ads', '/admin', '/auth/callback', '/unknown/route']) {
      expect(biz(p), p).toBe(true);
      expect(biz(p, 'HEAD'), `HEAD ${p}`).toBe(true);
    }
  });

  it('never rewrites assets, API, media or Cloudflare paths', () => {
    for (const p of ['/assets/business-x.js', '/assets/x.css', '/boot-recovery.js', '/favicon.png', '/business.html', '/index.html',
      '/api/biz/session', '/api/biz/sso/exchange', '/api/biz/rpc/business_bootstrap', '/api/business/suggestions', '/api',
      '/media/x', '/private/x', '/cdn-cgi/trace', '/.well-known/acme-challenge/token']) {
      expect(biz(p), p).toBe(false);
    }
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']) expect(biz('/members', method), method).toBe(false);
  });

  it('matches only the exact Business hostname, and never overlaps the Ads rule', () => {
    for (const host of ['immitrip.com', 'www.immitrip.com', 'ads.immitrip.com', 'business.immitrip.com.evil.example', 'x.business.immitrip.com']) {
      expect(matches({ host, path: '/members' }), host).toBe(false);
    }
    expect(adsMatches({ host: BUSINESS_HOST, path: '/members' })).toBe(false);
    expect(RULE_REF).not.toBe(ADS_RULE_REF);
  });

  it('excludes every Functions/Worker route Pages sends to the Worker (public/_routes.json)', () => {
    const include = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/_routes.json'), 'utf8')).include;
    for (const route of include) expect(biz(route.replace(/\*$/, 'probe')), route).toBe(false);
  });

  it('rewrites internally to the extension-less path Pages serves business.html at', () => {
    const r = rule();
    expect(r.action).toBe('rewrite');
    expect(r.action_parameters).toEqual({ uri: { path: { value: REWRITE_TARGET } } });
    expect(REWRITE_TARGET).toBe('/business');
    expect(fs.existsSync(path.join(ROOT, 'business.html'))).toBe(true);
  });

  it('the Cloudflare expression carries every clause of the reference semantics', () => {
    const expr = expression();
    expect(expr).toContain(`(http.host eq "${BUSINESS_HOST}")`);
    for (const prefix of EXCLUDED_PREFIXES) expect(expr).toContain(`not starts_with(http.request.uri.path, "${prefix}")`);
    for (const p of EXCLUDED_PATHS) expect(expr).toContain(`"${p}"`);
  });
});
