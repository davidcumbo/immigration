import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseJsonc } from './jsonc.mjs';

const ROOT = new URL('../', import.meta.url);
const PRIMARY_URL = 'https://aqntoiismiwfjnknjhyk.supabase.co';
const EXPECTED_CONFIGS = [
  'wrangler.ai.jsonc',
  'wrangler.chatbot.jsonc',
  'wrangler.console.jsonc',
  'wrangler.jsonc',
  'wrangler.social.jsonc',
  'wrangler.worker.jsonc',
];

describe('server-side Supabase HTTP endpoint configuration', () => {
  it('keeps every configured Wrangler Data API URL on the project primary', () => {
    const configs = readdirSync(ROOT)
      .filter((name) => /^wrangler.*\.jsonc$/.test(name))
      .map((name) => ({
        name,
        config: parseJsonc(readFileSync(new URL(name, ROOT), 'utf8')),
      }))
      .filter(({ config }) => typeof config.vars?.SUPABASE_URL === 'string')
      .sort((left, right) => left.name.localeCompare(right.name));

    expect(configs.map(({ name }) => name)).toEqual(EXPECTED_CONFIGS);
    for (const { name, config } of configs) {
      expect(config.vars.SUPABASE_URL, name).toBe(PRIMARY_URL);
    }
  });
});
