// @vitest-environment jsdom
import React, { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BookingItem, BookingListQuery, BookingPage } from '../../lib/bookings';
import { bookingFixture, NO_ACTIONS } from '../booking/bookingFixture';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const mocks = vi.hoisted(() => ({
  listBookings: vi.fn(),
  fetchHubOverview: vi.fn(),
  fetchAvailability: vi.fn(),
  decideBooking: vi.fn(),
  cancelBooking: vi.fn(),
  invalidateScheduling: vi.fn(),
  bookingErrorMessageKey: vi.fn(() => 'bookingErrorGeneric'),
  openBooking: vi.fn(),
  openMessages: vi.fn(),
}));

vi.mock('../../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key, language: 'pt' }) }));
vi.mock('../../lib/AuthContext', () => ({ useAuth: () => ({ user: { id: 'viewer-1' }, session: null }) }));
vi.mock('../../lib/professionalHub', () => ({
  fetchHubOverview: mocks.fetchHubOverview,
  hubQueryKeys: { overview: (userId: string) => ['professional-hub', 'overview', userId] },
}));
vi.mock('../../lib/availability', () => ({ fetchAvailability: mocks.fetchAvailability }));
vi.mock('../../lib/supabase', () => ({ supabase: { rpc: vi.fn(), from: vi.fn() } }));
// The pure helpers (bookingTitle) stay real; only the calls are stubbed.
vi.mock('../../lib/bookings', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/bookings')>()),
  listBookings: mocks.listBookings,
  decideBooking: mocks.decideBooking,
  cancelBooking: mocks.cancelBooking,
  invalidateScheduling: mocks.invalidateScheduling,
  bookingErrorMessageKey: mocks.bookingErrorMessageKey,
}));
vi.mock('../../lib/BookingContext', () => ({ useBooking: () => ({ openBooking: mocks.openBooking }) }));
vi.mock('../../lib/desktopMessages', () => ({ openMessages: mocks.openMessages }));
vi.mock('../../lib/calendar', () => ({ toBookingCalendarEvent: () => ({ title: 'Consulta' }) }));
vi.mock('../AddToCalendarButton', () => ({ AddToCalendarButton: () => createElement('span') }));
vi.mock('../mentoring/JoinSessionButton', () => ({ JoinSessionButton: () => null }));
vi.mock('../Avatar', () => ({ Avatar: () => createElement('span') }));
vi.mock('../ui/Modal', () => ({
  Modal: ({ title, children }: { title: string; children: React.ReactNode }) =>
    createElement('section', { role: 'dialog', 'aria-label': title }, children),
}));

import { ScheduleSection } from './ScheduleSection';

const seen = { search: '' };
function Probe() {
  seen.search = useLocation().search;
  return null;
}

let host: HTMLDivElement;
let root: Root;

function page(items: BookingItem[], nextCursor: string | null = null): BookingPage {
  return { items, nextCursor };
}

function overview(pendingRequests: number) {
  return {
    todayAppointments: 0,
    pendingRequests,
    panfiloOpen: 0,
    upcomingAppointments: [],
    activeClients: 0,
    newLeads: 0,
    servicesCount: 1,
    rating: null,
    reviewsCount: 0,
  };
}

function availability(ready: boolean) {
  return {
    timeZone: 'Europe/Lisbon',
    ready,
    settings: { minNoticeMinutes: 240, maxAdvanceDays: 90, bufferMinutes: 0, slotStepMinutes: 30 as const },
    rules: [],
    timeOff: [],
  };
}

/** Lets what the page asked for land: a few turns of the event loop, each inside `act`. */
async function settle(): Promise<void> {
  for (let turn = 0; turn < 5; turn += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

/** Renders the Agenda at an address and lets its queries settle. */
async function renderAt(path: string): Promise<void> {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  act(() => {
    root.render(createElement(
      QueryClientProvider,
      { client },
      createElement(MemoryRouter, { initialEntries: [path] }, createElement(ScheduleSection), createElement(Probe)),
    ));
  });
  await settle();
}

function tab(label: string): HTMLElement | undefined {
  return Array.from(host.querySelectorAll<HTMLElement>('[role="tab"]')).find((node) => node.textContent?.startsWith(label));
}

function buttons(label: string): HTMLButtonElement[] {
  return Array.from(host.querySelectorAll('button')).filter((node) => node.textContent === label);
}

function scopesRequested(): string[] {
  return mocks.listBookings.mock.calls.map(([query]) => (query as BookingListQuery & { scope?: string }).scope ?? '');
}

beforeEach(() => {
  mocks.fetchAvailability.mockResolvedValue(availability(true));
  mocks.listBookings.mockResolvedValue(page([]));
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  vi.clearAllMocks();
});

describe('which view opens', () => {
  it('opens on the requests when some are waiting, with their count on the tab', async () => {
    mocks.fetchHubOverview.mockResolvedValue(overview(2));
    await renderAt('/dashboard?section=schedule');
    expect(scopesRequested()).toContain('requests');
    expect(tab('agendaTabRequests')?.textContent).toBe('agendaTabRequests2');
    expect(tab('agendaTabRequests')?.querySelector('.dash-chip--accent')?.textContent).toBe('2');
    expect(tab('agendaTabUpcoming')?.querySelector('.dash-chip')).toBeNull();
  });

  it('opens on the coming bookings when nothing waits', async () => {
    mocks.fetchHubOverview.mockResolvedValue(overview(0));
    await renderAt('/dashboard?section=schedule');
    expect(scopesRequested()).toContain('upcoming');
    expect(scopesRequested()).not.toContain('requests');
  });

  it('follows the view in the address, and keeps the Hub section when the view changes', async () => {
    mocks.fetchHubOverview.mockResolvedValue(overview(0));
    await renderAt('/dashboard?section=schedule&view=history');
    expect(scopesRequested()).toContain('history');

    await act(async () => {
      tab('agendaTabUpcoming')?.click();
    });
    expect(seen.search).toContain('section=schedule');
    expect(seen.search).toContain('view=upcoming');
  });
});

describe('what each booking offers', () => {
  it('shows the actions the server allows, item by item', async () => {
    mocks.fetchHubOverview.mockResolvedValue(overview(2));
    const customer = { id: 'cust-1', name: 'Bruno', avatarUrl: null };
    mocks.listBookings.mockImplementation(async (query: BookingListQuery) => (
      'scope' in query && query.scope === 'requests'
        ? page([
          bookingFixture({ id: 'r-1', status: 'pending', viewerRole: 'specialist', customer, can: { ...NO_ACTIONS, approve: true, reject: true } }),
          bookingFixture({ id: 'r-2', status: 'pending', viewerRole: 'specialist', customer, can: { ...NO_ACTIONS, reject: true } }),
        ])
        : page([])
    ));
    await renderAt('/dashboard?section=schedule&view=requests');
    expect(buttons('approve')).toHaveLength(1);
    expect(buttons('bookingActionReject')).toHaveLength(2);
  });

  it('names the business day of every group, newest day first in the history', async () => {
    mocks.fetchHubOverview.mockResolvedValue(overview(0));
    const specialistItem = (id: string, startsAt: string) => bookingFixture({
      id,
      startsAt,
      endsAt: startsAt,
      viewerRole: 'specialist',
      customer: { id: 'cust-1', name: 'Bruno', avatarUrl: null },
      status: 'completed',
    });
    mocks.listBookings.mockImplementation(async (query: BookingListQuery) => (
      'scope' in query && query.scope === 'history'
        ? page([
          specialistItem('h-1', '2026-10-20T09:30:00.000Z'),
          specialistItem('h-2', '2026-10-10T09:30:00.000Z'),
        ])
        : page([])
    ));
    await renderAt('/dashboard?section=schedule&view=history');
    const labels = Array.from(host.querySelectorAll('section[aria-label]')).map((node) => node.getAttribute('aria-label') ?? '');
    expect(labels).toHaveLength(2);
    expect(labels[0]).toContain('20');
    expect(labels[1]).toContain('10');
  });
});

describe('the schedule set-up and paging', () => {
  it('warns that the schedule is not ready, with a link to set it up', async () => {
    mocks.fetchHubOverview.mockResolvedValue(overview(0));
    mocks.fetchAvailability.mockResolvedValue(availability(false));
    await renderAt('/dashboard?section=schedule&view=upcoming');
    expect(host.textContent).toContain('agendaSetupTitle');
    const link = host.querySelector('a[href="/dashboard?section=availability"]');
    expect(link?.textContent).toBe('agendaSetupAction');
  });

  it('loads the next page when asked, from the cursor the last page gave', async () => {
    mocks.fetchHubOverview.mockResolvedValue(overview(0));
    mocks.listBookings.mockResolvedValueOnce(page([bookingFixture({ id: 'u-1', viewerRole: 'specialist', customer: { id: 'c', name: 'Bruno', avatarUrl: null } })], 'cursor-2'));
    mocks.listBookings.mockResolvedValueOnce(page([]));
    await renderAt('/dashboard?section=schedule&view=upcoming');
    expect(buttons('bookingsLoadMore')).toHaveLength(1);

    await act(async () => {
      buttons('bookingsLoadMore')[0]?.click();
    });
    expect(mocks.listBookings).toHaveBeenLastCalledWith({ as: 'specialist', scope: 'upcoming' }, { cursor: 'cursor-2' });
  });

  it('says so when the chosen view has nothing', async () => {
    mocks.fetchHubOverview.mockResolvedValue(overview(0));
    await renderAt('/dashboard?section=schedule&view=upcoming');
    expect(host.textContent).toContain('agendaEmptyUpcoming');
  });
});

describe('the dashboard look', () => {
  it('draws every booking as a dash row, with its status in the colour of what it asks', async () => {
    mocks.fetchHubOverview.mockResolvedValue(overview(1));
    const customer = { id: 'cust-1', name: 'Bruno', avatarUrl: null };
    mocks.listBookings.mockImplementation(async (query: BookingListQuery) => (
      'scope' in query && query.scope === 'requests'
        ? page([bookingFixture({ id: 'r-1', status: 'pending', viewerRole: 'specialist', customer, can: { ...NO_ACTIONS, approve: true, reject: true } })])
        : page([])
    ));
    await renderAt('/dashboard?section=schedule&view=requests');
    expect(host.querySelectorAll('.hubd-booking')).toHaveLength(1);
    expect(host.querySelector('.hubd-booking .dash-chip--accent')?.textContent).toBe('bookingStatusPending');
    expect(host.querySelector('.hubd-booking .ui-card')).toBeNull();
    expect(host.querySelector('.hubd-booking .dash-btn--ink')?.textContent).toBe('approve');
  });

  it('keeps the Agenda title and its tabs when the booking list cannot be read, and asks again on request', async () => {
    mocks.fetchHubOverview.mockResolvedValue(overview(0));
    mocks.listBookings.mockRejectedValue(new Error('down'));
    await renderAt('/dashboard?section=schedule&view=upcoming');
    expect(host.querySelector('[role="alert"]')?.textContent).toBe('hubLoadError');
    expect(host.querySelector('.dash-card-title')?.textContent).toBe('hubNavSchedule');
    expect(tab('agendaTabUpcoming')).toBeDefined();

    mocks.listBookings.mockResolvedValue(page([]));
    await act(async () => {
      buttons('retry')[0]?.click();
    });
    // The new read lands a turn or more later, as slowly as a loaded machine runs the suite.
    await settle();
    expect(host.querySelector('[role="alert"]')).toBeNull();
    expect(host.textContent).toContain('agendaEmptyUpcoming');
  });

  it('says the Hub could not be read when the counts fail, with no list under it', async () => {
    mocks.fetchHubOverview.mockRejectedValue(new Error('down'));
    await renderAt('/dashboard?section=schedule');
    expect(host.querySelector('[role="alert"]')?.textContent).toBe('hubLoadError');
    expect(host.querySelector('[role="tab"]')).toBeNull();
    expect(mocks.listBookings).not.toHaveBeenCalled();
  });
});
