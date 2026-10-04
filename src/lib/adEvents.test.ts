import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdEventInput } from './adEvents';

/**
 * What matters here is what reaches the wire, because ingestion bills from it: one row per real
 * event, keyed so a re-render or a retry cannot count twice, attributed to the reader who saw it —
 * never to whoever is signed in by the time the batch leaves — and preview traffic kept apart.
 */

const getSession = vi.fn();
vi.mock('./supabase', () => ({ supabase: { auth: { getSession } } }));

const UNIT = '11111111-1111-4111-8111-111111111111';
const UNIT_2 = '22222222-2222-4222-8222-222222222222';

function event(overrides: Partial<AdEventInput> = {}): AdEventInput {
  return { viewerId: 'viewer-1', unitId: UNIT, type: 'VIEWABLE', placement: 'FEED', preview: false, ...overrides };
}

function signedIn(userId = 'viewer-1') {
  getSession.mockResolvedValue({ data: { session: { access_token: 'token-abc', user: { id: userId } } } });
}

/** Every POST body sent to the endpoint. */
function sentBodies(fetchMock: ReturnType<typeof vi.fn>) {
  return fetchMock.mock.calls.map(([, init]) => JSON.parse((init as RequestInit).body as string));
}

let fetchMock: ReturnType<typeof vi.fn>;
let adEvents: typeof import('./adEvents').adEvents;
let adEventKey: typeof import('./adEvents').adEventKey;
let queue: typeof import('./adEvents').__adEventsQueueForTests;

beforeEach(async () => {
  vi.resetModules();
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-10-04T10:15:00Z'));
  signedIn();
  fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200 });
  vi.stubGlobal('fetch', fetchMock);
  ({ adEvents, adEventKey, __adEventsQueueForTests: queue } = await import('./adEvents'));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  getSession.mockReset();
});

describe('sending', () => {
  it('posts the batch with the bearer token, keepalive, the placement and the signals', async () => {
    adEvents.track(event({ signals: { matched: ['language'] } }));
    await vi.runAllTimersAsync();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/social/ad-events');
    expect((init as RequestInit).method).toBe('POST');
    expect((init as Record<string, unknown>).keepalive).toBe(true);
    expect((init as RequestInit).headers).toMatchObject({ Authorization: 'Bearer token-abc' });
    expect(sentBodies(fetchMock)[0]).toEqual({
      preview: false,
      events: [{
        unit_id: UNIT,
        event_type: 'VIEWABLE',
        placement: 'FEED',
        idempotency_key: expect.stringContaining(`${UNIT}:FEED:VIEWABLE:`),
        signals: { matched: ['language'] },
      }],
    });
  });

  it('sends the events of one gesture in one request', async () => {
    adEvents.track(event({ type: 'IMPRESSION' }));
    adEvents.track(event({ type: 'VIEWABLE' }));
    adEvents.track(event({ unitId: UNIT_2, type: 'IMPRESSION' }));
    await vi.runAllTimersAsync();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(sentBodies(fetchMock)[0].events).toHaveLength(3);
  });

  it('keeps a batch to 30 events, well inside the route body limit', async () => {
    for (let i = 0; i < 45; i++) adEvents.track(event({ unitId: `${UNIT.slice(0, -2)}${String(i).padStart(2, '0')}` }));
    await vi.runAllTimersAsync();

    const sizes = sentBodies(fetchMock).map((body) => body.events.length);
    expect(sizes).toEqual([30, 15]);
    for (const [, init] of fetchMock.mock.calls) {
      expect(String((init as RequestInit).body).length).toBeLessThan(16 * 1024);
    }
  });

  it('flushNow sends at once instead of waiting out the debounce', async () => {
    adEvents.track(event());
    expect(fetchMock).not.toHaveBeenCalled();
    adEvents.flushNow();
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('attribution', () => {
  it('drops events of a reader who is no longer the one signed in', async () => {
    adEvents.track(event({ viewerId: 'viewer-1' }));
    signedIn('viewer-2'); // account switched before the batch left
    await vi.runAllTimersAsync();

    expect(fetchMock).not.toHaveBeenCalled();
    expect(queue()).toHaveLength(0);
  });

  it('sends nothing, and keeps nothing, once signed out', async () => {
    adEvents.track(event());
    getSession.mockResolvedValue({ data: { session: null } });
    await vi.runAllTimersAsync();

    expect(fetchMock).not.toHaveBeenCalled();
    expect(queue()).toHaveLength(0);
  });

  it('never mixes staff-preview events with billable ones in one request', async () => {
    adEvents.track(event({ preview: false }));
    adEvents.track(event({ unitId: UNIT_2, preview: true }));
    await vi.runAllTimersAsync();

    const bodies = sentBodies(fetchMock);
    expect(bodies.map((body) => body.preview).sort()).toEqual([false, true]);
    for (const body of bodies) expect(body.events).toHaveLength(1);
  });
});

describe('the idempotency key', () => {
  it('is the same for the same reader, ad, placement and type within the hour', () => {
    const now = Date.parse('2026-10-04T10:15:00Z');
    expect(adEventKey(event(), now)).toBe(adEventKey(event(), now + 30 * 60 * 1000));
    expect(adEventKey(event(), now)).not.toBe(adEventKey(event(), now + 60 * 60 * 1000));
  });

  it('differs per reader, per placement and per type', () => {
    const now = Date.now();
    const base = adEventKey(event(), now);
    expect(adEventKey(event({ viewerId: 'viewer-2' }), now)).not.toBe(base);
    expect(adEventKey(event({ placement: 'STORIES' }), now)).not.toBe(base);
    expect(adEventKey(event({ type: 'LINK_CLICK' }), now)).not.toBe(base);
  });

  it('fits the 200 characters ingestion keeps', () => {
    const key = adEventKey(event({ viewerId: 'x'.repeat(300) }), Date.now());
    expect(key.length).toBeLessThanOrEqual(200);
  });
});

describe('failures', () => {
  it('retries after a rate limit or a server error, and drops a request the server refused as wrong', async () => {
    fetchMock
      .mockResolvedValueOnce({ ok: false, status: 429 })
      .mockResolvedValueOnce({ ok: false, status: 503 })
      .mockResolvedValueOnce({ ok: true, status: 200 });
    adEvents.track(event());
    await vi.advanceTimersByTimeAsync(3_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    // The same event, retried under the same key — ingestion counts it once.
    const keys = sentBodies(fetchMock).map((body) => body.events[0].idempotency_key);
    expect(new Set(keys).size).toBe(1);

    fetchMock.mockReset().mockResolvedValue({ ok: false, status: 400 });
    adEvents.track(event({ unitId: UNIT_2 }));
    await vi.runAllTimersAsync();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(queue()).toHaveLength(0);
  });

  it('gives up after three attempts, and a network error never surfaces', async () => {
    fetchMock.mockRejectedValue(new Error('offline'));
    adEvents.track(event());
    await expect(vi.runAllTimersAsync()).resolves.not.toThrow();
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(queue()).toHaveLength(0);
  });
});
