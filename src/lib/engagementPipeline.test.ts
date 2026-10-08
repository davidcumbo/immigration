import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ENGAGEMENT_ROUTE,
  FAILURES_BEFORE_OFF,
  PIPELINE_OFF_RECHECK_MS,
  busyRetryDelayMs,
  engagementPipelineState,
  resetEngagementPipeline,
  sendToPipeline,
} from './engagementPipeline';

const batch = { shortId: 'short-1', surface: 'for_you', events: [{ type: 'impression' }] };

function transport(status: number | 'network', options: { code?: string; retryAfter?: number; now?: number } = {}) {
  const fetch = vi.fn(async () => {
    if (status === 'network') throw new TypeError('Failed to fetch');
    return new Response(options.code ? JSON.stringify({ code: options.code }) : null, {
      status,
      headers: options.retryAfter ? { 'Retry-After': String(options.retryAfter) } : {},
    });
  });
  return { fetch: fetch as unknown as typeof globalThis.fetch, now: () => options.now ?? 1_000, calls: fetch };
}

afterEach(() => resetEngagementPipeline());

describe('sendToPipeline', () => {
  it('posts one Short as one item, with the idempotency id and the bearer token', async () => {
    const t = transport(202);
    await sendToPipeline(batch, 'jwt-1', 'id-1', t, { keepalive: true });
    const [url, init] = t.calls.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(ENGAGEMENT_ROUTE);
    expect(init.keepalive).toBe(true);
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer jwt-1');
    expect(JSON.parse(String(init.body))).toEqual({ id: 'id-1', items: [{ shortId: 'short-1', surface: 'for_you', events: [{ type: 'impression' }] }] });
  });

  it('learns "serving" from a 202', async () => {
    expect(engagementPipelineState()).toBe('unknown');
    expect(await sendToPipeline(batch, 'jwt', 'id', transport(202))).toBe('accepted');
    expect(engagementPipelineState()).toBe('serving');
  });

  it('learns "off" from a 404 and asks again only after ten minutes', async () => {
    expect(await sendToPipeline(batch, 'jwt', 'id', transport(404, { now: 1_000 }))).toBe('off');
    expect(engagementPipelineState(1_000 + PIPELINE_OFF_RECHECK_MS - 1)).toBe('off');
    expect(engagementPipelineState(1_000 + PIPELINE_OFF_RECHECK_MS)).toBe('unknown');
  });

  it('a queue under pressure (503 QUEUE_UNAVAILABLE, 429 RATE_LIMITED) is "busy", never "off" — however often', async () => {
    for (let i = 0; i < FAILURES_BEFORE_OFF + 2; i += 1) {
      expect(await sendToPipeline(batch, 'jwt', 'id', transport(503, { code: 'QUEUE_UNAVAILABLE', retryAfter: 30 }))).toBe('busy');
      expect(await sendToPipeline(batch, 'jwt', 'id', transport(429, { code: 'RATE_LIMITED', retryAfter: 60 }))).toBe('busy');
    }
    expect(engagementPipelineState()).toBe('unknown');
  });

  it('a Worker that is simply failing (plain 5xx, 429 without a code, no network) is "busy" twice, then "off" for ten minutes — the database is healthy, use it', async () => {
    for (const status of [500, 'network', 502] as const) {
      resetEngagementPipeline();
      for (let i = 1; i < FAILURES_BEFORE_OFF; i += 1) {
        expect(await sendToPipeline(batch, 'jwt', 'id', transport(status))).toBe('busy');
        expect(engagementPipelineState()).toBe('unknown');
      }
      expect(await sendToPipeline(batch, 'jwt', 'id', transport(status, { now: 5_000 }))).toBe('off');
      expect(engagementPipelineState(5_000)).toBe('off');
      expect(engagementPipelineState(5_000 + PIPELINE_OFF_RECHECK_MS)).toBe('unknown');
    }
  });

  it('a 202 in between resets the failure streak', async () => {
    expect(await sendToPipeline(batch, 'jwt', 'id', transport(500))).toBe('busy');
    expect(await sendToPipeline(batch, 'jwt', 'id', transport(500))).toBe('busy');
    expect(await sendToPipeline(batch, 'jwt', 'id', transport(202))).toBe('accepted');
    expect(await sendToPipeline(batch, 'jwt', 'id', transport(500))).toBe('busy');
    expect(await sendToPipeline(batch, 'jwt', 'id', transport(500))).toBe('busy');
    expect(engagementPipelineState()).toBe('serving');
  });

  it('drops what the server refused as malformed or unauthorised', async () => {
    for (const status of [400, 401, 413]) {
      expect(await sendToPipeline(batch, 'jwt', 'id', transport(status))).toBe('drop');
    }
  });

  it('retries a busy pipeline 2–8 s later when the server named no delay, spread out', async () => {
    await sendToPipeline(batch, 'jwt', 'id', transport(500));
    expect(busyRetryDelayMs(() => 0)).toBe(2_000);
    expect(busyRetryDelayMs(() => 0.999_999)).toBe(8_000);
  });

  it('honours the server’s Retry-After for the retry (jittered upwards, capped at a minute)', async () => {
    await sendToPipeline(batch, 'jwt', 'id', transport(503, { code: 'QUEUE_UNAVAILABLE', retryAfter: 30 }));
    expect(busyRetryDelayMs(() => 0)).toBe(30_000);
    expect(busyRetryDelayMs(() => 0.999_999)).toBe(36_000);
    await sendToPipeline(batch, 'jwt', 'id', transport(429, { code: 'RATE_LIMITED', retryAfter: 600 }));
    expect(busyRetryDelayMs(() => 0.5)).toBe(60_000);
  });
});
