// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Availability, AvailabilityInput } from '../../lib/availability';

const harness = vi.hoisted(() => ({
  fetchAvailability: vi.fn(),
  saveAvailability: vi.fn(),
  invalidateScheduling: vi.fn(async () => undefined),
}));

/** Copy the assertions read: every other key comes back as its own name. */
const COPY: Record<string, string> = vi.hoisted(() => ({
  availabilityConflicts: 'Tem {count} marcações fora do novo horário.',
}));

vi.mock('../../lib/supabase', () => ({ supabase: { rpc: vi.fn(), from: vi.fn() } }));
vi.mock('../../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => COPY[key] ?? key, language: 'pt' }) }));
vi.mock('../../lib/AuthContext', () => ({ useAuth: () => ({ user: { id: 'viewer' } }) }));
vi.mock('../../lib/bookings', () => ({ invalidateScheduling: harness.invalidateScheduling }));
vi.mock('../../lib/bookingTime', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/bookingTime')>()),
  viewerTimeZone: () => 'Europe/Lisbon',
  supportedTimeZones: () => ['Europe/Lisbon', 'UTC'],
}));
vi.mock('../../lib/availability', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/availability')>()),
  fetchAvailability: harness.fetchAvailability,
  saveAvailability: harness.saveAvailability,
}));

import { AvailabilitySection } from './AvailabilitySection';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const SETTINGS = { minNoticeMinutes: 240, maxAdvanceDays: 90, bufferMinutes: 0, slotStepMinutes: 30 } as const;

function schedule(overrides: Partial<Availability> = {}): Availability {
  return {
    timeZone: 'Europe/Lisbon',
    ready: true,
    settings: SETTINGS,
    rules: [
      { weekday: 1, startMinute: 540, endMinute: 720 },
      { weekday: 1, startMinute: 840, endMinute: 1080 },
      { weekday: 3, startMinute: 540, endMinute: 720 },
    ],
    timeOff: [],
    ...overrides,
  };
}

let root: ReturnType<typeof createRoot> | undefined;
let host: HTMLDivElement | undefined;
const onDirtyChange = vi.fn();

async function renderSection() {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  await act(async () => {
    root!.render(React.createElement(QueryClientProvider, { client },
      React.createElement(MemoryRouter, null, React.createElement(AvailabilitySection, { onDirtyChange }))));
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

function buttonWith(text: string): HTMLButtonElement {
  const button = Array.from(host!.querySelectorAll('button')).find((node) => node.textContent?.trim() === text);
  if (!button) throw new Error(`no button ${text}`);
  return button;
}

/** The control a field's label wraps (UiField renders the label around its control). */
function fieldOf(labelKey: string): HTMLInputElement | HTMLSelectElement {
  const label = Array.from(host!.querySelectorAll('label')).find((node) => node.textContent?.includes(labelKey));
  const control = label?.querySelector<HTMLInputElement | HTMLSelectElement>('input, select');
  if (!control) throw new Error(`no field labelled ${labelKey}`);
  return control;
}

function setValue(control: HTMLInputElement | HTMLSelectElement, value: string) {
  const prototype = control instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, 'value')?.set?.call(control, value);
  control.dispatchEvent(new Event(control instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
}

async function clickAsync(button: HTMLButtonElement) {
  await act(async () => {
    button.click();
  });
}

beforeEach(() => {
  harness.fetchAvailability.mockReset();
  harness.saveAvailability.mockReset();
  harness.invalidateScheduling.mockClear();
  onDirtyChange.mockReset();
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = undefined;
  host = undefined;
});

describe('AvailabilitySection', () => {
  it('shows the saved schedule, and nothing to save until something changes', async () => {
    harness.fetchAvailability.mockResolvedValue(schedule());
    await renderSection();
    expect(fieldOf('availabilityTimeZone').value).toBe('Europe/Lisbon');
    expect(host!.querySelector('button[role="switch"][aria-label="segunda-feira"]')?.getAttribute('aria-checked')).toBe('true');
    expect(host!.querySelector('button[role="switch"][aria-label="terça-feira"]')?.getAttribute('aria-checked')).toBe('false');
    expect(buttonWith('save').disabled).toBe(true);
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
  });

  it('reports the unsaved edit to the Hub, and saves the whole schedule with the change', async () => {
    harness.fetchAvailability.mockResolvedValue(schedule());
    harness.saveAvailability.mockResolvedValue({ availability: schedule({ timeZone: 'UTC' }), conflicts: [] });
    await renderSection();

    act(() => setValue(fieldOf('availabilityTimeZone'), 'UTC'));
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);
    expect(buttonWith('save').disabled).toBe(false);

    await clickAsync(buttonWith('save'));
    expect(harness.saveAvailability).toHaveBeenCalledWith({
      timeZone: 'UTC',
      settings: SETTINGS,
      rules: schedule().rules,
      timeOff: [],
    });
    expect(harness.invalidateScheduling).toHaveBeenCalledWith(expect.anything(), 'viewer');
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
  });

  it('closing a day removes its hours from the schedule that is saved', async () => {
    harness.fetchAvailability.mockResolvedValue(schedule());
    harness.saveAvailability.mockResolvedValue({ availability: schedule(), conflicts: [] });
    await renderSection();
    act(() => host!.querySelector<HTMLButtonElement>('button[role="switch"][aria-label="segunda-feira"]')!.click());
    await clickAsync(buttonWith('save'));
    expect(harness.saveAvailability).toHaveBeenCalledWith(expect.objectContaining({
      rules: [{ weekday: 3, startMinute: 540, endMinute: 720 }],
    }));
  });

  it('lists the bookings a saved change has left outside the schedule, with a way to the Agenda', async () => {
    harness.fetchAvailability.mockResolvedValue(schedule());
    harness.saveAvailability.mockResolvedValue({
      availability: schedule(),
      conflicts: [
        { bookingId: 'b1', startsAt: '2026-12-24T10:00:00+00:00', status: 'approved' },
        { bookingId: 'b2', startsAt: '2026-12-26T10:00:00+00:00', status: 'pending' },
      ],
    });
    await renderSection();
    act(() => host!.querySelector<HTMLButtonElement>('button[role="switch"][aria-label="terça-feira"]')!.click());
    await clickAsync(buttonWith('save'));

    const alert = host!.querySelector('[role="alert"]');
    expect(alert?.textContent).toContain('Tem 2 marcações fora do novo horário.');
    expect(alert?.querySelector('a')?.getAttribute('href')).toBe('/dashboard?section=schedule');
  });

  it('takes a saved zone the browser does not list as valid, and offers it in the picker', async () => {
    harness.fetchAvailability.mockResolvedValue(schedule({ timeZone: 'Asia/Kolkata' }));
    await renderSection();
    expect(fieldOf('availabilityTimeZone').value).toBe('Asia/Kolkata');
    expect(host!.textContent).not.toContain('availabilityErrorTimeZone');
    expect(Array.from(host!.querySelectorAll('datalist option')).map((option) => option.getAttribute('value'))).toContain('Asia/Kolkata');
    act(() => host!.querySelector<HTMLButtonElement>('button[role="switch"][aria-label="terça-feira"]')!.click());
    expect(buttonWith('save').disabled).toBe(false);
  });

  it('is not an unsaved edit when it opens on the device zone for a business with no zone yet', async () => {
    harness.fetchAvailability.mockResolvedValue(schedule({ timeZone: null, ready: false }));
    await renderSection();
    expect(fieldOf('availabilityTimeZone').value).toBe('Europe/Lisbon');
    expect(onDirtyChange).not.toHaveBeenCalledWith(true);
    expect(host!.textContent).not.toContain('availabilityUnsaved');
  });

  it('names a zone the server would refuse, and does not save it', async () => {
    harness.fetchAvailability.mockResolvedValue(schedule());
    await renderSection();
    act(() => setValue(fieldOf('availabilityTimeZone'), 'Asia/Nowhere'));
    expect(host!.textContent).toContain('availabilityErrorTimeZone');
    await clickAsync(buttonWith('save'));
    expect(harness.saveAvailability).not.toHaveBeenCalled();
  });
});

describe('AvailabilitySection in the dashboard kit', () => {
  it('draws the week with a "closed" chip on each closed day, and no set-up note once the schedule is ready', async () => {
    harness.fetchAvailability.mockResolvedValue(schedule());
    await renderSection();
    expect(host!.querySelectorAll('.hubd-day-row')).toHaveLength(7);
    expect(host!.querySelectorAll('.hubd-day-closed')).toHaveLength(5);
    expect(host!.textContent).not.toContain('availabilitySetupDesc');
  });

  it('says what is missing when the schedule is not ready yet', async () => {
    harness.fetchAvailability.mockResolvedValue(schedule({ timeZone: null, ready: false, rules: [] }));
    await renderSection();
    expect(host!.textContent).toContain('availabilitySetupDesc');
    expect(host!.querySelectorAll('.hubd-day-closed')).toHaveLength(7);
  });

  it('marks the zone the server would refuse in red, on the field itself', async () => {
    harness.fetchAvailability.mockResolvedValue(schedule());
    await renderSection();
    act(() => setValue(fieldOf('availabilityTimeZone'), 'Asia/Nowhere'));
    expect(fieldOf('availabilityTimeZone').getAttribute('aria-invalid')).toBe('true');
    const alert = host!.querySelector('[role="alert"]');
    expect(alert?.textContent).toBe('availabilityErrorTimeZone');
    expect(alert?.className).toContain('text-error');
  });

  it('keeps the title and says in red that the schedule could not be read, with a way to ask again and no form to edit', async () => {
    harness.fetchAvailability.mockRejectedValue(new Error('down'));
    await renderSection();
    expect(host!.querySelector('[role="alert"]')?.textContent).toBe('hubLoadError');
    expect(host!.querySelector('.dash-card-title')?.textContent).toBe('hubNavAvailability');
    expect(host!.querySelector('button[role="switch"]')).toBeNull();

    harness.fetchAvailability.mockResolvedValue(schedule());
    await clickAsync(buttonWith('retry'));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(host!.querySelector('[role="alert"]')).toBeNull();
    expect(host!.querySelectorAll('button[role="switch"]')).toHaveLength(7);
  });

  it('shows a placeholder, not a form, while the schedule loads', async () => {
    harness.fetchAvailability.mockReturnValue(new Promise(() => undefined));
    await renderSection();
    expect(host!.querySelector('.dash-skeleton')).not.toBeNull();
    expect(host!.querySelector('button[role="switch"]')).toBeNull();
  });

  it('lists a day off with its note, and adds and removes ranges', async () => {
    harness.fetchAvailability.mockResolvedValue(schedule({ timeOff: [{ id: 't1', startsOn: '2099-12-24', endsOn: '2099-12-26', note: 'Natal' }] }));
    await renderSection();
    const rows = host!.querySelectorAll('.dash-rows li.dash-row');
    expect(rows).toHaveLength(1);
    expect(rows[0]?.textContent).toContain('Natal');
    await act(async () => buttonWith('availabilityRemoveDaysOff').click());
    expect(host!.querySelectorAll('.dash-rows li.dash-row')).toHaveLength(0);
    expect(host!.querySelector('.dash-empty')?.textContent).toBe('availabilityNoDaysOff');
    expect(buttonWith('save').disabled).toBe(false);
  });
});

describe('AvailabilitySection tabs', () => {
  const tabs = () => Array.from(host!.querySelectorAll<HTMLElement>('[role="tab"]'));
  const tabNamed = (key: string) => {
    const found = tabs().find((node) => node.textContent?.startsWith(key));
    if (!found) throw new Error(`no tab ${key}`);
    return found;
  };
  const panelOf = (tab: HTMLElement) => document.getElementById(tab.getAttribute('aria-controls') ?? '') as HTMLElement;
  const openTab = (key: string) => act(async () => tabNamed(key).click());
  const mark = (key: string) => tabNamed(key).querySelector('.hubd-tab-alert');

  it('has a tab for each topic of the page, the weekly hours first and showing, each wired to its panel', async () => {
    harness.fetchAvailability.mockResolvedValue(schedule());
    await renderSection();
    expect(host!.querySelector('[role="tablist"]')).not.toBeNull();
    expect(tabs().map((node) => node.textContent)).toEqual(['availabilityWeeklyTitle', 'availabilityDaysOffTitle', 'availabilityRulesTitle']);
    expect(tabs().map((node) => node.getAttribute('aria-selected'))).toEqual(['true', 'false', 'false']);
    expect(tabs().map((node) => panelOf(node).hidden)).toEqual([false, true, true]);
    expect(tabs().every((node) => panelOf(node).getAttribute('aria-labelledby') === node.id)).toBe(true);
    expect(panelOf(tabNamed('availabilityWeeklyTitle')).contains(fieldOf('availabilityTimeZone'))).toBe(true);
    expect(panelOf(tabNamed('availabilityWeeklyTitle')).querySelector('button[role="switch"]')).not.toBeNull();
    expect(panelOf(tabNamed('availabilityDaysOffTitle')).contains(fieldOf('availabilityFrom'))).toBe(true);
    expect(panelOf(tabNamed('availabilityRulesTitle')).contains(fieldOf('availabilityMinNotice'))).toBe(true);
  });

  it('shows the topic of the tab pressed and hides the others', async () => {
    harness.fetchAvailability.mockResolvedValue(schedule());
    await renderSection();
    await openTab('availabilityDaysOffTitle');
    expect(tabs().map((node) => panelOf(node).hidden)).toEqual([true, false, true]);
    expect(tabNamed('availabilityDaysOffTitle').getAttribute('aria-selected')).toBe('true');
    await openTab('availabilityRulesTitle');
    expect(tabs().map((node) => panelOf(node).hidden)).toEqual([true, true, false]);
    await openTab('availabilityWeeklyTitle');
    expect(tabs().map((node) => panelOf(node).hidden)).toEqual([false, true, true]);
  });

  it('keeps every edit, and a half-written day off, when another tab is shown and the first comes back', async () => {
    harness.fetchAvailability.mockResolvedValue(schedule());
    harness.saveAvailability.mockResolvedValue({ availability: schedule(), conflicts: [] });
    await renderSection();
    act(() => setValue(fieldOf('availabilityTimeZone'), 'UTC'));
    await openTab('availabilityRulesTitle');
    act(() => setValue(fieldOf('availabilityMaxAdvance'), '120'));
    await openTab('availabilityDaysOffTitle');
    act(() => setValue(fieldOf('availabilityNote'), 'Férias'));
    await openTab('availabilityWeeklyTitle');
    await openTab('availabilityRulesTitle');
    await openTab('availabilityDaysOffTitle');
    await openTab('availabilityWeeklyTitle');

    expect(fieldOf('availabilityTimeZone').value).toBe('UTC');
    expect(fieldOf('availabilityMaxAdvance').value).toBe('120');
    expect(fieldOf('availabilityNote').value).toBe('Férias');
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);

    await clickAsync(buttonWith('save'));
    expect(harness.saveAvailability).toHaveBeenCalledWith(expect.objectContaining({
      timeZone: 'UTC',
      settings: { ...SETTINGS, maxAdvanceDays: 120 },
    }));
  });

  it('marks a tab that has a mistake while it is not showing, in red text, and drops the mark once it is showing', async () => {
    harness.fetchAvailability.mockResolvedValue(schedule());
    await renderSection();
    act(() => setValue(fieldOf('availabilityTimeZone'), 'Asia/Nowhere'));
    expect(mark('availabilityWeeklyTitle')).toBeNull();
    act(() => setValue(fieldOf('availabilityMaxAdvance'), '0'));
    expect(mark('availabilityRulesTitle')?.textContent).toBe('1');

    await openTab('availabilityDaysOffTitle');
    const weekly = mark('availabilityWeeklyTitle');
    expect(weekly?.textContent).toBe('1');
    expect(weekly?.getAttribute('aria-label')).toBe('1 availabilityTabNeedsFix');
    expect(mark('availabilityRulesTitle')?.textContent).toBe('1');
    expect(mark('availabilityDaysOffTitle')).toBeNull();

    await openTab('availabilityRulesTitle');
    expect(mark('availabilityRulesTitle')).toBeNull();
    expect(mark('availabilityWeeklyTitle')?.textContent).toBe('1');
    expect(panelOf(tabNamed('availabilityRulesTitle')).querySelector('[role="alert"]')?.textContent).toBe('availabilityErrorMaxAdvance');
  });

  it('counts each day with an overlap in the weekly hours', async () => {
    harness.fetchAvailability.mockResolvedValue(schedule());
    await renderSection();
    const monday = Array.from(host!.querySelectorAll<HTMLSelectElement>('select[aria-label^="segunda-feira"]'));
    // Monday's first interval ends at 15:00, over the second one that starts at 14:00.
    act(() => setValue(monday[1], '900'));
    await openTab('availabilityRulesTitle');
    expect(mark('availabilityWeeklyTitle')?.textContent).toBe('1');
    await openTab('availabilityWeeklyTitle');
    expect(panelOf(tabNamed('availabilityWeeklyTitle')).querySelector('[role="alert"]')?.textContent).toBe('availabilityErrorOverlap');
  });

  it('saves from any tab, with the edits of all of them', async () => {
    harness.fetchAvailability.mockResolvedValue(schedule());
    harness.saveAvailability.mockResolvedValue({ availability: schedule(), conflicts: [] });
    await renderSection();
    act(() => host!.querySelector<HTMLButtonElement>('button[role="switch"][aria-label="terça-feira"]')!.click());
    await openTab('availabilityRulesTitle');
    expect(host!.querySelectorAll('.hubd-savebar button')).toHaveLength(1);
    await clickAsync(buttonWith('save'));
    expect(harness.saveAvailability).toHaveBeenCalledWith(expect.objectContaining({
      rules: expect.arrayContaining([{ weekday: 2, startMinute: 540, endMinute: 1080 }]),
    }));
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
  });

  it('is disabled until something changed, and busy while it saves', async () => {
    harness.fetchAvailability.mockResolvedValue(schedule());
    harness.saveAvailability.mockReturnValue(new Promise(() => undefined));
    await renderSection();
    await openTab('availabilityDaysOffTitle');
    expect(buttonWith('save').disabled).toBe(true);
    act(() => setValue(fieldOf('availabilityNote'), 'x'));
    expect(buttonWith('save').disabled).toBe(true);
    await openTab('availabilityRulesTitle');
    act(() => setValue(fieldOf('availabilityMaxAdvance'), '100'));
    expect(buttonWith('save').disabled).toBe(false);
    await clickAsync(buttonWith('save'));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(buttonWith('saving').disabled).toBe(true);
    expect(harness.saveAvailability).toHaveBeenCalledTimes(1);
  });

  it('takes Save with a mistake in another tab to the first tab that has one, instead of saving', async () => {
    harness.fetchAvailability.mockResolvedValue(schedule());
    harness.saveAvailability.mockResolvedValue({ availability: schedule(), conflicts: [] });
    await renderSection();
    act(() => setValue(fieldOf('availabilityTimeZone'), 'Asia/Nowhere'));
    await openTab('availabilityRulesTitle');
    act(() => setValue(fieldOf('availabilityMaxAdvance'), '0'));
    await openTab('availabilityDaysOffTitle');

    await clickAsync(buttonWith('save'));
    expect(harness.saveAvailability).not.toHaveBeenCalled();
    expect(tabNamed('availabilityWeeklyTitle').getAttribute('aria-selected')).toBe('true');
    expect(panelOf(tabNamed('availabilityWeeklyTitle')).hidden).toBe(false);

    // The zone is fixed; the rules still are not, so Save now takes the specialist there.
    act(() => setValue(fieldOf('availabilityTimeZone'), 'Europe/Lisbon'));
    await clickAsync(buttonWith('save'));
    expect(harness.saveAvailability).not.toHaveBeenCalled();
    expect(tabNamed('availabilityRulesTitle').getAttribute('aria-selected')).toBe('true');

    act(() => setValue(fieldOf('availabilityMaxAdvance'), '60'));
    await clickAsync(buttonWith('save'));
    expect(harness.saveAvailability).toHaveBeenCalledTimes(1);
  });

  it('shows the saved-with-conflicts message under the tabs whichever tab Save was pressed on', async () => {
    harness.fetchAvailability.mockResolvedValue(schedule());
    harness.saveAvailability.mockResolvedValue({
      availability: schedule(),
      conflicts: [{ bookingId: 'b1', startsAt: '2026-12-24T10:00:00+00:00', status: 'approved' }],
    });
    await renderSection();
    await openTab('availabilityRulesTitle');
    act(() => setValue(fieldOf('availabilityMaxAdvance'), '45'));
    await clickAsync(buttonWith('save'));
    expect(host!.querySelector('.dash-card [role="alert"]')?.textContent).toContain('Tem 1 marcações fora do novo horário.');
    expect(tabNamed('availabilityRulesTitle').getAttribute('aria-selected')).toBe('true');
  });
});
