// @vitest-environment jsdom
import React, { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BookingItem, BookingListQuery } from '../lib/bookings';
import { bookingFixture } from '../components/booking/bookingFixture';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const mocks = vi.hoisted(() => ({
  listBookings: vi.fn(),
  eventRows: [] as unknown[],
  businessProfile: null as { id: string } | null,
  decideBooking: vi.fn(),
  cancelBooking: vi.fn(),
  invalidateScheduling: vi.fn(),
  bookingErrorMessageKey: vi.fn(() => 'bookingErrorGeneric'),
  openBooking: vi.fn(),
  openMessages: vi.fn(),
}));

vi.mock('../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key, language: 'pt' }) }));
vi.mock('../lib/AuthContext', () => ({ useAuth: () => ({ user: { id: 'viewer-1' }, session: null }) }));
vi.mock('../lib/supabase', () => ({
  supabase: {
    from: () => ({
      select: () => ({
        eq: () => ({ order: () => Promise.resolve({ data: mocks.eventRows, error: null }) }),
      }),
    }),
  },
}));
vi.mock('../lib/professionalHub', () => ({ useHubBusinessProfile: () => ({ data: mocks.businessProfile }) }));
vi.mock('../lib/bookings', () => ({
  listBookings: mocks.listBookings,
  decideBooking: mocks.decideBooking,
  cancelBooking: mocks.cancelBooking,
  invalidateScheduling: mocks.invalidateScheduling,
  bookingErrorMessageKey: mocks.bookingErrorMessageKey,
}));
vi.mock('../lib/BookingContext', () => ({ useBooking: () => ({ openBooking: mocks.openBooking }) }));
vi.mock('../lib/desktopMessages', () => ({ openMessages: mocks.openMessages }));
vi.mock('../lib/calendar', () => ({ toBookingCalendarEvent: () => ({ title: 'Consulta' }) }));
vi.mock('../components/AddToCalendarButton', () => ({ AddToCalendarButton: () => React.createElement('span') }));
vi.mock('../components/mentoring/JoinSessionButton', () => ({ JoinSessionButton: () => null }));
vi.mock('../components/Avatar', () => ({ Avatar: () => React.createElement('span') }));
vi.mock('../components/ui/Modal', () => ({
  Modal: ({ title, children }: { title: string; children: React.ReactNode }) =>
    createElement('section', { role: 'dialog', 'aria-label': title }, children),
}));

import { MyReservationsPage } from './MyReservationsPage';

const seen = { search: '' };
function Probe() {
  seen.search = useLocation().search;
  return null;
}

let host: HTMLDivElement;
let root: Root;

async function renderAt(path: string): Promise<void> {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  act(() => {
    root.render(createElement(
      QueryClientProvider,
      { client },
      createElement(MemoryRouter, { initialEntries: [path] }, createElement(MyReservationsPage), createElement(Probe)),
    ));
  });
  for (let turn = 0; turn < 5; turn += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

function tab(label: string): HTMLElement | undefined {
  return Array.from(host.querySelectorAll<HTMLElement>('[role="tab"]')).find((node) => node.textContent === label);
}

function scopesRequested(): Array<string | undefined> {
  return mocks.listBookings.mock.calls.map(([query]) => (query as BookingListQuery & { scope?: string }).scope);
}

beforeEach(() => {
  mocks.listBookings.mockResolvedValue({ items: [], nextCursor: null });
  mocks.eventRows = [];
  mocks.businessProfile = null;
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  vi.clearAllMocks();
});

describe('the ?tab= address', () => {
  it('opens on the upcoming bookings by default', async () => {
    await renderAt('/reservations');
    expect(scopesRequested()).toEqual(['upcoming']);
    expect(mocks.listBookings).toHaveBeenCalledWith({ as: 'customer', scope: 'upcoming' }, { cursor: null });
  });

  it('opens on the past bookings when asked', async () => {
    await renderAt('/reservations?tab=past');
    expect(scopesRequested()).toEqual(['past']);
  });

  it('falls back to the upcoming bookings for a tab it does not have, such as the old approved', async () => {
    await renderAt('/reservations?tab=approved');
    expect(scopesRequested()).toEqual(['upcoming']);
  });

  it('keeps the other parameters when the tab changes', async () => {
    await renderAt('/reservations?tab=upcoming&ref=x');
    const past = tab('reservationsTabPast');
    await act(async () => {
      past?.click();
    });
    expect(seen.search).toContain('tab=past');
    expect(seen.search).toContain('ref=x');
  });
});

describe('the bookings and the events', () => {
  it('lists each customer booking as the customer sees it', async () => {
    const booking: BookingItem = bookingFixture({ id: 'mine-1', business: { id: 'biz-1', name: 'Ana Silva', logoUrl: null, ownerId: 'owner-1' } });
    mocks.listBookings.mockResolvedValue({ items: [booking], nextCursor: null });
    await renderAt('/reservations');
    expect(host.textContent).toContain('Ana Silva');
  });

  it('says so when there are no upcoming bookings', async () => {
    await renderAt('/reservations');
    expect(host.textContent).toContain('reservationsEmptyUpcoming');
  });

  it('lists the events the viewer registered for, with no booking request behind them', async () => {
    mocks.eventRows = [{
      id: 'p-1',
      event_id: 'e-1',
      status: 'inscrito',
      event: {
        title: 'Feira de emprego',
        city: 'Lisboa',
        event_date: '2026-11-02',
        start_time: '18:00',
        countries: { name: 'Portugal' },
      },
    }];
    await renderAt('/reservations?tab=events');
    expect(host.textContent).toContain('Feira de emprego');
    expect(scopesRequested()).toEqual([]);
  });
});

describe('a business owner', () => {
  it('is pointed to the Agenda of the Hub', async () => {
    mocks.businessProfile = { id: 'biz-1' };
    await renderAt('/reservations');
    const link = host.querySelector('a[href="/dashboard?section=schedule"]');
    // One list row: the action, then why (the owner, 2026-10-24).
    expect(link?.textContent).toBe('reservationsOpenAgendareservationsOwnerDesc');
  });

  it('is not shown the link when the viewer owns no business', async () => {
    await renderAt('/reservations');
    expect(host.querySelector('a[href="/dashboard?section=schedule"]')).toBeNull();
  });
});
