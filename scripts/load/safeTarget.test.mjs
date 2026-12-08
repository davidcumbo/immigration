import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { assertSafeTarget, classifyTarget, isProductionHost } from './safeTarget.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

describe('safeTarget', () => {
  it('accepts loopback and private networks', () => {
    for (const url of ['http://127.0.0.1:8787', 'http://localhost:54321', 'http://[::1]:8787', 'http://10.1.2.3', 'http://172.16.0.9', 'http://192.168.1.20:8787', 'http://worker.localhost:8787', 'ws://127.0.0.1:8787/x']) {
      expect(classifyTarget(url, {}).ok, url).toBe(true);
    }
  });

  it('refuses every production hostname, its subdomains and look-alike tricks', () => {
    for (const url of [
      'https://immitrip.com',
      'https://www.immitrip.com/api/feed/page',
      'https://app.immitrip.com',
      'https://business.immitrip.com',
      'https://ads.immitrip.com',
      'https://IMMITRIP.COM.',
      'https://himmih.supabase.co/rest/v1/',
      'https://aqntoiismiwfjnknjhyk.supabase.co',
      'https://immi7.pages.dev',
      'https://abc123.immi7.pages.dev',
      'https://immigration.some-account.workers.dev',
      'https://user:pass@immitrip.com',
    ]) {
      expect(classifyTarget(url, { LOAD_STAGING_HOSTS: new URL(url).hostname }).ok, url).toBe(false);
    }
  });

  it('keeps a production host refused even when it is listed as staging', () => {
    expect(classifyTarget('https://immitrip.com', { LOAD_STAGING_HOSTS: 'immitrip.com' }).ok).toBe(false);
    expect(() => assertSafeTarget('https://himmih.supabase.co', '--fake', { LOAD_STAGING_HOSTS: 'himmih.supabase.co' })).toThrow(/PRODUCTION/);
  });

  it('does not treat a look-alike as production, and still refuses it as unknown', () => {
    expect(isProductionHost('notimmitrip.com')).toBe(false);
    expect(isProductionHost('immitrip.com.evil.example')).toBe(false);
    expect(classifyTarget('https://immitrip.com.evil.example', {}).ok).toBe(false);
  });

  it('accepts an unknown host only when it is named exactly as staging', () => {
    expect(classifyTarget('https://staging-worker.example.net', {}).ok).toBe(false);
    expect(classifyTarget('https://staging-worker.example.net', { LOAD_STAGING_HOSTS: 'other.example.net' }).ok).toBe(false);
    expect(classifyTarget('https://staging-worker.example.net', { LOAD_STAGING_HOSTS: 'staging-worker.example.net' })).toMatchObject({ ok: true, kind: 'staging' });
    expect(classifyTarget('https://x.staging-worker.example.net', { LOAD_STAGING_HOSTS: '*.staging-worker.example.net' }).ok).toBe(false);
  });

  it('refuses garbage, other schemes and out-of-range addresses', () => {
    for (const url of ['', 'not a url', 'file:///etc/passwd', 'ftp://127.0.0.1', 'http://999.1.1.1']) {
      expect(classifyTarget(url, {}).ok, url).toBe(false);
    }
  });

  it('is wired into every tool that aims load at a URL', () => {
    const gen = fs.readFileSync(path.join(ROOT, 'scripts/load/gen.mjs'), 'utf8');
    expect(gen).toMatch(/assertSafeTarget\(values\.base,/);
    expect(gen).toMatch(/assertSafeTarget\(values\.fake,/);
    const probe = fs.readFileSync(path.join(ROOT, 'scripts/load-worker-read-routes.mjs'), 'utf8');
    expect(probe).toMatch(/assertSafeTarget\(process\.env\.LOAD_BASE_URL,/);
  });
});
