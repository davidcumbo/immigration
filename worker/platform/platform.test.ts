import { describe, expect, it, vi } from 'vitest';
import { fnv1a32, inRollout, parseRolloutMode, parseRolloutPercent, rolloutBucket } from './rollout';
import { apiDataPoint, parseSampleRate, statusClass, withRequestMetrics } from './metrics';

describe('rollout', () => {
  const ids = Array.from({ length: 2_000 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`);

  it('puts the same account in the same bucket on every call', () => {
    expect(rolloutBucket('feature', ids[7])).toBe(rolloutBucket('feature', ids[7]));
    expect(fnv1a32('')).toBe(0x811c9dc5);
  });

  it('only ever ADDS accounts when the percentage rises', () => {
    for (const id of ids.slice(0, 300)) {
      let wasIn = false;
      for (const percent of [0, 1, 5, 25, 50, 99, 100]) {
        const isIn = inRollout('feature', id, percent);
        if (wasIn) expect(isIn).toBe(true);
        wasIn = isIn;
      }
    }
  });

  it('spreads accounts evenly enough that 10% means about 10%', () => {
    const share = ids.filter((id) => inRollout('feature', id, 10)).length / ids.length;
    expect(share).toBeGreaterThan(0.07);
    expect(share).toBeLessThan(0.13);
  });

  it('does not reuse one feature’s early adopters for another', () => {
    const a = new Set(ids.filter((id) => inRollout('feature-a', id, 10)));
    const b = ids.filter((id) => inRollout('feature-b', id, 10));
    const overlap = b.filter((id) => a.has(id)).length / Math.max(1, b.length);
    expect(overlap).toBeLessThan(0.3);
  });

  it('reads a typo as OFF, never as everyone', () => {
    expect(parseRolloutPercent('25')).toBe(25);
    expect(parseRolloutPercent(undefined, 100)).toBe(100);
    expect(parseRolloutPercent('')).toBe(0);
    expect(parseRolloutPercent('25%')).toBe(0);
    expect(parseRolloutPercent('101')).toBe(0);
    expect(parseRolloutPercent('-5')).toBe(0);
    expect(parseRolloutMode('ON')).toBe('on');
    expect(parseRolloutMode('shadow')).toBe('shadow');
    expect(parseRolloutMode('true')).toBe('off');
  });
});

describe('request metrics', () => {
  it('writes the bounded route label, never the path, and a weight that keeps totals right', () => {
    const point = apiDataPoint({ route: '/api/profile/view', method: 'GET', status: 503, ms: 120, colo: 'LIS', country: 'PT', weight: 4 });
    expect(point).toEqual({
      indexes: ['/api/profile/view'],
      blobs: ['/api/profile/view', 'GET', '5xx', 'LIS', 'PT'],
      doubles: [120, 503, 4],
    });
    expect(apiDataPoint({ route: 'x', method: 'BREW', status: 99, ms: -1, colo: 'lisbon', country: 'Portugal', weight: 1 }).blobs)
      .toEqual(['x', 'OTHER', 'other', 'XXX', 'XX']);
    expect(statusClass(204)).toBe('2xx');
  });

  it('reads the sample rate safely', () => {
    expect(parseSampleRate(undefined)).toBe(1);
    expect(parseSampleRate('0.25')).toBe(0.25);
    expect(parseSampleRate('7')).toBe(1);
    expect(parseSampleRate('-1')).toBe(0);
    expect(parseSampleRate('lots')).toBe(1);
  });

  function recorder() {
    const points: AnalyticsEngineDataPoint[] = [];
    return { points, env: { API_METRICS: { writeDataPoint: (p?: AnalyticsEngineDataPoint) => { if (p) points.push(p); } } } };
  }

  it('records one point per /api request with the response status and the elapsed time', async () => {
    const { points, env } = recorder();
    let t = 1_000;
    const request = new Request('https://immitrip.com/api/feed/page?page=0&secret=abc');
    const response = await withRequestMetrics(env, request, async () => { t += 42; return new Response('{}', { status: 200 }); }, () => t);
    expect(response.status).toBe(200);
    expect(points).toHaveLength(1);
    expect(points[0].blobs?.[0]).toBe('/api/feed/page');
    expect(JSON.stringify(points)).not.toContain('secret');
    expect(points[0].doubles).toEqual([42, 200, 1]);
  });

  it('skips static files that succeed, keeps every server error, and samples with a weight', async () => {
    const { points, env } = recorder();
    await withRequestMetrics(env, new Request('https://immitrip.com/assets/app.js'), async () => new Response('ok'));
    expect(points).toHaveLength(0);
    await withRequestMetrics(env, new Request('https://immitrip.com/whatever'), async () => new Response('no', { status: 502 }));
    expect(points).toHaveLength(1);

    const sampled = recorder();
    const env2 = { ...sampled.env, API_METRICS_SAMPLE_RATE: '0.5' };
    await withRequestMetrics(env2, new Request('https://immitrip.com/api/x'), async () => new Response('ok'), Date.now, () => 0.9);
    await withRequestMetrics(env2, new Request('https://immitrip.com/api/x'), async () => new Response('ok'), Date.now, () => 0.1);
    expect(sampled.points).toHaveLength(1);
    expect(sampled.points[0].doubles?.[2]).toBe(2);
  });

  it('records a thrown request as a 500 and rethrows it untouched', async () => {
    const { points, env } = recorder();
    const boom = new Error('boom');
    await expect(withRequestMetrics(env, new Request('https://immitrip.com/api/x'), async () => { throw boom; })).rejects.toBe(boom);
    expect(points[0].doubles?.[1]).toBe(500);
  });

  it('never breaks a request when the dataset throws or is absent', async () => {
    const failing = { API_METRICS: { writeDataPoint: vi.fn(() => { throw new Error('AE down'); }) } };
    const response = await withRequestMetrics(failing, new Request('https://immitrip.com/api/x'), async () => new Response('ok'));
    expect(response.status).toBe(200);
    expect((await withRequestMetrics({}, new Request('https://immitrip.com/api/x'), async () => new Response('ok'))).status).toBe(200);
  });
});
