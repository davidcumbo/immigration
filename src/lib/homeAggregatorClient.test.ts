// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AGGREGATOR_MEMORY_MS,
  AGGREGATOR_OFF_RECHECK_MS,
  HOME_PAGE_ROUTE,
  fetchHomePage,
  homeAggregatorFeedsStrips,
  homeAggregatorState,
  overlayAnswerOf,
  resetHomeAggregator,
  type HomePagePayload,
} from './homeAggregatorClient';

const PAYLOAD: HomePagePayload = {
  cursor: 'abc',
  page: { posts: [{ id: 'p1' }], turismo: [], journeys: [], events: [], help: [] },
  overlay: { stamped: ['p1'], reposted: [], saved: [], blocked: ['u9'], order: ['p1'], story_order: ['s1'] },
  stories: [{ id: 's1', user_id: 'u1' }],
  shorts: { rows: [{ id: 'sh1' }], tokens: { sh1: { exp: 9_999_999_999, sig: 'x' } }, ttl: 1800 },
  reasons: { p1: 'recent' },
  personalized: false,
  generatedAt: '2026-10-07T12:00:00Z',
};

function transport(status: number | 'network', body: unknown = PAYLOAD, now = 1_000) {
  const fetch = vi.fn(async () => {
    if (status === 'network') throw new TypeError('Failed to fetch');
    return new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  });
  return { fetch: fetch as unknown as typeof globalThis.fetch, now: () => now, calls: fetch };
}

beforeEach(() => resetHomeAggregator());
afterEach(() => resetHomeAggregator());

describe('fetchHomePage', () => {
  it('asks with the bearer, the cursor and the excluded Shorts', async () => {
    const t = transport(200);
    await fetchHomePage('jwt-1', 'cur', ['a', 'b'], t);
    const [url, init] = t.calls.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`${HOME_PAGE_ROUTE}?cursor=cur&exclude=a%2Cb`);
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer jwt-1');
  });

  it('a 200 is "served" and is remembered for an hour, across page loads (localStorage)', async () => {
    const outcome = await fetchHomePage('jwt', null, [], transport(200, PAYLOAD, 1_000));
    expect(outcome.kind).toBe('served');
    expect(homeAggregatorState(1_000)).toBe('serving');
    expect(homeAggregatorFeedsStrips(1_000 + AGGREGATOR_MEMORY_MS - 1)).toBe(true);
    expect(homeAggregatorState(1_000 + AGGREGATOR_MEMORY_MS)).toBe('unknown');
    expect(JSON.parse(window.localStorage.getItem('himmih.home.aggregator')!)).toEqual({ state: 'serving', until: 1_000 + AGGREGATOR_MEMORY_MS });
  });

  it('a 404 is "off" for ten minutes, so today\'s requests run', async () => {
    expect((await fetchHomePage('jwt', null, [], transport(404, { code: 'AGGREGATOR_OFF' }))).kind).toBe('off');
    expect(homeAggregatorState(1_000)).toBe('off');
    expect(homeAggregatorFeedsStrips(1_000)).toBe(false);
    expect(homeAggregatorState(1_000 + AGGREGATOR_OFF_RECHECK_MS)).toBe('unknown');
  });

  it('a 429, 5xx, bad body or no network is "unavailable" and remembers nothing', async () => {
    for (const t of [transport(429), transport(503), transport(200, { nope: true }), transport('network')]) {
      expect((await fetchHomePage('jwt', null, [], t)).kind).toBe('unavailable');
    }
    expect(homeAggregatorState(1_000)).toBe('unknown');
  });

  it('maps the overlay into the feed\'s answer shape', () => {
    expect(overlayAnswerOf(PAYLOAD)).toEqual({ stamped: ['p1'], reposted: [], saved: [], blocked: ['u9'], order: ['p1'], storyOrder: ['s1'] });
    expect(overlayAnswerOf({ ...PAYLOAD, overlay: { ...PAYLOAD.overlay, order: [], story_order: [] } })).toMatchObject({ order: null, storyOrder: null });
  });
});
