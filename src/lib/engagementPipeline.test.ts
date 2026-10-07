import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ENGAGEMENT_ROUTE,
  PIPELINE_OFF_RECHECK_MS,
  busyRetryDelayMs,
  engagementPipelineState,
  resetEngagementPipeline,
  sendToPipeline,
} from './engagementPipeline';

const batch = { shortId: 'short-1', surface: 'for_you', events: [{ type: 'impression' }] };

function transport(status: number | 'network', now = 1_000) {
  const fetch = vi.fn(async () => {
    if (status === 'network') throw new TypeError('Failed to fetch');
    return new Response(null, { status });
  });
  return { fetch: fetch as unknown as typeof globalThis.fetch, now: () => now, calls: fetch };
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
    expect(await sendToPipeline(batch, 'jwt', 'id', transport(404, 1_000))).toBe('off');
    expect(engagementPipelineState(1_000 + PIPELINE_OFF_RECHECK_MS - 1)).toBe('off');
    expect(engagementPipelineState(1_000 + PIPELINE_OFF_RECHECK_MS)).toBe('unknown');
  });

  it('calls a full queue, a server error or no network "busy" — never "off"', async () => {
    for (const status of [429, 503, 500, 'network'] as const) {
      expect(await sendToPipeline(batch, 'jwt', 'id', transport(status))).toBe('busy');
    }
    expect(engagementPipelineState()).toBe('unknown');
  });

  it('drops what the server refused as malformed or unauthorised', async () => {
    for (const status of [400, 401, 413]) {
      expect(await sendToPipeline(batch, 'jwt', 'id', transport(status))).toBe('drop');
    }
  });

  it('retries a busy pipeline 2–8 s later, spread out', () => {
    expect(busyRetryDelayMs(() => 0)).toBe(2_000);
    expect(busyRetryDelayMs(() => 0.999_999)).toBe(8_000);
  });
});
