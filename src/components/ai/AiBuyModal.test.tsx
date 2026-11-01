// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const mocks = vi.hoisted(() => ({
  options: { isPending: false, isError: false, data: undefined as unknown, refetch: vi.fn() },
  requestPurchase: vi.fn(),
  subscribe: vi.fn(),
  cardCheckout: vi.fn(),
}));

vi.mock('../../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key, language: 'pt' }) }));
vi.mock('../../lib/AuthContext', () => ({ useAuth: () => ({ session: { user: { id: 'viewer-1' } } }) }));
vi.mock('../../hooks/useAiBuyOptions', () => ({ useAiBuyOptions: () => mocks.options }));
vi.mock('../../hooks/useAiPurchase', () => ({
  useAiPurchase: () => ({ busyId: null, requestPurchase: mocks.requestPurchase, subscribe: mocks.subscribe, cardCheckout: mocks.cardCheckout }),
}));
vi.mock('../ui/Modal', () => ({
  Modal: ({ title, children, footer }: { title: React.ReactNode; children: React.ReactNode; footer?: React.ReactNode }) => (
    <div role="dialog"><h2>{title}</h2>{children}{footer}</div>
  ),
}));

import { AiBuyModal } from './AiBuyModal';

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  mocks.options = { isPending: false, isError: false, data: undefined, refetch: vi.fn() };
  vi.clearAllMocks();
});
afterEach(() => { act(() => root.unmount()); host.remove(); });

const plan = (overrides: Record<string, unknown>) => ({
  id: 'p', code: 'p', name: 'Plano', price_amount: 5, currency: 'EUR', billing_interval: 'monthly', is_default: false, stripe_price_id: null, ...overrides,
});
const pack = (id: string, credits: number, cents: number) => ({ id, name: id, credits_amount: credits, price_cents: cents, currency: 'EUR', is_active: true, sort_order: 0 });
const DATA = {
  plans: [plan({ id: 'free', name: 'Grátis', price_amount: 0, is_default: true }), plan({ id: 'pro', name: 'Pro', stripe_price_id: 'price_1' }), plan({ id: 'max', name: 'Max', price_amount: 15 })],
  packages: [pack('small', 100, 150), pack('big', 1000, 1000)],
  usage: { credits: { balance: 4 }, plan: { id: 'free', name: 'Grátis', is_default: true }, subscription: null, pending_request: null },
  pendingPurchase: null,
};

function Where() {
  return <span data-testid="where">{useLocation().pathname}</span>;
}
function render(focus: 'credits' | 'plan', onClose = vi.fn()) {
  act(() => root.render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={['/chat']}><AiBuyModal focus={focus} onClose={onClose} /><Where /></MemoryRouter>
    </QueryClientProvider>,
  ));
  return onClose;
}
const buttons = () => Array.from(host.querySelectorAll('button'));
const headings = () => Array.from(host.querySelectorAll('h2.ui-list-heading')).map((node) => node.textContent);

describe('the "Créditos e planos" modal opened from the chat\'s warning', () => {
  it('lists the paid plans and the packs with their prices, and puts the offer the warning is about first', () => {
    mocks.options = { isPending: false, isError: false, data: DATA, refetch: vi.fn() };
    render('credits');
    expect(host.querySelector('h2')?.textContent).toBe('aiBuyModalTitle');
    expect(headings()).toEqual(['buyCredits', 'aiPlansSectionTitle']);
    expect(host.querySelector('[aria-label="buyNow: small"]')?.textContent).toContain('100 creditsUnit');
    // The free plan is the current one: shown with its badge, not offered as a purchase.
    expect(host.textContent).toContain('aiPlanCurrentBadge');
    expect(host.querySelector('[aria-label="aiPlanSubscribeButton: Pro"]')).not.toBeNull();
    act(() => root.unmount());
    root = createRoot(host);
    render('plan');
    expect(headings()).toEqual(['aiPlansSectionTitle', 'buyCredits']);
  });

  it('chooses a pack, a plan, or card payment for a plan that takes it, with one tap each', () => {
    mocks.options = { isPending: false, isError: false, data: DATA, refetch: vi.fn() };
    render('credits');
    act(() => (host.querySelector('[aria-label="buyNow: big"]') as HTMLButtonElement).click());
    expect(mocks.requestPurchase).toHaveBeenCalledWith(expect.objectContaining({ id: 'big' }));
    act(() => (host.querySelector('[aria-label="aiPlanSubscribeButton: Max"]') as HTMLButtonElement).click());
    expect(mocks.subscribe).toHaveBeenCalledWith(expect.objectContaining({ id: 'max' }));
    act(() => (host.querySelector('[aria-label="aiPlanPayByCardButton: Pro"]') as HTMLButtonElement).click());
    expect(mocks.cardCheckout).toHaveBeenCalledWith(expect.objectContaining({ id: 'pro' }));
    // Max takes no card: only Pro has the extra row.
    expect(host.querySelector('[aria-label="aiPlanPayByCardButton: Max"]')).toBeNull();
  });

  it('"Detalhes" closes the modal and opens the Credits page', () => {
    mocks.options = { isPending: false, isError: false, data: DATA, refetch: vi.fn() };
    const onClose = render('plan');
    const details = buttons().find((button) => button.textContent === 'aiBuyDetails') as HTMLButtonElement;
    act(() => details.click());
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(host.querySelector('[data-testid="where"]')?.textContent).toBe('/credits');
  });

  it('holds the plans and the credits and nothing else: no balance card, no waiting notice, no hint — only the Detalhes button', () => {
    mocks.options = { isPending: false, isError: false, data: { ...DATA, pendingPurchase: { id: 'r1', credits_amount: 100 } }, refetch: vi.fn() };
    render('credits');
    const body = host.querySelector('[data-testid="ai-buy-modal"]')!;
    expect(Array.from(body.children).map((child) => child.tagName)).toEqual(['SECTION', 'SECTION']);
    expect(body.textContent).not.toContain('currentBalanceLabel');
    expect(body.textContent).not.toContain('aiPendingRequestPrefix');
    expect(body.querySelector('p')).toBeNull();
    expect(buttons().filter((button) => !body.contains(button)).map((button) => button.textContent)).toEqual(['aiBuyDetails']);
  });

  it('shows a skeleton while it loads, and a red error with a retry when it cannot be read', () => {
    mocks.options = { isPending: true, isError: false, data: undefined, refetch: vi.fn() };
    render('plan');
    expect(host.querySelector('[aria-busy="true"]')).not.toBeNull();
    act(() => root.unmount());
    root = createRoot(host);
    const refetch = vi.fn();
    mocks.options = { isPending: false, isError: true, data: undefined, refetch };
    render('plan');
    const alert = host.querySelector('[role="alert"]');
    expect(alert?.querySelector('.text-error')?.textContent).toBe('hubLoadError');
    act(() => (buttons().find((button) => button.textContent === 'retry') as HTMLButtonElement).click());
    expect(refetch).toHaveBeenCalledTimes(1);
  });
});
