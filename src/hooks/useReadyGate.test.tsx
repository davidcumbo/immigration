// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useReadyGate } from './useReadyGate';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let seen: boolean[] = [];
function Section({ ready, armed }: { ready: boolean; armed?: boolean }) {
  seen.push(useReadyGate(ready, 1000, armed));
  return null;
}

let root: Root | null = null;
let host: HTMLDivElement | null = null;
function render(props: { ready: boolean; armed?: boolean }) {
  if (!root) {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  }
  act(() => root!.render(<Section {...props} />));
}
const now = () => seen[seen.length - 1];
const advance = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });

beforeEach(() => {
  vi.useFakeTimers();
  seen = [];
});
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
  vi.useRealTimers();
});

describe('useReadyGate', () => {
  it('opens at the deadline counted from mount when armed (the default)', () => {
    render({ ready: false });
    advance(999);
    expect(now()).toBe(false);
    advance(1);
    expect(now()).toBe(true);
  });

  it('does not run the deadline while not armed, and gives the full deadline from arming', () => {
    render({ ready: false, armed: false });
    advance(5000);
    expect(now()).toBe(false);
    render({ ready: false, armed: true });
    advance(999);
    expect(now()).toBe(false);
    advance(1);
    expect(now()).toBe(true);
  });

  it('a deadline disarmed before it ran out starts again, in full, when re-armed', () => {
    // The Home strips on a warm open: armed at mount, held when the feed's first page starts.
    render({ ready: false, armed: true });
    advance(600);
    render({ ready: false, armed: false });
    advance(5000);
    expect(now()).toBe(false);
    render({ ready: false, armed: true });
    advance(999);
    expect(now()).toBe(false);
    advance(1);
    expect(now()).toBe(true);
  });

  it('opens at once when ready, armed or not, and stays open', () => {
    render({ ready: true, armed: false });
    expect(now()).toBe(true);
    render({ ready: false, armed: false });
    expect(now()).toBe(true);
  });
});
