// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SCROLL_IDLE_MS, useScrollIdleVisibility } from './useScrollIdleVisibility';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let host: HTMLDivElement;
let root: Root;
let y = 0;
beforeEach(() => {
  y = 0;
  vi.useFakeTimers();
  Object.defineProperty(window, 'scrollY', { configurable: true, get: () => y });
  Object.defineProperty(document.documentElement, 'scrollTop', { configurable: true, get: () => y, set: () => {} });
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
const touchMoveAt = (next: number) => act(() => { y = next; window.dispatchEvent(new Event('touchmove')); });

function Reader({ id }: { id: string }) {
  return <span data-id={id}>{useScrollIdleVisibility() ? 'shown' : 'hidden'}</span>;
}
const read = (id: string) => host.querySelector(`[data-id="${id}"]`)?.textContent;

describe('useScrollIdleVisibility — Home mode bar returns when scrolling stops', () => {
  it('hides while scrolling down past the top, then shows after idle', () => {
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

  it('keeps hiding if scroll events keep arriving before idle', () => {
    act(() => root.render(<Reader id="bar" />));
    scrollTo(400);
    expect(read('bar')).toBe('hidden');
    act(() => { vi.advanceTimersByTime(Math.floor(SCROLL_IDLE_MS * 0.6)); });
    scrollTo(500);
    expect(read('bar')).toBe('hidden');
    act(() => { vi.advanceTimersByTime(Math.floor(SCROLL_IDLE_MS * 0.6)); });
    expect(read('bar')).toBe('hidden');
    act(() => { vi.advanceTimersByTime(SCROLL_IDLE_MS); });
    expect(read('bar')).toBe('shown');
  });

  it('hides on touchmove past the top (phones during the gesture)', () => {
    act(() => root.render(<Reader id="bar" />));
    touchMoveAt(220);
    expect(read('bar')).toBe('hidden');
    act(() => { vi.advanceTimersByTime(SCROLL_IDLE_MS); });
    expect(read('bar')).toBe('shown');
  });
});
