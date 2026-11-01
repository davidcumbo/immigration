// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UiTabStrip } from './Surface';
import { readSource } from '../../test/readSource';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const TABS = [{ id: 'one', label: 'One' }, { id: 'two', label: 'Two' }, { id: 'three', label: 'Three' }] as const;
type Id = (typeof TABS)[number]['id'];

// jsdom lays nothing out, so the row is given a geometry: 300px wide, holding three 200px tabs
// (600px, so it slides by up to 300). scrollLeft is a real value the component can move.
const scrolled = new WeakMap<Element, number>();
const original = {
  scrollLeft: Object.getOwnPropertyDescriptor(Element.prototype, 'scrollLeft'),
  scrollWidth: Object.getOwnPropertyDescriptor(Element.prototype, 'scrollWidth'),
  clientWidth: Object.getOwnPropertyDescriptor(Element.prototype, 'clientWidth'),
  rect: Element.prototype.getBoundingClientRect,
};
const rect = (left: number, right: number) => ({ left, right, top: 0, bottom: 34, width: right - left, height: 34, x: left, y: 0, toJSON: () => ({}) });

let root: ReturnType<typeof createRoot> | undefined;
let host: HTMLDivElement;
function render(value: Id, onChange: (id: Id) => void = () => undefined) {
  if (!root) { host = document.createElement('div'); document.body.append(host); root = createRoot(host); }
  act(() => root!.render(React.createElement(UiTabStrip<Id>, { tabs: TABS, value, onChange, label: 'Sections' })));
  return host.querySelector<HTMLElement>('[role="tablist"]')!;
}

beforeEach(() => {
  Object.defineProperty(Element.prototype, 'scrollLeft', {
    configurable: true,
    get() { return scrolled.get(this) ?? 0; },
    set(value: number) { scrolled.set(this, Math.max(0, Math.min(300, value))); },
  });
  Object.defineProperty(Element.prototype, 'scrollWidth', { configurable: true, get() { return this.getAttribute('role') === 'tablist' ? 600 : 0; } });
  Object.defineProperty(Element.prototype, 'clientWidth', { configurable: true, get() { return this.getAttribute('role') === 'tablist' ? 300 : 0; } });
  Element.prototype.getBoundingClientRect = function (this: Element) {
    if (this.getAttribute('role') === 'tablist') return rect(0, 300);
    const row = this.parentElement!;
    const index = [...row.children].indexOf(this);
    const left = index * 200 - (scrolled.get(row) ?? 0);
    return rect(left, left + 200);
  };
});
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  host?.remove();
  for (const key of ['scrollLeft', 'scrollWidth', 'clientWidth'] as const) {
    if (original[key]) Object.defineProperty(Element.prototype, key, original[key]!);
    else delete (Element.prototype as unknown as Record<string, unknown>)[key];
  }
  Element.prototype.getBoundingClientRect = original.rect;
});

describe('UiTabStrip', () => {
  it('is a labelled tablist whose tabs report and change the selection', () => {
    const onChange = vi.fn();
    const row = render('one', onChange);
    expect(row.getAttribute('aria-label')).toBe('Sections');
    expect(row.className).toContain('ui-tabstrip');
    const tabs = [...row.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
    expect(tabs.map((tab) => [tab.textContent, tab.getAttribute('aria-selected'), tab.type, tab.className]))
      .toEqual([['One', 'true', 'button', 'ui-chip'], ['Two', 'false', 'button', 'ui-chip'], ['Three', 'false', 'button', 'ui-chip']]);
    act(() => tabs[2].click());
    expect(onChange).toHaveBeenCalledWith('three');
  });

  it('marks the edges that have more tabs beyond them, as the row slides', () => {
    const row = render('one');
    expect(row.dataset.fade).toBe('end');
    row.scrollLeft = 150;
    act(() => { row.dispatchEvent(new Event('scroll')); });
    expect(row.dataset.fade).toBe('both');
    row.scrollLeft = 300;
    act(() => { row.dispatchEvent(new Event('scroll')); });
    expect(row.dataset.fade).toBe('start');
  });

  it('slides the selected tab into view, sideways only and clear of the fading edges', () => {
    const intoView = vi.fn();
    Element.prototype.scrollIntoView = intoView;
    const row = render('three');
    expect(row.scrollLeft).toBe(300);
    render('one');
    expect(row.scrollLeft).toBe(0);
    // The middle tab (200→400) ends 32px before the row's trailing edge (300): 68→268.
    render('two');
    expect(row.scrollLeft).toBe(132);
    expect(intoView).not.toHaveBeenCalled();
  });
});

describe('the journey page navigation', () => {
  // Eight tabs inside `.ui-segmented` (an inline-flex track for two or three options, whose display
  // rule beats grid utilities) ran past the screen on a phone and could not be reached.
  it('uses the sliding tab row, never a segmented track with grid utilities', () => {
    const page = readSource('src/pages/MyJourneyPage.tsx');
    expect(page).not.toMatch(/ui-segmented[^"'`]*\bgrid\b/);
    // The tools are a list (ui-list-row) since the Instagram-style pages, and each tool's topics are screens of
    // their own (?screen=): no tab row is left.
    expect(page.match(/<UiTabStrip\b/g)).toBeNull();
  });
});
