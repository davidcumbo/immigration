// @vitest-environment jsdom
import React, { act, createRef } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key, language: 'en' }) }));

import { SlotPicker, type SlotPickerProps } from './SlotPicker';
import { buildSlotWeek } from './slotWeek';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const WEEK_FROM = '2026-11-02T00:00:00.000Z';
const DAY = '2026-11-03';
const SLOTS = ['2026-11-03T09:00:00.000Z', '2026-11-03T10:00:00.000Z', '2026-11-03T11:00:00.000Z', '2026-11-03T12:00:00.000Z'];
const NOW = Date.parse('2026-11-01T08:00:00.000Z');

let root: ReturnType<typeof createRoot> | undefined;
let host: HTMLDivElement | undefined;

function render(overrides: Partial<SlotPickerProps> = {}) {
  const onSelect = vi.fn();
  const props: SlotPickerProps = {
    titleRef: createRef<HTMLHeadingElement>(),
    week: buildSlotWeek({ weekFromIso: WEEK_FROM, slots: SLOTS, refused: new Set(), viewerZone: 'UTC', now: NOW }),
    weekFromIso: WEEK_FROM,
    day: DAY,
    onDay: vi.fn(),
    selected: [],
    onSelect,
    viewerZone: 'UTC',
    businessZone: 'UTC',
    locale: 'en-GB',
    now: NOW,
    canGoBack: false,
    canGoForward: true,
    onWeek: vi.fn(),
    emptyNotice: null,
    horizonText: null,
    busy: false,
    failure: null,
    onRetry: vi.fn(),
    ...overrides,
  };
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(React.createElement(SlotPicker, props)));
  return { onSelect };
}

/** The time pills of the open day, in the order the server offered them. */
const pills = () => Array.from(host!.querySelectorAll<HTMLButtonElement>('button.ui-chip'));
const pressed = () => pills().map((pill) => pill.getAttribute('aria-pressed'));

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = undefined;
  host = undefined;
});

describe('SlotPicker: one time for a booking', () => {
  it('marks the chosen time and hands the parent any other tapped — choosing again replaces, so nothing is disabled', () => {
    const { onSelect } = render({ selected: [SLOTS[1]] });
    expect(pressed()).toEqual(['false', 'true', 'false', 'false']);
    expect(pills().every((pill) => !pill.disabled)).toBe(true);
    act(() => pills()[3].click());
    expect(onSelect).toHaveBeenCalledWith(SLOTS[3]);
  });

  it('recognises the chosen instant by its moment, however the server spelled it', () => {
    render({ selected: ['2026-11-03T11:00:00+01:00'] });
    expect(pressed()).toEqual(['false', 'true', 'false', 'false']);
  });

  it('is headed by the booking step by default, or by the title the caller gives', () => {
    render();
    expect(host!.querySelector('h4')?.textContent).toBe('bookingStepSlot');
    act(() => root?.unmount());
    host?.remove();
    render({ title: 'panfiloQuoteTimes' });
    expect(host!.querySelector('h4')?.textContent).toBe('panfiloQuoteTimes');
  });
});

describe('SlotPicker: up to three times for a quote', () => {
  it('holds several times at once and, when the choice is full, leaves only the chosen ones to tap off', () => {
    const { onSelect } = render({ selected: [SLOTS[0], SLOTS[1], SLOTS[2]], max: 3 });
    expect(pressed()).toEqual(['true', 'true', 'true', 'false']);
    expect(pills().map((pill) => pill.disabled)).toEqual([false, false, false, true]);
    act(() => pills()[3].click());
    expect(onSelect).not.toHaveBeenCalled();
    act(() => pills()[0].click());
    expect(onSelect).toHaveBeenCalledWith(SLOTS[0]);
  });

  it('keeps every pill open while the choice has room', () => {
    const { onSelect } = render({ selected: [SLOTS[0]], max: 3 });
    expect(pills().every((pill) => !pill.disabled)).toBe(true);
    act(() => pills()[2].click());
    expect(onSelect).toHaveBeenCalledWith(SLOTS[2]);
  });
});
