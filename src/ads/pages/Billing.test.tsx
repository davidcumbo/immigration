// @vitest-environment jsdom
/**
 * Adding funds by bank transfer on HIMMIH Ads (20261106150100): the card stays exactly as it was until
 * HIMMIH switches transfers on; then the advertiser can ask for a transfer, sees its HA- reference and
 * the steps, can withdraw it while it waits, and reads what became of each one.
 */
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const state = vi.hoisted(() => ({
  billing: null as unknown,
  settings: {} as Record<string, unknown>,
  calls: [] as Array<[string, Record<string, unknown>]>,
  result: null as unknown,
  reloads: 0,
}));

vi.mock('../AdsContext', () => ({
  useAds: () => ({
    account: { id: 'acc-1', name: 'Viagens Atlântico', currency: 'EUR' },
    can: () => true,
    summary: null,
    bootstrap: { config: { settings: state.settings } },
  }),
  useRpc: () => ({ data: state.billing, error: null, loading: false, reload: () => { state.reloads += 1; } }),
}));
vi.mock('../AdsManagerShell', () => ({ useCrumb: () => undefined }));
vi.mock('../api', () => ({
  rpc: async (name: string, args: Record<string, unknown>) => { state.calls.push([name, args]); return state.result; },
  startDeposit: vi.fn(),
}));
vi.mock('../i18n', () => ({
  useAdsT: () => ({
    language: 'en', locale: 'en-GB', setLanguage: () => undefined, tn: (key: string) => key,
    t: (key: string, vars?: Record<string, unknown>) => (vars ? `${key}(${Object.values(vars).join('|')})` : key),
  }),
}));

import { Billing } from './Billing';

const deposit = (extra: Record<string, unknown> = {}) => ({
  id: 'dep-1', reference: 'HA-1A2B3C4D', amount_cents: 25000, currency: 'EUR', status: 'PENDING',
  created_at: '2026-11-06T10:00:00Z', reviewed_at: null, review_note: null, ...extra,
});
const billing = (transfer?: unknown) => ({
  ledger: { available_cents: 0, reserved_cents: 0, spent_cents: 0, deposited_cents: 0, currency: 'EUR' },
  entries: [], payments: [], limits: { min_deposit_cents: 2000, max_deposit_cents: 1000000 },
  ...(transfer === undefined ? {} : { transfer }),
});

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

const settle = async () => { for (let i = 0; i < 3; i += 1) await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); }); };
const button = (text: string) => Array.from(host.querySelectorAll('button')).find((b) => b.textContent?.trim() === text);
const click = async (element: Element | null | undefined) => {
  expect(element, 'the control to click').toBeTruthy();
  await act(async () => { element!.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
  await settle();
};
const type = async (input: HTMLInputElement, value: string) => {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  await act(async () => { setter.call(input, value); input.dispatchEvent(new Event('input', { bubbles: true })); });
};
const mount = async () => {
  await act(async () => { root.render(<MemoryRouter initialEntries={['/billing']}><Billing /></MemoryRouter>); });
  await settle();
};

beforeEach(() => {
  Object.assign(state, { billing: billing(), settings: {}, calls: [], result: null, reloads: 0 });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
});

describe('Billing — adding funds', () => {
  it('offers the card only, exactly as before, until HIMMIH switches transfers on', async () => {
    await mount();
    expect(button('billing.transfers')).toBeUndefined();
    await click(button('overview.cta.addFunds'));
    expect(button('billing.methodTransfer')).toBeUndefined();
    expect(button('billing.continueToPayment')).toBeDefined();
    expect(host.textContent).toContain('billing.stripeNote');
  });

  it('asks for a bank transfer and shows its reference and what to do next', async () => {
    state.settings = { 'billing.transfer_deposits': true };
    state.billing = billing({ enabled: true, pending: null, recent: [] });
    state.result = deposit();
    await mount();
    await click(button('overview.cta.addFunds'));
    await click(button('billing.methodTransfer'));
    expect(host.textContent).toContain('billing.transfer.body');
    await type(host.querySelector<HTMLInputElement>('#deposit-amount')!, '250');
    await click(button('billing.transfer.create'));
    expect(state.calls).toEqual([['ads_request_transfer_deposit', { p_account_id: 'acc-1', p_amount_cents: 25000 }]]);
    expect(host.textContent).toContain('billing.transfer.createdTitle');
    expect(host.textContent).toContain('HA-1A2B3C4D');
    expect(host.textContent).toContain('billing.transfer.step1(');
    const support = Array.from(host.querySelectorAll('a')).find((a) => a.textContent?.includes('billing.transfer.openSupport'));
    expect(support?.getAttribute('href')).toMatch(/\/messages\?type=admin$/);
    expect(support?.getAttribute('rel')).toBe('noopener noreferrer');
    expect(state.reloads).toBeGreaterThan(0);
  });

  it('refuses an amount outside the card\'s own bounds before asking the server', async () => {
    state.settings = { 'billing.transfer_deposits': true };
    state.billing = billing({ enabled: true, pending: null, recent: [] });
    await mount();
    await click(button('overview.cta.addFunds'));
    await click(button('billing.methodTransfer'));
    await type(host.querySelector<HTMLInputElement>('#deposit-amount')!, '5');
    await click(button('billing.transfer.create'));
    expect(state.calls).toEqual([]);
    expect(host.textContent).toContain('billing.amountRange(');
  });

  it('shows the transfer that waits, and lets the account withdraw it', async () => {
    state.settings = { 'billing.transfer_deposits': true };
    state.billing = billing({ enabled: true, pending: deposit(), recent: [deposit()] });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    await mount();
    expect(host.textContent).toContain('billing.transfer.pendingTitle');
    expect(host.textContent).toContain('HA-1A2B3C4D');
    await click(button('billing.transfer.cancel'));
    expect(window.confirm).toHaveBeenCalledWith('billing.transfer.cancelConfirm');
    expect(state.calls).toEqual([['ads_cancel_transfer_deposit', { p_account_id: 'acc-1', p_deposit_id: 'dep-1' }]]);
    expect(state.reloads).toBeGreaterThan(0);
  });

  it('does not offer a second transfer while one waits', async () => {
    state.settings = { 'billing.transfer_deposits': true };
    state.billing = billing({ enabled: true, pending: deposit(), recent: [deposit()] });
    await mount();
    await click(button('overview.cta.addFunds'));
    await click(button('billing.methodTransfer'));
    expect(host.textContent).toContain('billing.transfer.alreadyWaiting');
    expect(button('billing.transfer.create')).toBeUndefined();
  });

  it('lists past transfers with their state, and the reason of a rejection', async () => {
    state.billing = billing({ enabled: false, pending: null, recent: [deposit({ status: 'REJECTED', review_note: 'Não recebido' }), deposit({ id: 'dep-2', reference: 'HA-00FF00FF', status: 'CONFIRMED' })] });
    await mount();
    await click(button('billing.transfers'));
    expect(host.textContent).toContain('billing.transferStatus.REJECTED');
    expect(host.textContent).toContain('billing.transfer.reason(Não recebido)');
    expect(host.textContent).toContain('HA-00FF00FF');
    expect(host.textContent).toContain('billing.transferStatus.CONFIRMED');
  });
});
