import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  PRIMARY_SUPABASE_HTTP_URL,
  SUPABASE_HTTP_ENDPOINT_CONFIGS,
  supabaseHttpEndpointFailures,
} from './supabase-http-endpoint.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));

describe('server-side Supabase HTTP endpoint configuration', () => {
  it('keeps every configured Wrangler Data API URL on the project primary', () => {
    expect(supabaseHttpEndpointFailures(ROOT)).toEqual([]);
  });

  it('rejects a replica endpoint and missing or malformed server configs', () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'supabase-http-endpoint-'));
    try {
      for (const relative of SUPABASE_HTTP_ENDPOINT_CONFIGS) {
        const file = path.join(root, relative);
        mkdirSync(path.dirname(file), { recursive: true });
        writeFileSync(file, JSON.stringify({ vars: { SUPABASE_URL: PRIMARY_SUPABASE_HTTP_URL } }));
      }

      const replicaConfig = path.join(root, 'wrangler.social.jsonc');
      writeFileSync(replicaConfig, JSON.stringify({ vars: { SUPABASE_URL: 'https://aqntoiismiwfjnknjhyk-all.supabase.co' } }));
      expect(supabaseHttpEndpointFailures(root)).toEqual([
        `wrangler.social.jsonc: vars.SUPABASE_URL must be ${PRIMARY_SUPABASE_HTTP_URL}`,
      ]);

      rmSync(path.join(root, 'wrangler.ai.jsonc'));
      expect(supabaseHttpEndpointFailures(root)).toContain('wrangler.ai.jsonc: missing');

      writeFileSync(path.join(root, 'wrangler.ai.jsonc'), '{ invalid jsonc');
      expect(supabaseHttpEndpointFailures(root)).toContain('wrangler.ai.jsonc: not parseable as JSONC');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
