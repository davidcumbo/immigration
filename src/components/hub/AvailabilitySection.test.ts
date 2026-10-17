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

  it('names a zone the server would refuse, and does not offer to save it', async () => {
    harness.fetchAvailability.mockResolvedValue(schedule());
    await renderSection();
    act(() => setValue(fieldOf('availabilityTimeZone'), 'Asia/Nowhere'));
    expect(host!.textContent).toContain('availabilityErrorTimeZone');
    expect(buttonWith('save').disabled).toBe(true);
  });
});
