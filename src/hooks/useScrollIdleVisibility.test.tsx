// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readSource } from '../test/readSource';
import { SCROLL_IDLE_MS, useScrollIdleVisibility } from './useScrollIdleVisibility';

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

function Reader({ id }: { id: string }) {
  return <span data-id={id}>{useScrollIdleVisibility() ? 'shown' : 'hidden'}</span>;
}
const read = (id: string) => host.querySelector(`[data-id="${id}"]`)?.textContent;

describe('useScrollIdleVisibility — same scroll-idle model as FeedToTopButton', () => {
  it('matches FeedToTopButton idle timing (700ms)', () => {
    expect(SCROLL_IDLE_MS).toBe(700);
    const toTop = readSource('src/components/FeedToTopButton.tsx');
    expect(toTop).toContain('const IDLE_MS = 700;');
  });

  it('hides on scroll past the top, then shows after idle — scroll motion only', () => {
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

  it('keeps hiding while scroll events keep arriving (momentum gaps under idle)', () => {
    act(() => root.render(<Reader id="bar" />));
    scrollTo(400);
    expect(read('bar')).toBe('hidden');
    act(() => { vi.advanceTimersByTime(400); });
    expect(read('bar')).toBe('hidden');
    scrollTo(500);
    expect(read('bar')).toBe('hidden');
    act(() => { vi.advanceTimersByTime(SCROLL_IDLE_MS); });
    expect(read('bar')).toBe('shown');
  });

  it('does not wire finger-on-screen listeners (unlike the previous touch gate)', () => {
    const src = readSource('src/hooks/useScrollIdleVisibility.ts');
    expect(src).not.toContain('touchstart');
    expect(src).not.toContain('touchend');
    expect(src).not.toContain('touching');
    expect(src).not.toContain('touchmove');
    expect(src).toContain("addEventListener('scroll'");
  });
});
