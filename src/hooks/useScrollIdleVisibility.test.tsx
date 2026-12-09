// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  SCROLL_END_SHOW_MS,
  SCROLL_IDLE_MS,
  useScrollIdleVisibility,
} from './useScrollIdleVisibility';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let host: HTMLDivElement;
let root: Root;
let y = 0;
beforeEach(() => {
  y = 0;
  vi.useFakeTimers();
  Object.defineProperty(window, 'scrollY', { configurable: true, get: () => y });
  Object.defineProperty(document.documentElement, 'scrollTop', {
    configurable: true,
    get: () => y,
    set: () => {},
  });
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  Reflect.deleteProperty(window, 'scrollY');
  Reflect.deleteProperty(document.documentElement, 'scrollTop');
  vi.useRealTimers();
});

const scrollTo = (next: number) => act(() => { y = next; window.dispatchEvent(new Event('scroll')); });
const touchMoveAt = (next: number) => act(() => {
  y = next;
  window.dispatchEvent(new Event('touchstart'));
  window.dispatchEvent(new Event('touchmove'));
});
const touchEnd = () => act(() => { window.dispatchEvent(new Event('touchend')); });
const scrollEnd = () => act(() => { window.dispatchEvent(new Event('scrollend')); });

function Reader({ id }: { id: string }) {
  return <span data-id={id}>{useScrollIdleVisibility() ? 'shown' : 'hidden'}</span>;
}
const read = (id: string) => host.querySelector(`[data-id="${id}"]`)?.textContent;

describe('useScrollIdleVisibility — Home mode bar returns when scrolling stops', () => {
  it('hides while scrolling down past the top, then shows after long idle', () => {
    act(() => root.render(<Reader id="bar" />));
    expect(read('bar')).toBe('shown');
    scrollTo(300);
    expect(read('bar')).toBe('hidden');
    act(() => { vi.advanceTimersByTime(SCROLL_IDLE_MS); });
    expect(read('bar')).toBe('shown');
  });

  it('stays shown near the top of the page', () => {
    act(() => root.render(<Reader id="bar" />));
    scrollTo(40);
    expect(read('bar')).toBe('shown');
    act(() => { vi.advanceTimersByTime(SCROLL_IDLE_MS + 80); });
    expect(read('bar')).toBe('shown');
  });

  it('does not reappear during short gaps between scroll events (iOS momentum)', () => {
    act(() => root.render(<Reader id="bar" />));
    scrollTo(400);
    expect(read('bar')).toBe('hidden');
    // Old 320ms timer would have shown the bar here; momentum gaps are longer.
    act(() => { vi.advanceTimersByTime(400); });
    expect(read('bar')).toBe('hidden');
    scrollTo(500);
    expect(read('bar')).toBe('hidden');
    act(() => { vi.advanceTimersByTime(SCROLL_IDLE_MS); });
    expect(read('bar')).toBe('shown');
  });

  it('stays hidden while the finger is down, even after idle would have fired', () => {
    act(() => root.render(<Reader id="bar" />));
    touchMoveAt(220);
    expect(read('bar')).toBe('hidden');
    act(() => { vi.advanceTimersByTime(SCROLL_IDLE_MS + 200); });
    expect(read('bar')).toBe('hidden');
    touchEnd();
    act(() => { vi.advanceTimersByTime(SCROLL_IDLE_MS); });
    expect(read('bar')).toBe('shown');
  });

  it('returns soon after scrollend once the finger is up', () => {
    act(() => root.render(<Reader id="bar" />));
    scrollTo(300);
    expect(read('bar')).toBe('hidden');
    scrollEnd();
    expect(read('bar')).toBe('hidden');
    act(() => { vi.advanceTimersByTime(SCROLL_END_SHOW_MS); });
    expect(read('bar')).toBe('shown');
  });
});
