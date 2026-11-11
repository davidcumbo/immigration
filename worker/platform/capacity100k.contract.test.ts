/**
 * Capacity-100k contract: stack reality + Hyperdrive + observability + feed page size.
 * Does not invent Next.js; locks the Vite+Worker path this repo actually ships.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { HOME_PAGE_SIZE } from '../feed/aggregator';

const root = resolve(process.cwd());
const wrangler = readFileSync(resolve(root, 'wrangler.worker.jsonc'), 'utf8');
const arch = readFileSync(resolve(root, 'docs/architecture/capacity-100k.md'), 'utf8');
const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')) as {
  scripts?: Record<string, string>;
  dependencies?: Record<string, string>;
};

describe('capacity-100k phase 1 contract', () => {
  it('ships Vite+Workers, not a Next.js rewrite', () => {
    expect(pkg.scripts?.build ?? '').toContain('vite');
    expect(pkg.dependencies?.next).toBeUndefined();
    expect(wrangler).toContain('"main": "worker/index.ts"');
  });

  it('keeps Hyperdrive bound and edge DB paths active', () => {
    expect(wrangler).toMatch(/"binding":\s*"HYPERDRIVE"/);
    expect(wrangler).toMatch(/"EDGE_DB":\s*"on"/);
  });

  it('enables Workers traces at a low head sample (cost + privacy)', () => {
    expect(wrangler).toMatch(/"traces"\s*:\s*\{[\s\S]*?"enabled":\s*true/);
    expect(wrangler).toMatch(/"head_sampling_rate":\s*0\.05/);
    expect(wrangler).toMatch(/"invocation_logs":\s*false/);
  });

  it('soaks Redis following timeline behind an explicit percent (not 100% yet)', () => {
    expect(wrangler).toMatch(/"FEED_FOLLOWING_LIST":\s*"on"/);
    expect(wrangler).toMatch(/"FEED_FOLLOWING_LIST_PERCENT":\s*"10"/);
  });

  it('wires production himmih-social-toggles pipeline on', () => {
    expect(wrangler).toMatch(/"SOCIAL_TOGGLE_PIPELINE":\s*"on"/);
    expect(wrangler).toContain('himmih-social-toggles');
    expect(wrangler).toContain('"binding": "SOCIAL_TOGGLE_QUEUE"');
  });

  it('serves home feed pages of 10 (capacity brief), cursor pagination', () => {
    expect(HOME_PAGE_SIZE).toBe(10);
    expect(arch).toMatch(/cursor/i);
  });

  it('documents architecture before code and slow-network load path', () => {
    expect(arch).toContain('Hyperdrive');
    expect(arch).toContain('HOME_AGGREGATOR');
    const alerts = readFileSync(resolve(root, 'docs/runbooks/capacity-100k-alerts.md'), 'utf8');
    expect(alerts).toContain('--network 3g');
  });
});
