import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Session } from '@supabase/supabase-js';

/**
 * What matters here is what reaches the wire, because that is what gets BILLED:
 * one row per real exposure, keyed so a re-render or a scroll-back cannot produce a second
 * charge, and nothing at all for a signed-out reader.
 */

const getSession = vi.fn();
vi.mock('./supabase', () => ({ supabase: { auth: { getSession } } }));

function session(userId = 'viewer-1'): Session {
  return { user: { id: userId } } as unknown as Session;
}

/** The parsed `events` array of every POST made to the reporting endpoint. */
function sentBatches(fetchMock: ReturnType<typeof vi.fn>) {
  return fetchMock.mock.calls.map(([, init]) => JSON.parse((init as RequestInit).body as string).events);
}

let fetchMock: ReturnType<typeof vi.fn>;
let adEvents: typeof import('./adEvents').adEvents;

beforeEach(async () => {
  vi.resetModules();
  vi.useFakeTimers();
  getSession.mockResolvedValue({ data: { session: { access_token: 'token-abc' } } });
  fetchMock = vi.fn().mockResolvedValue({ ok: true });
  vi.stubGlobal('fetch', fetchMock);
  ({ adEvents } = await import('./adEvents'));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  getSession.mockReset();
});

describe('reporting an exposure', () => {
  it('sends the queued events to the ad-events route with the viewer bearer token', async () => {
    adEvents.viewable(session(), 'unit-1');
    await vi.runAllTimersAsync();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/social/ad-events');
    expect((init as RequestInit).method).toBe('POST');
    expect((init as Record<string, unknown>).keepalive).toBe(true);
    expect((init as RequestInit).headers).toMatchObject({ Authorization: 'Bearer token-abc' });
    expect(sentBatches(fetchMock)[0]).toEqual([
      { unit_id: 'unit-1', event_type: 'VIEWABLE', idempotency_key: expect.stringContaining('unit-1:viewer-1:VIEWABLE:') },
    ]);
  });

  it('batches events queued in the same scroll into one request', async () => {
    adEvents.impression(session(), 'unit-1');
    adEvents.viewable(session(), 'unit-1');
    adEvents.impression(session(), 'unit-2');
    await vi.runAllTimersAsync();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(sentBatches(fetchMock)[0]).toHaveLength(3);
  });

  it('reports nothing at all for a signed-out reader', async () => {
    adEvents.impression(null, 'unit-1');
    adEvents.viewable(null, 'unit-1');
    adEvents.click(null, 'unit-1');
    await vi.runAllTimersAsync();

    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('the idempotency key', () => {
  it('repeats for the same viewer, ad and event type within the hour, so a re-render cannot double-charge', async () => {
    adEvents.viewable(session(), 'unit-1');
    await vi.runAllTimersAsync();
    adEvents.viewable(session(), 'unit-1');
    await vi.runAllTimersAsync();

    const [first, second] = sentBatches(fetchMock);
    expect(second[0].idempotency_key).toBe(first[0].idempotency_key);
  });

  it('differs per viewer, so one reader cannot suppress another reader impression', async () => {
    adEvents.viewable(session('viewer-1'), 'unit-1');
    adEvents.viewable(session('viewer-2'), 'unit-1');
    await vi.runAllTimersAsync();

    const [batch] = sentBatches(fetchMock);
    expect(batch[0].idempotency_key).not.toBe(batch[1].idempotency_key);
  });

  it('differs per event type, so a click never collides with its own impression', async () => {
    adEvents.viewable(session(), 'unit-1');
    adEvents.click(session(), 'unit-1');
    await vi.runAllTimersAsync();

    const [batch] = sentBatches(fetchMock);
    expect(batch[0].idempotency_key).not.toBe(batch[1].idempotency_key);
  });
});

describe('when the page is going away', () => {
  it('flushNow sends immediately instead of waiting out the debounce', async () => {
    adEvents.viewable(session(), 'unit-1');
    expect(fetchMock).not.toHaveBeenCalled(); // still debouncing

    adEvents.flushNow();
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('a failed send is swallowed — a lost impression must never surface to the reader', async () => {
    fetchMock.mockRejectedValue(new Error('offline'));
    adEvents.viewable(session(), 'unit-1');
    await expect(vi.runAllTimersAsync()).resolves.not.toThrow();
  });

  it('sends nothing when the session ended between queueing and sending', async () => {
    getSession.mockResolvedValue({ data: { session: null } });
    adEvents.viewable(session(), 'unit-1');
    await vi.runAllTimersAsync();

    expect(fetchMock).not.toHaveBeenCalled();
  });
});
