// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AGGREGATOR_MEMORY_MS,
  AGGREGATOR_OFF_RECHECK_MS,
  HOME_PAGE_ROUTE,
  beginHomeFirstPage,
  fetchHomePage,
  homeAggregatorFeedsStrips,
  homeAggregatorState,
  homeFirstPageAnswer,
  homeStripsVerdict,
  journeyAnswerOf,
  overlayAnswerOf,
  resetHomeAggregator,
  settleHomeFirstPage,
  subscribeHomeFirstPage,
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

  it('validates the per-viewer half positively: a missing or malformed list is "unavailable", never "nobody is blocked"', async () => {
    const broken: unknown[] = [
      { ...PAYLOAD, overlay: { ...PAYLOAD.overlay, blocked: undefined } },
      { ...PAYLOAD, overlay: { ...PAYLOAD.overlay, blocked: null } },
      { ...PAYLOAD, overlay: { ...PAYLOAD.overlay, blocked: [42] } },
      { ...PAYLOAD, overlay: { ...PAYLOAD.overlay, blocked: 'u9' } },
      { ...PAYLOAD, overlay: { ...PAYLOAD.overlay, stamped: undefined } },
      { ...PAYLOAD, overlay: { ...PAYLOAD.overlay, reposted: [null] } },
      { ...PAYLOAD, overlay: { ...PAYLOAD.overlay, saved: {} } },
      { ...PAYLOAD, overlay: { ...PAYLOAD.overlay, story_order: [{ id: 's1' }] } },
      { ...PAYLOAD, stories: [{ id: 's1' }] },
      { ...PAYLOAD, stories: [{ id: 's1', user_id: null }] },
      { ...PAYLOAD, stories: [null] },
      { ...PAYLOAD, shorts: { ...PAYLOAD.shorts, tokens: null } },
    ];
    for (const body of broken) {
      expect((await fetchHomePage('jwt', null, [], transport(200, body))).kind).toBe('unavailable');
    }
    expect(homeAggregatorState(1_000)).toBe('unknown');
    expect((await fetchHomePage('jwt', null, [], transport(200, PAYLOAD))).kind).toBe('served');
  });

  it('maps the overlay into the feed\'s answer shape', () => {
    expect(overlayAnswerOf(PAYLOAD)).toEqual({ stamped: ['p1'], reposted: [], saved: [], blocked: ['u9'], order: ['p1'], storyOrder: ['s1'] });
    expect(overlayAnswerOf({ ...PAYLOAD, overlay: { ...PAYLOAD.overlay, order: [], story_order: [] } })).toMatchObject({ order: null, storyOrder: null });
  });
});

describe('journeyAnswerOf — the journey cards\' state the aggregator carried', () => {
  const J1 = '00000000-0000-4000-8000-000000000001';
  const J2 = '00000000-0000-4000-8000-000000000002';
  const carrying = (journeys: unknown) => ({ ...PAYLOAD, overlay: { ...PAYLOAD.overlay, journeys } }) as HomePagePayload;

  it('reads it, kept to the journeys on the page — the counters are on the rows, not here', () => {
    const answer = journeyAnswerOf(carrying({ stamped: [J1, 'p1'], reposted: [], saved: [J2] }), [J1, J2]);
    expect(answer).toEqual({ stamped: [J1], reposted: [], saved: [J2], counts: new Map() });
  });

  it('not carried (an older Worker, the migration not applied) is null: the Feed asks once for the page', () => {
    expect(journeyAnswerOf(PAYLOAD, [J1])).toBeNull();
    expect(journeyAnswerOf(carrying(null), [J1])).toBeNull();
  });

  it('a shape not to trust is null too — never an empty answer that unstamps everything', () => {
    for (const journeys of [[], 'x', { stamped: [J1] }, { stamped: J1, reposted: [], saved: [] }, { stamped: [1], reposted: [], saved: [] }]) {
      expect(journeyAnswerOf(carrying(journeys), [J1])).toBeNull();
    }
  });

  it('a payload without it is still a served page', async () => {
    expect((await fetchHomePage('jwt', null, [], transport(200, PAYLOAD))).kind).toBe('served');
    expect((await fetchHomePage('jwt', null, [], transport(200, carrying({ stamped: [], reposted: [], saved: [] })))).kind).toBe('served');
  });
});

describe('the feed\'s first page, as the strips around it see it', () => {
  it('with nothing remembered and nothing asked yet, the strips wait', () => {
    expect(homeFirstPageAnswer().phase).toBe('none');
    expect(homeStripsVerdict(1_000)).toBe('wait');
  });

  it('wait while the first page is pending, even when "serving" is remembered', async () => {
    await fetchHomePage('jwt', null, [], transport(200, PAYLOAD, 1_000));
    expect(homeStripsVerdict(1_000)).toBe('seeded');
    beginHomeFirstPage(2_000);
    expect(homeStripsVerdict(2_000)).toBe('wait');
  });

  it('served: seeded for as long as a served answer is remembered, then like no answer at all', () => {
    const epoch = beginHomeFirstPage(1_000);
    settleHomeFirstPage(epoch, 'served', 1_000);
    expect(homeStripsVerdict(1_000 + AGGREGATOR_MEMORY_MS - 1)).toBe('seeded');
    expect(homeStripsVerdict(1_000 + AGGREGATOR_MEMORY_MS)).toBe('wait');
  });

  it.each(['off', 'unavailable', 'skipped'] as const)('%s: the strips fetch on their own, even when "serving" is remembered', async (phase) => {
    await fetchHomePage('jwt', null, [], transport(200, PAYLOAD, 1_000));
    const epoch = beginHomeFirstPage(1_000);
    settleHomeFirstPage(epoch, phase, 1_000);
    expect(homeStripsVerdict(1_000)).toBe('fetch');
  });

  it('remembered "off" with nothing asked yet: fetch at once; remembered "serving": seeded', async () => {
    await fetchHomePage('jwt', null, [], transport(404, { code: 'AGGREGATOR_OFF' }, 1_000));
    expect(homeStripsVerdict(1_000)).toBe('fetch');
    resetHomeAggregator();
    await fetchHomePage('jwt', null, [], transport(200, PAYLOAD, 1_000));
    resetFirstPageOnly();
    expect(homeStripsVerdict(1_000)).toBe('seeded');
  });

  it.each(['off', 'unavailable', 'skipped'] as const)(
    'a later first page after "%s": the strips go on fetching (holding them would refetch every strip request)',
    (phase) => {
      settleHomeFirstPage(beginHomeFirstPage(1_000), phase, 1_000);
      beginHomeFirstPage(2_000);
      expect(homeStripsVerdict(2_000)).toBe('fetch');
    },
  );

  it('a later first page after "served": the strips wait for it', () => {
    settleHomeFirstPage(beginHomeFirstPage(1_000), 'off', 1_000);
    settleHomeFirstPage(beginHomeFirstPage(2_000), 'served', 2_000);
    beginHomeFirstPage(3_000);
    expect(homeStripsVerdict(3_000)).toBe('wait');
  });

  it('a first page with "off" remembered: the feed will not ask the aggregator, so the strips fetch at once', async () => {
    await fetchHomePage('jwt', null, [], transport(404, { code: 'AGGREGATOR_OFF' }, 1_000));
    beginHomeFirstPage(1_000);
    expect(homeStripsVerdict(1_000)).toBe('fetch');
  });

  it('only the latest first page counts, and each is settled once', () => {
    const older = beginHomeFirstPage(1_000);
    const newer = beginHomeFirstPage(1_100);
    settleHomeFirstPage(older, 'unavailable', 1_200); // a late answer to a replaced request
    expect(homeFirstPageAnswer()).toMatchObject({ epoch: newer, phase: 'pending' });
    settleHomeFirstPage(newer, 'served', 1_300);
    settleHomeFirstPage(newer, 'skipped', 1_400); // the loader's final "skipped" is a no-op now
    expect(homeFirstPageAnswer()).toMatchObject({ epoch: newer, phase: 'served' });
  });

  it('tells its subscribers, and stops when they leave', () => {
    const listener = vi.fn();
    const leave = subscribeHomeFirstPage(listener);
    const epoch = beginHomeFirstPage(1_000);
    settleHomeFirstPage(epoch, 'off', 1_000);
    expect(listener).toHaveBeenCalledTimes(2);
    leave();
    beginHomeFirstPage(2_000);
    expect(listener).toHaveBeenCalledTimes(2);
  });
});

/** Forgets the first page but keeps the memory: a new page load with "serving" remembered. */
function resetFirstPageOnly() {
  const saved = window.localStorage.getItem('himmih.home.aggregator');
  resetHomeAggregator();
  if (saved) window.localStorage.setItem('himmih.home.aggregator', saved);
}
