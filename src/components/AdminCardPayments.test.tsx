// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readSource } from '../test/readSource';
import type { AdminEventRow, AdminItemRow, AdminPaymentRow, AdminStateResponse } from '../lib/paymentContract';

const mocks = vi.hoisted(() => ({
  // The translation function returns the KEY: these tests do not depend on the dictionaries.
  t: (key: string) => key,
  addToast: vi.fn(),
  admin: {
    getPaymentsAdminState: vi.fn(),
    listAdminPayments: vi.fn(),
    listAdminEvents: vi.fn(),
    setCardSwitch: vi.fn(),
    setCardItems: vi.fn(),
    refundPayment: vi.fn(),
    resolveRefund: vi.fn(),
    resolvePayment: vi.fn(),
    recheckPayment: vi.fn(),
  },
  fin: {
    hasSecurityCode: vi.fn(),
    setSecurityCode: vi.fn(),
    getMyFinancialAccess: vi.fn(),
    getMyOpenShift: vi.fn(),
    getWorkerStats: vi.fn(),
    getMyRecentShifts: vi.fn(),
    getMyPerformance: vi.fn(),
    getPendingApprovalModules: vi.fn(),
    formatUsd: (amount: number) => `$${amount}`,
  },
}));
vi.mock('../lib/LanguageContext', () => ({ useLanguage: () => ({ t: mocks.t, language: 'en' }) }));
vi.mock('../lib/ToastContext', () => ({ useToast: () => ({ addToast: mocks.addToast }) }));
vi.mock('../lib/paymentsAdminClient', () => mocks.admin);
vi.mock('../lib/financeClient', () => mocks.fin);
vi.mock('../lib/AuthContext', () => ({ useAuth: () => ({ user: { id: 'staff-1' }, profile: { full_name: 'Dana Staff' }, worker: null }) }));
vi.mock('./ShiftCard', () => ({ ShiftCard: () => <div data-testid="shift-card" /> }));

import { AdminCardPayments, CardPaymentsAttention, cardAttention } from './AdminCardPayments';
import { StaffHome } from './StaffHome';
import { EVENT_STATUS_KEYS } from './adminCardLabels';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

// --- fixtures ----------------------------------------------------------------------------------------

const CHECKOUT = '3f2b8c1e-9d4a-4b6e-8f10-2a5c7d9e1b34';
const REFUND = '9a8b7c6d-1111-4222-8333-444455556666';

const item = (overrides: Partial<AdminItemRow> = {}): AdminItemRow => ({
  purpose: 'credit_pack', item_id: 'pack-a', name: '75 credits', amount_minor: 499, currency: 'usd', enabled: false, eligible: true, reason: null, ...overrides,
});
const PACK_A = item();
const PACK_B = item({ item_id: 'pack-b', name: '300 credits', amount_minor: 1499, enabled: true });
const PACK_EUR = item({ item_id: 'pack-eur', name: 'Euro pack', currency: 'eur', eligible: false, reason: 'currency_not_allowed' });
const PLAN_A = item({ purpose: 'ai_plan', item_id: 'plan-a', name: 'Passport', amount_minor: 1499 });

function stateFixture(overrides: { settings?: Partial<AdminStateResponse['settings']>; provider?: Partial<AdminStateResponse['provider']>; counts?: Partial<AdminStateResponse['counts']>; ages?: Partial<AdminStateResponse['ages']>; items?: AdminItemRow[]; shapes?: AdminStateResponse['shapes'] } = {}): AdminStateResponse {
  return {
    settings: { card_mode: 'admin', card_purposes: ['credit_pack', 'ai_plan'], card_currencies: ['usd'], min_account_age_hours: 24, updated_at: '2026-11-01T10:00:00Z', ...overrides.settings },
    provider: { status: 'ok', code: null, webhook_active: true, webhook_consecutive_failures: 0, checked_at: new Date().toISOString(), degraded_until: null, previous_secret_since: null, ...overrides.provider },
    counts: { open: 0, review: 0, failed_events: 0, unmatched_events: 0, unusable_deliveries_24h: 0, pending_tasks: 0, failed_tasks: 0, unknown_refunds: 0, ...overrides.counts },
    ages: { oldest_paid_unconfirmed_minutes: null, oldest_review_minutes: null, ...overrides.ages },
    items: overrides.items ?? [PACK_A, PACK_B, PACK_EUR, PLAN_A],
    shapes: overrides.shapes ?? [],
  };
}

const payment = (overrides: Partial<AdminPaymentRow> = {}): AdminPaymentRow => ({
  id: CHECKOUT, purpose: 'credit_pack', user_id: 'user-9', display_name: 'Ana', summary: '75 credits', amount_minor: 499, currency: 'usd', livemode: true,
  status: 'completed', review_reason: null, failure_code: null, last_provider_status: null, last_provider_payment_status: null, reversed_minor: 0, refund_state: null, refund_id: null,
  superseded_request_id: null, has_verified_claim: null, created_at: '2026-11-01T09:00:00Z', completed_at: '2026-11-01T09:01:00Z', ...overrides,
});
const delivery = (overrides: Partial<AdminEventRow> = {}): AdminEventRow => ({
  event_id: 'evt-1', type: 'checkout.session.completed', status: 'failed', received_at: '2026-11-01T09:00:00Z', attempts: 3, outcome_reason: 'amount_mismatch', subject: { checkout: CHECKOUT }, ...overrides,
});

// --- harness -----------------------------------------------------------------------------------------

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.admin.getPaymentsAdminState.mockResolvedValue(stateFixture());
  mocks.admin.listAdminPayments.mockResolvedValue({ items: [], next_before: null });
  mocks.admin.listAdminEvents.mockResolvedValue({ items: [] });
  mocks.admin.setCardSwitch.mockResolvedValue({ ok: true });
  mocks.admin.setCardItems.mockResolvedValue({ ok: true });
  mocks.admin.refundPayment.mockResolvedValue({ ok: true, refund_id: REFUND, state: 'done', reversed_minor: 499 });
  mocks.admin.resolveRefund.mockResolvedValue({ ok: true });
  mocks.admin.resolvePayment.mockResolvedValue({ ok: true });
  mocks.admin.recheckPayment.mockResolvedValue({ ok: true, checkout: {} });
  mocks.fin.hasSecurityCode.mockResolvedValue(true);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const flush = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
const render = async (node: React.ReactNode) => { await act(async () => root.render(<MemoryRouter>{node}</MemoryRouter>)); await flush(); await flush(); };
const renderPanel = () => render(<AdminCardPayments />);
const text = () => host.textContent ?? '';
const byText = (label: string, scope: ParentNode = host) => Array.from(scope.querySelectorAll<HTMLElement>('button, a, label, p, span, legend')).find((element) => element.textContent?.trim() === label);
const button = (label: string, scope: ParentNode = host) => {
  const found = Array.from(scope.querySelectorAll<HTMLButtonElement>('button')).find((candidate) => candidate.textContent?.trim() === label);
  if (!found) throw new Error(`no button "${label}"`);
  return found;
};
const click = (element: Element) => act(async () => { (element as HTMLElement).click(); });
const setValue = (element: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string) => act(async () => {
  const prototype = element instanceof HTMLSelectElement ? HTMLSelectElement.prototype : element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, 'value')?.set?.call(element, value);
  element.dispatchEvent(new Event(element instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
});
const codeField = () => host.querySelector<HTMLInputElement>('input[aria-label="adminSecurityCode"]');
const typeCode = (code = 'correct horse') => {
  const field = codeField();
  if (!field) throw new Error('no security code field');
  return setValue(field, code);
};
const checkbox = (label: string) => {
  const found = host.querySelector<HTMLInputElement>(`input[type="checkbox"][aria-label="${label}"]`);
  if (!found) throw new Error(`no checkbox "${label}"`);
  return found;
};
const labelledCheckbox = (label: string) => {
  const found = Array.from(host.querySelectorAll('label')).find((candidate) => candidate.textContent?.trim() === label)?.querySelector<HTMLInputElement>('input');
  if (!found) throw new Error(`no labelled checkbox "${label}"`);
  return found;
};
const redLines = () => Array.from(host.querySelectorAll('.text-error')).map((element) => element.textContent?.trim());

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => { resolve = res; });
  return { promise, resolve };
}

describe('cardAttention', () => {
  it('is quiet for a healthy provider and empty queues', () => {
    expect(cardAttention(stateFixture()).any).toBe(false);
  });

  it.each([
    ['a provider that is down', stateFixture({ provider: { status: 'down', code: 'auth_error' } })],
    ['a webhook endpoint that is not active', stateFixture({ provider: { webhook_active: false } })],
    ['an old webhook secret still set', stateFixture({ provider: { previous_secret_since: '2026-10-30T00:00:00Z' } })],
    ['a row in review', stateFixture({ counts: { review: 1 } })],
    ['a failed delivery', stateFixture({ counts: { failed_events: 1 } })],
    ['an unusable delivery', stateFixture({ counts: { unusable_deliveries_24h: 1 } })],
    ['a refund nobody answered', stateFixture({ counts: { unknown_refunds: 1 } })],
    ['a cancellation HandyPay never took', stateFixture({ counts: { failed_tasks: 1 } })],
    ['card on while the provider was last checked over an hour ago', stateFixture({ provider: { checked_at: new Date(Date.now() - 61 * 60_000).toISOString() } })],
    ['card on and a provider that was never checked', stateFixture({ provider: { checked_at: null } })],
    ['a payment left unconfirmed for over an hour', stateFixture({ ages: { oldest_paid_unconfirmed_minutes: 61 } })],
    ['a review row older than a day', stateFixture({ ages: { oldest_review_minutes: 1441 } })],
  ])('flags %s', (_name, state) => {
    expect(cardAttention(state).any).toBe(true);
  });

  it('does not flag a provider checked within the hour, pending cancellations, or a dark deploy with card off', () => {
    expect(cardAttention(stateFixture({ provider: { checked_at: new Date(Date.now() - 59 * 60_000).toISOString() } })).any).toBe(false);
    expect(cardAttention(stateFixture({ counts: { pending_tasks: 4 } })).any).toBe(false);
    expect(cardAttention(stateFixture({ settings: { card_mode: 'off' }, provider: { status: 'unknown', webhook_active: null, checked_at: null } })).any).toBe(false);
  });

  it('does not flag a degraded provider, an unknown one, or ages exactly at their limits', () => {
    expect(cardAttention(stateFixture({ provider: { status: 'degraded' } })).any).toBe(false);
    expect(cardAttention(stateFixture({ provider: { status: 'unknown', webhook_active: null } })).any).toBe(false);
    expect(cardAttention(stateFixture({ ages: { oldest_paid_unconfirmed_minutes: 60, oldest_review_minutes: 1440 } })).any).toBe(false);
  });
});

describe('the panel reads once and shows what needs a person in red text', () => {
  it('reads the state once and never again by itself', async () => {
    vi.useFakeTimers();
    try {
      // No flush() here: it waits on a real timer, which a fake clock never fires.
      await act(async () => root.render(<MemoryRouter><AdminCardPayments /></MemoryRouter>));
      await act(async () => { await vi.advanceTimersByTimeAsync(30 * 60 * 1000); });
      expect(mocks.admin.getPaymentsAdminState).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a healthy provider reads neutral and nothing is red', async () => {
    await renderPanel();
    expect(text()).toContain('adminCardHealthOk');
    expect(redLines()).toEqual([]);
  });

  it('a provider that is down is red text with its code', async () => {
    mocks.admin.getPaymentsAdminState.mockResolvedValue(stateFixture({ provider: { status: 'down', code: 'auth_error' } }));
    await renderPanel();
    const alert = Array.from(host.querySelectorAll('[role="alert"]')).find((element) => element.textContent === 'adminCardHealth: auth_error');
    expect(alert?.className).toContain('text-error');
    expect(text()).not.toContain('adminCardHealthOk');
  });

  it('an inactive webhook and an old secret are red', async () => {
    mocks.admin.getPaymentsAdminState.mockResolvedValue(stateFixture({ provider: { webhook_active: false, previous_secret_since: '2026-10-30T00:00:00Z' } }));
    await renderPanel();
    expect(redLines()).toEqual(expect.arrayContaining(['adminCardWebhookInactive', 'adminCardPreviousSecret']));
  });

  it('a degraded provider is information, not an alarm', async () => {
    mocks.admin.getPaymentsAdminState.mockResolvedValue(stateFixture({ provider: { status: 'degraded' } }));
    await renderPanel();
    expect(text()).toContain('adminCardHealth: adminCardProviderDegraded');
    expect(redLines()).toEqual([]);
  });

  it('counts are red only above zero, ages only beyond one hour and one day', async () => {
    mocks.admin.getPaymentsAdminState.mockResolvedValue(stateFixture({
      counts: { review: 2, failed_events: 3, unmatched_events: 4, unusable_deliveries_24h: 0, unknown_refunds: 1 },
      ages: { oldest_paid_unconfirmed_minutes: 45, oldest_review_minutes: 3000 },
    }));
    await renderPanel();
    const tile = (label: string) => Array.from(host.querySelectorAll('.dash-tile')).find((element) => element.querySelector('.dash-tile-label')?.textContent === label);
    const red = (label: string) => tile(label)?.querySelector('.dash-tile-value span')?.className.includes('text-error');
    expect(red('adminCardNeedsReview')).toBe(true);
    expect(red('adminCardEvents · adminCardEventStatusFailed')).toBe(true);
    expect(red('adminCardUnknownRefunds')).toBe(true);
    expect(red('adminCardEvents · adminCardEventStatusUnmatched')).toBe(false);
    expect(red('adminCardUnusable')).toBe(false);
    expect(red('adminCardOldestPaid')).toBe(false);
    expect(red('adminCardOldestReview')).toBe(true);
    expect(tile('adminCardOldestPaid')?.textContent).toContain('45');
    expect(tile('adminCardOldestReview')?.textContent).toContain('50');
  });

  it('a failed read is a red retry line, not a blank screen', async () => {
    mocks.admin.getPaymentsAdminState.mockRejectedValueOnce(new Error('boom'));
    await renderPanel();
    expect(host.querySelector('[role="alert"]')?.className).toContain('text-error');
    expect(text()).toContain('hubLoadError');
    await click(button('retry'));
    await flush();
    expect(text()).toContain('adminCardHealthOk');
  });

  it('shows the first captured payload shapes', async () => {
    mocks.admin.getPaymentsAdminState.mockResolvedValue(stateFixture({ shapes: [{ type: 'checkout.session.completed', shape: ['data.id', 'data.status'] }] }));
    await renderPanel();
    expect(text()).toContain('adminCardShapes');
    expect(host.querySelector('pre')?.textContent).toBe('data.id\ndata.status');
  });
});

describe('the master switch', () => {
  it('shows the three modes with the current one selected, the purposes, the minimum age and USD read-only', async () => {
    await renderPanel();
    const radios = Array.from(host.querySelectorAll('[role="radio"]'));
    expect(radios.map((radio) => radio.textContent)).toEqual(['adminCardModeOff', 'adminCardModeAdmin', 'adminCardModeOn']);
    expect(radios.map((radio) => radio.getAttribute('aria-checked'))).toEqual(['false', 'true', 'false']);
    expect(labelledCheckbox('adminCardPurposePacks').checked).toBe(true);
    expect(labelledCheckbox('adminCardPurposeAds').checked).toBe(false);
    expect((host.querySelector('input[type="number"]') as HTMLInputElement).value).toBe('24');
    expect(Array.from(host.querySelectorAll('.dash-chip')).some((chip) => chip.textContent === 'USD')).toBe(true);
    expect(host.querySelector('input[type="text"][value="USD"]')).toBeNull();
  });

  it('asks for nothing until something changes, then for the security code through the console gate', async () => {
    await renderPanel();
    expect(codeField()).toBeNull();
    await click(button('adminCardModeOn'));
    expect(codeField()).not.toBeNull();
    expect(host.querySelector('.fin-gate')).not.toBeNull();
  });

  it('opening card sends the mode, the purposes and the age WITH the typed code, then reads the state again', async () => {
    await renderPanel();
    await click(button('adminCardModeOn'));
    await typeCode('s3cret-code');
    await click(button('save'));
    await flush();
    expect(mocks.admin.setCardSwitch).toHaveBeenCalledWith({ mode: 'on', purposes: ['credit_pack', 'ai_plan'], min_account_age_hours: 24, code: 's3cret-code' });
    expect(mocks.admin.getPaymentsAdminState).toHaveBeenCalledTimes(2);
  });

  it('changes of the purposes and of the minimum age go through the same gate', async () => {
    await renderPanel();
    await click(labelledCheckbox('adminCardPurposeAds'));
    await setValue(host.querySelector('input[type="number"]') as HTMLInputElement, '48');
    await typeCode();
    await click(button('save'));
    await flush();
    expect(mocks.admin.setCardSwitch).toHaveBeenCalledWith(expect.objectContaining({ mode: 'admin', purposes: ['credit_pack', 'ai_plan', 'ad_deposit'], min_account_age_hours: 48, code: 'correct horse' }));
  });

  it('a refused code shows the gate sentence for it and does not read the state again', async () => {
    mocks.admin.setCardSwitch.mockResolvedValue({ ok: false, reason: 'invalid_code' });
    await renderPanel();
    await click(button('adminCardModeOn'));
    await typeCode('wrong');
    await click(button('save'));
    await flush();
    expect(mocks.addToast).toHaveBeenCalledWith('adminInvalidCode', 'error');
    expect(mocks.admin.getPaymentsAdminState).toHaveBeenCalledTimes(1);
  });

  it('a locked code and a missing code are told apart', async () => {
    mocks.admin.setCardSwitch.mockResolvedValueOnce({ ok: false, reason: 'locked' }).mockResolvedValueOnce({ ok: false, reason: 'no_code' });
    await renderPanel();
    await click(button('adminCardModeOn'));
    await typeCode();
    await click(button('save'));
    await flush();
    expect(mocks.addToast).toHaveBeenLastCalledWith('adminCodeLocked', 'error');
    await typeCode();
    await click(button('save'));
    await flush();
    expect(mocks.addToast).toHaveBeenLastCalledWith('adminNoCodeSet', 'error');
  });

  it('a network failure is the generic error sentence, never the server text', async () => {
    mocks.admin.setCardSwitch.mockRejectedValue(new Error('Bearer abc.def.ghi leaked'));
    await renderPanel();
    await click(button('adminCardModeOn'));
    await typeCode();
    await click(button('save'));
    await flush();
    expect(mocks.addToast).toHaveBeenCalledWith('adminModerationError', 'error');
    expect(JSON.stringify(mocks.addToast.mock.calls)).not.toContain('leaked');
  });

  it('turning card OFF needs no security code and sends none', async () => {
    await renderPanel();
    await click(button('adminCardModeOff'));
    expect(codeField()).toBeNull();
    await click(button('save'));
    await flush();
    expect(mocks.admin.setCardSwitch).toHaveBeenCalledTimes(1);
    const body = mocks.admin.setCardSwitch.mock.calls[0][0];
    expect(body.mode).toBe('off');
    expect(body.code).toBeUndefined();
    expect(mocks.admin.getPaymentsAdminState).toHaveBeenCalledTimes(2);
  });

  it('closing card AND changing something else is not the code-free path', async () => {
    await renderPanel();
    await click(button('adminCardModeOff'));
    await click(labelledCheckbox('adminCardPurposeAds'));
    expect(codeField()).not.toBeNull();
  });

  it('a minimum age the server would refuse offers no save at all', async () => {
    await renderPanel();
    await click(button('adminCardModeOn'));
    for (const value of ['', '-1', '721', '1.5', 'abc', '1e2']) {
      await setValue(host.querySelector('input[type="number"]') as HTMLInputElement, value);
      expect(codeField(), value).toBeNull();
    }
    await setValue(host.querySelector('input[type="number"]') as HTMLInputElement, '720');
    expect(codeField()).not.toBeNull();
  });

  it('two quick presses send one write', async () => {
    const gate = deferred<{ ok: true }>();
    mocks.admin.setCardSwitch.mockReturnValue(gate.promise);
    await renderPanel();
    await click(button('adminCardModeOn'));
    await typeCode();
    const save = button('save');
    await act(async () => { save.click(); save.click(); });
    expect(mocks.admin.setCardSwitch).toHaveBeenCalledTimes(1);
    gate.resolve({ ok: true });
    await flush();
  });
});

describe('the item toggles', () => {
  const bulk = (index: number) => host.querySelectorAll('fieldset')[index].querySelector<HTMLInputElement>(':scope > label input')!;

  it('lists packs and plans with their price, and says why an item cannot open', async () => {
    await renderPanel();
    expect(host.querySelectorAll('fieldset')).toHaveLength(2);
    expect(text()).toContain('75 credits');
    expect(text()).toMatch(/\$4\.99/);
    expect(text()).toMatch(/\$14\.99/);
    expect(text()).toContain('currency_not_allowed');
    expect(checkbox('75 credits (adminCardItemOn)').checked).toBe(false);
    expect(checkbox('300 credits (adminCardItemOn)').checked).toBe(true);
  });

  it('turning a pack on asks for the code and sends only that pack', async () => {
    await renderPanel();
    expect(codeField()).toBeNull();
    await click(checkbox('75 credits (adminCardItemOn)'));
    await typeCode('item-code');
    await click(button('save'));
    await flush();
    expect(mocks.admin.setCardItems).toHaveBeenCalledTimes(1);
    expect(mocks.admin.setCardItems).toHaveBeenCalledWith({ purpose: 'credit_pack', item_ids: ['pack-a'], enabled: true, code: 'item-code' });
    expect(mocks.admin.setCardSwitch).not.toHaveBeenCalled();
    expect(mocks.admin.getPaymentsAdminState).toHaveBeenCalledTimes(2);
  });

  it('turning an enabled pack off, and a plan on, are two separate writes per purpose and direction', async () => {
    await renderPanel();
    await click(checkbox('300 credits (adminCardItemOn)'));
    await click(checkbox('Passport (adminCardItemOn)'));
    await typeCode();
    await click(button('save'));
    await flush();
    expect(mocks.admin.setCardItems).toHaveBeenCalledWith({ purpose: 'credit_pack', item_ids: ['pack-b'], enabled: false, code: 'correct horse' });
    expect(mocks.admin.setCardItems).toHaveBeenCalledWith({ purpose: 'ai_plan', item_ids: ['plan-a'], enabled: true, code: 'correct horse' });
  });

  it('"all packs" enables every eligible pack that is not on yet and never an ineligible one', async () => {
    await renderPanel();
    expect(bulk(0).checked).toBe(false);
    await click(bulk(0));
    expect(checkbox('Euro pack (adminCardItemOn)').checked).toBe(false);
    await typeCode();
    await click(button('save'));
    await flush();
    expect(mocks.admin.setCardItems).toHaveBeenCalledTimes(1);
    expect(mocks.admin.setCardItems).toHaveBeenCalledWith({ purpose: 'credit_pack', item_ids: ['pack-a'], enabled: true, code: 'correct horse' });
  });

  it('"all packs" turned off disables what is on', async () => {
    mocks.admin.getPaymentsAdminState.mockResolvedValue(stateFixture({ items: [item({ enabled: true }), PACK_B, PACK_EUR] }));
    await renderPanel();
    expect(bulk(0).checked).toBe(true);
    await click(bulk(0));
    await typeCode();
    await click(button('save'));
    await flush();
    expect(mocks.admin.setCardItems).toHaveBeenCalledWith({ purpose: 'credit_pack', item_ids: ['pack-a', 'pack-b'], enabled: false, code: 'correct horse' });
  });

  it('a switch change and an item change are written switch first, and a refusal stops the rest', async () => {
    mocks.admin.setCardSwitch.mockResolvedValue({ ok: false, reason: 'invalid_code' });
    await renderPanel();
    await click(button('adminCardModeOn'));
    await click(checkbox('75 credits (adminCardItemOn)'));
    await typeCode('wrong');
    await click(button('save'));
    await flush();
    expect(mocks.admin.setCardSwitch).toHaveBeenCalledTimes(1);
    expect(mocks.admin.setCardItems).not.toHaveBeenCalled();
    expect(mocks.admin.getPaymentsAdminState).toHaveBeenCalledTimes(1);
  });

  it('when the switch lands and the items are refused, the screen shows what did land', async () => {
    mocks.admin.setCardItems.mockResolvedValue({ ok: false, reason: 'locked' });
    await renderPanel();
    await click(button('adminCardModeOn'));
    await click(checkbox('75 credits (adminCardItemOn)'));
    await typeCode();
    await click(button('save'));
    await flush();
    expect(mocks.addToast).toHaveBeenCalledWith('adminCodeLocked', 'error');
    expect(mocks.admin.getPaymentsAdminState).toHaveBeenCalledTimes(2);
  });
});

describe('the payments list', () => {
  it('reads the first page with no filter', async () => {
    await renderPanel();
    expect(mocks.admin.listAdminPayments).toHaveBeenCalledTimes(1);
    expect(mocks.admin.listAdminPayments).toHaveBeenCalledWith({ status: undefined, flag: undefined, before: undefined, limit: 25 });
  });

  it('shows the empty state, and a failure as red text with a retry', async () => {
    await renderPanel();
    expect(text()).toContain('adminDashNoData');
    mocks.admin.listAdminPayments.mockRejectedValueOnce(new Error('boom'));
    await click(button('adminCardNeedsReview'));
    await flush();
    expect(redLines()).toContain('hubLoadErrorretry');
    mocks.admin.listAdminPayments.mockResolvedValueOnce({ items: [payment()], next_before: null });
    await click(button('retry'));
    await flush();
    expect(text()).toContain('75 credits');
  });

  it('filters by the review, superseded and unknown-refund flags and by status', async () => {
    await renderPanel();
    for (const [label, flag] of [['adminCardNeedsReview', 'review'], ['adminCardSuperseded', 'superseded'], ['adminCardUnknownRefunds', 'unknown_refund']] as const) {
      await click(Array.from(host.querySelectorAll('[role="tab"]')).find((tab) => tab.textContent === label)!);
      await flush();
      expect(mocks.admin.listAdminPayments).toHaveBeenLastCalledWith({ status: undefined, flag, before: undefined, limit: 25 });
    }
    await setValue(host.querySelector('select') as HTMLSelectElement, 'open');
    await flush();
    expect(mocks.admin.listAdminPayments).toHaveBeenLastCalledWith({ status: 'open', flag: 'unknown_refund', before: undefined, limit: 25 });
  });

  it('an answer that arrives after the filter changed never fills the list', async () => {
    const slow = deferred<{ items: AdminPaymentRow[]; next_before: null }>();
    mocks.admin.listAdminPayments.mockReturnValueOnce(slow.promise);
    await renderPanel();
    mocks.admin.listAdminPayments.mockResolvedValueOnce({ items: [payment({ id: 'new-one', summary: 'Fresh row' })], next_before: null });
    await click(Array.from(host.querySelectorAll('[role="tab"]')).find((tab) => tab.textContent === 'adminCardNeedsReview')!);
    await flush();
    slow.resolve({ items: [payment({ id: 'old-one', summary: 'Stale row' })], next_before: null });
    await flush();
    expect(text()).toContain('Fresh row');
    expect(text()).not.toContain('Stale row');
  });

  it('shows a row with its amount and marks, and a test-mode payment as such', async () => {
    mocks.admin.listAdminPayments.mockResolvedValue({
      items: [payment({ livemode: false, superseded_request_id: 'req-1', reversed_minor: 100 }), payment({ id: 'review-row', status: 'review', review_reason: 'amount_mismatch', summary: 'Needs a person' })],
      next_before: null,
    });
    await renderPanel();
    expect(text()).toMatch(/\$4\.99/);
    expect(text()).toContain('adminCardTestChip');
    expect(text()).toContain('adminCardSuperseded');
    expect(text()).toMatch(/-\S*\$1\.00/);
    // The reason is a sentence of the owner's language, never the database token.
    expect(redLines()).toContain('adminCardNeedsReview: adminCardReasonAmountMismatch');
    expect(text()).not.toContain('amount_mismatch');
  });

  it('loads the next page from the cursor and appends it', async () => {
    mocks.admin.listAdminPayments.mockResolvedValueOnce({ items: [payment()], next_before: '2026-11-01T08:00:00Z' });
    await renderPanel();
    mocks.admin.listAdminPayments.mockResolvedValueOnce({ items: [payment({ id: 'second', summary: 'Second page' })], next_before: null });
    await click(button('seeMore'));
    await flush();
    expect(mocks.admin.listAdminPayments).toHaveBeenLastCalledWith({ status: undefined, flag: undefined, before: '2026-11-01T08:00:00Z', limit: 25 });
    expect(text()).toContain('75 credits');
    expect(text()).toContain('Second page');
    expect(Array.from(host.querySelectorAll('button')).some((candidate) => candidate.textContent === 'seeMore')).toBe(false);
  });

  it('offers Refund only for a paid payment that is not refunded, in refund, or fully reversed', async () => {
    mocks.admin.listAdminPayments.mockResolvedValue({
      items: [
        payment({ id: 'paid', summary: 'paid' }),
        payment({ id: 'open', summary: 'open', status: 'open' }),
        payment({ id: 'gone', summary: 'gone', reversed_minor: 499 }),
        payment({ id: 'unk', summary: 'unk', refund_state: 'unknown' }),
        payment({ id: 'rev', summary: 'rev', status: 'review' }),
      ],
      next_before: null,
    });
    await renderPanel();
    const refundOwners = Array.from(host.querySelectorAll('[data-testid^="payment-"]')).filter((row) => Array.from(row.querySelectorAll('button')).some((candidate) => candidate.textContent === 'adminCardRefund'));
    expect(refundOwners.map((row) => row.querySelector('.dash-row-title')?.textContent)).toEqual(['paid', 'rev']);
  });

  it('shows an unanswered refund in red', async () => {
    mocks.admin.listAdminPayments.mockResolvedValue({ items: [payment({ refund_state: 'unknown' })], next_before: null });
    await renderPanel();
    expect(redLines()).toContain('adminCardRefundUnknown');
  });
});

describe('refunding', () => {
  const withPaid = () => mocks.admin.listAdminPayments.mockResolvedValue({ items: [payment()], next_before: null });
  const openRefund = async () => {
    const row = host.querySelector('[data-testid^="payment-"]') as HTMLElement;
    await click(button('adminCardRefund', row));
    return row;
  };

  it('asks for the credits choice (default: take back the unspent credits) and for the security code', async () => {
    withPaid();
    await renderPanel();
    await openRefund();
    const radios = Array.from(host.querySelectorAll<HTMLInputElement>('input[type="radio"][name^="credits-"]'));
    expect(radios.map((radio) => radio.checked)).toEqual([true, false]);
    expect(text()).toContain('adminCardClawBack');
    expect(text()).toContain('adminCardKeepCredits');
    expect(codeField()).not.toBeNull();
    expect(mocks.admin.refundPayment).not.toHaveBeenCalled();
  });

  it('sends the checkout, the credits choice and the code, then reads the list and the state again', async () => {
    withPaid();
    await renderPanel();
    const row = await openRefund();
    await typeCode('refund-code');
    await click(button('adminCardRefund', row.querySelector('.fin-gate') as HTMLElement));
    await flush();
    expect(mocks.admin.refundPayment).toHaveBeenCalledWith({ checkout_id: CHECKOUT, credits_action: 'claw_back_unspent', code: 'refund-code' });
    expect(mocks.admin.listAdminPayments).toHaveBeenCalledTimes(2);
    expect(mocks.admin.getPaymentsAdminState).toHaveBeenCalledTimes(2);
  });

  it('keeps the credits when staff say so', async () => {
    withPaid();
    await renderPanel();
    const row = await openRefund();
    await click(host.querySelectorAll<HTMLInputElement>('input[type="radio"][name^="credits-"]')[1]);
    await typeCode();
    await click(button('adminCardRefund', row.querySelector('.fin-gate') as HTMLElement));
    await flush();
    expect(mocks.admin.refundPayment).toHaveBeenCalledWith(expect.objectContaining({ credits_action: 'keep' }));
  });

  it('a wrong code refunds nothing and says so', async () => {
    withPaid();
    mocks.admin.refundPayment.mockResolvedValue({ ok: false, reason: 'invalid_code' });
    await renderPanel();
    const row = await openRefund();
    await typeCode('nope');
    await click(button('adminCardRefund', row.querySelector('.fin-gate') as HTMLElement));
    await flush();
    expect(mocks.addToast).toHaveBeenCalledWith('adminInvalidCode', 'error');
    expect(mocks.admin.listAdminPayments).toHaveBeenCalledTimes(1);
  });

  it('a refund HandyPay did not answer opens the reconciliation with its own id, and settles it with the code', async () => {
    withPaid();
    mocks.admin.refundPayment.mockResolvedValue({ ok: true, refund_id: REFUND, state: 'unknown', reversed_minor: 0 });
    await renderPanel();
    const row = await openRefund();
    await typeCode();
    await click(button('adminCardRefund', row.querySelector('.fin-gate') as HTMLElement));
    await flush();
    expect(text()).toContain('adminCardRefundUnknown');
    expect(codeField()).toBeNull();
    const [amount] = Array.from(host.querySelectorAll<HTMLInputElement>('input[type="text"]'));
    await setValue(amount, '4,99');
    await setValue(host.querySelector('textarea') as HTMLTextAreaElement, 'dashboard shows 4.99');
    expect(codeField()).not.toBeNull();
    await typeCode('settle-code');
    await click(button('adminCardReconcile', host.querySelector('.fin-gate') as HTMLElement));
    await flush();
    expect(mocks.admin.resolveRefund).toHaveBeenCalledWith({ refund_id: REFUND, outcome: 'succeeded', amount_minor: 499, note: 'dashboard shows 4.99', code: 'settle-code' });
  });

  it('after a reload the list names the unanswered refund, so it can still be reconciled from the screen', async () => {
    mocks.admin.listAdminPayments.mockResolvedValue({ items: [payment({ refund_state: 'unknown', refund_id: REFUND })], next_before: null });
    await renderPanel();
    expect(text()).toContain('adminCardRefundUnknown');
    const row = host.querySelector('[data-testid^="payment-"]') as HTMLElement;
    await click(button('adminCardReconcile', row));
    await setValue(host.querySelector('textarea') as HTMLTextAreaElement, 'never left the dashboard');
    await click(Array.from(host.querySelectorAll<HTMLInputElement>('input[type="radio"][name^="outcome-"]'))[1]);
    await typeCode();
    await click(button('adminCardReconcile', host.querySelector('.fin-gate') as HTMLElement));
    await flush();
    expect(mocks.admin.resolveRefund).toHaveBeenCalledWith(expect.objectContaining({ refund_id: REFUND, outcome: 'rejected' }));
  });

  it('a rejected refund needs no amount, and a succeeded one needs a real amount and a note', async () => {
    withPaid();
    mocks.admin.refundPayment.mockResolvedValue({ ok: true, refund_id: REFUND, state: 'unknown', reversed_minor: 0 });
    await renderPanel();
    const row = await openRefund();
    await typeCode();
    await click(button('adminCardRefund', row.querySelector('.fin-gate') as HTMLElement));
    await flush();
    const note = host.querySelector('textarea') as HTMLTextAreaElement;
    const [amount] = Array.from(host.querySelectorAll<HTMLInputElement>('input[type="text"]'));
    await setValue(note, 'abc');
    expect(codeField()).toBeNull();
    await setValue(note, 'long enough note');
    expect(codeField()).toBeNull();
    for (const bad of ['', 'abc', '4.999', '-4', '1e3']) {
      await setValue(amount, bad);
      expect(codeField(), bad).toBeNull();
    }
    await click(Array.from(host.querySelectorAll<HTMLInputElement>('input[type="radio"][name^="outcome-"]'))[1]);
    expect(codeField()).not.toBeNull();
    await typeCode();
    await click(button('adminCardReconcile', host.querySelector('.fin-gate') as HTMLElement));
    await flush();
    expect(mocks.admin.resolveRefund).toHaveBeenCalledWith(expect.objectContaining({ refund_id: REFUND, outcome: 'rejected', amount_minor: undefined }));
  });
});

describe('reconcile and mark as handled', () => {
  it('Reconcile asks HandyPay once about an open or review checkout, then refreshes', async () => {
    mocks.admin.listAdminPayments.mockResolvedValue({ items: [payment({ status: 'open' })], next_before: null });
    await renderPanel();
    await click(button('adminCardReconcile'));
    await flush();
    expect(mocks.admin.recheckPayment).toHaveBeenCalledWith({ checkout_id: CHECKOUT });
    expect(mocks.admin.listAdminPayments).toHaveBeenCalledTimes(2);
    expect(mocks.admin.getPaymentsAdminState).toHaveBeenCalledTimes(2);
  });

  it('a failed reconcile is the generic error sentence', async () => {
    mocks.admin.listAdminPayments.mockResolvedValue({ items: [payment({ status: 'open' })], next_before: null });
    mocks.admin.recheckPayment.mockRejectedValue(new Error('provider said no'));
    await renderPanel();
    await click(button('adminCardReconcile'));
    await flush();
    expect(mocks.addToast).toHaveBeenCalledWith('adminModerationError', 'error');
  });

  it('completed and closed payments offer neither', async () => {
    mocks.admin.listAdminPayments.mockResolvedValue({ items: [payment(), payment({ id: 'c', status: 'closed' })], next_before: null });
    await renderPanel();
    expect(Array.from(host.querySelectorAll('button')).some((candidate) => candidate.textContent === 'adminCardReconcile' || candidate.textContent === 'adminCardResolve')).toBe(false);
  });

  it('Mark as handled needs a note of 5 to 500 characters and sends it trimmed', async () => {
    mocks.admin.listAdminPayments.mockResolvedValue({ items: [payment({ status: 'review' })], next_before: null });
    await renderPanel();
    await click(button('adminCardResolve'));
    const note = host.querySelector('textarea') as HTMLTextAreaElement;
    const submit = () => Array.from(host.querySelectorAll<HTMLButtonElement>('button')).filter((candidate) => candidate.textContent === 'adminCardResolve')[1];
    await setValue(note, 'four');
    expect(submit().disabled).toBe(true);
    expect(note.maxLength).toBe(500);
    await setValue(note, '  refunded outside  ');
    expect(submit().disabled).toBe(false);
    await click(submit());
    await flush();
    expect(mocks.admin.resolvePayment).toHaveBeenCalledWith({ checkout_id: CHECKOUT, note: 'refunded outside' });
    expect(mocks.admin.listAdminPayments).toHaveBeenCalledTimes(2);
  });
});

describe('the deliveries', () => {
  it('lists the failed ones first, with their ids, and a failed status in red', async () => {
    mocks.admin.listAdminEvents.mockResolvedValue({ items: [delivery()] });
    await renderPanel();
    expect(mocks.admin.listAdminEvents).toHaveBeenCalledWith({ status: 'failed', limit: 25 });
    expect(text()).toContain('checkout.session.completed');
    expect(text()).toContain('evt-1');
    expect(text()).toContain(`checkout: ${CHECKOUT}`);
    expect(text()).toContain('adminCardReasonAmountMismatch');
    expect(redLines()).toContain('adminCardEventStatusFailed · 3');
  });

  it('switches to the unmatched and ignored ones', async () => {
    await renderPanel();
    for (const status of ['unmatched', 'ignored'] as const) {
      await click(Array.from(host.querySelectorAll('[role="tab"]')).find((tab) => tab.textContent === EVENT_STATUS_KEYS[status])!);
      await flush();
      expect(mocks.admin.listAdminEvents).toHaveBeenLastCalledWith({ status, limit: 25 });
    }
  });

  it('shows the unusable-delivery count in red above zero', async () => {
    mocks.admin.getPaymentsAdminState.mockResolvedValue(stateFixture({ counts: { unusable_deliveries_24h: 2 } }));
    await renderPanel();
    expect(redLines()).toContain('adminCardUnusable: 2');
  });
});

describe('CardPaymentsAttention (the console home)', () => {
  it('says nothing when nothing needs a person', async () => {
    await render(<CardPaymentsAttention href="/?tab=credits" />);
    expect(host.innerHTML).toBe('');
  });

  it('says nothing when the caller may not read it or it cannot be read: a home page never grows an error', async () => {
    mocks.admin.getPaymentsAdminState.mockRejectedValue(new Error('forbidden'));
    await render(<CardPaymentsAttention href="/?tab=credits" />);
    expect(host.innerHTML).toBe('');
  });

  it('lists each problem as red text with a link to the panel', async () => {
    mocks.admin.getPaymentsAdminState.mockResolvedValue(stateFixture({
      provider: { status: 'down', code: 'auth_error', webhook_active: false },
      counts: { review: 2, failed_events: 1, unknown_refunds: 1 },
      ages: { oldest_paid_unconfirmed_minutes: 90, oldest_review_minutes: 10 },
    }));
    await render(<CardPaymentsAttention href="/?tab=credits" />);
    expect(redLines()).toEqual([
      'adminCardHealth: auth_error',
      'adminCardWebhookInactive',
      'adminCardNeedsReview: 2',
      'adminCardEvents · adminCardEventStatusFailed: 1',
      'adminCardUnknownRefunds: 1',
      expect.stringContaining('adminCardOldestPaid'),
    ]);
    expect(host.querySelector('[role="alert"]')).not.toBeNull();
    expect(host.querySelector('a')?.getAttribute('href')).toBe('/?tab=credits');
    expect(host.innerHTML).not.toMatch(/bg-(error|red)|dash-chip--bad/);
  });

  it('does not list a count that is zero or an age that is not late', async () => {
    mocks.admin.getPaymentsAdminState.mockResolvedValue(stateFixture({ counts: { review: 1 }, ages: { oldest_paid_unconfirmed_minutes: 30, oldest_review_minutes: 100 } }));
    await render(<CardPaymentsAttention href="/x" />);
    expect(redLines()).toEqual(['adminCardNeedsReview: 1']);
  });
});

describe('StaffHome shows the red counts to whoever may moderate', () => {
  async function renderHome(canModerate: boolean) {
    mocks.fin.getMyFinancialAccess.mockResolvedValue({ canView: true, canManage: false, isCeo: false, canModerate });
    mocks.fin.getMyOpenShift.mockResolvedValue(null);
    mocks.fin.getMyRecentShifts.mockResolvedValue([]);
    mocks.fin.getMyPerformance.mockResolvedValue({ approvals_count: 0, revenue_usd: 0 });
    mocks.fin.getPendingApprovalModules.mockResolvedValue([]);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await act(async () => root.render(
      <QueryClientProvider client={client}><MemoryRouter><StaffHome approvalsHref="/?tab=postapprovals" /></MemoryRouter></QueryClientProvider>,
    ));
    for (let i = 0; i < 6; i += 1) await flush();
  }

  it('puts the card first, in red, with a link to the Credits section', async () => {
    mocks.admin.getPaymentsAdminState.mockResolvedValue(stateFixture({ counts: { review: 3 } }));
    await renderHome(true);
    expect(redLines()).toContain('adminCardNeedsReview: 3');
    expect(host.querySelector('a[href="/?tab=credits"]')).not.toBeNull();
    const grid = host.querySelector('.dash-grid');
    expect(grid?.firstElementChild?.textContent).toContain('adminCardTab');
  });

  it('has no card when everything is quiet', async () => {
    await renderHome(true);
    expect(mocks.admin.getPaymentsAdminState).toHaveBeenCalledTimes(1);
    expect(text()).not.toContain('adminCardTab');
  });

  it('does not ask at all for someone who does not moderate', async () => {
    await renderHome(false);
    expect(mocks.admin.getPaymentsAdminState).not.toHaveBeenCalled();
    expect(text()).not.toContain('adminCardTab');
  });
});

describe('rules of the codebase', () => {
  const source = readSource('src/components/AdminCardPayments.tsx');

  it('is built on the console security gate with the card_payments code', () => {
    expect(source).toContain("import { SecurityCodeGate } from './console/SecurityCodeGate';");
    expect(source).toContain("const SECURITY_KEY = 'card_payments';");
    expect(source).not.toMatch(/type=["']password["']/);
  });

  it('calls Worker routes only: no literal supabase table or rpc call, no direct fetch', () => {
    expect(source).not.toMatch(/supabase\s*\.\s*(from|rpc)\s*\(/);
    expect(source).not.toMatch(/\bfetch\s*\(/);
    expect(source).not.toContain('lib/supabase');
  });

  it('never polls or refetches on focus', () => {
    expect(source).not.toMatch(/setInterval|refetchInterval|refetchOnWindowFocus|useQuery/);
  });

  it('draws errors as red text and never with a fill, yellow, gradient or glow', () => {
    expect(source).not.toMatch(/bg-(error|red|danger|warning)|dash-chip--bad|dash-bad|amber|yellow|gradient|glow|shadow-\[/);
    expect(source).toContain('text-error');
  });
});
