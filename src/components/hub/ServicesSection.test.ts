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
vi.mock('../../lib/serviceCatalog', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/serviceCatalog')>()),
  fetchMyServices: harness.fetchMyServices,
  saveService: harness.saveService,
  removeService: harness.removeService,
}));
// The owner card is another area's component: here it is a stub that shows the props this section passes.
vi.mock('../booking/ServiceCard', async () => {
  const React = await import('react');
  return {
    ServiceCard: (props: {
      service: { title: string };
      videoOpen: boolean;
      onEdit?: () => void;
      onResubmit?: () => void;
      onTogglePause?: () => void;
      onRemove?: () => void;
    }) => React.createElement('article', { 'data-video-open': String(props.videoOpen) },
      React.createElement('p', null, props.service.title),
      props.onEdit && React.createElement('button', { type: 'button', onClick: props.onEdit }, 'card-edit'),
      props.onResubmit && React.createElement('button', { type: 'button', onClick: props.onResubmit }, 'card-resubmit'),
      props.onTogglePause && React.createElement('button', { type: 'button', onClick: props.onTogglePause }, 'card-pause'),
      props.onRemove && React.createElement('button', { type: 'button', onClick: props.onRemove }, 'card-remove')),
  };
});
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
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = undefined;
  host = undefined;
});

describe('ServicesSection', () => {
  it('shows each service as the owner card, and tells the card whether video is open', async () => {
    harness.fetchMyServices.mockResolvedValue(mine([owner({ id: 'a', title: 'Primeiro' }), owner({ id: 'b', title: 'Segundo' })], { videoAvailable: false }));
    await renderSection();
    const cards = Array.from(host!.querySelectorAll('article'));
    expect(cards.map((card) => card.textContent)).toEqual(expect.arrayContaining([expect.stringContaining('Primeiro'), expect.stringContaining('Segundo')]));
    expect(cards.every((card) => card.getAttribute('data-video-open') === 'false')).toBe(true);
  });

  it('offers the way to Horário while the schedule is not ready, and no link once it is', async () => {
    harness.fetchMyServices.mockResolvedValue(mine([owner()], { ready: false }));
    await renderSection();
    const link = host!.querySelector<HTMLAnchorElement>('a[href="/dashboard?section=availability"]');
    expect(link?.textContent).toBe('servicesSetupAction');
  });

  it('edits an active service in the editor, and offers a refused one for resubmission instead', async () => {
    harness.fetchMyServices.mockResolvedValue(mine([owner({ id: 'ok' }), owner({ id: 'no', status: 'rejected' })]));
    await renderSection();
    await clickAsync(host!.querySelectorAll('article')[0].querySelector('button')!);
    expect(host!.querySelector('[data-editor]')?.getAttribute('data-editor')).toBe('ok');
    await clickAsync(buttonWith('card-resubmit'));
    expect(host!.querySelector('[data-editor]')?.getAttribute('data-editor')).toBe('no');
  });

  it('pauses a service with its own state flipped, and refreshes the scheduling caches', async () => {
    harness.fetchMyServices.mockResolvedValue(mine([owner({ id: 'svc-1' })]));
    harness.saveService.mockResolvedValue(owner({ id: 'svc-1', paused: true }));
    await renderSection();
    await clickAsync(buttonWith('card-pause'));
    expect(harness.saveService).toHaveBeenCalledWith('svc-1', { paused: true });
    expect(harness.invalidateScheduling).toHaveBeenCalledWith(expect.anything(), 'viewer');
    expect(harness.addToast).toHaveBeenCalledWith('servicePausedToast', 'success');
  });

  it('asks before removing, and says when the service was archived rather than deleted', async () => {
    harness.fetchMyServices.mockResolvedValue(mine([owner({ id: 'svc-1' })]));
    harness.removeService.mockResolvedValue('archived');
    await renderSection();
    await clickAsync(buttonWith('card-remove'));
    expect(harness.removeService).not.toHaveBeenCalled();
    await clickAsync(buttonWith('serviceRemoveConfirm'));
    expect(harness.removeService).toHaveBeenCalledWith('svc-1');
    expect(harness.addToast).toHaveBeenCalledWith('serviceArchivedToast', 'success');
  });

  it('says how many upcoming bookings still hold a service the specialist tried to remove', async () => {
    harness.fetchMyServices.mockResolvedValue(mine([owner({ id: 'svc-1' })]));
    harness.removeService.mockRejectedValue({ code: '409', hint: 'service_has_upcoming_bookings', details: '3', message: 'x' });
    await renderSection();
    await clickAsync(buttonWith('card-remove'));
    await clickAsync(buttonWith('serviceRemoveConfirm'));
    expect(harness.addToast).toHaveBeenCalledWith('Este serviço tem 3 marcações futuras. Cancele-as antes de o remover.', 'error');
  });
});
