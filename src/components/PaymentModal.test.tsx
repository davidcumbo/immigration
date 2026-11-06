// @vitest-environment jsdom
/**
 * "Pagar" in the support conversation with transfer references (20261106170000): the member sees the
 * reference to write on the transfer — choosing which, when they have several — and the claim carries
 * it; without references (a database from before them) the sheet works as it always did.
 */
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const state = vi.hoisted(() => ({
  references: [] as unknown[],
  claims: [] as Array<Record<string, unknown>>,
  toasts: [] as Array<[string, string]>,
}));

vi.mock('motion/react', async () => {
  const React = await import('react');
  const strip = ({ initial: _i, animate: _a, exit: _e, ...rest }: Record<string, unknown>) => rest;
  return {
    AnimatePresence: ({ children }: { children: React.ReactNode }) => React.createElement(React.Fragment, null, children),
    motion: { div: (props: Record<string, unknown>) => React.createElement('div', strip(props)) },
  };
});
vi.mock('../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key, language: 'pt' }) }));
vi.mock('../lib/ToastContext', () => ({ useToast: () => ({ addToast: (message: string, type: string) => { state.toasts.push([message, type]); } }) }));
vi.mock('../lib/financeClient', () => ({
  getBankAccounts: async () => [{
    id: 'bank-eur', bank_name: 'Banco Teste', account_number: 'PT50000000000000000000000', account_holder: 'HIMMIH', instructions: null,
    currency: 'EUR', country: 'PT', is_active: true, sort_order: 1, created_at: '', updated_at: '',
  }],
  getMyPaymentReferences: async () => state.references,
  logPaymentInstructionsShown: async () => undefined,
  createPaymentClaim: async (params: Record<string, unknown>) => { state.claims.push(params); return { ok: true, claim_id: 'c1' }; },
}));

import { PaymentModal } from './PaymentModal';

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

const settle = async () => { for (let i = 0; i < 3; i += 1) await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); }); };
const click = async (element: Element | null | undefined) => {
  expect(element, 'the control to click').toBeTruthy();
  await act(async () => { element!.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
  await settle();
};
const type = async (input: HTMLInputElement, value: string) => {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  await act(async () => { setter.call(input, value); input.dispatchEvent(new Event('input', { bubbles: true })); });
};
const button = (text: string) => Array.from(host.querySelectorAll('button')).find((b) => b.textContent?.includes(text));
const mount = async () => {
  await act(async () => { root.render(<PaymentModal open onClose={() => undefined} />); });
  await settle();
};
const amountInput = () => host.querySelector<HTMLInputElement>('input[type="number"]')!;

beforeEach(() => {
  Object.assign(state, { references: [], claims: [], toasts: [] });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('"Pagar" with transfer references', () => {
  const plan = { reference: 'HP-AAAA1111', kind: 'plan', name: 'Pro', cycles: 3, billing_interval: 'monthly', amount: 75, currency: 'EUR', created_at: null };
  const asked = { reference: 'HT-BBBB2222', kind: 'payment', created_at: null };

  it('shows the reference to write on the transfer, and the plan it pays for', async () => {
    state.references = [plan];
    await mount();
    const section = host.querySelector('[data-testid="pay-reference"]');
    expect(section?.textContent).toContain('finReferenceTitle');
    expect(section?.textContent).toContain('HP-AAAA1111');
    expect(section?.textContent).toContain('finReferencePlan');
    expect(section?.querySelector('[role="radiogroup"]')).toBeNull();
    expect(section?.textContent).toContain('finReferenceHint');
  });

  it('suggests the plan\'s amount for a bank in its currency and sends the reference with the claim', async () => {
    state.references = [plan];
    await mount();
    await click(button('Banco Teste'));
    expect(amountInput().value).toBe('75');
    expect(host.textContent).toContain('finClaimReference');
    await click(button('finReportPayment'));
    expect(state.claims).toEqual([{ bankAccountId: 'bank-eur', amount: 75, currency: 'EUR', note: '', reference: 'HP-AAAA1111' }]);
    expect(host.textContent).toContain('finClaimSubmittedTitle');
  });

  it('lets the member choose which payment this is when there are several', async () => {
    state.references = [plan, asked];
    await mount();
    const radios = host.querySelectorAll<HTMLInputElement>('[data-testid="pay-reference"] input[type="radio"]');
    expect(radios).toHaveLength(2);
    expect(radios[0].checked).toBe(true);
    await click(radios[1]);
    expect(host.querySelector('[data-testid="pay-reference"]')?.textContent).toContain('HT-BBBB2222');
    await click(button('Banco Teste'));
    expect(amountInput().value).toBe('');
    await type(amountInput(), '10');
    await click(button('finReportPayment'));
    expect(state.claims[0]).toMatchObject({ amount: 10, reference: 'HT-BBBB2222' });
  });

  it('works as it always did when there are no references', async () => {
    await mount();
    expect(host.querySelector('[data-testid="pay-reference"]')).toBeNull();
    await click(button('Banco Teste'));
    await type(amountInput(), '20');
    await click(button('finReportPayment'));
    expect(state.claims).toEqual([{ bankAccountId: 'bank-eur', amount: 20, currency: 'EUR', note: '', reference: null }]);
  });
});
