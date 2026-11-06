import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { FOREIGN_MARKERS, foreignProductCode } from './app-bundle-check.mjs';

const made = [];
function bundle(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'app-bundle-'));
  made.push(dir);
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  }
  return dir;
}

afterEach(() => {
  for (const dir of made.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe('the native app carries HIMMIH only', () => {
  it('accepts HIMMIH, including the sign-in handoffs to Ads and Business', () => {
    const dir = bundle({
      'index.html': '<script type="module" src="/assets/index.js"></script>',
      'assets/index.js': 'fetch("/api/ads/sso/start");fetch("/api/biz/sso/start");fetch("/api/credits/checkout")',
    });
    expect(foreignProductCode(dir)).toEqual([]);
  });

  it('finds Business plans, the Business gateway and Ads Manager wherever they hide', () => {
    const dir = bundle({
      'assets/main-a.js': 'send("/api/biz/billing/checkout", body);rpc => `/api/biz/rpc/${name}`',
      'assets/nested/main-b.js': 'fetch("/api/ads/rpc/ads_bootstrap")',
      'assets/style.css': '/* /api/biz/rpc/ in a stylesheet is not code */',
    });
    expect(foreignProductCode(dir)).toEqual([
      ['assets/main-a.js', '/api/biz/rpc/'],
      ['assets/main-a.js', '/api/biz/billing/'],
      [path.join('assets', 'nested', 'main-b.js'), '/api/ads/rpc/'],
    ]);
  });

  it('never lists a HIMMIH address as foreign', () => {
    for (const marker of FOREIGN_MARKERS) expect(marker).toMatch(/^\/api\/(ads|biz)\//);
    expect(FOREIGN_MARKERS.some((marker) => '/api/biz/sso/start'.startsWith(marker) || '/api/ads/sso/start'.startsWith(marker))).toBe(false);
  });
});
