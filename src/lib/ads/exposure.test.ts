// @vitest-environment jsdom
/**
 * The viewability measurement (exposure.ts) — what a CPM advertiser pays for. In particular the
 * sponsored Short's rule: on screen is an impression, but "viewed" needs its video to have really
 * played for two continuous seconds; a poster left by a refused autoplay never counts.
 */
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const track = vi.hoisted(() => vi.fn());
vi.mock('../adEvents', () => ({ adEvents: { track } }));
vi.mock('./readerState', () => ({ recordAdExposure: vi.fn() }));

import { useAdExposure, VIDEO_VIEWABLE_DWELL_MS, VIEWABLE_DWELL_MS } from './exposure';
import { testUnit } from './testFixtures';
import type { AdSlotChoice } from './types';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const choice: AdSlotChoice = { unit: testUnit({ format: 'VIDEO' }), placement: 'SHORTS', reasons: [{ kind: 'broad' }], slotKey: 'SHORTS:for_you#0', preview: false };

/** The page's one IntersectionObserver, driven by hand. */
let report: ((ratio: number) => void) | null = null;
class FakeObserver {
  constructor(private readonly callback: IntersectionObserverCallback) {
    report = (ratio) => this.callback(
      [{ isIntersecting: ratio > 0, intersectionRatio: ratio } as IntersectionObserverEntry],
      this as unknown as IntersectionObserver,
    );
  }
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords() { return []; }
}

function Probe({ viewable, dwellMs }: { viewable?: boolean; dwellMs?: number }) {
  const ref = useAdExposure<HTMLDivElement>(choice, 'viewer-1', { dwellMs, viewable });
  return React.createElement('div', { ref });
}

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const render = async (props: { viewable?: boolean; dwellMs?: number }) => {
  await act(async () => { root.render(React.createElement(Probe, props)); });
};
const show = async (ratio: number) => { await act(async () => { report!(ratio); }); };
const wait = async (ms: number) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };
const types = () => track.mock.calls.map(([event]) => (event as { type: string }).type);

beforeEach(() => {
  vi.useFakeTimers();
  track.mockClear();
  report = null;
  vi.stubGlobal('IntersectionObserver', FakeObserver);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('useAdExposure', () => {
  it('measures an image ad as before: one second at least half in view', async () => {
    await render({});
    await show(0.6);
    expect(types()).toEqual(['IMPRESSION']);
    await wait(VIEWABLE_DWELL_MS - 1);
    expect(types()).toEqual(['IMPRESSION']);
    await wait(1);
    expect(types()).toEqual(['IMPRESSION', 'VIEWABLE']);
  });

  it('counts a sponsored Short as seen only once its video has played two seconds on screen', async () => {
    await render({ dwellMs: VIDEO_VIEWABLE_DWELL_MS, viewable: false });
    await show(1);
    // On screen: an impression at once, whatever the video is doing.
    expect(types()).toEqual(['IMPRESSION']);
    // Autoplay refused: the poster sits there and nothing more is ever counted.
    await wait(10_000);
    expect(types()).toEqual(['IMPRESSION']);
    // It starts playing: two seconds from now, not from when it appeared.
    await render({ dwellMs: VIDEO_VIEWABLE_DWELL_MS, viewable: true });
    await wait(VIDEO_VIEWABLE_DWELL_MS - 1);
    expect(types()).toEqual(['IMPRESSION']);
    await wait(1);
    expect(types()).toEqual(['IMPRESSION', 'VIEWABLE']);
  });

  it('starts the two seconds again when playback stops before them', async () => {
    await render({ dwellMs: VIDEO_VIEWABLE_DWELL_MS, viewable: true });
    await show(1);
    await wait(1500);
    await render({ dwellMs: VIDEO_VIEWABLE_DWELL_MS, viewable: false }); // buffering, or failed
    await wait(1000);
    await render({ dwellMs: VIDEO_VIEWABLE_DWELL_MS, viewable: true });
    await wait(1500);
    expect(types()).toEqual(['IMPRESSION']);
    await wait(500);
    expect(types()).toEqual(['IMPRESSION', 'VIEWABLE']);
  });

  it('never counts a playing video that is less than half on screen', async () => {
    await render({ dwellMs: VIDEO_VIEWABLE_DWELL_MS, viewable: true });
    await show(0.3);
    await wait(10_000);
    expect(types()).toEqual(['IMPRESSION']);
  });
});
