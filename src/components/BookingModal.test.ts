// @vitest-environment jsdom
/**
 * The booking flow against the server's answers. The database and the Worker are stubbed at the
 * lib boundary, so each test states what the server said; the screens are the real ones.
 *
 * Pinned here, each to a rule of the scheduling spec:
 *   - a service the customer cannot book is never offered (bookable only);
 *   - the modality step appears only for an optional face-to-face service (A3, §3.4);
 *   - a refused hour keeps the customer on day and time and is never offered again in this dialog (A43);
 *   - the review states the payment, confirmation and video rules the server enforces (A56);
 *   - a week that cannot be read never ends the flow: the week arrows stay and it can be asked again;
 *   - one confirmation sends one request, and its success clears any earlier refusal;
 *   - the dialog belongs to the account that opened it.
 */
import React, { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BookingItem, BookingMenu, SlotsWindow } from '../lib/bookings';
import type { ServicePublic } from '../lib/serviceCatalog';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const NOW = Date.parse('2026-10-20T08:00:00Z');

const state = vi.hoisted(() => {
  const bag = {
    user: { id: 'customer-1' } as { id: string } | null,
    closed: 0,
    menu: null as BookingMenu | null,
    slots: null as SlotsWindow | null,
    slotsError: null as unknown,
    created: [] as Array<Record<string, unknown>>,
    createAnswer: null as { ok: true; item: unknown } | { ok: false; error: unknown } | null,
    messages: [] as string[],
    async answerCreate(input: Record<string, unknown>) {
      bag.created.push(input);
      const answer = bag.createAnswer;
      if (!answer) throw new Error('no answer');
      if ('error' in answer) throw answer.error;
      return answer.item;
    },
  };
  return bag;
});

vi.mock('../lib/supabase', () => ({ supabase: {}, AUTH_STORAGE_KEY: 'test-auth' }));
vi.mock('../lib/AuthContext', () => ({ useAuth: () => ({ user: state.user }) }));
vi.mock('../lib/BookingContext', () => ({
  useBooking: () => ({
    isOpen: true,
    businessId: 'biz-1',
    serviceId: null,
    closeBooking: () => { state.closed += 1; },
  }),
}));
vi.mock('../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key, language: 'pt' }) }));
vi.mock('../lib/bookingTime', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/bookingTime')>()),
  viewerTimeZone: () => 'Europe/Lisbon',
}));
vi.mock('../lib/mentoring', () => ({
  serverNow: () => NOW,
  noteServerClock: () => undefined,
  mentoringUpcomingKey: (userId: string) => ['mentoring-upcoming', userId],
}));
vi.mock('../lib/bookings', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/bookings')>()),
  fetchBookingMenu: async () => state.menu,
  fetchSlots: async () => {
    if (state.slotsError) throw state.slotsError;
    return state.slots;
  },
  createBooking: (input: Record<string, unknown>) => state.answerCreate(input),
  invalidateScheduling: async () => undefined,
}));
// Paid services (> 0) confirm through the hold, not createBooking.
vi.mock('../lib/serviceBookingPayments', () => ({
  holdBookingForPayment: (input: Record<string, unknown>) => state.answerCreate(input),
  requestManualBookingPayment: vi.fn(),
}));
vi.mock('../lib/desktopMessages', () => ({
  openMessages: (_navigate: unknown, target: string) => { state.messages.push(target); },
}));
vi.mock('./LoginRequiredModal', () => ({
  LoginRequiredModal: () => createElement('p', null, 'login-prompt'),
}));
vi.mock('./ui/PlatformMotion', () => ({ usePlatformReducedMotion: () => true }));
vi.mock('../lib/ToastContext', () => ({ useToast: () => ({ addToast: () => undefined }) }));

import { BookingModal } from './BookingModal';

function service(overrides: Partial<ServicePublic> = {}): ServicePublic {
  return {
    id: 'svc-1',
    title: 'Consulta',
    description: '',
    includes: [],
    requirements: [],
    excludes: [],
    sessionMinutes: 60,
    turnaroundValue: null,
    turnaroundUnit: null,
    price: 50,
    currency: 'EUR',
    confirmation: 'manual',
    videoMode: 'off',
    status: 'active',
    paused: false,
    bookable: true,
    ...overrides,
  };
}

function menu(services: ServicePublic[], overrides: Partial<BookingMenu> = {}): BookingMenu {
  return {
    business: { id: 'biz-1', name: 'Ana', logoUrl: null, ownerId: 'owner-1', timeZone: 'Europe/Lisbon' },
    bookable: true,
    reason: null,
    videoAvailable: true,
    services,
    ...overrides,
  };
}

const SLOTS = ['2026-10-21T08:00:00Z', '2026-10-21T09:00:00Z'];

function window(overrides: Partial<SlotsWindow> = {}): SlotsWindow {
  return {
    bookable: true,
    reason: null,
    timeZone: 'Europe/Lisbon',
    sessionMinutes: 60,
    horizonEndsAt: '2026-12-31T00:00:00.000Z',
    slots: SLOTS,
    now: '2026-10-20T08:00:00.000Z',
    ...overrides,
  };
}

const BOOKED: BookingItem = {
  id: 'booking-1',
  status: 'pending',
  mode: 'standard',
  startsAt: '2026-10-21T08:00:00.000Z',
  endsAt: '2026-10-21T09:00:00.000Z',
  timeZone: 'Europe/Lisbon',
  customerTimeZone: 'Europe/Lisbon',
  zoneAssumed: false,
  durationMinutes: 60,
  price: 50,
  currency: 'EUR',
  customerNote: null,
  decisionReason: null,
  cancelReason: null,
  cancelledBy: null,
  createdAt: '2026-10-20T08:00:00.000Z',
  decidedAt: null,
  completionDueAt: null,
  completionConfirmedAt: null,
  notCompletedReason: null,
  viewerRole: 'customer',
  service: { id: 'svc-1', title: 'Consulta' },
  panfilo: null,
  business: { id: 'biz-1', name: 'Ana', logoUrl: null, ownerId: 'owner-1' },
  customer: null,
  can: { cancel: true, approve: false, reject: false, calendar: false, message: true, bookAgain: false },
};

// The dialog is portalled to <body> (ui/Modal.tsx): the screen is read there, not in the mount node.
let host: HTMLDivElement;
let root: Root;
let client: QueryClient;

async function settle() {
  for (let index = 0; index < 6; index += 1) {
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  }
}

async function draw() {
  await act(async () => {
    root.render(createElement(QueryClientProvider, { client }, createElement(MemoryRouter, null, createElement(BookingModal))));
  });
  await settle();
}

async function render() {
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await draw();
}

/** From the opening list to the review of the 09:00 hour of a one-service menu. */
async function reachReview() {
  await press(document.body.querySelector('[role="group"] button') as HTMLButtonElement | undefined);
  await press(Array.from(document.body.querySelectorAll('button')).find((button) => button.textContent === '09:00'));
  await press(buttonWithText('bookingContinue'));
}

function buttonWithText(text: string): HTMLButtonElement | undefined {
  return Array.from(document.body.querySelectorAll('button')).find((button) => button.textContent?.trim() === text);
}

async function press(button: HTMLButtonElement | undefined) {
  if (!button) throw new Error('button not on screen');
  await act(async () => { button.click(); });
  await settle();
}

function headingText(): string {
  return document.body.querySelector('h4')?.textContent ?? '';
}

beforeEach(() => {
  state.user = { id: 'customer-1' };
  state.closed = 0;
  state.menu = null;
  state.slots = window();
  state.slotsError = null;
  state.created = [];
  state.createAnswer = null;
  state.messages = [];
});

afterEach(async () => {
  await act(async () => { root?.unmount(); });
  host?.remove();
});

describe('the services the customer is offered', () => {
  it('lists only the services that can be booked now', async () => {
    state.menu = menu([service({ id: 'a', title: 'Aberta' }), service({ id: 'b', title: 'Pausada', bookable: false })]);
    await render();
    expect(headingText()).toBe('bookingStepService');
    expect(document.body.textContent).toContain('Aberta');
    expect(document.body.textContent).not.toContain('Pausada');
  });

  it('answers a business with nothing bookable as such', async () => {
    state.menu = menu([service({ bookable: false })]);
    await render();
    expect(document.body.textContent).toContain('bookingNoBookableServices');
  });
});

describe('the steps in order', () => {
  it('goes straight to the time when the service is video-free, and never asks for a modality', async () => {
    state.menu = menu([service({ videoMode: 'off' })]);
    await render();
    await press(document.body.querySelector('[role="group"] button') as HTMLButtonElement | undefined);
    expect(headingText()).toBe('bookingStepSlot');
    expect(document.body.querySelector('[role="radiogroup"]')).toBeNull();
  });

  it('asks for the modality only when the service offers both', async () => {
    state.menu = menu([service({ videoMode: 'optional' })]);
    await render();
    await press(document.body.querySelector('[role="group"] button') as HTMLButtonElement | undefined);
    expect(headingText()).toBe('bookingStepMode');
    await press(buttonWithText('bookingContinue'));
    expect(headingText()).toBe('bookingStepSlot');
  });

  it('shows the answer a service cannot be booked with, and the message action it allows', async () => {
    state.menu = menu([], { bookable: false, reason: 'no_schedule' });
    await render();
    expect(document.body.textContent).toContain('bookingNoSchedule');
    await press(buttonWithText('serviceMessage'));
    expect(state.messages).toEqual(['/messages?type=user&id=owner-1']);
    expect(state.closed).toBe(1);
  });

  it('sends an own service to the Hub instead of offering a booking', async () => {
    state.menu = menu([service()], { bookable: false, reason: 'own_service' });
    await render();
    expect(document.body.textContent).toContain('bookingOwnPage');
    expect(document.body.querySelector('a')?.getAttribute('href')).toBe('/dashboard?section=services');
  });
});

describe('a refused hour', () => {
  it('keeps the customer on day and time, and never offers that hour again in this dialog', async () => {
    state.menu = menu([service({ videoMode: 'off' })]);
    await render();
    await press(document.body.querySelector('[role="group"] button') as HTMLButtonElement | undefined);
    await press(Array.from(document.body.querySelectorAll('button')).find((button) => button.textContent === '10:00'));
    await press(buttonWithText('bookingContinue'));
    expect(headingText()).toBe('bookingStepReview');

    state.createAnswer = { ok: false, error: { code: '409', hint: 'booking_slot_taken', message: 'taken', details: null } };
    await press(buttonWithText('bookingConfirmAction'));

    expect(headingText()).toBe('bookingStepSlot');
    expect(document.body.textContent).toContain('bookingErrorSlotTaken');
    const times = Array.from(document.body.querySelectorAll('button')).map((button) => button.textContent);
    expect(times).not.toContain('10:00');
    expect(times).toContain('09:00');
  });
});

describe('the review and the answer', () => {
  it('states the payment, confirmation and video rules of the chosen service', async () => {
    state.menu = menu([service({ price: 50, confirmation: 'manual', videoMode: 'only' })], { videoAvailable: true });
    await render();
    await press(document.body.querySelector('[role="group"] button') as HTMLButtonElement | undefined);
    await press(Array.from(document.body.querySelectorAll('button')).find((button) => button.textContent === '09:00'));
    await press(buttonWithText('bookingContinue'));
    expect(document.body.textContent).toContain('bookingPaymentNote');
    expect(document.body.textContent).toContain('bookingHoldNote');
    expect(document.body.textContent).toContain('bookingVideoNote');
    expect(document.body.textContent).toContain('bookingConfirmBySpecialist');
  });

  it('confirms a manual request, sends the video mode the service fixes, and says it is pending', async () => {
    state.menu = menu([service({ videoMode: 'only', confirmation: 'manual' })]);
    state.createAnswer = { ok: true, item: BOOKED };
    await render();
    await press(document.body.querySelector('[role="group"] button') as HTMLButtonElement | undefined);
    await press(Array.from(document.body.querySelectorAll('button')).find((button) => button.textContent === '09:00'));
    await press(buttonWithText('bookingContinue'));
    await press(buttonWithText('bookingConfirmAction'));

    expect(state.created).toEqual([expect.objectContaining({
      serviceId: 'svc-1', startsAt: '2026-10-21T08:00:00Z', mode: 'video',
    })]);
    expect(headingText()).toBe('bookingSentTitle');
    expect(document.body.textContent).toContain('bookingNotifyLine');
    expect(document.body.textContent).not.toContain('addToCalendar');
  });

  it('offers the calendar only for a booking the server says can be added, and reads it as confirmed', async () => {
    state.menu = menu([service({ videoMode: 'off', confirmation: 'auto' })]);
    state.createAnswer = { ok: true, item: { ...BOOKED, status: 'approved', can: { ...BOOKED.can, calendar: true } } };
    await render();
    await press(document.body.querySelector('[role="group"] button') as HTMLButtonElement | undefined);
    await press(Array.from(document.body.querySelectorAll('button')).find((button) => button.textContent === '09:00'));
    await press(buttonWithText('bookingContinue'));
    await press(buttonWithText('bookingConfirmAction'));

    expect(headingText()).toBe('bookingConfirmedTitle');
    expect(document.body.textContent).not.toContain('bookingNotifyLine');
    expect(buttonWithText('addToCalendar')).toBeDefined();
  });

  it('tells the customer the specialist will see the time in their zone, which the request carries', async () => {
    state.menu = menu([service({ videoMode: 'off' })]);
    await render();
    await reachReview();
    expect(document.body.textContent).toContain('bookingZoneShared');
  });
});

describe('one confirmation, one request', () => {
  it('sends a single create when the button is pressed twice before the screen catches up', async () => {
    state.menu = menu([service({ videoMode: 'off' })]);
    state.createAnswer = { ok: true, item: BOOKED };
    await render();
    await reachReview();
    const confirmButton = buttonWithText('bookingConfirmAction');
    if (!confirmButton) throw new Error('button not on screen');
    await act(async () => {
      confirmButton.click();
      confirmButton.click();
    });
    await settle();
    expect(state.created).toHaveLength(1);
    expect(headingText()).toBe('bookingSentTitle');
  });

  it('clears an earlier refusal once the request goes through', async () => {
    state.menu = menu([service({ videoMode: 'off' })]);
    await render();
    await reachReview();
    state.createAnswer = { ok: false, error: { code: '409', hint: 'booking_unavailable', message: 'unavailable', details: null } };
    await press(buttonWithText('bookingConfirmAction'));
    expect(document.body.textContent).toContain('bookingErrorUnavailable');

    state.createAnswer = { ok: true, item: BOOKED };
    await press(buttonWithText('bookingConfirmAction'));
    expect(state.created).toHaveLength(2);
    expect(headingText()).toBe('bookingSentTitle');
    expect(document.body.textContent).not.toContain('bookingErrorUnavailable');
  });
});

describe('a week that cannot be read', () => {
  it('keeps the week arrows and asks again on Retry', async () => {
    state.menu = menu([service({ videoMode: 'off' })]);
    state.slotsError = new Error('Service unavailable');
    await render();
    await press(document.body.querySelector('[role="group"] button') as HTMLButtonElement | undefined);

    expect(headingText()).toBe('bookingStepSlot');
    expect(document.body.querySelector('[role="alert"].text-error')?.textContent).toBe('bookingErrorGeneric');
    expect(document.body.querySelector('[aria-label="bookingNextWeek"]')).not.toBeNull();
    expect(document.body.querySelector('[aria-label="bookingPreviousWeek"]')).not.toBeNull();
    expect(buttonWithText('bookingBack')).toBeDefined();

    state.slotsError = null;
    await press(buttonWithText('retry'));
    expect(document.body.querySelector('[role="alert"]')).toBeNull();
    expect(Array.from(document.body.querySelectorAll('button')).some((button) => button.textContent === '09:00')).toBe(true);
  });

  it('says why a window that cannot be booked offers nothing, with no dangling date', async () => {
    state.menu = menu([service({ videoMode: 'off' })]);
    state.slots = window({ bookable: false, reason: 'no_schedule', timeZone: null, sessionMinutes: null, horizonEndsAt: null, slots: [] });
    await render();
    await press(document.body.querySelector('[role="group"] button') as HTMLButtonElement | undefined);

    expect(document.body.textContent).toContain('bookingNoSchedule');
    expect(document.body.textContent).not.toContain('bookingNoSlotsUntilDate');
  });
});

describe('the account that opened the dialog', () => {
  it('starts over when another account signs in, carrying nothing from the first', async () => {
    state.menu = menu([service({ videoMode: 'off' })]);
    await render();
    await reachReview();
    expect(headingText()).toBe('bookingStepReview');

    state.user = { id: 'customer-2' };
    await draw();
    expect(headingText()).toBe('bookingStepService');
  });
});
