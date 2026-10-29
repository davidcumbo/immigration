// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PanfiloMode } from '../../lib/panfiloMode';

const harness = vi.hoisted(() => ({
  fetchPanfiloMode: vi.fn(),
  savePanfiloMode: vi.fn(),
}));

vi.mock('../../lib/supabase', () => ({ supabase: { rpc: vi.fn(), from: vi.fn() } }));
// Every key comes back as its own name; a {date} slot keeps its braces so the filled copy is visible.
vi.mock('../../lib/LanguageContext', () => ({
  useLanguage: () => ({ t: (key: string) => (key === 'panfiloPausedBody' ? 'paused until {date}' : key), language: 'en' }),
}));
vi.mock('../../lib/AuthContext', () => ({ useAuth: () => ({ user: { id: 'viewer' } }) }));
vi.mock('../../lib/bookingTime', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/bookingTime')>()),
  viewerTimeZone: () => 'Europe/Lisbon',
}));
vi.mock('../../lib/panfiloMode', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/panfiloMode')>()),
  fetchPanfiloMode: harness.fetchPanfiloMode,
  savePanfiloMode: harness.savePanfiloMode,
}));

import PanfiloSection from './PanfiloSection';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

function mode(overrides: Partial<PanfiloMode> = {}): PanfiloMode {
  return {
    enabled: true,
    acceptsConsultations: true,
    acceptsDocumentReviews: true,
    weeklyCapacity: 5,
    pausedThrough: null,
    updatedAt: null,
    readiness: 'ready',
    verified: true,
    requestsOpen: false,
    limits: { weeklyCapacityMin: 1, weeklyCapacityMax: 20, pauseMaxDays: 90 },
    ...overrides,
  };
}

let root: ReturnType<typeof createRoot> | undefined;
let host: HTMLDivElement | undefined;
const onDirtyChange = vi.fn();

async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

async function renderSection() {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  await act(async () => {
    root!.render(React.createElement(QueryClientProvider, { client },
      React.createElement(MemoryRouter, null, React.createElement(PanfiloSection, { onDirtyChange }))));
  });
  await settle();
}

const text = () => host!.textContent ?? '';
const switchOf = (label: string) => {
  const node = host!.querySelector<HTMLButtonElement>(`button[role="switch"][aria-label="${label}"]`);
  if (!node) throw new Error(`no switch ${label}`);
  return node;
};
const buttonWith = (label: string) => {
  const node = Array.from(host!.querySelectorAll('button')).find((button) => button.textContent?.trim() === label);
  if (!node) throw new Error(`no button ${label}`);
  return node;
};
const fieldOf = (labelKey: string) => {
  const label = Array.from(host!.querySelectorAll('label')).find((node) => node.textContent?.includes(labelKey));
  const control = label?.querySelector<HTMLInputElement>('input');
  if (!control) throw new Error(`no field labelled ${labelKey}`);
  return control;
};
async function setValue(control: HTMLInputElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(control, value);
    control.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
async function click(button: HTMLButtonElement) {
  await act(async () => {
    button.click();
  });
  await settle();
}

beforeEach(() => {
  harness.fetchPanfiloMode.mockReset();
  harness.savePanfiloMode.mockReset();
  onDirtyChange.mockReset();
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = undefined;
  host = undefined;
});

describe('Hub › Panfilo.ai', () => {
  it('says what the server says about the page, and that requests come soon', async () => {
    harness.fetchPanfiloMode.mockResolvedValue(mode());
    await renderSection();
    expect(host!.querySelector('[role="status"]')?.textContent).toBe('panfiloReadyBody');
    expect(text()).toContain('panfiloInboxEmptyTitle');
    expect(host!.querySelectorAll('a[href^="/dashboard?section="]')).toHaveLength(0);
    expect(switchOf('panfiloModeTitle').getAttribute('aria-checked')).toBe('true');
  });

  it('tells an unverified page the mode is for verified specialists, and sends it to ask for the seal', async () => {
    harness.fetchPanfiloMode.mockResolvedValue(mode({ readiness: 'unverified', verified: false }));
    await renderSection();
    expect(host!.querySelector('[role="status"]')?.textContent).toBe('panfiloUnverifiedBody');
    expect(host!.querySelector('a[href="/dashboard?section=mypage"]')?.textContent).toBe('verifyRequest');
    expect(host!.querySelector('a[href="/dashboard?section=availability"]')).toBeNull();
    // Its choices are still its own to make, for the day it is verified.
    expect(switchOf('panfiloModeTitle').disabled).toBe(false);
  });

  it('sends a page with no schedule to the schedule', async () => {
    harness.fetchPanfiloMode.mockResolvedValue(mode({ readiness: 'no_schedule' }));
    await renderSection();
    expect(host!.querySelector('[role="status"]')?.textContent).toBe('panfiloNoScheduleBody');
    expect(host!.querySelector('a[href="/dashboard?section=availability"]')?.textContent).toBe('agendaSetupAction');
    expect(host!.querySelector('a[href="/dashboard?section=mypage"]')).toBeNull();
  });

  it('switches off at once with only that setting, and shows what the server answered', async () => {
    harness.fetchPanfiloMode.mockResolvedValue(mode());
    harness.savePanfiloMode.mockResolvedValue(mode({ enabled: false, readiness: 'off' }));
    await renderSection();
    await click(switchOf('panfiloModeTitle'));
    expect(harness.savePanfiloMode).toHaveBeenCalledWith({ enabled: false });
    expect(switchOf('panfiloModeTitle').getAttribute('aria-checked')).toBe('false');
    expect(host!.querySelector('[role="status"]')?.textContent).toBe('panfiloOffBody');
  });

  it('writes a refusal in red, as an alert, and keeps what the server holds', async () => {
    harness.fetchPanfiloMode.mockResolvedValue(mode({ acceptsDocumentReviews: false }));
    harness.savePanfiloMode.mockRejectedValue({ code: '422', hint: 'panfilo_format_required', details: null, message: 'x' });
    await renderSection();
    await click(switchOf('panfiloAcceptsConsultations'));
    const alert = Array.from(host!.querySelectorAll('[role="alert"]')).find((node) => node.textContent === 'panfiloFormatRequired');
    expect(alert?.className).toContain('text-error');
    expect(switchOf('panfiloAcceptsConsultations').getAttribute('aria-checked')).toBe('true');
  });

  it('saves the weekly capacity only within its limits, and reports the unsaved edit', async () => {
    harness.fetchPanfiloMode.mockResolvedValue(mode());
    harness.savePanfiloMode.mockResolvedValue(mode({ weeklyCapacity: 7 }));
    await renderSection();
    expect(buttonWith('save').disabled).toBe(true);
    await setValue(fieldOf('panfiloCapacityLabel'), '21');
    expect(text()).toContain('panfiloCapacityInvalid');
    expect(buttonWith('save').disabled).toBe(true);
    await setValue(fieldOf('panfiloCapacityLabel'), '7');
    expect(text()).not.toContain('panfiloCapacityInvalid');
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);
    await click(buttonWith('save'));
    expect(harness.savePanfiloMode).toHaveBeenCalledWith({ weeklyCapacity: 7 });
    expect(fieldOf('panfiloCapacityLabel').value).toBe('7');
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
  });

  it('says until when a page is paused, and resumes it at once', async () => {
    harness.fetchPanfiloMode.mockResolvedValue(mode({ readiness: 'paused', pausedThrough: '2026-11-20' }));
    harness.savePanfiloMode.mockResolvedValue(mode());
    await renderSection();
    const status = host!.querySelector('[role="status"]')?.textContent ?? '';
    expect(status).toMatch(/^paused until /);
    expect(status).toContain('20');
    expect(status).not.toContain('{date}');
    await click(buttonWith('panfiloPauseClear'));
    expect(harness.savePanfiloMode).toHaveBeenCalledWith({ pausedThrough: null });
    expect(host!.querySelector('[role="status"]')?.textContent).toBe('panfiloReadyBody');
  });

  it('refuses a pause beyond its limit before sending anything', async () => {
    harness.fetchPanfiloMode.mockResolvedValue(mode());
    await renderSection();
    await setValue(fieldOf('panfiloPauseLabel'), '2099-01-01');
    expect(text()).toContain('panfiloPauseInvalid');
    expect(buttonWith('save').disabled).toBe(true);
    expect(harness.savePanfiloMode).not.toHaveBeenCalled();
  });

  it('says in red when the state cannot be read', async () => {
    harness.fetchPanfiloMode.mockRejectedValue(new Error('down'));
    await renderSection();
    const alert = host!.querySelector('[role="alert"]');
    expect(alert?.textContent).toBe('hubLoadError');
    expect(alert?.className).toContain('text-error');
  });
});
