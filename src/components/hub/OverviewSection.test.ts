// @vitest-environment jsdom
import React, { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const mocks = vi.hoisted(() => ({
  fetchHubOverview: vi.fn(),
  fetchMyServices: vi.fn(),
  openMessages: vi.fn(),
}));

vi.mock('../../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key, language: 'pt' }) }));
vi.mock('../../lib/AuthContext', () => ({ useAuth: () => ({ user: { id: 'viewer-1' }, session: null }) }));
vi.mock('../../lib/professionalHub', async (importOriginal) => ({
  HUB_SECTIONS: (await importOriginal<typeof import('../../lib/professionalHub')>()).HUB_SECTIONS,
  fetchHubOverview: mocks.fetchHubOverview,
  hubQueryKeys: { overview: (userId: string) => ['professional-hub', 'overview', userId] },
}));
vi.mock('../../lib/serviceCatalog', () => ({ fetchMyServices: mocks.fetchMyServices }));
vi.mock('../../lib/desktopMessages', () => ({ openMessages: mocks.openMessages }));
vi.mock('../Avatar', () => ({ Avatar: () => createElement('span') }));

import type { HubSection } from '../../lib/professionalHub';
import { OverviewSection } from './OverviewSection';

const BUSINESS = {
  id: 'biz-1',
  owner_id: 'viewer-1',
  name: 'Ana',
  business_name: null,
  categories: null,
  category: null,
  is_verified: true,
  public_id: null,
  logo_url: null,
  address: null,
  email: null,
  phone: null,
  continent_id: null,
  country_id: null,
  admin_message: null,
  deactivated_until: null,
  status: 'active',
};

const OVERVIEW = {
  todayAppointments: 0,
  pendingRequests: 0,
  panfiloOpen: 0,
  upcomingAppointments: [],
  activeClients: 0,
  newLeads: 0,
  servicesCount: 0,
  rating: null,
  reviewsCount: 0,
};

let host: HTMLDivElement;
let root: Root;

async function renderOverview(onNavigate: (section: HubSection) => void = () => undefined): Promise<void> {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  act(() => {
    root.render(createElement(
      QueryClientProvider,
      { client },
      createElement(MemoryRouter, null, createElement(OverviewSection, { business: BUSINESS, displayName: 'Ana', publicHref: '/profile', onNavigate })),
    ));
  });
  for (let turn = 0; turn < 5; turn += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

function myServices(ready: boolean, status: 'active' | 'pending') {
  return {
    businessId: 'biz-1',
    ready,
    videoAvailable: false,
    services: ready && status === 'active' ? [{ id: 's-1', title: 'Consulta', status: 'active' }] : [],
    currencies: [],
  };
}

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  vi.clearAllMocks();
});

describe('the setup checklist', () => {
  it('shows until the schedule is ready and a service is approved, and sends the specialist to the step', async () => {
    mocks.fetchHubOverview.mockResolvedValue(OVERVIEW);
    mocks.fetchMyServices.mockResolvedValue(myServices(false, 'pending'));
    const navigated: HubSection[] = [];
    await renderOverview((section) => navigated.push(section));
    expect(host.textContent).toContain('setupChecklistTitle');
    expect(host.textContent).toContain('setupStepApprovedDesc');
    const action = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'setupStepScheduleAction');
    await act(async () => {
      action?.click();
    });
    expect(navigated).toEqual(['availability']);
  });

  it('is gone once the schedule is ready and a service is approved', async () => {
    mocks.fetchHubOverview.mockResolvedValue(OVERVIEW);
    mocks.fetchMyServices.mockResolvedValue(myServices(true, 'active'));
    await renderOverview();
    expect(host.textContent).not.toContain('setupChecklistTitle');
  });
});

describe('the figures and the upcoming bookings', () => {
  it('counts the requests waiting for an answer', async () => {
    mocks.fetchHubOverview.mockResolvedValue({ ...OVERVIEW, pendingRequests: 2 });
    mocks.fetchMyServices.mockResolvedValue(myServices(true, 'active'));
    await renderOverview();
    expect(host.textContent).toContain('2 hubPendingRequestMany');
    expect(host.textContent).not.toContain('panfiloInboxPending');
  });

  it('counts the Panfilo.ai requests waiting too, as a row that opens the section and a badge on its tool', async () => {
    mocks.fetchHubOverview.mockResolvedValue({ ...OVERVIEW, panfiloOpen: 2 });
    mocks.fetchMyServices.mockResolvedValue(myServices(true, 'active'));
    const navigated: HubSection[] = [];
    await renderOverview((section) => navigated.push(section));
    expect(host.textContent).toContain('2 panfiloInboxPendingMany');
    const tools = Array.from(host.querySelectorAll('nav button'));
    expect(tools.find((node) => node.textContent?.startsWith('hubNavPanfilo'))?.textContent).toBe('hubNavPanfilo2');
    // The Agenda's own badge stays about booking requests.
    expect(tools.find((node) => node.textContent?.startsWith('hubNavSchedule'))?.textContent).toBe('hubNavSchedule');
    const row = Array.from(host.querySelectorAll('button')).find((node) => node.textContent?.includes('panfiloInboxPendingMany'));
    await act(async () => {
      row?.click();
    });
    expect(navigated).toEqual(['panfilo']);
  });

  it('says one request in the singular', async () => {
    mocks.fetchHubOverview.mockResolvedValue({ ...OVERVIEW, panfiloOpen: 1 });
    mocks.fetchMyServices.mockResolvedValue(myServices(true, 'active'));
    await renderOverview();
    expect(host.textContent).toContain('1 panfiloInboxPendingOne');
  });

  it('names the client and the service of each upcoming booking, with its time', async () => {
    mocks.fetchHubOverview.mockResolvedValue({
      ...OVERVIEW,
      upcomingAppointments: [{
        id: 'a-1',
        status: 'approved',
        startsAt: '2026-10-21T09:30:00.000Z',
        endsAt: '2026-10-21T10:30:00.000Z',
        timeZone: 'Europe/Lisbon',
        zoneAssumed: false,
        mode: 'standard',
        clientId: 'c-1',
        clientName: 'Bruno',
        clientAvatar: null,
        serviceTitle: 'Consulta',
      }],
    });
    mocks.fetchMyServices.mockResolvedValue(myServices(true, 'active'));
    await renderOverview();
    expect(host.textContent).toContain('Bruno');
    expect(host.textContent).toContain('Consulta');
    expect(host.textContent).toContain('bookingStatusApproved');
  });
});
