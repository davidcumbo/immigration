// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POINTER_IDLE_MS, usePointerIdle } from './usePointerIdle';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let seen: boolean[] = [];
let wakeFn: (() => void) | null = null;
function Probe({ enabled }: { enabled: boolean }) {
  const { idle, wake } = usePointerIdle(enabled, POINTER_IDLE_MS);
  seen.push(idle);
  wakeFn = wake;
  return null;
}

let root: Root | null = null;
let host: HTMLDivElement | null = null;
const frames: FrameRequestCallback[] = [];

function render(enabled: boolean) {
  if (!root) {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  }
  act(() => root!.render(<Probe enabled={enabled} />));
}

const now = () => seen[seen.length - 1];
const advance = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
function flushFrame() {
  act(() => {
    const pending = frames.splice(0, frames.length);
    for (const frame of pending) frame(performance.now());
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  frames.length = 0;
  seen = [];
  wakeFn = null;
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    frames.push(callback);
    return frames.length;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => {
    frames[id - 1] = () => undefined;
  });
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('usePointerIdle', () => {
  it('stays awake until the quiet window, then goes idle', () => {
    render(true);
    expect(now()).toBe(false);
    advance(POINTER_IDLE_MS - 1);
    expect(now()).toBe(false);
    advance(1);
    expect(now()).toBe(true);
  });

  it('does not expand on pointerdown while idle — click bubble wakes after the control', () => {
    render(true);
    advance(POINTER_IDLE_MS);
    expect(now()).toBe(true);

    act(() => {
      window.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    });
    flushFrame();
    // Still collapsed so the forthcoming click reaches the button first.
    expect(now()).toBe(true);

    act(() => {
      window.dispatchEvent(new Event('click', { bubbles: true }));
    });
    expect(now()).toBe(false);
  });

  it('wakes on pointer move when not in a deferred press', () => {
    render(true);
    advance(POINTER_IDLE_MS);
    expect(now()).toBe(true);
    act(() => {
      window.dispatchEvent(new Event('pointermove'));
    });
    flushFrame();
    expect(now()).toBe(false);
  });

  it('never idles while disabled', () => {
    render(false);
    advance(POINTER_IDLE_MS * 2);
    expect(now()).toBe(false);
  });

  it('wake() opens immediately', () => {
    render(true);
    advance(POINTER_IDLE_MS);
    expect(now()).toBe(true);
    act(() => { wakeFn?.(); });
    expect(now()).toBe(false);
  });
});
