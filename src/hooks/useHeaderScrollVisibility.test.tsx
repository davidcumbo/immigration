// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { useHeaderScrollVisibility } from './useHeaderScrollVisibility';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let host: HTMLDivElement;
let root: Root;
let y = 0;
beforeEach(() => {
  y = 0;
  Object.defineProperty(window, 'scrollY', { configurable: true, get: () => y });
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  Reflect.deleteProperty(window, 'scrollY');
});

const scrollTo = (next: number) => act(() => { y = next; window.dispatchEvent(new Event('scroll')); });

function Reader({ id }: { id: string }) {
  return <span data-id={id}>{useHeaderScrollVisibility() ? 'shown' : 'hidden'}</span>;
}
const read = (id: string) => host.querySelector(`[data-id="${id}"]`)?.textContent;

describe('useHeaderScrollVisibility — one answer for the Navbar and the mode bar', () => {
  it('hides scrolling down, shows scrolling up or near the top', () => {
    act(() => root.render(<Reader id="nav" />));
    scrollTo(300);
    expect(read('nav')).toBe('hidden');
    scrollTo(200);
    expect(read('nav')).toBe('shown');
    scrollTo(40);
    expect(read('nav')).toBe('shown');
  });

  it('a reader that arrives mid-scroll says what the others say (the vanished mode bar)', () => {
    act(() => root.render(<Reader id="nav" />));
    scrollTo(3000);
    scrollTo(2900); // scrolled back up a little: the Navbar shows
    expect(read('nav')).toBe('shown');
    act(() => root.render(<><Reader id="nav" /><Reader id="feed" /></>));
    scrollTo(2899); // a nudge of one pixel
    expect(read('feed')).toBe('shown');
    expect(read('nav')).toBe('shown');
    scrollTo(3100);
    expect(read('feed')).toBe('hidden');
    expect(read('nav')).toBe('hidden');
  });
});
