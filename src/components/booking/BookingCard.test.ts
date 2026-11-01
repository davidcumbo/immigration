// @vitest-environment jsdom
import React, { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BookingItem } from '../../lib/bookings';
import { bookingFixture, NO_ACTIONS } from './bookingFixture';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const mocks = vi.hoisted(() => ({
  openBooking: vi.fn(),
  openMessages: vi.fn(),
  decideBooking: vi.fn(),
  cancelBooking: vi.fn(),
  invalidateScheduling: vi.fn(),
  bookingErrorMessageKey: vi.fn(() => 'bookingErrorGeneric'),
  toBookingCalendarEvent: vi.fn((): unknown => ({ title: 'Consulta' })),
  CalendarError: class CalendarError extends Error {},
}));

vi.mock('../../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key, language: 'pt' }) }));
vi.mock('../../lib/AuthContext', () => ({ useAuth: () => ({ user: { id: 'viewer-1' }, session: null }) }));
vi.mock('../../lib/BookingContext', () => ({ useBooking: () => ({ openBooking: mocks.openBooking }) }));
vi.mock('../../lib/desktopMessages', () => ({ openMessages: mocks.openMessages }));
vi.mock('../../lib/bookings', () => ({
  decideBooking: mocks.decideBooking,
  cancelBooking: mocks.cancelBooking,
  invalidateScheduling: mocks.invalidateScheduling,
  bookingErrorMessageKey: mocks.bookingErrorMessageKey,
  bookingTitle: (item: BookingItem) => item.service?.title ?? item.panfilo?.title ?? null,
}));
vi.mock('../../lib/calendar', () => ({
  toBookingCalendarEvent: mocks.toBookingCalendarEvent,
  CalendarError: mocks.CalendarError,
}));
vi.mock('../AddToCalendarButton', () => ({
  AddToCalendarButton: () => createElement('span', null, 'calendar-on'),
}));
vi.mock('../mentoring/JoinSessionButton', () => ({
  JoinSessionButton: ({ bookingId }: { bookingId: string }) => createElement('span', null, `join-${bookingId}`),
}));
vi.mock('../Avatar', () => ({ Avatar: () => createElement('span') }));
vi.mock('../ui/Modal', () => ({
  Modal: ({ title, children }: { title: string; children: React.ReactNode }) =>
    createElement('section', { role: 'dialog', 'aria-label': title }, children),
}));

import { BookingCard, type BookingCardTone, type BookingCardVariant } from './BookingCard';
import { nextBookingCursor } from './useBookings';
import { INFINITE_QUERY_MAX_PAGES } from '../../lib/queryPolicy';

let host: HTMLDivElement;
let root: Root;

function render(item: BookingItem, variant: BookingCardVariant, onBookAgain?: () => void, tone?: BookingCardTone): HTMLDivElement {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  act(() => {
    root.render(
      createElement(
        QueryClientProvider,
        { client },
        createElement(MemoryRouter, null, createElement(BookingCard, { item, variant, onBookAgain, tone })),
      ),
    );
  });
  return host;
}

function button(label: string): HTMLButtonElement | undefined {
  return Array.from(host.querySelectorAll('button')).find((node) => node.textContent === label);
}

function press(label: string): Promise<void> {
  const target = button(label);
  if (!target) throw new Error(`no button ${label}`);
  return act(async () => {
    target.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  vi.clearAllMocks();
});

describe('the customer view', () => {
  it('offers the actions the server allows, and no specialist action', () => {
    render(bookingFixture({
      can: { ...NO_ACTIONS, cancel: true, message: true, bookAgain: true },
    }), 'customer');
    expect(button('cancel')).toBeDefined();
    expect(button('message')).toBeDefined();
    expect(button('bookingActionBookAgain')).toBeDefined();
    expect(button('approve')).toBeUndefined();
    expect(button('bookingActionReject')).toBeUndefined();
    expect(host.textContent).toContain('Ana Silva');
  });

  it('opens the same service again through the booking flow', async () => {
    render(bookingFixture({ can: { ...NO_ACTIONS, bookAgain: true } }), 'customer');
    await press('bookingActionBookAgain');
    expect(mocks.openBooking).toHaveBeenCalledWith('biz-1', 'svc-1');
  });

  it('lets the sheet holding the card close before the booking dialog opens', async () => {
    const order: string[] = [];
    mocks.openBooking.mockImplementationOnce(() => order.push('open'));
    render(bookingFixture({ can: { ...NO_ACTIONS, bookAgain: true } }), 'compact', () => order.push('close-sheet'));
    await press('bookingActionBookAgain');
    expect(order).toEqual(['close-sheet', 'open']);
  });

  it('writes to the owner of the business, and only where the server allows it', async () => {
    render(bookingFixture({ can: { ...NO_ACTIONS, message: true } }), 'customer');
    await press('message');
    expect(mocks.openMessages).toHaveBeenCalledWith(expect.any(Function), '/messages?type=user&id=owner-1');
  });

  it('shows the calendar action only when the server says the booking is confirmed', () => {
    render(bookingFixture({ can: { ...NO_ACTIONS, calendar: true } }), 'customer');
    expect(host.textContent).toContain('calendar-on');
    // The event's words are translated: the card hands its translator over.
    expect(mocks.toBookingCalendarEvent).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'b-1' }),
      { origin: window.location.origin, t: expect.any(Function) },
    );
    act(() => root.unmount());
    host.remove();
    render(bookingFixture({ can: NO_ACTIONS }), 'customer');
    expect(host.textContent).not.toContain('calendar-on');
  });

  it('drops only the calendar action when the booking has nothing to name the event by', () => {
    mocks.toBookingCalendarEvent.mockImplementationOnce(() => {
      throw new mocks.CalendarError('missing_data');
    });
    render(bookingFixture({ can: { ...NO_ACTIONS, calendar: true, message: true } }), 'customer');
    expect(host.textContent).not.toContain('calendar-on');
    expect(button('message')).toBeDefined();
  });

  it('shows the face-to-face badge and the video session for a video booking', () => {
    render(bookingFixture({ mode: 'video' }), 'customer');
    expect(host.querySelector('[aria-label="serviceFaceAria"]')?.textContent).toContain('bookingFaceBadge');
    expect(host.textContent).toContain('join-b-1');
  });

  it('names a booking Panfilo.ai negotiated by its request and says where it came from, with no "Book again" for a service it never had', () => {
    render(bookingFixture({ service: null, panfilo: { quoteId: 'q-1', requestRef: 'P-7KQ2AB', title: 'Análise de contrato' }, can: { ...NO_ACTIONS, bookAgain: true } }), 'customer');
    expect(host.textContent).toContain('Análise de contrato');
    expect(host.textContent).not.toContain('hubNoService');
    expect(host.querySelector('[aria-label="bookingPanfiloChip"]')?.textContent).toContain('bookingPanfiloChip');
    expect(button('bookingActionBookAgain')).toBeUndefined();
    act(() => root.unmount());
    host.remove();
    // A redacted request: the fixed words for a negotiated consultation, never "no service".
    render(bookingFixture({ service: null, panfilo: { quoteId: 'q-1', requestRef: 'P-7KQ2AB', title: null } }), 'customer');
    expect(host.textContent).toContain('bookingPanfiloTitleFallback');
    expect(host.textContent).not.toContain('hubNoService');
  });

  it('draws no Panfilo.ai chip on a booking made from the specialist\'s page', () => {
    render(bookingFixture(), 'customer');
    expect(host.querySelector('[aria-label="bookingPanfiloChip"]')).toBeNull();
    expect(host.textContent).toContain('Consulta');
  });
});

describe('the specialist view', () => {
  const customer = { id: 'cust-9', name: 'Bruno', avatarUrl: null };

  it('decides a request with approve and decline, and shows the customer', () => {
    render(bookingFixture({
      status: 'pending',
      viewerRole: 'specialist',
      customer,
      can: { ...NO_ACTIONS, approve: true, reject: true },
    }), 'specialist');
    expect(host.textContent).toContain('Bruno');
    expect(button('approve')).toBeDefined();
    expect(button('bookingActionReject')).toBeDefined();
    expect(button('bookingActionBookAgain')).toBeUndefined();
  });

  it('approves a request through the server and refreshes the schedule', async () => {
    mocks.decideBooking.mockResolvedValue(bookingFixture());
    render(bookingFixture({
      status: 'pending',
      viewerRole: 'specialist',
      customer,
      can: { ...NO_ACTIONS, approve: true },
    }), 'specialist');
    await press('approve');
    expect(mocks.decideBooking).toHaveBeenCalledWith('b-1', 'approve');
    expect(mocks.invalidateScheduling).toHaveBeenCalledWith(expect.anything(), 'viewer-1');
  });

  it('shows the server\'s refusal as a red message, translated, when the decision fails', async () => {
    mocks.decideBooking.mockRejectedValue(new Error('refused'));
    render(bookingFixture({
      status: 'pending',
      viewerRole: 'specialist',
      customer,
      can: { ...NO_ACTIONS, approve: true },
    }), 'specialist');
    await press('approve');
    const alert = host.querySelector('[role="alert"]');
    expect(alert?.textContent).toBe('bookingErrorGeneric');
    expect(alert?.className).toContain('text-error');
  });

  it('asks for a reason before a specialist cancels, and sends it with the cancellation', async () => {
    mocks.cancelBooking.mockResolvedValue(bookingFixture());
    render(bookingFixture({ viewerRole: 'specialist', customer, can: { ...NO_ACTIONS, cancel: true } }), 'specialist');
    await press('cancel');
    expect(host.querySelector('[role="dialog"]')?.getAttribute('aria-label')).toBe('bookingCancelTitle');

    // The reason is required: an empty answer is refused before any call is made.
    await press('bookingCancelConfirm');
    expect(mocks.cancelBooking).not.toHaveBeenCalled();
    expect(host.querySelector('[role="alert"]')?.textContent).toBe('bookingReasonTooShort');

    const textarea = host.querySelector('textarea');
    if (!textarea) throw new Error('no reason field');
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(textarea, 'Doença');
      textarea.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await press('bookingCancelConfirm');
    expect(mocks.cancelBooking).toHaveBeenCalledWith('b-1', 'Doença');
  });

  it('shows a video session and the face-to-face badge for a video booking', () => {
    render(bookingFixture({ mode: 'video', viewerRole: 'specialist', customer }), 'specialist');
    expect(host.textContent).toContain('join-b-1');
    expect(host.querySelector('[aria-label="serviceFaceAria"]')).not.toBeNull();
  });

  it('offers no action the server did not allow', () => {
    render(bookingFixture({ viewerRole: 'specialist', customer }), 'specialist');
    expect(button('approve')).toBeUndefined();
    expect(button('cancel')).toBeUndefined();
    expect(button('message')).toBeUndefined();
  });
});

describe('the booking list paging', () => {
  it('pages forward until the list holds its ceiling, and then ends instead of dropping its first page', () => {
    expect(nextBookingCursor('c-2', 1)).toBe('c-2');
    expect(nextBookingCursor(null, 1)).toBeUndefined();
    expect(nextBookingCursor('c-9', INFINITE_QUERY_MAX_PAGES.bookings - 1)).toBe('c-9');
    expect(nextBookingCursor('c-9', INFINITE_QUERY_MAX_PAGES.bookings)).toBeUndefined();
  });
});

describe('the compact variant', () => {
  it('follows the viewer\'s own role, so a conversation can list both kinds of booking', () => {
    render(bookingFixture({
      viewerRole: 'specialist',
      customer: { id: 'cust-9', name: 'Bruno', avatarUrl: null },
      status: 'pending',
      can: { ...NO_ACTIONS, approve: true },
    }), 'compact');
    expect(host.textContent).toContain('Bruno');
    expect(button('approve')).toBeDefined();
  });
});

describe('the tone', () => {
  const customer = { id: 'cust-9', name: 'Bruno', avatarUrl: null };
  const request = (overrides: Partial<BookingItem> = {}) => bookingFixture({
    status: 'pending',
    viewerRole: 'specialist',
    customer,
    can: { ...NO_ACTIONS, approve: true, reject: true, message: true },
    ...overrides,
  });

  it("is the platform's own card unless the Hub asks for the dashboard look", () => {
    render(request(), 'specialist');
    expect(host.querySelector('article')?.className).toContain('ui-card');
    expect(host.querySelector('.hubd-booking')).toBeNull();
    expect(host.querySelector('.dash-btn')).toBeNull();
    expect(host.querySelector('.ui-pill--primary')?.textContent).toBe('approve');
  });

  it('draws the dashboard look with the same words and the same actions', () => {
    render(request(), 'specialist', undefined, 'dash');
    expect(host.querySelector('article')?.className).toBe('hubd-booking');
    expect(host.querySelector('.ui-card')).toBeNull();
    expect(host.textContent).toContain('Bruno');
    expect(host.querySelector('.dash-btn--ink')?.textContent).toBe('approve');
    expect(Array.from(host.querySelectorAll('.dash-btn')).map((node) => node.textContent)).toEqual(['approve', 'bookingActionReject', 'message']);
  });

  it('colours the status by what it asks: orange waits, green is settled, red fell through', () => {
    const chip = () => host.querySelector('.hubd-booking-head > .dash-chip')?.className;
    render(request(), 'specialist', undefined, 'dash');
    expect(chip()).toContain('dash-chip--accent');
    act(() => root.unmount());
    host.remove();
    render(request({ status: 'approved' }), 'specialist', undefined, 'dash');
    expect(chip()).toContain('dash-chip--good');
    act(() => root.unmount());
    host.remove();
    render(request({ status: 'cancelled', cancelledBy: 'customer' }), 'specialist', undefined, 'dash');
    expect(chip()).toContain('dash-chip--bad');
  });

  it('still decides a request through the server', async () => {
    mocks.decideBooking.mockResolvedValue(bookingFixture());
    render(request(), 'specialist', undefined, 'dash');
    await press('approve');
    expect(mocks.decideBooking).toHaveBeenCalledWith('b-1', 'approve');
  });

  it('asks for the reason in the dashboard look too, and sends it with the decline', async () => {
    mocks.decideBooking.mockResolvedValue(bookingFixture());
    render(request(), 'specialist', undefined, 'dash');
    await press('bookingActionReject');
    expect(host.querySelector('form.hubd-reason textarea.dash-textarea')).not.toBeNull();
    const textarea = host.querySelector('textarea');
    if (!textarea) throw new Error('no reason field');
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(textarea, 'Fora do meu horário');
      textarea.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await press('bookingRejectConfirm');
    expect(mocks.decideBooking).toHaveBeenCalledWith('b-1', 'reject', 'Fora do meu horário');
  });

  it('keeps the video and Panfilo.ai chips, as dashboard chips', () => {
    render(request({
      mode: 'video',
      service: null,
      panfilo: { quoteId: 'q-1', requestRef: 'rq-1', title: 'Visto de estudante' },
    }), 'specialist', undefined, 'dash');
    expect(host.querySelector('[aria-label="serviceFaceAria"]')?.className).toBe('dash-chip');
    expect(host.querySelector('[aria-label="bookingPanfiloChip"]')?.className).toBe('dash-chip');
    expect(host.textContent).toContain('Visto de estudante');
  });
});
