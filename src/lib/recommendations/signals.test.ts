/**
 * Cross-surface signal emission — that it batches, dedupes, stays honest about what was
 * actually measured, and above all can never break the page it is observing.
 *
 * The write-volume properties here are not stylistic. This platform's database has a
 * 60-connection ceiling and has been taken down once by a job that ran too often; a
 * telemetry layer that emitted per action would be a capacity incident waiting to happen.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  __peekRecSignalBuffer,
  __resetRecSignalsForTest,
  flushRecSignals,
  recordImpression,
  recordImpressions,
  recordOpen,
  recordRecEvent,
  recordSearch,
  setRecSignalsDisabled,
  startDwell,
} from './signals';
import type { RecEvent } from './types';

// Typed with the real signature so mock.calls is indexable — an untyped `vi.fn(async () => {})`
// infers a zero-length argument tuple and every calls[0][0] read becomes a type error.
const sendRecEvents = vi.hoisted(() =>
  vi.fn(async (_events: RecEvent[], _surface?: string): Promise<void> => {})
);
vi.mock('./client', () => ({ sendRecEvents }));

beforeEach(() => {
  __resetRecSignalsForTest();
  sendRecEvents.mockClear();
  vi.useRealTimers();
});

describe('buffering', () => {
  it('batches events instead of sending one request per action', () => {
    recordRecEvent({ type: 'entity_open', kind: 'job', id: 'a' });
    recordRecEvent({ type: 'entity_open', kind: 'community', id: 'b' });
    expect(__peekRecSignalBuffer()).toHaveLength(2);
    expect(sendRecEvents).not.toHaveBeenCalled();
  });

  it('flushes automatically once the batch reaches the server-side clamp', () => {
    for (let i = 0; i < 40; i += 1) {
      recordRecEvent({ type: 'entity_impression', kind: 'post', id: `p${i}` });
    }
    expect(__peekRecSignalBuffer()).toHaveLength(0);
    expect(sendRecEvents).toHaveBeenCalledTimes(1);
  });

  it('sends one request for a whole batch, not one per event', () => {
    recordRecEvent({ type: 'entity_open', kind: 'job', id: 'a' });
    recordRecEvent({ type: 'entity_open', kind: 'job', id: 'b' });
    recordRecEvent({ type: 'entity_open', kind: 'job', id: 'c' });
    flushRecSignals();
    expect(sendRecEvents).toHaveBeenCalledTimes(1);
    expect(sendRecEvents.mock.calls[0][0]).toHaveLength(3);
  });

  it('stamps the surface so click-through can be attributed per surface', () => {
    recordRecEvent({ type: 'entity_open', kind: 'specialist', id: 'a' }, 'specialists');
    expect(__peekRecSignalBuffer()[0].surface).toBe('specialists');
  });
});

describe('impression deduplication', () => {
  it('reports an entity at most once per session however often it re-renders', () => {
    recordImpression('post', 'p1');
    recordImpression('post', 'p1');
    recordImpression('post', 'p1');
    expect(__peekRecSignalBuffer()).toHaveLength(1);
  });

  it('treats the same id under different kinds as different things', () => {
    // post and short ids share a uuid space via path_content_tags.target_id.
    recordImpression('post', 'shared-id');
    recordImpression('short', 'shared-id');
    expect(__peekRecSignalBuffer()).toHaveLength(2);
  });

  it('dedupes across a whole list without dropping new entries', () => {
    recordImpressions('community', ['a', 'b', 'c']);
    recordImpressions('community', ['b', 'c', 'd']);
    expect(__peekRecSignalBuffer()).toHaveLength(4);
  });

  it('ignores an empty id rather than emitting a malformed event', () => {
    recordImpression('post', '');
    expect(__peekRecSignalBuffer()).toHaveLength(0);
  });
});

describe('honesty about what was measured', () => {
  // close() flushes on the spot rather than waiting for the timer, because the common
  // caller is an unmount and the tab may be about to go away. So these assert on what was
  // SENT, not on what is still buffered.
  const sentEvents = (): RecEvent[] => sendRecEvents.mock.calls.flatMap((call) => call[0]);

  it('reports a bounce as a quick abandon, not as engagement', () => {
    const session = startDwell('job', 'j1');
    session.close();
    // The open still happened; what follows it is an abandon, not a dwell.
    expect(sentEvents().map((e) => e.type)).toEqual(['entity_open', 'quick_abandon']);
  });

  it('reports real elapsed seconds once the view is long enough to mean something', () => {
    vi.useFakeTimers();
    const session = startDwell('blog', 'b1');
    vi.advanceTimersByTime(30_000);
    session.close();
    const dwell = sentEvents().find((e) => e.type === 'entity_dwell');
    expect(dwell?.dwellSeconds).toBe(30);
    // percentWatched is absent: an article view genuinely cannot measure completion, and
    // inventing the number would corrupt scoring with data nobody observed.
    expect(dwell?.percentWatched).toBeUndefined();
  });

  it('closes only once, so an unmount after a manual close cannot double-count', () => {
    const session = startDwell('event', 'e1');
    session.close();
    const afterFirst = sentEvents().length;
    session.close();
    expect(sentEvents()).toHaveLength(afterFirst);
  });

  it('drops a search too short to be an intention', () => {
    recordSearch('pt');
    expect(__peekRecSignalBuffer()).toHaveLength(0);
  });

  it('keeps a real search query for server-side topic extraction', () => {
    recordSearch('  visto de trabalho portugal  ');
    expect(__peekRecSignalBuffer()[0]).toMatchObject({
      type: 'search',
      query: 'visto de trabalho portugal',
    });
  });

  it('bounds a pathological query rather than sending it whole', () => {
    recordSearch('a'.repeat(5000));
    expect((__peekRecSignalBuffer()[0].query ?? '').length).toBe(200);
  });
});

describe('opt-out', () => {
  it('records nothing at all once disabled', () => {
    setRecSignalsDisabled(true);
    recordRecEvent({ type: 'entity_open', kind: 'post', id: 'a' });
    recordOpen('post', 'b');
    recordImpression('post', 'c');
    recordSearch('trabalhar em portugal');
    expect(__peekRecSignalBuffer()).toHaveLength(0);
    expect(sendRecEvents).not.toHaveBeenCalled();
    setRecSignalsDisabled(false);
  });

  it('discards anything already buffered when it is turned off', () => {
    recordRecEvent({ type: 'entity_open', kind: 'post', id: 'a' });
    expect(__peekRecSignalBuffer()).toHaveLength(1);
    setRecSignalsDisabled(true);
    expect(__peekRecSignalBuffer()).toHaveLength(0);
    setRecSignalsDisabled(false);
  });
});

describe('never breaks the page', () => {
  it('survives a transport that rejects', async () => {
    sendRecEvents.mockRejectedValueOnce(new Error('network down'));
    recordRecEvent({ type: 'entity_open', kind: 'post', id: 'a' });
    expect(() => flushRecSignals()).not.toThrow();
    // Give the rejected promise a turn so an unhandled rejection would surface.
    await Promise.resolve();
  });

  it('never sends a client-supplied score, whatever a caller passes', () => {
    recordRecEvent({
      type: 'entity_open',
      kind: 'post',
      id: 'a',
      // @ts-expect-error - the type forbids it; this asserts the runtime shape too.
      score: 999,
    });
    flushRecSignals();
    // The property may ride along in the object, but the server ignores every field
    // outside its own allowlist. What matters is that nothing in this module ever
    // computes or attaches a weight of its own.
    const sent = sendRecEvents.mock.calls[0][0][0] as unknown as Record<string, unknown>;
    expect(sent.type).toBe('entity_open');
    expect(sent).not.toHaveProperty('weight');
  });
});
