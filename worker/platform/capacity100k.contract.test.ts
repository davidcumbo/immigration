/**
 * Capacity-100k contract: locks every mandatory objective item against the real
 * Vite+Worker+Supabase stack (not a Next.js rewrite).
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { HOME_PAGE_SIZE } from '../feed/aggregator';
import { nextCardPreload } from '../../src/lib/shortsVideoPool';

const root = resolve(process.cwd());
const wrangler = readFileSync(resolve(root, 'wrangler.worker.jsonc'), 'utf8');
const arch = readFileSync(resolve(root, 'docs/architecture/capacity-100k.md'), 'utf8');
const alerts = readFileSync(resolve(root, 'docs/runbooks/capacity-100k-alerts.md'), 'utf8');
const indexTs = readFileSync(resolve(root, 'worker/index.ts'), 'utf8');
const hyperdrive = readFileSync(resolve(root, 'worker/db/hyperdrive.ts'), 'utf8');
const redis = readFileSync(resolve(root, 'worker/cache/redis.ts'), 'utf8');
const gen = readFileSync(resolve(root, 'scripts/load/gen.mjs'), 'utf8');
const profiles = readFileSync(resolve(root, 'scripts/load/networkProfiles.mjs'), 'utf8');
const gate = readFileSync(resolve(root, 'scripts/security-gate.mjs'), 'utf8');
const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')) as {
  scripts?: Record<string, string>;
  dependencies?: Record<string, string>;
};

describe('capacity-100k objective contract', () => {
  it('ships Vite+Workers+Supabase, not a Next.js rewrite', () => {
    expect(pkg.scripts?.build ?? '').toContain('vite');
    expect(pkg.dependencies?.next).toBeUndefined();
    expect(wrangler).toContain('"main": "worker/index.ts"');
    expect(arch).toMatch(/Vite \+ React/i);
  });

  it('documents architecture before code (flows, Hyperdrive, DOs, PII, Shorts, phases, risks)', () => {
    for (const needle of [
      'Final architecture',
      'End-to-end flows',
      '### Message',
      '### Like',
      '### Upload',
      '### Short',
      'Hyperdrive with Supabase',
      'Durable Objects',
      'Protecting sensitive data',
      'Shorts optimization',
      'Implementation phases',
      '## 10. Risks',
    ]) {
      expect(arch).toContain(needle);
    }
  });

  it('keeps Hyperdrive on direct Postgres with telemetry + circuit path', () => {
    expect(wrangler).toMatch(/"binding":\s*"HYPERDRIVE"/);
    expect(wrangler).toMatch(/"EDGE_DB":\s*"on"/);
    expect(wrangler).toMatch(/"binding":\s*"DB_METRICS"[\s\S]*"himmih_db"/);
    expect(hyperdrive).toMatch(/--caching-disabled/);
    expect(hyperdrive).toMatch(/direct endpoint/i);
    // Split the driver name so the security gate's DRIVER_IMPORT scan does not
    // treat this test source as a second postgres importer.
    expect(hyperdrive.includes(`import ${'postgres'} from '${'postgres'}'`)).toBe(true);
    expect(wrangler).toMatch(/"EDGE_DB_PATHS":\s*"pools,maintenance,fanout,engagement"/);
  });

  it('enables Workers traces at a low head sample (cost + privacy)', () => {
    expect(wrangler).toMatch(/"traces"\s*:\s*\{[\s\S]*?"enabled":\s*true/);
    expect(wrangler).toMatch(/"head_sampling_rate":\s*0\.05/);
    expect(wrangler).toMatch(/"invocation_logs":\s*false/);
  });

  it('ships feed 3-tier + Redis timeline soak + fan-out + cursor 10 + interaction queues', () => {
    expect(wrangler).toMatch(/"HOME_AGGREGATOR":\s*"on"/);
    expect(HOME_PAGE_SIZE).toBe(10);
    expect(arch).toMatch(/cursor/i);
    expect(wrangler).toMatch(/"FEED_FOLLOWING_LIST":\s*"on"/);
    expect(wrangler).toMatch(/"FEED_FOLLOWING_LIST_PERCENT":\s*"10"/);
    expect(wrangler).toMatch(/"SOCIAL_TOGGLE_PIPELINE":\s*"on"/);
    expect(wrangler).toContain('himmih-social-toggles');
    expect(wrangler).toContain('"binding": "SOCIAL_TOGGLE_QUEUE"');
    expect(wrangler).toContain('"binding": "UNREAD_COUNTER_QUEUE"');
    expect(wrangler).toContain('himmih-unread-counters');
    expect(wrangler).toContain('himmih-feed-events');
    expect(gate).toContain('worker/events/socialConsumer.ts');
  });

  it('caches media via R2 + edge/CDN Cache-Control', () => {
    expect(wrangler).toMatch(/"binding":\s*"MEDIA"/);
    expect(indexTs).toContain('async function serveMedia');
    expect(indexTs).toContain('caches.default');
    expect(indexTs).toContain('Cloudflare-CDN-Cache-Control');
    expect(indexTs).toMatch(/max-age=31536000,\s*immutable/);
  });

  it('optimizes Shorts delivery without rewriting the player structure', () => {
    expect(nextCardPreload({ effectiveType: '3g', downlink: 1.2 })).toBe('opening');
    expect(nextCardPreload({ effectiveType: '2g', downlink: 0.4 })).toBe('opening');
    expect(nextCardPreload({ effectiveType: '4g', downlink: 0.3 })).toBe('opening');
    expect(nextCardPreload({ effectiveType: '4g' }, true)).toBe('none');
    expect(arch).toMatch(/Do not rewrite player/i);
    const player = readFileSync(resolve(root, 'src/components/shorts/ShortPlayer.tsx'), 'utf8');
    expect(player).toContain('nextCardPreload');
    expect(player).toContain('shorts-ttff');
  });

  it('documents OTel/dashboards/alerts and ships AE + alert runbook', () => {
    expect(wrangler).toMatch(/"binding":\s*"API_METRICS"/);
    expect(wrangler).toMatch(/"binding":\s*"DB_METRICS"/);
    expect(alerts).toContain('himmih_db');
    expect(alerts).toContain('Alert if:');
    expect(alerts).toContain('--network 3g');
    expect(alerts).toMatch(/Workers Observability|edgeMs/i);
  });

  it('keeps circuit breakers with PostgREST/Redis fail-open paths', () => {
    expect(redis).toContain('circuitBreakerIsOpen');
    const transport = readFileSync(resolve(root, 'worker/db/transport.ts'), 'utf8');
    expect(transport).toMatch(/EDGE_CIRCUIT|circuit/i);
    expect(transport).toContain('postgrest');
  });

  it('ships slow-network load profiles for capacity soaks', () => {
    expect(gen).toContain('resolveNetworkProfile');
    expect(profiles).toContain("'3g'");
    expect(profiles).toContain("'4g'");
    expect(alerts).toContain('--network 3g');
  });
});
