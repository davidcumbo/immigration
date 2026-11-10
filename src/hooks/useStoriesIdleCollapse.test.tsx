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

beforeEach(() => {
  vi.useFakeTimers();
  frames.length = 0;
  seen = [];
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
  it('stays open until the quiet window, then collapses', () => {
    render(true);
    expect(now()).toBe(false);
    advance(STORIES_IDLE_MS - 1);
    expect(now()).toBe(false);
    advance(1);
    expect(now()).toBe(true);
  });

  it('opens again on pointer move and restarts the quiet window', () => {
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

  it('never collapses while disabled (lightbox / empty / loading)', () => {
    render(false);
    advance(STORIES_IDLE_MS * 2);
    expect(now()).toBe(false);
    render(true);
    expect(now()).toBe(false);
  });
});
