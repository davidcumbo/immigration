// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { Home, LayoutGrid } from 'lucide-react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ControlCenter, PAGER_FLICK_PX, PAGER_WHEEL_MS } from './ControlCenter';
import type { CcPage } from './menuModel';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const pages: CcPage[] = [
  { id: 'compact', icon: Home, label: 'Início', tiles: [{ kind: 'round', id: 'home', icon: Home, label: 'Início', to: '/' }] },
  { id: 'more', icon: LayoutGrid, label: 'Mais', tiles: [{ kind: 'round', id: 'blog', icon: LayoutGrid, label: 'Blog', to: '/blog' }] },
];
const labels = { menu: 'Menu', back: 'Voltar', create: 'Criar', brand: 'HIMMIH TRIP', pages: 'Páginas' };

let root: Root | null = null;
let host: HTMLDivElement | null = null;
let closes = 0;
const created: string[] = [];
const scrolledTo: string[] = [];

// jsdom has no layout, so the observer that tells the menu which page is in view is stood in for:
// the test says which page arrived, as the real one would after the glide.
let observe: IntersectionObserverCallback | null = null;
class FakeIntersectionObserver {
  constructor(cb: IntersectionObserverCallback) { observe = cb; }
  observe() {}
  disconnect() {}
}
const arrivedAt = (id: string) => act(() => {
  const target = document.querySelector(`[data-page="${id}"]`) as Element;
  observe?.([{ isIntersecting: true, target } as IntersectionObserverEntry], {} as IntersectionObserver);
});

/** The menu as the Sidebar holds it: open until `onClose`, which is what lets its history step go. */
function Host({ signedIn }: { signedIn: boolean }) {
  const [open, setOpen] = React.useState(true);
  return (
    <ControlCenter
      open={open}
      variant="phone"
      pages={pages}
      onClose={() => { closes += 1; setOpen(false); }}
      onCreate={signedIn ? (action) => { created.push(action); } : undefined}
      t={() => ''}
      languageCode="PT"
      labels={labels}
    />
  );
}
function mount(signedIn = true) {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(<MemoryRouter><Host signedIn={signedIn} /></MemoryRouter>));
}
const corner = (name: string) => document.querySelector(`.cc-top button[aria-label="${name}"]`) as HTMLButtonElement;
const settle = () => act(() => new Promise<void>((r) => setTimeout(r, 30)));
const nav = () => document.querySelector('nav.cc-pager') as HTMLElement;
const touch = (type: string, y: number) => {
  const ev = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(ev, type === 'touchend' ? 'changedTouches' : 'touches', { value: [{ clientY: y, clientX: 10 }] });
  act(() => { nav().dispatchEvent(ev); });
};
const flick = (from: number, to: number) => { touch('touchstart', from); touch('touchend', to); };
const wheel = (deltaY: number) => act(() => { nav().dispatchEvent(new WheelEvent('wheel', { deltaY, bubbles: true })); });

beforeEach(() => {
  closes = 0;
  created.length = 0;
  scrolledTo.length = 0;
  // jsdom has no layout: the glide is recorded, not performed.
  Element.prototype.scrollIntoView = function () { scrolledTo.push((this as HTMLElement).dataset.page || ''); };
  Object.assign(globalThis, { IntersectionObserver: FakeIntersectionObserver });
  window.history.replaceState({ idx: 0 }, '');
  mount();
});
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
  vi.useRealTimers();
});

describe('the pager strip turns the page', () => {
  it('a flick up opens the next page, a flick down the previous one', () => {
    flick(500, 500 - PAGER_FLICK_PX);
    expect(scrolledTo).toEqual(['more']);
    arrivedAt('more');
    flick(300, 300 + PAGER_FLICK_PX);
    expect(scrolledTo).toEqual(['more', 'compact']);
  });

  it('does not run past the last page or before the first', () => {
    flick(500, 100);
    arrivedAt('more');
    flick(500, 100);
    expect(scrolledTo).toEqual(['more']);
  });

  it('a move shorter than a flick is a tap and turns nothing', () => {
    flick(500, 500 - PAGER_FLICK_PX + 1);
    expect(scrolledTo).toEqual([]);
  });

  it('the wheel turns one page, then rests', () => {
    const now = vi.spyOn(performance, 'now');
    now.mockReturnValue(1000);
    wheel(80);
    wheel(80);
    wheel(80);
    expect(scrolledTo).toEqual(['more']);
    arrivedAt('more');
    wheel(-80);
    expect(scrolledTo).toEqual(['more']); // still resting
    now.mockReturnValue(1000 + PAGER_WHEEL_MS);
    wheel(-80);
    expect(scrolledTo).toEqual(['more', 'compact']);
    now.mockRestore();
  });

  it('the pager is not the empty space that dismisses the menu', () => {
    act(() => { nav().dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect(closes).toBe(0);
  });
});

describe('the corners', () => {
  it('Back on the left, the "+" on the right, each named', () => {
    const corners = [...document.querySelectorAll('.cc-top button')].map((b) => b.getAttribute('aria-label'));
    expect(corners).toEqual(['Voltar', 'Criar']);
  });

  it('Back pops the step the menu holds, which is what closes it', async () => {
    expect(window.history.state).toMatchObject({ idx: 1, overlayStep: true });
    act(() => { corner('Voltar').click(); });
    await settle();
    expect(closes).toBe(1);
    expect(window.history.state).toEqual({ idx: 0 });
  });

  it('a visitor has Back only: nothing to create', () => {
    act(() => root?.unmount());
    mount(false);
    expect([...document.querySelectorAll('.cc-top button')].map((b) => b.getAttribute('aria-label'))).toEqual(['Voltar']);
  });
});

// The owner, 2026-11-07: the Feed bar's "+" in the top-right corner, opening the same options in the glass.
describe('the "+"', () => {
  const options = () => [...document.querySelectorAll('.cc-create .cc-pill')].map((b) => b.textContent);

  it('opens the Feed bar\'s create options at the top of the first page, above its tiles, and closes them again', async () => {
    expect(options()).toEqual([]);
    act(() => { corner('Criar').click(); });
    expect(corner('Criar').getAttribute('aria-expanded')).toBe('true');
    expect(options()).toEqual(['Postar Story', 'Criar Publicação', 'Organizar o meu processo de viagem']);
    const first = document.querySelector('[data-page="compact"]') as HTMLElement;
    expect(first.firstElementChild?.classList.contains('cc-create')).toBe(true);
    expect(first.querySelector('.cc-create + .cc-grid')).not.toBeNull();
    expect(document.querySelectorAll('[data-page]').length).toBe(2);
    act(() => { corner('Criar').click(); });
    await settle();
    expect(corner('Criar').getAttribute('aria-expanded')).toBe('false');
  });

  it('choosing one closes the menu and performs that action once the menu\'s step is gone', async () => {
    act(() => { corner('Criar').click(); });
    act(() => { (document.querySelectorAll('.cc-create .cc-pill')[1] as HTMLButtonElement).click(); });
    expect(closes).toBe(1);
    expect(created).toEqual([]);
    await settle();
    expect(created).toEqual(['post']);
    expect(window.history.state).toEqual({ idx: 0 });
  });
});
