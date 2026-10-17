import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';

/**
 * The legacy admin ad system — `advertisements`, `cover_ads`, `ad_plans` and the
 * `review_advertisement` RPC — was removed from the code (the owner, 2026-10-17: HIMMIH Ads
 * replaces it). The tables are dropped by a later migration, AFTER the release that stops using
 * them, so a read or write that comes back would fail in production once they are gone.
 *
 * HIMMIH Ads (`ad_*` tables, `ads_*` RPCs) is a different system and is not matched here.
 */

const ROOT = process.cwd();
const SELF = path.join(ROOT, 'src', 'lib', 'legacyAdsRemoved.test.ts');
/** Generated from the live schema; the types go when the migration drops the tables. */
const EXEMPT = new Set([SELF, path.join(ROOT, 'src', 'lib', 'database.types.ts')]);
const EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.mjs']);

const LEGACY = '(?:advertisements|cover_ads|ad_plans)';
const PATTERNS = [
  // supabase-js: .from() naming one of the tables
  new RegExp(`\\.from\\(\\s*['"\`]${LEGACY}['"\`]`),
  // PostgREST paths built by hand in the Worker: 'advertisements?select=…', '/rest/v1/ad_plans'
  new RegExp(`['"\`/]${LEGACY}\\?`),
  new RegExp(`rest/v1/${LEGACY}\\b`),
  new RegExp(`rpc\\(\\s*['"\`]review_advertisement['"\`]`),
  new RegExp(`rpc/review_advertisement\\b`),
];

function walk(directory: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (EXTENSIONS.has(path.extname(entry.name)) && !EXEMPT.has(full)) out.push(full);
  }
  return out;
}

describe('the legacy ad tables are no longer used', () => {
  const files = [...walk(path.join(ROOT, 'src')), ...walk(path.join(ROOT, 'worker'))];

  it('scans the browser and the Worker', () => {
    expect(files.length).toBeGreaterThan(100);
  });

  it('no file under src/ or worker/ reads or writes advertisements, cover_ads or ad_plans', () => {
    const offenders = files.flatMap((file) => {
      const source = readSource(file);
      return PATTERNS.filter((pattern) => pattern.test(source))
        .map((pattern) => `${path.relative(ROOT, file)} matches ${pattern}`);
    });
    expect(offenders).toEqual([]);
  });

  it('would catch a read that came back', () => {
    // Built from parts so this file is not itself a call site for scripts/direct-db-audit.mjs.
    const call = (table: string) => `supabase.from('${table}').select('id')`;
    const caught = (code: string) => PATTERNS.some((pattern) => pattern.test(code));
    expect(caught(call('advertisements'))).toBe(true);
    expect(caught(call('cover_ads'))).toBe(true);
    expect(caught('await rest(env, `ad_plans?select=id`)')).toBe(true);
    expect(caught(call('ad_campaigns'))).toBe(false);
  });
});
