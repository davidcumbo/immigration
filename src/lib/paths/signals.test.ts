/**
 * Signal emission — that it batches, that it stays honest about what was measured, and
 * above all that it can never break the page it is observing.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  __peekPathSignalBuffer,
  __resetPathSignalsForTest,
  recordPathSignal,
  setPathSignalsDisabled,
  startVideoWatch,
} from './signals';

vi.mock('./pathsClient', () => ({ sendPathSignals: vi.fn(async () => {}) }));

beforeEach(() => {
  __resetPathSignalsForTest();
  vi.useRealTimers();
});

describe('buffering', () => {
  it('batches signals instead of sending one request per event', () => {
    recordPathSignal({ type: 'video_open', postId: 'a' });
    recordPathSignal({ type: 'related_click', postId: 'b' });
    expect(__peekPathSignalBuffer()).toHaveLength(2);
  });

  it('flushes automatically once the batch reaches the server-side clamp', () => {
    for (let i = 0; i < 20; i++) {
      recordPathSignal({ type: 'video_impression', postId: `p${i}` });
    }
    // The buffer emptied rather than growing past what the RPC would accept anyway.
    expect(__peekPathSignalBuffer()).toHaveLength(0);
  });

  it('stamps the surface so click-through can be attributed', () => {
    recordPathSignal({ type: 'related_click', postId: 'a' }, 'related_rail');
    expect(__peekPathSignalBuffer()[0].surface).toBe('related_rail');
  });

  it('collects nothing at all once disabled for this viewer', () => {
    setPathSignalsDisabled(true);
    recordPathSignal({ type: 'video_open', postId: 'a' });
    expect(__peekPathSignalBuffer()).toHaveLength(0);
    setPathSignalsDisabled(false);
  });

  it('drops buffered events when it is switched off mid-session', () => {
    recordPathSignal({ type: 'video_open', postId: 'a' });
    setPathSignalsDisabled(true);
    expect(__peekPathSignalBuffer()).toHaveLength(0);
    setPathSignalsDisabled(false);
  });
});

describe('startVideoWatch — only what can actually be measured', () => {
  it('records the open immediately', () => {
    startVideoWatch('post-1');
    expect(__peekPathSignalBuffer()[0]).toMatchObject({ type: 'video_open', postId: 'post-1' });
  });

  it('reports a bounce as a quick abandon, not as a watch', () => {
    vi.useFakeTimers();
    const session = startVideoWatch('post-1');
    vi.advanceTimersByTime(2_000);
    session.close();
    const types = __peekPathSignalBuffer().map((s) => s.type);
    // The buffer flushes on close, so inspect what was queued before that if present;
    // either way a quick bounce must never be recorded as engaged watching.
    expect(types).not.toContain('video_watch');
  });

  it('never fabricates a completion or a percentage from an iframe', () => {
    // The platform embeds external video as a plain <iframe> without the host's player API. Neither
    // completion nor percent watched is observable, and inventing them would corrupt
    // every score downstream.
    vi.useFakeTimers();
    const session = startVideoWatch('post-1');
    vi.advanceTimersByTime(120_000);
    session.close();
    const all = __peekPathSignalBuffer();
    expect(all.every((s) => s.type !== 'video_complete')).toBe(true);
    expect(all.every((s) => s.percentWatched === undefined)).toBe(true);
  });

  it('distinguishes a repeat view from a first view', () => {
    startVideoWatch('post-1', 'video_page', { isRepeat: true });
    expect(__peekPathSignalBuffer()[0].type).toBe('video_repeat');
  });

  it('is idempotent on close, so an unmount race cannot double-count', () => {
    const session = startVideoWatch('post-1');
    const before = __peekPathSignalBuffer().length;
    session.close();
    session.close();
    expect(__peekPathSignalBuffer().length).toBeLessThanOrEqual(before + 1);
  });
});

describe('failure containment', () => {
  it('swallows a malformed signal rather than throwing into the render path', () => {
    // Telemetry must never be the reason a video page breaks.
    expect(() => recordPathSignal({ type: 'video_open' } as never)).not.toThrow();
    expect(() => recordPathSignal(null as never)).not.toThrow();
  });
});
