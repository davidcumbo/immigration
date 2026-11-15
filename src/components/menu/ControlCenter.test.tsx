// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { Home, Languages, LayoutGrid } from 'lucide-react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ControlCenter, PAGER_FLICK_PX, PAGER_WHEEL_MS } from './ControlCenter';
import type { CcPage } from './menuModel';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

// The Feed's Panfilo input, as the menu loads it: a stand-in that keeps its contract — a field, and a
// send that hands the navigation to `onLaunch` (PanfiloStartBox.test.tsx covers the real one).
const launched: string[] = [];
vi.mock('../PanfiloStartBox', () => ({
  PanfiloStartInput: ({ onLaunch }: { onLaunch: (go: () => void) => void }) => (
    <div>
      <textarea data-test="panfilo-start" />
      <button type="button" data-test="panfilo-send" onClick={() => onLaunch(() => launched.push('/my-journey'))}>send</button>
    </div>
  ),
}));

const picked: string[] = [];
const pages: CcPage[] = [
  { id: 'compact', icon: Home, label: 'Início', tiles: [
    { kind: 'round', id: 'home', icon: Home, label: 'Início', to: '/' },
    { kind: 'tall', id: 'language', icon: Languages, label: 'Idioma', fill: 0.4, badge: 'PT', options: [
      { id: 'en', glyph: 'EN', label: 'English', hint: 'Desativado', active: false, tint: 'en', solid: true, onSelect: () => picked.push('en') },
      { id: 'pt', glyph: 'PT', label: 'Português', hint: 'Ativo', active: true, tint: 'pt', solid: true, onSelect: () => picked.push('pt') },
    ] },
  ] },
  { id: 'more', icon: LayoutGrid, label: 'Mais', tiles: [
    { kind: 'round', id: 'blog', icon: LayoutGrid, label: 'Blog', to: '/blog' },
    { kind: 'pill', id: 'edu-categories', icon: Home, label: 'Categorias', options: [
      { id: 'edu-infantil', glyph: Home, label: 'Infantil', active: false, tint: 'edu-infantil', solid: true, to: '/education?category=infantil' },
    ] },
  ] },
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
let at = '';
/** The rail's routes, as the Sidebar passes them to the desktop list. */
let hidden: string[] = [];
function Where() {
  const l = useLocation();
  at = l.pathname + l.search;
  return null;
}
function Host({ signedIn, variant, user }: { signedIn: boolean; variant: 'phone' | 'panel'; user?: { name: string } | null }) {
  const [open, setOpen] = React.useState(true);
  return (
    <>
    <Where />
    <ControlCenter
      open={open}
      variant={variant}
      hideRoutes={hidden}
      pages={pages}
      onClose={() => { closes += 1; setOpen(false); }}
      user={user === undefined ? (signedIn ? { name: 'Maria' } : null) : user}
      onCreate={signedIn ? (action) => { created.push(action); } : undefined}
      t={() => ''}
      languageCode="PT"
      labels={labels}
    />
    </>
  );
}
function mount(signedIn = true, variant: 'phone' | 'panel' = 'phone', user?: { name: string } | null) {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(<MemoryRouter><Host signedIn={signedIn} variant={variant} user={user} /></MemoryRouter>));
}
const corner = (name: string) => document.querySelector(`.cc-top button[aria-label="${name}"]`) as HTMLButtonElement;
// jsdom traverses history in a task of its own — a slow one on a loaded machine.
const settle = () => act(() => new Promise<void>((r) => setTimeout(r, 150)));
const nav = () => document.querySelector('nav.cc-pager') as HTMLElement;
const touch = (type: string, y: number) => {
  const ev = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(ev, type === 'touchend' ? 'changedTouches' : 'touches', { value: [{ clientY: y, clientX: 10 }] });
  act(() => { nav().dispatchEvent(ev); });
};
const flick = (from: number, to: number) => { touch('touchstart', from); touch('touchend', to); };
const wheel = (deltaY: number) => act(() => { nav().dispatchEvent(new WheelEvent('wheel', { deltaY, bubbles: true })); });

beforeEach(() => {
  hidden = [];
  closes = 0;
  created.length = 0;
  picked.length = 0;
  launched.length = 0;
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

  it('puts the member name between Back and "+", with no language glyph', () => {
    const top = document.querySelector('.cc-top')!;
    expect(top.querySelector('.cc-top-name')?.textContent).toBe('Maria');
    expect(top.querySelector('svg.lucide-languages')).toBeNull();
    const kids = [...top.children].map((el) => el.className);
    expect(kids[0]).toContain('cc-corner');
    expect(kids[1]).toContain('cc-top-name');
    expect(kids[2]).toContain('cc-corner');
  });

  it('a visitor sees the brand between Back and an empty right corner', () => {
    act(() => root?.unmount());
    mount(false);
    expect(document.querySelector('.cc-top-name')?.textContent).toBe('HIMMIH TRIP');
    expect([...document.querySelectorAll('.cc-top button')].map((b) => b.getAttribute('aria-label'))).toEqual(['Voltar']);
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

// The owner, 2026-11-07: a slider opens its picker, as iOS expands its brightness tile.
describe('a slider\'s picker', () => {
  const slider = () => document.querySelector('button[aria-label="Idioma"]') as HTMLButtonElement;
  const picker = () => document.querySelector('.cc-picker');
  const escape = () => act(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });

  it('opens over the blurred grid with the pill and one coloured button per option, state and all', () => {
    expect(picker()).toBeNull();
    act(() => { slider().click(); });
    expect(picker()).not.toBeNull();
    expect(document.querySelector('.cc-body')?.getAttribute('data-picker')).toBe('true');
    const options = [...document.querySelectorAll('.cc-pick')];
    expect(options.map((o) => o.textContent)).toEqual(['ENEnglishDesativado', 'PTPortuguêsAtivo']);
    expect(options.map((o) => o.getAttribute('aria-pressed'))).toEqual(['false', 'true']);
    expect(options.map((o) => (o as HTMLElement).style.getPropertyValue('--cc-pick'))).toEqual(['var(--cc-pick-en)', 'var(--cc-pick-pt)']);
    expect(options[1].classList.contains('cc-pick--on')).toBe(true);
    // The languages are their colour whole, chosen or not.
    expect(options.every((o) => o.classList.contains('cc-pick--solid'))).toBe(true);
  });

  it('choosing applies at once and keeps the picker open', () => {
    act(() => { slider().click(); });
    act(() => { (document.querySelectorAll('.cc-pick')[0] as HTMLButtonElement).click(); });
    expect(picked).toEqual(['en']);
    expect(picker()).not.toBeNull();
    expect(closes).toBe(0);
  });

  it('Back, Escape and a tap beside it return to the grid, not out of the menu', () => {
    act(() => { slider().click(); });
    act(() => { corner('Voltar').click(); });
    expect(picker()).toBeNull();
    expect(closes).toBe(0);
    act(() => { slider().click(); });
    escape();
    expect(picker()).toBeNull();
    expect(closes).toBe(0);
    act(() => { slider().click(); });
    act(() => { (picker() as HTMLElement).click(); });
    expect(picker()).toBeNull();
    expect(closes).toBe(0);
    // With no picker open, Escape closes the menu as before.
    escape();
    expect(closes).toBe(1);
  });
});

// The owner, 2026-11-07: the Feed bar's "+" in the top-right corner, opening the same options in the glass.
// The owner, 2026-11-07: no page may grow ("nada de rolar") — the education categories open as a picker.
describe('a tile with options (Educação — Categorias)', () => {
  it('opens its options as a picker over the page, and choosing one closes the menu, then goes there', async () => {
    act(() => { (document.querySelector('button[aria-haspopup="dialog"].cc-pill') as HTMLButtonElement).click(); });
    expect(document.querySelector('.cc-picker')?.getAttribute('aria-label')).toBe('Categorias');
    const option = document.querySelector('.cc-picker .cc-pick') as HTMLButtonElement;
    expect(option.className).toContain('cc-pick--action');
    act(() => { option.click(); });
    expect(closes).toBe(1);
    expect(at).toBe('/');
    await settle();
    expect(at).toBe('/education?category=infantil');
  });
});

// The owner, 2026-11-07: "ao clicar no botão + do menu, deve abrir como abre o botão de línguas".
describe('the "+"', () => {
  const options = () => [...document.querySelectorAll('.cc-picker .cc-pick')] as HTMLButtonElement[];
  const names = () => options().map((o) => o.querySelector('.cc-pick-name')?.textContent);
  const open = () => act(() => { corner('Criar').click(); });

  it('opens a picker like the language one: the grid blurred behind, a full-colour circle per create action, no state line', () => {
    expect(document.querySelector('.cc-picker')).toBeNull();
    open();
    expect(corner('Criar').getAttribute('aria-expanded')).toBe('true');
    expect(document.querySelector('.cc-body')?.getAttribute('data-picker')).toBe('true');
    expect(document.querySelector('.cc-picker-pill')?.classList.contains('cc-picker-pill--glyph')).toBe(true);
    // One word under each circle; the Feed bar's own words are each option's accessible name.
    expect(names()).toEqual(['Postar Story', 'Criar Publicação', 'Panfilo.ai']);
    expect(options().map((o) => o.getAttribute('aria-label'))).toEqual(['Postar Story', 'Criar Publicação', 'Organizar o meu processo de viagem']);
    expect(options().map((o) => o.style.getPropertyValue('--cc-pick'))).toEqual([
      'var(--cc-pick-create-story)', 'var(--cc-pick-create-post)', 'var(--cc-pick-create-journey)',
    ]);
    for (const o of options()) {
      expect(o.className).toContain('cc-pick--solid');
      expect(o.className).toContain('cc-pick--action');
      expect(o.querySelector('.cc-pick-hint')).toBeNull();
      expect(o.hasAttribute('aria-pressed')).toBe(false);
    }
    // No block pushes the tiles down any more: the first page is its grid alone.
    expect(document.querySelector('[data-page="compact"]')?.children.length).toBe(1);
  });

  it('choosing a story or a post closes the menu and hands it to the Feed once the menu\'s step is gone', async () => {
    open();
    act(() => { options()[1].click(); });
    expect(closes).toBe(1);
    expect(created).toEqual([]);
    await settle();
    expect(created).toEqual(['post']);
    expect(window.history.state).toEqual({ idx: 0 });
  });

  it('Back, Escape and the "+" again return to the grid, not out of the menu', () => {
    open();
    act(() => { corner('Voltar').click(); });
    expect(document.querySelector('.cc-picker')).toBeNull();
    open();
    act(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
    expect(document.querySelector('.cc-picker')).toBeNull();
    open();
    open();
    expect(document.querySelector('.cc-picker')).toBeNull();
    expect(closes).toBe(0);
  });
});

// The owner, 2026-11-07: "o Panfilo do feed deve abrir aí mesmo no menu … digitar no menu".
describe('Panfilo\'s input in the menu', () => {
  const card = () => document.querySelector('.cc-picker--panfilo');
  const chooseJourney = async () => {
    act(() => { (document.querySelectorAll('.cc-picker .cc-pick')[2] as HTMLButtonElement).click(); });
    await settle();
  };
  const openPanfilo = async () => {
    act(() => { corner('Criar').click(); });
    await chooseJourney();
  };

  it('opens the Feed\'s own input right there, without closing the menu or going anywhere', async () => {
    await openPanfilo();
    expect(card()).not.toBeNull();
    expect(card()?.querySelector('textarea[data-test="panfilo-start"]')).not.toBeNull();
    expect(closes).toBe(0);
    expect(created).toEqual([]);
  });

  it('sending closes the menu first, then goes where the Feed\'s box goes', async () => {
    await openPanfilo();
    act(() => { (card()?.querySelector('button[data-test="panfilo-send"]') as HTMLButtonElement).click(); });
    expect(closes).toBe(1);
    expect(launched).toEqual([]);
    await settle();
    expect(launched).toEqual(['/my-journey']);
    expect(window.history.state).toEqual({ idx: 0 });
  });

  it('Back and Escape step back to the "+"\'s options, not out of the menu', async () => {
    await openPanfilo();
    act(() => { corner('Voltar').click(); });
    expect(card()).toBeNull();
    expect(document.querySelectorAll('.cc-picker .cc-pick').length).toBe(3);
    await chooseJourney();
    expect(card()).not.toBeNull();
    act(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
    expect(card()).toBeNull();
    expect(document.querySelectorAll('.cc-picker .cc-pick').length).toBe(3);
    expect(closes).toBe(0);
  });
});

// The owner, 2026-11-07: "aqui no computador, os botões do MENU (mais) devem estar em forma de lista exactamente
// como no sidebar esquerdo, mas sempre glass".
describe('the desktop panel is a list', () => {
  const remount = () => {
    act(() => root?.unmount());
    host?.remove();
    mount(true, 'panel');
  };
  const rows = () => [...document.querySelectorAll('.cc-panel .cc-list .cc-row')] as HTMLElement[];

  it('draws every destination as a row on the glass card — no tiles, no page tabs — in two groups', () => {
    remount();
    expect(document.querySelector('.cc-panel.ui-liquid')).not.toBeNull();
    expect(document.querySelector('.cc-panel .cc-grid')).toBeNull();
    expect(document.querySelector('.cc-panel .cc-pager')).toBeNull();
    expect(rows().map((r) => r.querySelector('.cc-row-label')?.textContent)).toEqual(['Início', 'Idioma', 'Blog', 'Categorias']);
    expect([...document.querySelectorAll('.cc-list-group')].map((g) => g.getAttribute('aria-label'))).toEqual(['Início', 'Mais']);
  });

  it('the open page is marked; a slider row opens its picker', () => {
    remount();
    const [home, language] = rows();
    expect(home.classList.contains('cc-on')).toBe(true);
    expect(home.getAttribute('aria-current')).toBe('page');
    expect(language.getAttribute('aria-haspopup')).toBe('dialog');
    act(() => { language.click(); });
    expect(document.querySelector('.cc-picker')?.getAttribute('aria-label')).toBe('Idioma');
    expect(document.querySelector('.cc-body')?.getAttribute('data-picker')).toBe('true');
  });

  it('a row with options opens them; a place closes the menu and goes there', async () => {
    remount();
    act(() => { rows()[3].click(); });
    expect(document.querySelector('.cc-picker')?.getAttribute('aria-label')).toBe('Categorias');
    act(() => { corner('Voltar').click(); });
    expect(document.querySelector('.cc-picker')).toBeNull();
    act(() => { rows()[2].click(); });
    expect(closes).toBe(1);
    await settle();
    expect(at).toBe('/blog');
  });

  it('leaves out the places the rail beside it already shows; a picker row always stays', () => {
    hidden = ['/blog', '/'];
    remount();
    expect(rows().map((r) => r.querySelector('.cc-row-label')?.textContent)).toEqual(['Idioma', 'Categorias']);
  });
});
