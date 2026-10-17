// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useBefore } from './useBefore';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let root: Root | null = null;
let seen: boolean[] = [];

function Probe({ deadline }: { deadline: number }) {
  seen.push(useBefore(deadline));
  return null;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  seen = [];
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  vi.useRealTimers();
});

describe('useBefore', () => {
  it('renders again the moment the deadline passes', () => {
    const deadline = Date.now() + 1_000;
    root = createRoot(document.createElement('div'));
    act(() => root!.render(<Probe deadline={deadline} />));
    expect(seen.at(-1)).toBe(true);
    act(() => { vi.advanceTimersByTime(1_000); });
    expect(seen.at(-1)).toBe(false);
  });

  it('round 8: a timer that fires while the clock, set back meanwhile, is still before the deadline waits again', () => {
    const start = Date.now();
    const deadline = start + 1_000;
    root = createRoot(document.createElement('div'));
    act(() => root!.render(<Probe deadline={deadline} />));
    vi.setSystemTime(start - 5_000); // the clock is set back five seconds
    act(() => { vi.advanceTimersByTime(1_000); }); // the timer fires: still 4 s before the deadline
    expect(seen.at(-1)).toBe(true);
    act(() => { vi.advanceTimersByTime(5_000); }); // the deadline, by the clock
    expect(seen.at(-1)).toBe(false);
  });
});
