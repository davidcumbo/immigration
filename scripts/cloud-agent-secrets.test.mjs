import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  pickTurnstileSiteKey,
  resolveTurnstileSiteKey,
} from './cloud-agent-secrets.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = path.join(ROOT, 'scripts/cloud-agent-secrets.mjs');

function run(args, env) {
  return spawnSync(process.execPath, [SCRIPT, ...args], {
    cwd: ROOT,
    env: { ...process.env, ...env },
    encoding: 'utf8',
  });
}

describe('cloud-agent-secrets', () => {
  it('--require-sql exits 2 when the token is absent', () => {
    const r = run(['--require-sql'], { SUPABASE_ACCESS_TOKEN: '' });
    expect(r.status).toBe(2);
    expect(r.stderr).toMatch(/SUPABASE_ACCESS_TOKEN missing/);
    expect(r.stderr + r.stdout).not.toMatch(/sbp_/);
    expect(r.stderr).toMatch(/new_cloud_vm/);
  });

  it('--check reports OK for sql when the token is set without printing it', () => {
    const token = 'sbp_test_token_not_real_0000';
    const r = run(['--check'], { SUPABASE_ACCESS_TOKEN: token });
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/OK\tsql\tSUPABASE_ACCESS_TOKEN/);
    expect(r.stdout + r.stderr).not.toContain(token);
  });

  it('picks the immitrip.com Turnstile widget sitekey', () => {
    expect(pickTurnstileSiteKey([])).toBeNull();
    expect(pickTurnstileSiteKey([
      { sitekey: '0x4AAAA-other', domains: ['example.com'] },
      { sitekey: '0x4AAAA-immi', domains: ['immitrip.com', 'localhost'] },
    ])).toBe('0x4AAAA-immi');
    expect(pickTurnstileSiteKey([
      { sitekey: '0x4AAAA-only', domains: ['127.0.0.1'] },
    ])).toBe('0x4AAAA-only');
  });

  it('resolveTurnstileSiteKey prefers env, then Cloudflare widgets', async () => {
    const fromEnv = await resolveTurnstileSiteKey({
      env: { VITE_TURNSTILE_SITE_KEY: '0x4AAAA-from-env' },
    });
    expect(fromEnv).toEqual({ sitekey: '0x4AAAA-from-env', source: 'env' });

    const calls = [];
    const fromCf = await resolveTurnstileSiteKey({
      env: { CLOUDFLARE_API_TOKEN: 'cf-test-token' },
      accountId: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      fetchImpl: async (url, init) => {
        calls.push({ url: String(url), auth: init?.headers?.Authorization });
        return {
          ok: true,
          async json() {
            return {
              success: true,
              result: [
                { sitekey: '0x4AAAA-from-cf', domains: ['immitrip.com'] },
              ],
            };
          },
        };
      },
    });
    expect(fromCf).toEqual({ sitekey: '0x4AAAA-from-cf', source: 'cloudflare' });
    expect(calls[0].url).toMatch(/challenges\/widgets$/);
    expect(calls[0].auth).toBe('Bearer cf-test-token');

    const missing = await resolveTurnstileSiteKey({ env: {} });
    expect(missing.sitekey).toBeNull();
    expect(missing.source).toBe('missing');
  });
});
