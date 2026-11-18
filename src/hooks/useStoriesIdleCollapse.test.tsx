// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STORIES_IDLE_MS, useStoriesIdleCollapse } from './useStoriesIdleCollapse';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let seen: boolean[] = [];
function Probe({ enabled }: { enabled: boolean }) {
  seen.push(useStoriesIdleCollapse(enabled, STORIES_IDLE_MS));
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

function setScrollY(y: number) {
  Object.defineProperty(window, 'scrollY', { configurable: true, value: y });
}

beforeEach(() => {
  vi.useFakeTimers();
  frames.length = 0;
  seen = [];
  setScrollY(0);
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

describe('useStoriesIdleCollapse', () => {
  it('stays open until the quiet window at the top, then collapses', () => {
    render(true);
    expect(now()).toBe(false);
    advance(STORIES_IDLE_MS - 1);
    expect(now()).toBe(false);
    advance(1);
    expect(now()).toBe(true);
  });

  it('does not expand on pointerdown while collapsed — click bubble wakes after the control', () => {
    render(true);
    advance(STORIES_IDLE_MS);
    expect(now()).toBe(true);

    act(() => {
      window.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    });
    flushFrame();
    // Still collapsed so the forthcoming click reaches the feed/menu button first.
    expect(now()).toBe(true);

    act(() => {
      window.dispatchEvent(new Event('click', { bubbles: true }));
    });
    expect(now()).toBe(false);
  });

  it('opens again on pointer move at the top and restarts the quiet window', () => {
    render(true);
    advance(STORIES_IDLE_MS);
    expect(now()).toBe(true);

    act(() => {
      window.dispatchEvent(new Event('pointermove'));
    });
    flushFrame();
    expect(now()).toBe(false);

    advance(STORIES_IDLE_MS);
    expect(now()).toBe(true);
  });

  it('keeps deferring expand while a press is in flight even if the pointer moves', () => {
    render(true);
    advance(STORIES_IDLE_MS);
    expect(now()).toBe(true);

    act(() => {
      window.dispatchEvent(new Event('pointerdown', { bubbles: true }));
      window.dispatchEvent(new Event('pointermove'));
    });
    flushFrame();
    expect(now()).toBe(true);

    act(() => {
      window.dispatchEvent(new Event('click', { bubbles: true }));
    });
    expect(now()).toBe(false);
  });

  it('never collapses while the feed is scrolled away from the top', () => {
    render(true);
    setScrollY(240);
    act(() => {
      window.dispatchEvent(new Event('scroll'));
    });
    flushFrame();
    advance(STORIES_IDLE_MS * 2);
    expect(now()).toBe(false);
  });

  it('opens immediately when scroll leaves the top while collapsed', () => {
    render(true);
    advance(STORIES_IDLE_MS);
    expect(now()).toBe(true);

    setScrollY(120);
    act(() => {
      window.dispatchEvent(new Event('scroll'));
    });
    flushFrame();
    expect(now()).toBe(false);
  });

  it('never collapses while disabled (lightbox / empty / loading)', () => {
    render(false);
    advance(STORIES_IDLE_MS * 2);
    expect(now()).toBe(false);
    render(true);
    expect(now()).toBe(false);
  });
});
