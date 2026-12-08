// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useScrollIdleVisibility } from './useScrollIdleVisibility';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let host: HTMLDivElement;
let root: Root;
let y = 0;
beforeEach(() => {
  y = 0;
  vi.useFakeTimers();
  Object.defineProperty(window, 'scrollY', { configurable: true, get: () => y });
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  Reflect.deleteProperty(window, 'scrollY');
  vi.useRealTimers();
});

const scrollTo = (next: number) => act(() => { y = next; window.dispatchEvent(new Event('scroll')); });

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
    act(() => { vi.advanceTimersByTime(140); });
    expect(read('bar')).toBe('shown');
  });

  it('stays shown near the top of the page', () => {
    act(() => root.render(<Reader id="bar" />));
    scrollTo(40);
    expect(read('bar')).toBe('shown');
    act(() => { vi.advanceTimersByTime(200); });
    expect(read('bar')).toBe('shown');
  });

  it('keeps hiding if scroll events keep arriving before idle', () => {
    act(() => root.render(<Reader id="bar" />));
    scrollTo(400);
    expect(read('bar')).toBe('hidden');
    act(() => { vi.advanceTimersByTime(100); });
    scrollTo(500);
    expect(read('bar')).toBe('hidden');
    act(() => { vi.advanceTimersByTime(100); });
    expect(read('bar')).toBe('hidden');
    act(() => { vi.advanceTimersByTime(140); });
    expect(read('bar')).toBe('shown');
  });
});
