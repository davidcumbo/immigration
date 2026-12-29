// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MyServices, ServiceOwner } from '../../lib/serviceCatalog';

const harness = vi.hoisted(() => ({
  fetchMyServices: vi.fn(),
  saveService: vi.fn(),
  removeService: vi.fn(),
  invalidateScheduling: vi.fn(async () => undefined),
  addToast: vi.fn(),
}));

/** Copy the assertions read: every other key comes back as its own name. */
const COPY: Record<string, string> = vi.hoisted(() => ({
  serviceErrorHasUpcoming: 'Este serviço tem {count} marcações futuras. Cancele-as antes de o remover.',
}));

vi.mock('../../lib/supabase', () => ({ supabase: { rpc: vi.fn(), from: vi.fn() } }));
vi.mock('../../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => COPY[key] ?? key, language: 'pt' }) }));
vi.mock('../../lib/AuthContext', () => ({ useAuth: () => ({ user: { id: 'viewer' } }) }));
vi.mock('../../lib/ToastContext', () => ({ useToast: () => ({ addToast: harness.addToast }) }));
vi.mock('../../lib/bookings', () => ({ invalidateScheduling: harness.invalidateScheduling }));
vi.mock('../../lib/professionalHub', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/professionalHub')>()),
  useHubBusinessProfile: () => ({ data: { is_verified: true }, isLoading: false }),
}));
vi.mock('../../hooks/useAccompanyRelationship', () => ({
  useAccompanyRelationship: () => ({
    companionCount: 100,
    accompanyingCount: 0,
    isAccompanying: false,
    loading: false,
    busy: false,
    error: false,
    accompany: async () => undefined,
    unaccompany: async () => undefined,
  }),
}));
vi.mock('../../lib/serviceCatalog', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/serviceCatalog')>()),
  fetchMyServices: harness.fetchMyServices,
  saveService: harness.saveService,
  removeService: harness.removeService,
}));
vi.mock('../ui/ConfirmDialog', async () => {
  const React = await import('react');
  return {
    ConfirmDialog: (props: { open: boolean; confirmLabel: string; onConfirm: () => void; onCancel: () => void }) =>
      props.open ? React.createElement('div', { role: 'alertdialog' },
        React.createElement('button', { type: 'button', onClick: props.onConfirm }, props.confirmLabel),
        React.createElement('button', { type: 'button', onClick: props.onCancel }, 'dialog-cancel')) : null,
  };
});
vi.mock('./ServiceEditor', async () => {
  const React = await import('react');
  return {
    ServiceEditor: (props: { service: { id: string } | null }) =>
      React.createElement('div', { 'data-editor': props.service?.id ?? 'new' }),
  };
});

import { ServicesSection } from './ServicesSection';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

function owner(overrides: Partial<ServiceOwner> = {}): ServiceOwner {
  return {
    id: 'svc-1',
    title: 'Consulta de vistos',
    description: '',
    includes: [],
    requirements: [],
    excludes: [],
    sessionMinutes: 60,
    turnaroundValue: null,
    turnaroundUnit: null,
    price: 0,
    currency: null,
    confirmation: 'manual',
    videoMode: 'off',
    status: 'active',
    paused: false,
    bookable: true,
    adminMessage: null,
    createdAt: '2026-10-01T10:00:00+00:00',
    updatedAt: '2026-10-02T10:00:00+00:00',
    upcomingCount: 0,
    ...overrides,
  };
}

function mine(services: ServiceOwner[], overrides: Partial<MyServices> = {}): MyServices {
  return { businessId: 'b1', ready: true, videoAvailable: true, services, currencies: [], ...overrides };
}

let root: ReturnType<typeof createRoot> | undefined;
let host: HTMLDivElement | undefined;

/** Renders the section and lets its query settle. */
async function renderSection() {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  await act(async () => {
    root!.render(React.createElement(QueryClientProvider, { client },
      React.createElement(MemoryRouter, null, React.createElement(ServicesSection))));
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

const rows = () => Array.from(host!.querySelectorAll<HTMLElement>('li.hubd-offer-service'));

/** A button of one row (the section lists the same four actions for every service). */
function rowButton(row: HTMLElement, text: string): HTMLButtonElement {
  const button = Array.from(row.querySelectorAll('button')).find((node) => node.textContent?.trim() === text);
  if (!button) throw new Error(`no button ${text}`);
  return button;
}

function buttonWith(text: string): HTMLButtonElement {
  const button = Array.from(host!.querySelectorAll('button')).find((node) => node.textContent?.trim() === text);
  if (!button) throw new Error(`no button ${text}`);
  return button;
}

async function clickAsync(button: HTMLButtonElement) {
  await act(async () => {
    button.click();
  });
}

beforeEach(() => {
  for (const mock of [harness.fetchMyServices, harness.saveService, harness.removeService, harness.addToast]) mock.mockReset();
  harness.invalidateScheduling.mockClear();
  // The figures count up from 0 unless the reader asked for less motion: here they show their value at once.
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce') }));
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = undefined;
  host = undefined;
  vi.unstubAllGlobals();
});

describe('ServicesSection', () => {
  it('shows each service as a row with its facts, and the video badge only while video is open', async () => {
    const services = [
      owner({ id: 'a', title: 'Primeiro', videoMode: 'optional' }),
      owner({ id: 'b', title: 'Segundo', videoMode: 'only' }),
    ];
    harness.fetchMyServices.mockResolvedValue(mine(services, { videoAvailable: false }));
    await renderSection();
    expect(rows().map((row) => row.textContent)).toEqual([expect.stringContaining('Primeiro'), expect.stringContaining('Segundo')]);
    expect(host!.textContent).not.toContain('serviceFaceOptional');
    expect(host!.textContent).not.toContain('serviceFaceOnly');
    act(() => root?.unmount());
    host?.remove();
    harness.fetchMyServices.mockResolvedValue(mine(services, { videoAvailable: true }));
    await renderSection();
    expect(rows()[0].textContent).toContain('serviceFaceOptional');
    expect(rows()[1].textContent).toContain('serviceFaceOnly');
  });

  it('counts the services that take bookings and the bookings ahead of them', async () => {
    harness.fetchMyServices.mockResolvedValue(mine([
      owner({ id: 'a', upcomingCount: 3 }),
      owner({ id: 'b', upcomingCount: 1, paused: true }),
      owner({ id: 'c', status: 'pending' }),
    ]));
    await renderSection();
    const figures = Array.from(host!.querySelectorAll('.dash-figure')).map((figure) => figure.textContent);
    // One active and unpaused service; four bookings ahead; week appointments from hub_analytics (none in this fixture).
    expect(figures).toEqual(['1', '4', '0']);
  });

  it('colours the status of each service: green while it takes bookings, orange in review, red once refused, grey paused', async () => {
    harness.fetchMyServices.mockResolvedValue(mine([
      owner({ id: 'a' }),
      owner({ id: 'b', status: 'pending' }),
      owner({ id: 'c', status: 'rejected', adminMessage: 'Falta o preço.' }),
      owner({ id: 'd', paused: true }),
    ]));
    await renderSection();
    const chip = (row: HTMLElement, label: string) => Array.from(row.querySelectorAll('.dash-chip')).find((node) => node.textContent === label);
    const [active, review, refused, paused] = rows();
    expect(chip(active, 'serviceStatusActive')?.className).toContain('dash-chip--good');
    expect(chip(review, 'serviceStatusPending')?.className).toContain('dash-chip--accent');
    expect(chip(refused, 'serviceStatusRejected')?.className).toContain('dash-chip--bad');
    expect(chip(paused, 'serviceStatusPaused')?.className).not.toMatch(/--(good|accent|bad)/);
    // The team's reason for a refusal is red text, never a fill.
    expect(refused.querySelector('.text-error')?.textContent).toBe('Falta o preço.');
  });

  it('says there are no services yet, and still offers to create one', async () => {
    harness.fetchMyServices.mockResolvedValue(mine([]));
    await renderSection();
    expect(host!.textContent).toContain('servicesEmpty');
    expect(rows()).toHaveLength(0);
    await clickAsync(buttonWith('serviceCreate'));
    expect(host!.querySelector('[data-editor]')?.getAttribute('data-editor')).toBe('new');
  });

  it('says in red that the services could not be read, and reads them again on request', async () => {
    harness.fetchMyServices.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(mine([owner({ title: 'Voltou' })]));
    await renderSection();
    expect(host!.querySelector('[role="alert"]')?.className).toContain('text-error');
    expect(host!.textContent).toContain('hubLoadError');
    await clickAsync(buttonWith('retry'));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(rows()[0].textContent).toContain('Voltou');
    expect(host!.querySelector('[role="alert"]')).toBeNull();
  });

  it('offers the way to Horário while the schedule is not ready, and no link once it is', async () => {
    harness.fetchMyServices.mockResolvedValue(mine([owner()], { ready: false }));
    await renderSection();
    const link = host!.querySelector<HTMLAnchorElement>('a[href="/dashboard?section=availability"]');
    expect(link?.textContent).toBe('servicesSetupAction');
    act(() => root?.unmount());
    host?.remove();
    harness.fetchMyServices.mockResolvedValue(mine([owner()], { ready: true }));
    await renderSection();
    expect(host!.querySelector('a[href="/dashboard?section=availability"]')).toBeNull();
  });

  it('edits an active service in the editor, and offers a refused one for resubmission instead', async () => {
    harness.fetchMyServices.mockResolvedValue(mine([owner({ id: 'ok' }), owner({ id: 'no', status: 'rejected' })]));
    await renderSection();
    const [active, refused] = rows();
    expect(Array.from(refused.querySelectorAll('button')).some((button) => button.textContent === 'serviceEdit')).toBe(false);
    expect(Array.from(active.querySelectorAll('button')).some((button) => button.textContent === 'serviceResubmit')).toBe(false);
    await clickAsync(rowButton(active, 'serviceEdit'));
    expect(host!.querySelector('[data-editor]')?.getAttribute('data-editor')).toBe('ok');
    await clickAsync(rowButton(refused, 'serviceResubmit'));
    expect(host!.querySelector('[data-editor]')?.getAttribute('data-editor')).toBe('no');
  });

  it('pauses a service with its own state flipped, and refreshes the scheduling caches', async () => {
    harness.fetchMyServices.mockResolvedValue(mine([owner({ id: 'svc-1' })]));
    harness.saveService.mockResolvedValue(owner({ id: 'svc-1', paused: true }));
    await renderSection();
    await clickAsync(buttonWith('servicePause'));
    expect(harness.saveService).toHaveBeenCalledWith('svc-1', { paused: true });
    expect(harness.invalidateScheduling).toHaveBeenCalledWith(expect.anything(), 'viewer');
    expect(harness.addToast).toHaveBeenCalledWith('servicePausedToast', 'success');
  });

  it('offers to resume a paused service', async () => {
    harness.fetchMyServices.mockResolvedValue(mine([owner({ id: 'svc-1', paused: true })]));
    harness.saveService.mockResolvedValue(owner({ id: 'svc-1', paused: false }));
    await renderSection();
    await clickAsync(buttonWith('serviceResume'));
    expect(harness.saveService).toHaveBeenCalledWith('svc-1', { paused: false });
    expect(harness.addToast).toHaveBeenCalledWith('serviceResumedToast', 'success');
  });

  it('asks before removing, and says when the service was archived rather than deleted', async () => {
    harness.fetchMyServices.mockResolvedValue(mine([owner({ id: 'svc-1' })]));
    harness.removeService.mockResolvedValue('archived');
    await renderSection();
    await clickAsync(buttonWith('serviceRemove'));
    expect(harness.removeService).not.toHaveBeenCalled();
    await clickAsync(buttonWith('serviceRemoveConfirm'));
    expect(harness.removeService).toHaveBeenCalledWith('svc-1');
    expect(harness.addToast).toHaveBeenCalledWith('serviceArchivedToast', 'success');
  });

  it('says how many upcoming bookings still hold a service the specialist tried to remove', async () => {
    harness.fetchMyServices.mockResolvedValue(mine([owner({ id: 'svc-1' })]));
    harness.removeService.mockRejectedValue({ code: '409', hint: 'service_has_upcoming_bookings', details: '3', message: 'x' });
    await renderSection();
    await clickAsync(buttonWith('serviceRemove'));
    await clickAsync(buttonWith('serviceRemoveConfirm'));
    expect(harness.addToast).toHaveBeenCalledWith('Este serviço tem 3 marcações futuras. Cancele-as antes de o remover.', 'error');
  });
});
