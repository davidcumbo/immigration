// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PanfiloAdjustment, PanfiloInboxItem, PanfiloInboxQuote } from '../../lib/panfiloHub';
import type { MyServices, ServiceOwner } from '../../lib/serviceCatalog';
import { localMidnightIso, viewerTimeZone, weekDays, weekRange } from '../../lib/bookingTime';

const harness = vi.hoisted(() => ({
  fetchMyServices: vi.fn(),
  fetchPanfiloSlots: vi.fn(),
  sendPanfiloQuote: vi.fn(),
  invalidateScheduling: vi.fn(async () => undefined),
  addToast: vi.fn(),
}));

vi.mock('../../lib/supabase', () => ({ supabase: { rpc: vi.fn(), from: vi.fn() } }));
vi.mock('../../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key, language: 'pt' }) }));
vi.mock('../../lib/AuthContext', () => ({ useAuth: () => ({ user: { id: 'viewer' } }) }));
vi.mock('../../lib/ToastContext', () => ({ useToast: () => ({ addToast: harness.addToast }) }));
vi.mock('../../lib/bookings', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/bookings')>()),
  invalidateScheduling: harness.invalidateScheduling,
}));
vi.mock('../../lib/panfiloHub', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/panfiloHub')>()),
  fetchPanfiloSlots: harness.fetchPanfiloSlots,
  sendPanfiloQuote: harness.sendPanfiloQuote,
}));
vi.mock('../../lib/serviceCatalog', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/serviceCatalog')>()),
  fetchMyServices: harness.fetchMyServices,
}));
vi.mock('../ui/Modal', async () => {
  const React = await import('react');
  return {
    Modal: ({ title, children, footer }: { title: string; children: React.ReactNode; footer: React.ReactNode }) =>
      React.createElement('section', { role: 'dialog', 'aria-label': title },
        React.createElement('h3', null, title), children, React.createElement('footer', null, footer)),
  };
});

import { QuoteComposer } from './QuoteComposer';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const CURRENCIES: MyServices['currencies'] = [
  { code: 'EUR', name: 'Euro', symbol: '€', minor_units: 2 },
  { code: 'XOF', name: 'Franco CFA', symbol: 'F CFA', minor_units: 0 },
];

function myServices(videoAvailable = true, services: ServiceOwner[] = []): MyServices {
  return { businessId: 'b1', ready: true, videoAvailable, services, currencies: CURRENCIES };
}

const SERVICE: ServiceOwner = {
  id: '11111111-1111-4111-8111-111111111111',
  title: 'Consulta de vistos',
  description: 'Análise do processo',
  includes: [],
  requirements: [],
    excludes: [],
  sessionMinutes: 60,
  turnaroundValue: 2,
  turnaroundUnit: 'weeks',
  price: 49.9,
  currency: 'EUR',
  confirmation: 'manual',
  videoMode: 'off',
  status: 'active',
  paused: false,
  bookable: true,
  adminMessage: null,
  createdAt: '2026-10-01T10:00:00+00:00',
  updatedAt: '2026-10-02T10:00:00+00:00',
  upcomingCount: 0,
};

function item(overrides: Partial<PanfiloInboxItem> = {}): PanfiloInboxItem {
  return {
    recipientId: 'r1',
    requestRef: 'P-7KQ2AB',
    status: 'seen',
    caseType: 'legal_review',
    helpKind: 'lawyer',
    countryCode: 'PT',
    language: 'pt',
    modeWanted: 'any',
    timeWindow: 'two_weeks',
    comparison: false,
    sensitive: false,
    title: 'Recurso de visto D7',
    translatedFrom: null,
    titleOriginal: null,
    createdAt: '2026-10-30T09:00:00+00:00',
    answerDueAt: '2026-11-01T09:00:00+00:00',
    seenAt: '2026-10-30T10:00:00+00:00',
    answeredAt: null,
    closedAt: null,
    adj: null,
    quote: null,
    ...overrides,
  };
}

// The page's free times fall on the last day of the current local week, so the picker opens on them whatever today is.
const ZONE = viewerTimeZone();
const SUNDAY = weekDays(weekRange(Date.now(), ZONE).fromIso, ZONE)[6];
const slotAt = (hour: number) => new Date(Date.parse(localMidnightIso(SUNDAY, ZONE)) + hour * 3_600_000).toISOString();
const SLOTS = [slotAt(9), slotAt(10), slotAt(11), slotAt(12)];

/** The proposal the member already saw, and the one adjustment they asked of it. */
const SENT_QUOTE: PanfiloInboxQuote = {
  id: 'q1', version: 1, status: 'active', price: 80, currency: 'EUR', priceIncludesTaxes: true, durationMinutes: 60,
  mode: 'standard', proposedTimes: [SLOTS[0], SLOTS[2]], timeZone: ZONE, panfiloMayBook: false, validityHours: 168, validUntil: '2026-11-02T10:00:00+00:00',
  turnaroundValue: null, turnaroundUnit: null, note: 'Trago o processo.',
};
const ADJUSTMENT: PanfiloAdjustment = { targetPrice: 60, targetMinutes: null, otherTimes: false, requestedAt: '2026-10-31T09:00:00+00:00', answer: null };

let root: ReturnType<typeof createRoot> | undefined;
let host: HTMLDivElement | undefined;
let client: QueryClient | undefined;
const onClose = vi.fn();

async function settle() {
  for (let turn = 0; turn < 5; turn += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

async function render(request: PanfiloInboxItem = item(), services: MyServices = myServices()) {
  harness.fetchMyServices.mockResolvedValue(services);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  rerender(request);
  await settle();
}

/** The composer already open, given the item as a refetch brought it. */
function rerender(request: PanfiloInboxItem) {
  act(() => root!.render(React.createElement(QueryClientProvider, { client: client! },
    React.createElement(QuoteComposer, { item: request, onClose }))));
}

const text = () => host!.textContent ?? '';
const alerts = () => Array.from(host!.querySelectorAll('[role="alert"]')).map((node) => node.textContent);
function fieldOf(labelKey: string): HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement {
  const label = Array.from(host!.querySelectorAll('label')).find((node) => node.textContent?.includes(labelKey));
  const control = label?.querySelector<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>('input, select, textarea');
  if (!control) throw new Error(`no field labelled ${labelKey}`);
  return control;
}
function buttonWith(label: string): HTMLButtonElement {
  const button = Array.from(host!.querySelectorAll('button')).find((node) => node.textContent?.trim() === label);
  if (!button) throw new Error(`no button ${label}`);
  return button;
}
function switchWith(label: string): HTMLButtonElement {
  const control = host!.querySelector<HTMLButtonElement>(`button[role="switch"][aria-label="${label}"]`);
  if (!control) throw new Error(`no switch ${label}`);
  return control;
}
const radios = () => Array.from(host!.querySelectorAll<HTMLButtonElement>('[role="radio"]'));
/** The picker's time pills: the only pressable chips named by a clock time. */
const pills = () => Array.from(host!.querySelectorAll<HTMLButtonElement>('button[aria-pressed]'))
  .filter((pill) => /^\d\d:\d\d/.test(pill.getAttribute('aria-label') ?? ''));
const chosenChips = () => Array.from(host!.querySelectorAll('[role="group"][aria-label="panfiloQuoteTimes"] button'));
function setValue(control: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement, value: string) {
  const prototype = control instanceof HTMLSelectElement ? HTMLSelectElement.prototype
    : control instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, 'value')?.set?.call(control, value);
  control.dispatchEvent(new Event(control instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
}
async function click(button: HTMLButtonElement) {
  await act(async () => {
    button.click();
  });
}
/** A paid quote in euros, the common case of the tests below. */
async function priceInEuros(amount: string) {
  await click(switchWith('serviceFree'));
  act(() => setValue(fieldOf('serviceCurrency'), 'EUR'));
  act(() => setValue(fieldOf('serviceValue'), amount));
}

beforeEach(() => {
  harness.fetchMyServices.mockReset();
  harness.fetchPanfiloSlots.mockReset();
  harness.sendPanfiloQuote.mockReset();
  harness.invalidateScheduling.mockClear();
  harness.addToast.mockReset();
  onClose.mockReset();
  harness.fetchPanfiloSlots.mockResolvedValue({ timeZone: ZONE, sessionMinutes: 60, slots: SLOTS, now: new Date().toISOString() });
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = undefined;
  host = undefined;
});

describe('QuoteComposer: what it asks of the page', () => {
  it('reads the free times for the chosen session length, one week at a time, and offers them as pills', async () => {
    await render();
    expect(harness.fetchPanfiloSlots).toHaveBeenCalledTimes(1);
    const [minutes, from, to] = harness.fetchPanfiloSlots.mock.calls[0];
    expect(minutes).toBe(60);
    expect(Date.parse(to) - Date.parse(from)).toBeLessThanOrEqual(8 * 86_400_000);
    expect(pills()).toHaveLength(4);
    expect(text()).toContain('panfiloQuoteTimesHint');
  });

  it('asks the server again when the session length changes, and drops the times chosen for the old one', async () => {
    await render();
    await click(pills()[0]);
    expect(chosenChips()).toHaveLength(1);
    await click(radios().find((radio) => radio.textContent?.startsWith('45'))!);
    await settle();
    expect(harness.fetchPanfiloSlots).toHaveBeenLastCalledWith(45, expect.any(String), expect.any(String));
    expect(chosenChips()).toHaveLength(0);
  });
});

describe('QuoteComposer: before the page\'s services are read', () => {
  it('shows the shapes of the form and keeps the quote closed while they load', async () => {
    harness.fetchMyServices.mockReturnValue(new Promise<MyServices>(() => {}));
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    rerender(item());
    await settle();
    expect(host.querySelectorAll('.dash-skeleton')).toHaveLength(3);
    expect(host.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(buttonWith('panfiloQuoteSend').disabled).toBe(true);
  });

  it('says in red that the page could not be read, and cannot be sent', async () => {
    harness.fetchMyServices.mockRejectedValue(new Error('offline'));
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    rerender(item());
    await settle();
    expect(alerts()).toEqual(['hubLoadError']);
    expect(host.querySelector('[role="alert"]')?.className).toContain('text-error');
    expect(buttonWith('panfiloQuoteSend').disabled).toBe(true);
  });
});

describe('QuoteComposer: the mirror of the server\'s rules', () => {
  it('asks whether the price includes taxes only while the quote has a price', async () => {
    await render();
    expect(host!.querySelector('button[role="switch"][aria-label="panfiloQuoteIncludesTaxes"]')).toBeNull();
    await click(switchWith('serviceFree'));
    expect(switchWith('panfiloQuoteIncludesTaxes').getAttribute('aria-checked')).toBe('false');
    await click(switchWith('serviceFree'));
    expect(host!.querySelector('button[role="switch"][aria-label="panfiloQuoteIncludesTaxes"]')).toBeNull();
  });

  it('refuses a price the currency cannot hold before sending, and clears once the price is readable', async () => {
    await render();
    await click(pills()[0]);
    await click(switchWith('serviceFree'));
    act(() => setValue(fieldOf('serviceCurrency'), 'XOF'));
    act(() => setValue(fieldOf('serviceValue'), '1500,5'));
    expect(alerts()).toContain('serviceErrorPrice');
    expect(buttonWith('panfiloQuoteSend').disabled).toBe(true);
    act(() => setValue(fieldOf('serviceCurrency'), 'EUR'));
    act(() => setValue(fieldOf('serviceValue'), '49,9'));
    expect(alerts()).not.toContain('serviceErrorPrice');
    expect(buttonWith('panfiloQuoteSend').disabled).toBe(false);
  });

  it('holds at most three times: the fourth pill is closed and a tap on it changes nothing', async () => {
    await render();
    for (const pill of pills().slice(0, 3)) await click(pill);
    expect(pills().map((pill) => pill.getAttribute('aria-pressed'))).toEqual(['true', 'true', 'true', 'false']);
    expect(pills()[3].disabled).toBe(true);
    await click(pills()[3]);
    expect(chosenChips()).toHaveLength(3);
    expect(text()).toContain('panfiloQuoteTimesMax');
    // A chosen time taps off again, from the pill or from its chip.
    await click(chosenChips()[0] as HTMLButtonElement);
    expect(chosenChips()).toHaveLength(2);
    expect(pills()[3].disabled).toBe(false);
  });

  it('offers video only while the page has it, and says so when it does not', async () => {
    await render(item(), myServices(false));
    expect(radios().some((radio) => radio.textContent === 'bookingModeVideo')).toBe(false);
    expect(text()).toContain('bookingModeStandard');
    expect(text()).toContain('panfiloQuoteModeVideoClosed');
    act(() => root?.unmount());
    host?.remove();
    await render(item(), myServices(true));
    expect(radios().map((radio) => radio.textContent)).toEqual(expect.arrayContaining(['bookingModeStandard', 'bookingModeVideo']));
  });

  it('cannot answer a request for video alone from a page without video, and says why in red', async () => {
    await render(item({ modeWanted: 'video' }), myServices(false));
    await click(pills()[0]);
    expect(alerts()).toContain('panfiloQuoteModeVideoClosed');
    expect(buttonWith('panfiloQuoteSend').disabled).toBe(true);
  });

  it('refuses a note that carries a phone number or a link, in red, until it is gone', async () => {
    await render();
    await click(pills()[0]);
    act(() => setValue(fieldOf('panfiloQuoteNote'), 'Ligue-me para o 912 345 678'));
    expect(alerts()).toContain('panfiloQuoteNoteInvalid');
    expect(buttonWith('panfiloQuoteSend').disabled).toBe(true);
    act(() => setValue(fieldOf('panfiloQuoteNote'), 'Veja www.exemplo.pt'));
    expect(alerts()).toContain('panfiloQuoteNoteInvalid');
    act(() => setValue(fieldOf('panfiloQuoteNote'), 'Trago o processo.'));
    expect(alerts()).not.toContain('panfiloQuoteNoteInvalid');
    expect(buttonWith('panfiloQuoteSend').disabled).toBe(false);
  });

  it('waits for at least one time', async () => {
    await render();
    expect(buttonWith('panfiloQuoteSend').disabled).toBe(true);
    await click(pills()[1]);
    expect(buttonWith('panfiloQuoteSend').disabled).toBe(false);
  });
});

describe('QuoteComposer: what it sends', () => {
  it('sends every term under its name, then refreshes the schedule, says so and closes', async () => {
    harness.sendPanfiloQuote.mockResolvedValue(item({ status: 'quoted' }));
    await render();
    await click(pills()[1]);
    await priceInEuros('80');
    await click(switchWith('panfiloQuoteIncludesTaxes'));
    await click(switchWith('panfiloQuoteMayBook'));
    await click(radios().find((radio) => radio.textContent === 'panfiloQuoteValidity24h')!);
    act(() => setValue(fieldOf('panfiloQuoteNote'), '  Trago o processo.  '));
    await click(buttonWith('panfiloQuoteSend'));
    expect(harness.sendPanfiloQuote).toHaveBeenCalledWith('r1', {
      price: 80,
      currency: 'EUR',
      priceIncludesTaxes: true,
      durationMinutes: 60,
      mode: 'standard',
      proposedTimes: [SLOTS[1]],
      panfiloMayBook: true,
      validityHours: 24,
      turnaroundValue: null,
      turnaroundUnit: null,
      note: 'Trago o processo.',
    }, false);
    expect(harness.invalidateScheduling).toHaveBeenCalledTimes(1);
    expect(harness.addToast).toHaveBeenCalledWith('panfiloQuoteSent', 'success');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('a free quote carries no currency, no tax flag and no note; the validity defaults to three days', async () => {
    harness.sendPanfiloQuote.mockResolvedValue(item({ status: 'quoted' }));
    await render();
    await click(pills()[2]);
    await click(pills()[0]);
    await click(buttonWith('panfiloQuoteSend'));
    expect(harness.sendPanfiloQuote).toHaveBeenCalledWith('r1', expect.objectContaining({
      price: 0, currency: null, priceIncludesTaxes: false, proposedTimes: [SLOTS[0], SLOTS[2]], validityHours: 72, note: null, panfiloMayBook: false,
    }), false);
  });

  it('copies a service\'s terms as the base of the quote', async () => {
    await render(item(), myServices(true, [SERVICE]));
    act(() => setValue(fieldOf('panfiloQuoteBaseService'), SERVICE.id));
    expect(fieldOf('serviceValue').value).toBe('49.9');
    expect(fieldOf('serviceCurrency').value).toBe('EUR');
    expect(host!.querySelector<HTMLInputElement>('input[aria-label="serviceTurnaround"]')?.value).toBe('2');
  });

  it('a revision opens on the terms the member saw, its validity included, and sends the second version', async () => {
    harness.sendPanfiloQuote.mockResolvedValue(item({ status: 'quoted' }));
    await render(item({ status: 'adjustment_requested', quote: SENT_QUOTE }));
    expect(fieldOf('serviceValue').value).toBe('80');
    expect(chosenChips()).toHaveLength(2);
    expect(fieldOf('panfiloQuoteNote').value).toBe('Trago o processo.');
    // Seven days, as the specialist chose them: never reset to the three-day default.
    const validity = radios().filter((radio) => radio.textContent?.startsWith('panfiloQuoteValidity'));
    expect(validity.find((radio) => radio.getAttribute('aria-checked') === 'true')?.textContent).toBe('panfiloQuoteValidity7d');
    act(() => setValue(fieldOf('serviceValue'), '60'));
    await click(buttonWith('panfiloQuoteSendRevised'));
    expect(harness.sendPanfiloQuote).toHaveBeenCalledWith('r1', expect.objectContaining({ price: 60, currency: 'EUR', proposedTimes: [SLOTS[0], SLOTS[2]], note: 'Trago o processo.', validityHours: 168 }), true);
  });

  it('in answer to an adjustment, the terms sent unchanged keep the proposal (the server says "kept") and the toast says so', async () => {
    harness.sendPanfiloQuote.mockResolvedValue(item({ status: 'quoted', quote: SENT_QUOTE, adj: { ...ADJUSTMENT, answer: 'kept' } }));
    await render(item({ status: 'adjustment_requested', quote: SENT_QUOTE, adj: ADJUSTMENT }));
    await click(buttonWith('panfiloQuoteSendRevised'));
    // Unchanged is every term as sent, the validity chosen included: what the server compares.
    expect(harness.sendPanfiloQuote).toHaveBeenCalledWith('r1', expect.objectContaining({ price: 80, proposedTimes: [SLOTS[0], SLOTS[2]], validityHours: 168 }), true);
    expect(harness.addToast).toHaveBeenCalledWith('panfiloQuoteKept', 'success');
    expect(harness.addToast).not.toHaveBeenCalledWith('panfiloQuoteSent', 'success');
    expect(harness.invalidateScheduling).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('says a lapsed adjustment for what it is: the proposal stands and nothing was sent — never "sent"', async () => {
    harness.sendPanfiloQuote.mockResolvedValue(item({ status: 'quoted', quote: SENT_QUOTE, adj: { ...ADJUSTMENT, answer: 'expired' } }));
    await render(item({ status: 'adjustment_requested', quote: SENT_QUOTE, adj: ADJUSTMENT }));
    await click(buttonWith('panfiloQuoteSendRevised'));
    // A warning, red like every action that did not count.
    expect(harness.addToast).toHaveBeenCalledWith('panfiloAdjustLapsed', 'warning');
    expect(harness.addToast).not.toHaveBeenCalledWith('panfiloQuoteSent', 'success');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('answers an adjustment only when it was opened on one: an adjustment that arrives while the specialist writes is left for them to read', async () => {
    harness.sendPanfiloQuote.mockResolvedValue(item({ status: 'adjustment_requested', quote: SENT_QUOTE, adj: ADJUSTMENT }));
    await render(item({ status: 'quoted', quote: SENT_QUOTE }));
    rerender(item({ status: 'adjustment_requested', quote: SENT_QUOTE, adj: ADJUSTMENT }));
    await click(buttonWith('panfiloQuoteSendRevised'));
    expect(harness.sendPanfiloQuote).toHaveBeenCalledWith('r1', expect.objectContaining({ price: 80, proposedTimes: [SLOTS[0], SLOTS[2]] }), false);
    expect(harness.addToast).toHaveBeenCalledWith('panfiloQuoteSent', 'success');
    expect(harness.addToast).not.toHaveBeenCalledWith('panfiloQuoteKept', 'success');
  });

  it('in answer to an adjustment, new terms are a new proposal (the server says "revised") and the toast says it was sent', async () => {
    harness.sendPanfiloQuote.mockResolvedValue(item({ status: 'quoted', quote: { ...SENT_QUOTE, version: 2, price: 60 }, adj: { ...ADJUSTMENT, answer: 'revised' } }));
    await render(item({ status: 'adjustment_requested', quote: SENT_QUOTE, adj: ADJUSTMENT }));
    act(() => setValue(fieldOf('serviceValue'), '60'));
    await click(buttonWith('panfiloQuoteSendRevised'));
    expect(harness.addToast).toHaveBeenCalledWith('panfiloQuoteSent', 'success');
    expect(harness.addToast).not.toHaveBeenCalledWith('panfiloQuoteKept', 'success');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('waits while a send is in flight, so a second tap sends nothing', async () => {
    let finish: (value: PanfiloInboxItem) => void = () => {};
    harness.sendPanfiloQuote.mockReturnValue(new Promise<PanfiloInboxItem>((resolve) => { finish = resolve; }));
    await render();
    await click(pills()[0]);
    await click(buttonWith('panfiloQuoteSend'));
    expect(buttonWith('panfiloQuoteSend').disabled).toBe(true);
    expect(fieldOf('panfiloQuoteNote')).toBeTruthy();
    await act(async () => finish(item({ status: 'quoted' })));
    expect(harness.sendPanfiloQuote).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('lands a refused term under the field it names, in red, and keeps the dialog open', async () => {
    harness.sendPanfiloQuote.mockRejectedValueOnce({ code: '422', hint: 'panfilo_quote_invalid', details: 'proposed_times', message: 'x' });
    await render();
    await click(pills()[0]);
    await click(buttonWith('panfiloQuoteSend'));
    expect(alerts()).toEqual(['panfiloErrorQuoteInvalid']);
    expect(host!.querySelector('[role="alert"]')?.className).toContain('text-error');
    expect(onClose).not.toHaveBeenCalled();
    // A term refused: the request did not move, nothing is read again.
    expect(harness.invalidateScheduling).not.toHaveBeenCalled();
  });

  it('when the request moved under the dialog, says why in a red toast that outlives the card, closes, and reads the list again', async () => {
    for (const [hint, key] of [['panfilo_request_closed', 'panfiloErrorRequestClosed'], ['panfilo_adjust_expired', 'panfiloAdjustLapsed']]) {
      harness.sendPanfiloQuote.mockRejectedValueOnce({ code: '409', hint, details: null, message: 'x' });
      await render();
      await click(pills()[0]);
      await click(buttonWith('panfiloQuoteSend'));
      expect(harness.addToast, hint).toHaveBeenCalledWith(key, 'error');
      act(() => root?.unmount());
      host?.remove();
    }
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(harness.invalidateScheduling).toHaveBeenCalledTimes(2);
  });
});
