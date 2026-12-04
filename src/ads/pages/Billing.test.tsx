// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdsMethodsResponse, ConfirmResponse, CheckoutState } from '../../lib/paymentContract';
import { readPendingCheckout, rememberPendingCheckout } from '../../lib/paymentReturn';
import type { SettleOptions } from '../../lib/paymentSettle';

const mocks = vi.hoisted(() => ({
  getBillingMethods: vi.fn(),
  startDeposit: vi.fn(),
  confirmDeposit: vi.fn(),
  requestManualDeposit: vi.fn(),
  cancelManualDeposit: vi.fn(),
  adminConfirmManualDeposit: vi.fn(),
  adminRejectManualDeposit: vi.fn(),
  captureManualDepositEvidence: vi.fn(async () => undefined),
  adminTransferEvidence: vi.fn(async () => [] as unknown[]),
  navigateToCheckout: vi.fn(),
  navigateToTrustedOrigin: vi.fn(),
  reload: vi.fn(),
  rpcData: {} as Record<string, unknown>,
  ads: { account: { id: 'acc-1', currency: 'EUR' }, bootstrap: null as unknown, summary: null },
}));

vi.mock('../api', async () => ({
  ...(await vi.importActual<typeof import('../api')>('../api')),
  getBillingMethods: mocks.getBillingMethods,
  startDeposit: mocks.startDeposit,
  confirmDeposit: mocks.confirmDeposit,
  requestManualDeposit: mocks.requestManualDeposit,
  cancelManualDeposit: mocks.cancelManualDeposit,
  adminConfirmManualDeposit: mocks.adminConfirmManualDeposit,
  adminRejectManualDeposit: mocks.adminRejectManualDeposit,
  captureManualDepositEvidence: mocks.captureManualDepositEvidence,
  adminTransferEvidence: mocks.adminTransferEvidence,
}));
vi.mock('../AdsContext', () => ({
  useAds: () => ({ account: mocks.ads.account, can: () => true, summary: mocks.ads.summary, bootstrap: mocks.ads.bootstrap }),
  useRpc: (name: string, args: unknown) => ({ data: args ? mocks.rpcData[name] ?? null : null, error: null, loading: false, reload: mocks.reload }),
}));
vi.mock('../AdsManagerShell', () => ({ useCrumb: () => {} }));
vi.mock('../../lib/navigateToCheckout', () => ({ navigateToCheckout: mocks.navigateToCheckout }));
vi.mock('../../lib/adsHandoff', async () => ({
  ...(await vi.importActual<typeof import('../../lib/adsHandoff')>('../../lib/adsHandoff')),
  navigateToTrustedOrigin: mocks.navigateToTrustedOrigin,
}));
// One attempt, so a test never waits the real 3, 8, 16, 29 and 45 seconds.
vi.mock('../../lib/paymentSettle', async () => {
  const actual = await vi.importActual<typeof import('../../lib/paymentSettle')>('../../lib/paymentSettle');
  return { ...actual, settleCheckout: (options: SettleOptions) => actual.settleCheckout({ ...options, offsetsMs: [0] }) };
});

import { AdsApiError } from '../api';
import { Admin } from './Admin';
import { AddFundsDialog, Billing } from './Billing';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const CHECKOUT_ID = '3f2b8c1e-9d4a-4b6e-8f10-2a5c7d9e1b34';
const CHECKOUT_URL = 'https://checkout.handypay.me/pay/abc';

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeAll(async () => {
  const [{ setActiveAdsLanguage }, { default: en }] = await Promise.all([import('../i18n/runtime'), import('../i18n/en')]);
  setActiveAdsLanguage('en', en);
});

beforeEach(() => {
  for (const mock of Object.values(mocks)) if (typeof mock === 'function' && 'mockReset' in mock) mock.mockReset();
  mocks.rpcData = {};
  mocks.ads.bootstrap = null;
  mocks.navigateToCheckout.mockReturnValue(true);
  sessionStorage.clear();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); });

const methods = (card: boolean, manual: boolean): AdsMethodsResponse => ({
  account_id: 'acc-1', card: { open: card, currency: card ? 'usd' : null }, manual: { open: manual }, min_cents: 2000, max_cents: 1000000,
});
const confirmation = (state: CheckoutState): ConfirmResponse => ({
  settled: state === 'completed',
  checkout: { id: CHECKOUT_ID, purpose: 'ad_deposit', state, amount_minor: 10000, currency: 'usd', completed_at: null, failure_code: null, superseded_request: false },
});

async function tick(times = 4) {
  for (let i = 0; i < times; i += 1) await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
}
async function click(element: Element | null | undefined) {
  expect(element, 'element to click').toBeTruthy();
  await act(async () => { (element as HTMLElement).click(); });
  await tick();
}
async function typeInto(element: Element | null, value: string) {
  expect(element, 'field to type into').toBeTruthy();
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  await act(async () => {
    setter.call(element, value);
    (element as HTMLElement).dispatchEvent(new Event('input', { bubbles: true }));
  });
}
const buttons = () => [...host.querySelectorAll('button')];
const buttonNamed = (name: string) => buttons().find((button) => button.textContent?.trim() === name);
const text = () => host.textContent ?? '';
const alerts = () => [...host.querySelectorAll('[role="alert"]')].map((node) => node.textContent ?? '');
const radios = () => [...host.querySelectorAll<HTMLInputElement>('input[type="radio"]')];

function LocationProbe() {
  return <span data-testid="search">{useLocation().search}</span>;
}
const search = () => host.querySelector('[data-testid="search"]')?.textContent;

async function renderDialog(answer: AdsMethodsResponse | null, onRequested = vi.fn()) {
  mocks.getBillingMethods.mockResolvedValue(answer);
  await act(async () => root.render(
    <MemoryRouter><AddFundsDialog open onClose={() => {}} accountId="acc-1" currency="EUR" min={2000} max={1000000} onRequested={onRequested} /></MemoryRouter>,
  ));
  await tick();
  return onRequested;
}

describe('Add funds, both ways closed (today, and the Ads accounts that stay in EUR)', () => {
  it.each([
    ['no answer at all (an older server, any failure)', null],
    ['an answer that closes both', methods(false, false)],
  ])('shows the honest note and no way to pay: %s', async (_, answer) => {
    await renderDialog(answer);
    expect(text()).toContain('Adding funds is not available yet. Contact support if you need to add funds.');
    expect(buttonNamed('Continue to payment')).toBeUndefined();
    expect(buttonNamed('Request bank transfer')).toBeUndefined();
    expect(radios()).toHaveLength(0);
    expect(host.querySelector('#deposit-amount')).toBeNull();
    expect(mocks.startDeposit).not.toHaveBeenCalled();
    expect(mocks.requestManualDeposit).not.toHaveBeenCalled();
  });

  it('shows no note while it is still asking, and the way to pay stays out of reach until it knows', async () => {
    mocks.getBillingMethods.mockReturnValue(new Promise(() => {}));
    await act(async () => root.render(<MemoryRouter><AddFundsDialog open onClose={() => {}} accountId="acc-1" currency="EUR" min={2000} max={1000000} /></MemoryRouter>));
    await tick();
    expect(text()).not.toContain('Adding funds is not available yet');
    expect(buttonNamed('Continue to payment')?.disabled).toBe(true);
  });

  it('never offers a way the answer did not say is open (a malformed flag is closed)', async () => {
    const malformed = { ...methods(false, false), card: { open: 'yes', currency: 'usd' } } as unknown as AdsMethodsResponse;
    await renderDialog(malformed);
    expect(radios()).toHaveLength(0);
    expect(text()).toContain('Adding funds is not available yet');
  });
});

describe('Add funds, only the bank transfer open', () => {
  it('offers the bank transfer alone, with its promise and without mentioning the card', async () => {
    await renderDialog(methods(false, true));
    expect(radios().map((radio) => radio.value)).toEqual(['manual']);
    expect(radios()[0].checked).toBe(true);
    expect(text()).toContain('We confirm it once your transfer arrives, which may take up to 3 days.');
    expect(text()).not.toContain('Pay by card');
    expect(text()).not.toContain('secure payment page');
  });

  it('registers a request, shows its reference and where the bank details arrive, and never starts a card payment', async () => {
    mocks.requestManualDeposit.mockResolvedValue({ id: 'dep-1', reference: 'HA-AB12CD-ANA-LOPES-20261106153045', amount_cents: 10000, currency: 'EUR', status: 'PENDING', created_at: '2026-11-01T10:00:00Z' });
    const onRequested = await renderDialog(methods(false, true));
    await click(buttonNamed('Request bank transfer'));
    expect(mocks.requestManualDeposit).toHaveBeenCalledWith('acc-1', 10000);
    // The location and the selfie are recorded first (20261106170400), so the HA- reference can carry them.
    expect(mocks.captureManualDepositEvidence).toHaveBeenCalledTimes(1);
    expect(mocks.captureManualDepositEvidence.mock.invocationCallOrder[0]).toBeLessThan(mocks.requestManualDeposit.mock.invocationCallOrder[0]);
    expect(mocks.startDeposit).not.toHaveBeenCalled();
    expect(onRequested).toHaveBeenCalledTimes(1);
    expect(text()).toContain('Request registered. Reference HA-AB12CD-ANA-LOPES-20261106153045.');
    expect(text()).toContain('write the reference HA-AB12CD-ANA-LOPES-20261106153045 in the transfer');
    expect(text()).toContain('up to 3 days');
    await click(buttonNamed('Open HIMMIH TRIP messages'));
    expect(mocks.navigateToTrustedOrigin).toHaveBeenCalledWith('https://immitrip.com/messages?type=admin');
  });

  it('says in red, with the server message translated, why a request was refused', async () => {
    mocks.requestManualDeposit.mockRejectedValue(new AdsApiError(400, 'Too many pending bank transfer requests.'));
    await renderDialog(methods(false, true));
    await click(buttonNamed('Request bank transfer'));
    expect(alerts()).toEqual(['Too many pending bank transfer requests.']);
    expect(buttonNamed('Request bank transfer')?.disabled).toBe(false);
  });

  it('checks the amount against the limits before asking the server', async () => {
    await renderDialog(methods(false, true));
    await typeInto(host.querySelector('#deposit-amount'), '5');
    await click(buttonNamed('Request bank transfer'));
    expect(alerts()[0]).toContain('Enter an amount between');
    expect(mocks.requestManualDeposit).not.toHaveBeenCalled();
  });
});

describe('Add funds, both ways open', () => {
  it('shows both options together with the owner promises, the card checked first', async () => {
    await renderDialog(methods(true, true));
    expect(radios().map((radio) => [radio.value, radio.checked])).toEqual([['card', true], ['manual', false]]);
    expect(text()).toContain('Faster: your balance updates automatically as soon as the payment is confirmed.');
    expect(text()).toContain('We confirm it once your transfer arrives, which may take up to 3 days.');
    expect(text()).toContain('HIMMIH TRIP never receives card numbers or security codes');
  });

  it('switches to the bank transfer: its button, no card note, and the request goes through the bank-transfer route', async () => {
    mocks.requestManualDeposit.mockResolvedValue({ id: 'dep-1', reference: 'HA-AB12CD-ANA-LOPES-20261106153045', amount_cents: 10000, currency: 'EUR', status: 'PENDING' });
    await renderDialog(methods(true, true));
    await click(radios()[1]);
    expect(text()).not.toContain('HIMMIH TRIP never receives card numbers');
    expect(buttonNamed('Continue to payment')).toBeUndefined();
    await click(buttonNamed('Request bank transfer'));
    expect(mocks.requestManualDeposit).toHaveBeenCalledTimes(1);
    expect(mocks.startDeposit).not.toHaveBeenCalled();
  });

  it('starts the card payment, remembers OUR checkout id, and leaves only through the checkout guard', async () => {
    mocks.startDeposit.mockResolvedValue({ url: CHECKOUT_URL, checkout_id: CHECKOUT_ID, reused: false, mode: 'hosted' });
    await renderDialog(methods(true, true));
    await click(buttonNamed('Continue to payment'));
    expect(mocks.startDeposit).toHaveBeenCalledWith('acc-1', 10000);
    expect(mocks.navigateToCheckout).toHaveBeenCalledWith(CHECKOUT_URL);
    expect(readPendingCheckout()).toMatchObject({ checkoutId: CHECKOUT_ID, purpose: 'ad_deposit' });
    // The page is leaving: the dialog stays busy so nothing can start a second payment.
    expect(buttonNamed('Opening secure payment…')?.disabled).toBe(true);
    expect(radios().every((radio) => radio.disabled || radio.closest('fieldset')?.disabled)).toBe(true);
  });

  it('lets a second Enter or tap start nothing while the first is in flight', async () => {
    let finish: (value: unknown) => void = () => {};
    mocks.startDeposit.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    await renderDialog(methods(true, true));
    const form = host.querySelector('form')!;
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await tick();
    expect(mocks.startDeposit).toHaveBeenCalledTimes(1);
    await act(async () => finish({ url: CHECKOUT_URL, checkout_id: CHECKOUT_ID, reused: false, mode: 'hosted' }));
  });

  it('refuses a checkout address the guard refuses: red text, the entry forgotten, every control usable again', async () => {
    mocks.startDeposit.mockResolvedValue({ url: 'https://evil.example/pay', checkout_id: CHECKOUT_ID, reused: false, mode: 'hosted' });
    mocks.navigateToCheckout.mockReturnValue(false);
    await renderDialog(methods(true, true));
    await click(buttonNamed('Continue to payment'));
    expect(alerts()).toEqual(['The payment page could not be opened.']);
    expect(readPendingCheckout()).toBeNull();
    expect(buttonNamed('Continue to payment')?.disabled).toBe(false);
  });

  it('shows the translated server refusal in red and keeps the bank transfer usable', async () => {
    mocks.startDeposit.mockRejectedValue(new AdsApiError(409, 'Card payment is not available for this account.', 'card_unavailable'));
    await renderDialog(methods(true, true));
    await click(buttonNamed('Continue to payment'));
    expect(alerts()).toEqual(['Card payment is not available for this account.']);
    expect(mocks.navigateToCheckout).not.toHaveBeenCalled();
    expect(radios()[1].disabled).toBe(false);
  });

  it('clears the busy state when the page comes back from the payment page through the back-forward cache', async () => {
    mocks.startDeposit.mockResolvedValue({ url: CHECKOUT_URL, checkout_id: CHECKOUT_ID, reused: false, mode: 'hosted' });
    await renderDialog(methods(true, true));
    await click(buttonNamed('Continue to payment'));
    expect(buttonNamed('Opening secure payment…')?.disabled).toBe(true);
    await act(async () => { window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true })); });
    expect(buttonNamed('Continue to payment')?.disabled).toBe(false);
    expect(readPendingCheckout()).toBeNull();
  });
});

const LEDGER = {
  ledger: { available_cents: 0, reserved_cents: 0, spent_cents: 0, deposited_cents: 0, currency: 'EUR' },
  entries: [], payments: [], limits: { min_deposit_cents: 2000, max_deposit_cents: 1000000 },
};

async function renderBilling(entry: string) {
  mocks.rpcData.ads_billing_overview = LEDGER;
  mocks.getBillingMethods.mockResolvedValue(null);
  await act(async () => root.render(<MemoryRouter initialEntries={[entry]}><Billing /><LocationProbe /></MemoryRouter>));
  await tick();
}

describe('Billing, coming back from the payment page', () => {
  const RETURN = `/billing?payment=return&checkout=${CHECKOUT_ID}`;

  it('asks the server about OUR checkout id and tells a confirmed payment, reloading the balances and cleaning the address', async () => {
    rememberPendingCheckout({ checkoutId: CHECKOUT_ID, purpose: 'ad_deposit' });
    mocks.confirmDeposit.mockResolvedValue(confirmation('completed'));
    await renderBilling(RETURN);
    expect(mocks.confirmDeposit).toHaveBeenCalledWith(CHECKOUT_ID);
    expect(text()).toContain('Payment confirmed. Your balance has been updated.');
    expect(mocks.reload).toHaveBeenCalled();
    expect(search()).toBe('');
    expect(readPendingCheckout()).toBeNull();
  });

  it('says it is still confirming after the attempts, conditionally, does not ask again on a reload, and leaves the page usable', async () => {
    rememberPendingCheckout({ checkoutId: CHECKOUT_ID, purpose: 'ad_deposit' });
    mocks.confirmDeposit.mockResolvedValue(confirmation('processing'));
    await renderBilling(RETURN);
    expect(text()).toContain('We are still waiting for the confirmation. If you completed the payment, nothing more is needed: your balance updates automatically once it is confirmed.');
    expect(alerts()).toEqual([]);
    expect(readPendingCheckout()).toBeNull();
    expect(search()).toBe('');
    expect(buttonNamed('Add funds')).toBeTruthy();
  });

  it('asks once and promises nothing for a stored checkout found without the return link (Back from the payment page)', async () => {
    rememberPendingCheckout({ checkoutId: CHECKOUT_ID, purpose: 'ad_deposit' });
    mocks.confirmDeposit.mockResolvedValue(confirmation('processing'));
    await renderBilling('/billing');
    expect(mocks.confirmDeposit).toHaveBeenCalledTimes(1);
    expect(text()).not.toContain('still waiting');
    expect(text()).not.toContain('Confirming your payment');
    expect(alerts()).toEqual([]);
    expect(readPendingCheckout()).toBeNull();
    act(() => root.unmount());
    root = createRoot(host);
    await renderBilling('/billing');
    expect(mocks.confirmDeposit).toHaveBeenCalledTimes(1);
  });

  it('tells a payment that did not arrive in red text, and an expired one without alarm', async () => {
    mocks.confirmDeposit.mockResolvedValue(confirmation('failed'));
    await renderBilling(RETURN);
    expect(alerts()).toEqual(['We have not received a payment for this. If you paid, your balance updates automatically once it arrives.']);
    act(() => root.unmount());
    root = createRoot(host);
    mocks.confirmDeposit.mockResolvedValue(confirmation('expired'));
    await renderBilling(RETURN);
    expect(alerts()).toEqual([]);
    expect(text()).toContain('We have not received a payment for this.');
  });

  it.each([
    ['review', 'We received your payment and our team is checking it.'],
    ['closed', 'Our team has handled this payment. If you have questions, contact support.'],
  ] as const)('tells the %s state in plain words', async (state, sentence) => {
    mocks.confirmDeposit.mockResolvedValue(confirmation(state));
    await renderBilling(RETURN);
    expect(text()).toContain(sentence);
    expect(alerts()).toEqual([]);
  });

  it('says a cancel without claiming anything about money, after one ask of the server', async () => {
    rememberPendingCheckout({ checkoutId: CHECKOUT_ID, purpose: 'ad_deposit' });
    mocks.confirmDeposit.mockResolvedValue(confirmation('processing'));
    await renderBilling(`/billing?payment=cancelled&checkout=${CHECKOUT_ID}`);
    expect(text()).toContain('Payment cancelled. If you did pay, your balance updates automatically once it is confirmed.');
    expect(mocks.confirmDeposit).toHaveBeenCalledTimes(1);
    expect(readPendingCheckout()).toBeNull();
    expect(search()).toBe('');
  });

  it('a cancel link for a deposit the server shows as paid is a confirmation, not a cancellation', async () => {
    mocks.confirmDeposit.mockResolvedValue(confirmation('completed'));
    await renderBilling(`/billing?payment=cancelled&checkout=${CHECKOUT_ID}`);
    expect(text()).toContain('Payment confirmed. Your balance has been updated.');
    expect(text()).not.toContain('Payment cancelled');
  });

  it('forgets a checkout the server does not know and says nothing about it', async () => {
    rememberPendingCheckout({ checkoutId: CHECKOUT_ID, purpose: 'ad_deposit' });
    mocks.confirmDeposit.mockRejectedValue(new AdsApiError(404, 'Not found.', 'not_found'));
    await renderBilling(RETURN);
    expect(text()).not.toContain('still waiting');
    expect(alerts()).toEqual([]);
    expect(readPendingCheckout()).toBeNull();
    expect(search()).toBe('');
  });

  it('asks nothing for a link whose checkout id is not a uuid, whatever else it says', async () => {
    await renderBilling('/billing?payment=return&checkout=cs_test_1&deposit=success');
    expect(mocks.confirmDeposit).not.toHaveBeenCalled();
    expect(text()).not.toContain('Payment confirmed');
  });

  it('resumes from the entry kept when the sign-in dropped the query, and from nothing otherwise', async () => {
    await renderBilling('/billing');
    expect(mocks.confirmDeposit).not.toHaveBeenCalled();
    act(() => root.unmount());
    root = createRoot(host);
    rememberPendingCheckout({ checkoutId: CHECKOUT_ID, purpose: 'ad_deposit' });
    mocks.confirmDeposit.mockResolvedValue(confirmation('completed'));
    await renderBilling('/billing');
    expect(mocks.confirmDeposit).toHaveBeenCalledWith(CHECKOUT_ID);
    expect(text()).toContain('Payment confirmed');
  });
});

describe('Billing, the bank-transfer list', () => {
  const ROW = { id: 'dep-1', reference: 'HA-AB12CD-ANA-LOPES-20261106153045', amount_cents: 25000, currency: 'EUR', status: 'PENDING', created_at: '2026-11-01T10:00:00Z' };

  it('shows nothing at all while there are no requests, so today\'s page does not change', async () => {
    await renderBilling('/billing');
    expect(text()).not.toContain('Bank transfers');
  });

  it('lists the requests with their status and offers Cancel on a waiting one only', async () => {
    mocks.rpcData.ads_list_manual_deposits = [ROW, { ...ROW, id: 'dep-2', reference: 'HA-000002-ANA-LOPES-20261106153045', status: 'CONFIRMED' }];
    await renderBilling('/billing');
    expect(text()).toContain('Bank transfers');
    expect(text()).toContain('HA-AB12CD-ANA-LOPES-20261106153045');
    expect(text()).toContain('Waiting for transfer');
    expect(text()).toContain('Confirmed');
    expect(buttons().filter((button) => button.textContent === 'Cancel request')).toHaveLength(1);
  });

  it('cancels a waiting request and reloads the list', async () => {
    mocks.rpcData.ads_list_manual_deposits = [ROW];
    mocks.cancelManualDeposit.mockResolvedValue(undefined);
    await renderBilling('/billing');
    mocks.reload.mockClear();
    await click(buttonNamed('Cancel request'));
    expect(mocks.cancelManualDeposit).toHaveBeenCalledWith('dep-1');
    expect(mocks.reload).toHaveBeenCalled();
  });

  it('shows a refused cancel in red', async () => {
    mocks.rpcData.ads_list_manual_deposits = [ROW];
    mocks.cancelManualDeposit.mockRejectedValue(new AdsApiError(400, 'Bank transfer request already handled.'));
    await renderBilling('/billing');
    await click(buttonNamed('Cancel request'));
    expect(alerts()).toEqual(['Bank transfer request already handled.']);
  });
});

const TRANSFER = {
  id: 'dep-1', reference: 'HA-AB12CD-ANA-LOPES-20261106153045', amount_cents: 10000, currency: 'EUR', status: 'PENDING', created_at: '2026-11-01T10:00:00Z',
  account_name: 'Acme Ltd', requester_name: 'Ana', received_cents: null, payment_claim_id: null,
};
const CLAIM = '9b2f6c1e-1d4a-4b6e-8f10-2a5c7d9e1b99';

/** The transfers queue opens its first row (the money form is inside it) unless `collapsed` asks to see it as it loads. */
async function renderAdmin(entry: string, isAdmin = true, transfers: { items: unknown[]; pending_total: number } = { items: [TRANSFER], pending_total: 1 }, { collapsed = false } = {}) {
  mocks.ads.bootstrap = { access: { is_staff: true, is_ads_admin: isAdmin }, config: { settings: {} } };
  mocks.rpcData.ads_admin_queue = { campaigns: [], verifications: [], billing_cases: [], ad_reports: [] };
  mocks.rpcData.ads_admin_list_manual_deposits = transfers;
  await act(async () => root.render(<MemoryRouter initialEntries={[entry]}><Admin /></MemoryRouter>));
  await tick();
  const toggle = host.querySelector('button.te-item-toggle') as HTMLButtonElement | null;
  if (toggle && !collapsed) {
    await act(async () => { toggle.click(); });
    await tick();
  }
}
const field = (name: string) => host.querySelector(`#tr-${name}-dep-1`);

describe('Admin, the bank-transfer queue', () => {
  it('tells the overview how many transfers wait, and the tab lists them with the sender and the reference', async () => {
    await renderAdmin('/admin');
    expect(text()).toContain('1 bank transfer waiting');
    act(() => root.unmount());
    root = createRoot(host);
    await renderAdmin('/admin?section=transfers');
    expect(text()).toContain('Acme Ltd');
    expect(text()).toContain('Ana');
    expect(text()).toContain('HA-AB12CD-ANA-LOPES-20261106153045');
  });

  it('shows the transfer evidence of each request: the moment and place from the reference, and what is missing', async () => {
    const stamped = { ...TRANSFER, reference: 'HA-AB12CD-ANA-LOPES-20261106153045S088383E0132344' };
    await renderAdmin('/admin?section=transfers', true, { items: [stamped], pending_total: 1 }, { collapsed: true });
    await tick();
    expect(mocks.adminTransferEvidence).toHaveBeenCalledWith([stamped.reference]);
    // A compact row: the chips say what there is; the panel comes when the row is opened.
    const toggle = host.querySelector('button.te-item-toggle') as HTMLButtonElement;
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(host.querySelector('[data-testid="chip-location"]')?.textContent).toContain('✓');
    expect(host.querySelector('[data-testid="chip-selfie"]')?.textContent).toContain('—');
    expect(host.querySelector('[data-testid="transfer-evidence"]')).toBeNull();
    await click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    const panel = host.querySelector('[data-testid="transfer-evidence"]');
    expect(panel?.textContent).toContain('Transfer evidence');
    expect(panel?.textContent).toContain('-8.8383, 13.2344');
    expect(panel?.textContent).toContain('No selfie');
    const map = panel?.querySelector('[data-testid="evidence-map"]') as HTMLAnchorElement;
    const url = 'https://www.openstreetmap.org/?mlat=-8.8383&mlon=13.2344#map=17/-8.8383/13.2344';
    expect(map.getAttribute('href')).toBe(url);
    expect(map.getAttribute('target')).toBe('_blank');
    expect(map.getAttribute('rel')).toBe('noopener noreferrer');
    // "View on map" opens the map at the recorded point (lib/openSafeExternalUrl.ts: a new tab with no opener).
    const opened: unknown[][] = [];
    vi.stubGlobal('open', (...args: unknown[]) => { opened.push(args); return {}; });
    act(() => map.click());
    expect(opened).toEqual([[url, '_blank', 'noopener,noreferrer']]);
    vi.unstubAllGlobals();
  });

  it('keeps the form to staff who may move money', async () => {
    await renderAdmin('/admin?section=transfers', false);
    expect(text()).toContain('HA-AB12CD-ANA-LOPES-20261106153045');
    expect(buttonNamed('Add funds')).toBeUndefined();
    // Only the search: no field of the money form.
    expect(host.querySelector('input:not([type=search]), textarea')).toBeNull();
  });

  it('finds a transfer by part of its reference as the bank statement writes it, or by who sent it', async () => {
    const other = { ...TRANSFER, id: 'dep-2', reference: 'HA-9Z8Y7X-RUI-COSTA-20261106153045', account_name: 'Beta SA', requester_name: 'Rui' };
    await renderAdmin('/admin?section=transfers', true, { items: [TRANSFER, other], pending_total: 2 });
    const search = host.querySelector('input[type=search]');
    await typeInto(search, 'ab12cd ana');
    expect(text()).not.toContain('Beta SA');
    await typeInto(search, 'ha-ab12cd-ana-lopes');
    expect(text()).toContain('Acme Ltd');
    expect(text()).not.toContain('Beta SA');
    await typeInto(search, 'Rui');
    expect(text()).toContain('Beta SA');
    expect(text()).not.toContain('Acme Ltd');
    await typeInto(search, 'nobody');
    expect(text()).toContain('Nothing matches this search');
  });

  it('adds the funds for what was verified, with a key made on this screen, and reloads the queue', async () => {
    mocks.adminConfirmManualDeposit.mockResolvedValue({ ok: true, replayed: false });
    await renderAdmin('/admin?section=transfers');
    expect((field('received') as HTMLInputElement).value).toBe('100');
    expect((field('currency') as HTMLInputElement).value).toBe('EUR');
    await typeInto(field('payer'), ' Ana Lopes 1234 ');
    await click(buttonNamed('Add funds'));
    expect(mocks.adminConfirmManualDeposit).toHaveBeenCalledWith({
      depositId: 'dep-1', idempotencyKey: expect.stringMatching(/^[A-Za-z0-9_-]{16,64}$/), receivedCents: 10000, receivedCurrency: 'EUR',
      payerReference: 'Ana Lopes 1234', paymentClaimId: undefined, note: undefined,
    });
    expect(text()).toContain('Funds added.');
    expect(mocks.reload).toHaveBeenCalled();
  });

  it('sends the amount that arrived, the claim and the note it was given', async () => {
    mocks.adminConfirmManualDeposit.mockResolvedValue({ ok: true, replayed: false });
    await renderAdmin('/admin?section=transfers');
    await typeInto(field('received'), '99,50');
    await typeInto(field('currency'), 'eur');
    await typeInto(field('payer'), 'Ana 1234');
    await typeInto(field('claim'), ` ${CLAIM} `);
    await typeInto(field('note'), 'checked in the statement');
    await click(buttonNamed('Add funds'));
    expect(mocks.adminConfirmManualDeposit).toHaveBeenCalledWith(expect.objectContaining({
      receivedCents: 9950, receivedCurrency: 'EUR', paymentClaimId: CLAIM, note: 'checked in the statement',
    }));
  });

  it.each([
    ['no payer', { payer: '' }],
    ['more than was requested', { payer: 'Ana', received: '100.01' }],
    ['nothing received', { payer: 'Ana', received: '0' }],
    ['not an amount', { payer: 'Ana', received: 'abc' }],
    ['a currency that is not three letters', { payer: 'Ana', currency: 'EU' }],
    ['a claim id that is not a uuid', { payer: 'Ana', claim: 'claim-1' }],
  ])('asks again, in red, and sends nothing: %s', async (_, values: Record<string, string>) => {
    await renderAdmin('/admin?section=transfers');
    for (const [name, value] of Object.entries(values)) await typeInto(field(name), value);
    await click(buttonNamed('Add funds'));
    expect(alerts()).toHaveLength(1);
    expect(alerts()[0]).toContain('Check the amount received');
    expect(mocks.adminConfirmManualDeposit).not.toHaveBeenCalled();
  });

  it('retries a failed confirmation with the same key, so a lost answer can never add the funds twice', async () => {
    mocks.adminConfirmManualDeposit
      .mockRejectedValueOnce(new Error('A verified bank claim is required for this amount.'))
      .mockResolvedValueOnce({ ok: true, replayed: false });
    await renderAdmin('/admin?section=transfers');
    await typeInto(field('payer'), 'Ana 1234');
    await click(buttonNamed('Add funds'));
    expect(alerts()).toEqual(['A verified bank claim is required for this amount.']);
    await typeInto(field('claim'), CLAIM);
    await click(buttonNamed('Add funds'));
    const [first, second] = mocks.adminConfirmManualDeposit.mock.calls.map(([input]) => input);
    expect(second.idempotencyKey).toBe(first.idempotencyKey);
    expect(second.paymentClaimId).toBe(CLAIM);
  });

  it('rejects only with a note of at least five characters', async () => {
    mocks.adminRejectManualDeposit.mockResolvedValue(undefined);
    await renderAdmin('/admin?section=transfers');
    expect(buttonNamed('Reject')?.disabled).toBe(true);
    await typeInto(field('note'), 'abcd');
    expect(buttonNamed('Reject')?.disabled).toBe(true);
    await typeInto(field('note'), ' no transfer found ');
    await click(buttonNamed('Reject'));
    expect(mocks.adminRejectManualDeposit).toHaveBeenCalledWith('dep-1', 'no transfer found');
    expect(text()).toContain('Request rejected.');
  });

  it('says nothing waits when the list is empty, and the overview stays as it is today', async () => {
    await renderAdmin('/admin?section=transfers', true, { items: [], pending_total: 0 });
    expect(text()).toContain('No bank transfers waiting');
    act(() => root.unmount());
    root = createRoot(host);
    await renderAdmin('/admin', true, { items: [], pending_total: 0 });
    expect(text()).not.toMatch(/bank transfers? waiting/);
  });
});

describe('the Ads client for deposits', () => {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const answer = (status: number, body: unknown) => vi.fn(async (url: string, init: RequestInit) => {
    calls.push({ url: String(url), init });
    return Response.json(body, { status });
  });
  afterEach(() => { vi.unstubAllGlobals(); calls.length = 0; });
  const client = () => vi.importActual<typeof import('../api')>('../api');

  it('reads the methods of one account with a GET, and takes any failure or odd shape as "both closed"', async () => {
    const { getBillingMethods } = await client();
    vi.stubGlobal('fetch', answer(200, { data: methods(true, true) }));
    expect(await getBillingMethods('acc 1')).toEqual(methods(true, true));
    expect(calls[0].url).toBe('/api/ads/billing/methods?account_id=acc+1');
    expect(calls[0].init.method).toBe('GET');
    vi.stubGlobal('fetch', answer(500, { error: 'Server error.' }));
    expect(await getBillingMethods('acc-1')).toBeNull();
    vi.stubGlobal('fetch', answer(200, { data: { card: { open: true } } }));
    expect(await getBillingMethods('acc-1')).toBeNull();
    vi.stubGlobal('fetch', answer(200, { data: null }));
    expect(await getBillingMethods('acc-1')).toBeNull();
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline'); }));
    expect(await getBillingMethods('acc-1')).toBeNull();
  });

  it('carries the payment error code on the error, from a closed list, never from the text', async () => {
    const { confirmDeposit } = await client();
    vi.stubGlobal('fetch', answer(404, { error: 'Not found.', code: 'not_found' }));
    await expect(confirmDeposit(CHECKOUT_ID)).rejects.toMatchObject({ status: 404, code: 'not_found' });
    expect(calls[0].url).toBe('/api/ads/billing/confirm');
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ checkout_id: CHECKOUT_ID });
    vi.stubGlobal('fetch', answer(404, { error: 'Not found.', code: 'something_else' }));
    await expect(confirmDeposit(CHECKOUT_ID)).rejects.toMatchObject({ status: 404, code: undefined });
  });

  it('starts a card deposit with the account and the amount, and returns OUR checkout id with the url', async () => {
    const { startDeposit } = await client();
    vi.stubGlobal('fetch', answer(200, { data: { url: CHECKOUT_URL, checkout_id: CHECKOUT_ID, reused: false } }));
    expect(await startDeposit('acc-1', 12345)).toEqual({ url: CHECKOUT_URL, checkout_id: CHECKOUT_ID, reused: false });
    expect(calls[0].url).toBe('/api/ads/billing/deposit');
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ account_id: 'acc-1', amount_cents: 12345 });
  });

  it('calls the bank-transfer functions with their p_ parameters, an absent note and claim as null', async () => {
    const { requestManualDeposit, cancelManualDeposit, adminConfirmManualDeposit, adminRejectManualDeposit } = await client();
    vi.stubGlobal('fetch', answer(200, { data: { ok: true, replayed: false } }));
    await requestManualDeposit('acc-1', 5000);
    await cancelManualDeposit('dep-1');
    await adminConfirmManualDeposit({ depositId: 'dep-1', idempotencyKey: 'k'.repeat(20), receivedCents: 5000, receivedCurrency: 'EUR', payerReference: 'Ana 1234' });
    await adminRejectManualDeposit('dep-1', 'no transfer found');
    expect(calls.map((call) => call.url)).toEqual([
      '/api/ads/rpc/ads_request_manual_deposit', '/api/ads/rpc/ads_cancel_manual_deposit',
      '/api/ads/rpc/ads_admin_confirm_manual_deposit', '/api/ads/rpc/ads_admin_reject_manual_deposit',
    ]);
    expect(calls.map((call) => JSON.parse(String(call.init.body)))).toEqual([
      { p_account_id: 'acc-1', p_amount_cents: 5000, p_note: null },
      { p_deposit_id: 'dep-1' },
      { p_deposit_id: 'dep-1', p_idempotency_key: 'k'.repeat(20), p_received_cents: 5000, p_received_currency: 'EUR', p_payer_reference: 'Ana 1234', p_payment_claim_id: null, p_note: null },
      { p_deposit_id: 'dep-1', p_note: 'no transfer found' },
    ]);
  });
});
