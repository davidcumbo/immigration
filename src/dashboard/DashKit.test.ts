// @vitest-environment jsdom
import { act, createElement, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DashBars, DashFigure, DashMeter, DashRing, dayPart } from './DashKit';
import { easeOutCubic } from './countUp';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let host: HTMLDivElement;
let root: Root;

function render(element: ReactElement): HTMLDivElement {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root.render(element));
  return host;
}

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  vi.unstubAllGlobals();
});

describe('dayPart', () => {
  it('names the greeting by the hour', () => {
    const at = (hour: number, minute = 0) => dayPart(new Date(2026, 9, 24, hour, minute));
    expect([at(4, 59), at(5), at(11, 59), at(12), at(18, 59), at(19), at(0)])
      .toEqual(['evening', 'morning', 'morning', 'afternoon', 'afternoon', 'evening', 'evening']);
  });
});

describe('easeOutCubic', () => {
  it('starts at 0, lands on 1, slows down as it lands, and never leaves 0–1', () => {
    expect(easeOutCubic(0)).toBe(0);
    expect(easeOutCubic(1)).toBe(1);
    expect(easeOutCubic(0.5)).toBe(0.875);
    expect(easeOutCubic(-3)).toBe(0);
    expect(easeOutCubic(7)).toBe(1);
  });
});

describe('DashFigure', () => {
  it('counts up from 0 and lands exactly on the value', async () => {
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => frames.push(callback));
    vi.stubGlobal('cancelAnimationFrame', () => undefined);
    const view = render(createElement(DashFigure, { value: 1250, format: (n: number) => String(Math.round(n)) }));
    expect(view.textContent).toBe('0');
    // A frame long after the start: the count has landed.
    await act(async () => frames.shift()?.(performance.now() + 5_000));
    expect(view.textContent).toBe('1250');
    expect(frames).toHaveLength(0);
  });

  it('shows the value at once when the reader asked for less motion', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce') }));
    const view = render(createElement(DashFigure, { value: 42 }));
    expect(view.textContent).toBe('42');
  });
});

describe('DashBars', () => {
  const data = [
    { key: 'a', label: 'A', value: 2 },
    { key: 'b', label: 'B', value: 8 },
    { key: 'c', label: 'C', value: 8 },
    { key: 'd', label: 'D', value: 0 },
  ];

  it('makes only the first tallest bar the orange one, and sizes each against it', () => {
    const view = render(createElement(DashBars, { data, label: 'Orders' }));
    const bars = [...view.querySelectorAll('.dash-bar')];
    expect(bars.map((bar) => bar.classList.contains('dash-bar--hot'))).toEqual([false, true, false, false]);
    expect([...view.querySelectorAll<HTMLElement>('.dash-bar-column')].map((column) => column.style.height)).toEqual(['25%', '100%', '100%', '0%']);
    expect([...view.querySelectorAll('.dash-bar-value')].map((value) => value.textContent)).toEqual(['2', '8', '8', '0']);
    expect(view.querySelector('ol')?.getAttribute('aria-label')).toBe('Orders');
  });

  it('has no orange bar when every value is zero', () => {
    const view = render(createElement(DashBars, { data: data.map((bar) => ({ ...bar, value: 0 })), label: 'Orders' }));
    expect(view.querySelector('.dash-bar--hot')).toBeNull();
  });
});

describe('DashRing and DashMeter', () => {
  it('keeps the ring between 0 and 100 %', () => {
    expect(render(createElement(DashRing, { value: 140, label: 'Setup' })).textContent).toBe('100%');
    act(() => root.unmount());
    expect(render(createElement(DashRing, { value: Number.NaN, label: 'Setup' })).textContent).toBe('0%');
  });

  it('can show a fraction caption and a coloured stroke', () => {
    const view = render(createElement(DashRing, { value: 50, label: 'Posts 1/7', caption: '1/7', tone: 'blue' }));
    expect(view.textContent).toBe('1/7');
    expect(view.querySelector('.dash-ring-fill--blue')).not.toBeNull();
  });

  it('fills the meter to its share of the maximum, and to nothing when there is no maximum', () => {
    const full = render(createElement(DashMeter, { value: 3, max: 12, label: 'Sales' }));
    expect(full.querySelector<HTMLElement>('.dash-meter > span')?.style.width).toBe('25%');
    expect(full.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('3');
    act(() => root.unmount());
    expect(render(createElement(DashMeter, { value: 3, max: 0, label: 'Sales' })).querySelector<HTMLElement>('.dash-meter > span')?.style.width).toBe('0%');
  });
});
