import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { judgeDistTurnstile, judgeLiveTurnstile } from './verify-turnstile-published.mjs';

describe('verify-turnstile-published', () => {
  it('requires AuthPage chunk to contain the sitekey', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'turnstile-verify-'));
    fs.mkdirSync(path.join(dir, 'assets'));
    fs.writeFileSync(path.join(dir, 'assets', 'AuthPage-test.js'), 'const x="no-key";');
    const bad = judgeDistTurnstile(dir, '0x4AAAA-test-key');
    expect(bad.ok).toBe(false);

    fs.writeFileSync(
      path.join(dir, 'assets', 'AuthPage-test.js'),
      'const sitekey="0x4AAAA-test-key"; challenges.cloudflare.com/turnstile',
    );
    const good = judgeDistTurnstile(dir, '0x4AAAA-test-key');
    expect(good.ok).toBe(true);
  });

  it('live check accepts AuthPage that embeds the sitekey', async () => {
    const sitekey = '0x4AAAA-live-key';
    const fetchImpl = async (url) => {
      const u = String(url);
      if (u.includes('/auth') && !u.includes('AuthPage')) {
        return {
          ok: true,
          async text() {
            return '<script src="/assets/AuthPage-abc123.js"></script>';
          },
        };
      }
      return {
        ok: true,
        async text() {
          return `sitekey:"${sitekey}";"https://challenges.cloudflare.com/turnstile/v0/api.js"`;
        },
      };
    };
    const ok = await judgeLiveTurnstile(sitekey, { fetchImpl, origin: 'https://immitrip.com' });
    expect(ok.ok).toBe(true);
    expect(ok.assetPath).toBe('assets/AuthPage-abc123.js');
  });

  it('live check fails when AuthPage lacks the sitekey', async () => {
    const sitekey = '0x4AAAA-live-key';
    const fetchImpl = async (url) => {
      const u = String(url);
      if (u.includes('/auth') && !u.includes('AuthPage')) {
        return { ok: true, async text() { return '<script src="/assets/AuthPage-xyz.js"></script>'; } };
      }
      return { ok: true, async text() { return 'turnstile stub void 0'; } };
    };
    const bad = await judgeLiveTurnstile(sitekey, { fetchImpl, origin: 'https://immitrip.com' });
    expect(bad.ok).toBe(false);
    expect(String(bad.reason)).toMatch(/missing Turnstile sitekey/);
  });
});
