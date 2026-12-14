import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  judgeBuiltBundle,
  judgeViteEnv,
  parseEnvFile,
} from './web-build-smoke.mjs';

describe('web-build-smoke', () => {
  it('parses .env lines and rejects missing Vite keys', () => {
    const parsed = parseEnvFile('VITE_SUPABASE_URL=https://x.supabase.co\n# c\nVITE_SUPABASE_ANON_KEY="abc"\n');
    expect(parsed.VITE_SUPABASE_URL).toBe('https://x.supabase.co');
    expect(parsed.VITE_SUPABASE_ANON_KEY).toBe('abc');
    expect(judgeViteEnv({}).ok).toBe(false);
    expect(judgeViteEnv({
      VITE_SUPABASE_URL: 'https://proj.supabase.co',
      VITE_SUPABASE_ANON_KEY: 'x'.repeat(40),
      VITE_TURNSTILE_SITE_KEY: '0x4AAAA-test-key',
    }).ok).toBe(true);
    expect(judgeViteEnv({
      VITE_SUPABASE_URL: 'https://proj.supabase.co',
      VITE_SUPABASE_ANON_KEY: 'x'.repeat(40),
    }).ok).toBe(false);
  });

  it('refuses a dist that never baked the Supabase host (the black-screen bug)', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'web-smoke-'));
    fs.mkdirSync(path.join(dir, 'assets'));
    fs.writeFileSync(path.join(dir, 'assets', 'socialMain-test.js'), 'function fp(e){return e.trim()}');
    const expected = {
      host: 'proj.supabase.co',
      anonPrefix: 'eyJhbGciOiJIUzI1NiIs',
      turnstileSiteKey: '0x4AAAA-test-key',
    };
    const bad = judgeBuiltBundle(dir, expected);
    expect(bad.ok).toBe(false);
    expect(String(bad.reason)).toMatch(/does not contain Supabase host/);

    fs.writeFileSync(
      path.join(dir, 'assets', 'socialMain-test.js'),
      'const u="https://proj.supabase.co"; const k="eyJhbGciOiJIUzI1NiIsInR5cCI6";',
    );
    const missingTurnstile = judgeBuiltBundle(dir, expected);
    expect(missingTurnstile.ok).toBe(false);
    expect(String(missingTurnstile.reason)).toMatch(/TURNSTILE_SITE_KEY/);

    fs.writeFileSync(
      path.join(dir, 'assets', 'socialMain-test.js'),
      'const u="https://proj.supabase.co"; const k="eyJhbGciOiJIUzI1NiIsInR5cCI6"; const t="0x4AAAA-test-key";',
    );
    const good = judgeBuiltBundle(dir, expected);
    expect(good.ok).toBe(true);
  });
});
