// @vitest-environment jsdom
/**
 * AI credits as Settings is laid out (the owner, 2026-11-01): a list, and a screen per row addressed by
 * ?section= — Back returns to the list, a plan opens its own screen, a stale link lands on the list.
 */
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const state = vi.hoisted(() => ({
  toasts: [] as Array<{ message: string; type: string }>,
  subscribed: [] as Array<[string, number]>,
  auth: { session: { user: { id: 'u1' } } },
  language: { t: (key: string) => key, language: 'pt' },
  plans: [] as unknown[],
  purchases: [] as unknown[],
  pendingPurchase: null as unknown,
  references: [] as unknown[],
}));

const plan = (id: string, extra: Record<string, unknown> = {}) => ({
  id, code: id, name: `Plano ${id}`, description_pt: 'Para quem usa todos os dias.', description_en: '', price_amount: 9.9, currency: 'EUR',
  billing_interval: 'monthly', session_window_hours: 5, session_limit: 80, weekly_limit: 400, weekly_advanced_limit: 40, included_credits: 0,
  is_default: false, is_active: true, sort_order: 0, perks_pt: 'Primeiro benefício\nSegundo benefício', perks_en: '', stripe_price_id: null, ...extra,
});

vi.mock('../lib/supabase', () => ({ supabase: {} }));
vi.mock('../lib/AuthContext', () => ({ useAuth: () => state.auth }));
vi.mock('../lib/LanguageContext', () => ({ useLanguage: () => state.language }));
vi.mock('../lib/ToastContext', () => ({
  useToast: () => ({ addToast: (message: string, type: string) => { state.toasts.push({ message, type }); } }),
}));
vi.mock('../lib/desktopMessages', () => ({ openMessages: vi.fn() }));
vi.mock('../lib/billingClient', () => ({
  startSubscriptionCheckout: vi.fn(),
  CardCheckoutUnavailableError: class extends Error {},
}));
vi.mock('../lib/creditsClient', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/creditsClient')>()),
  getWallet: async () => ({ id: 'w', balance: 8, lifetime_purchased: 120, lifetime_used: 112, created_at: '', updated_at: '' }),
  getTransactions: async () => [],
  getPurchases: async () => state.purchases,
  getPackages: async () => [],
  getCosts: async () => [],
  getMyPendingPurchaseRequest: async () => state.pendingPurchase,
  requestCreditPurchase: vi.fn(),
  cancelMyPurchaseRequest: vi.fn(),
}));
vi.mock('../lib/aiUsageClient', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/aiUsageClient')>()),
  getMyUsageStatus: async () => null,
  getPlans: async () => state.plans,
  requestSubscription: async (planId: string, cycles: number) => { state.subscribed.push([planId, cycles]); },
  cancelMyRequest: vi.fn(),
}));
vi.mock('../lib/financeClient', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/financeClient')>()),
  getMyPaymentReferences: async () => state.references,
}));
vi.mock('recharts', () => {
  const Nothing = () => null;
  return { Area: Nothing, AreaChart: Nothing, CartesianGrid: Nothing, ResponsiveContainer: Nothing, Tooltip: Nothing, XAxis: Nothing, YAxis: Nothing };
});
vi.mock('../components/ui/PageHeader', () => ({
  PageHeader: ({ onBack, backTo, title }: { onBack?: () => void; backTo?: string; title: React.ReactNode }) =>
    React.createElement('header', null, React.createElement('button', { 'aria-label': 'Back', 'data-back-to': backTo, onClick: onBack }), React.createElement('h1', null, title)),
}));

import { CreditsPage } from './CreditsPage';
import { installNativeBridge, resetNativeBridge, type NativeBridge } from '../lib/nativeBridge';

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

const settle = async () => { for (let i = 0; i < 3; i += 1) await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); }); };
const click = async (element: Element | null | undefined) => {
  await act(async () => { element?.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
  await settle();
};
const button = (text: string) => Array.from(host.querySelectorAll('button')).find((b) => b.textContent?.includes(text));
const back = () => click(host.querySelector('[aria-label="Back"]'));
const mount = async (entry: string) => {
  await act(async () => {
    root.render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter initialEntries={[entry]}><CreditsPage /></MemoryRouter>
      </QueryClientProvider>,
    );
  });
  await settle();
};

beforeEach(() => {
  Object.assign(state, { toasts: [], subscribed: [], plans: [plan('p1', { is_default: true, price_amount: 0 }), plan('p2')], purchases: [], pendingPurchase: null, references: [] });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  window.scrollTo = vi.fn();
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  resetNativeBridge();
});

describe('the list', () => {
  it('shows the numbers and the tools, each a row that opens a screen', async () => {
    await mount('/credits');
    expect(host.querySelector('h1')?.textContent).toBe('aiCredits');
    expect(button('currentBalanceLabel')?.textContent).toContain('8');
    for (const tool of ['aiPlansSectionTitle', 'buyCredits', 'creditsCosts', 'usageHistory', 'purchaseHistory']) expect(button(tool)).toBeDefined();
  });

  it('warns in red when the balance is low: red words and icon, no red fill', async () => {
    await mount('/credits');
    const warning = host.querySelector('[role="alert"]');
    expect(warning?.textContent).toContain('lowBalanceWarning');
    expect(warning?.querySelector('.text-error')).not.toBeNull();
    expect(warning?.querySelector('.ui-list-icon--error')).not.toBeNull();
    expect(warning?.outerHTML).not.toMatch(/bg-(red|danger)/);
  });

  it('opens the screen a row names, and Back returns to the list', async () => {
    await mount('/credits');
    await click(button('usageHistory'));
    expect(host.querySelector('h1')?.textContent).toBe('usageHistory');
    expect(host.textContent).toContain('noTransactionsYet');
    await back();
    expect(host.querySelector('h1')?.textContent).toBe('aiCredits');
  });

  it('lets the balance row lead to where credits are bought', async () => {
    await mount('/credits');
    await click(button('currentBalanceLabel'));
    expect(host.querySelector('h1')?.textContent).toBe('buyCredits');
  });
});

describe('plans', () => {
  it('lists the plans as rows and opens one on its own screen, with its subscribe action', async () => {
    await mount('/credits?section=plans');
    expect(host.textContent).toContain('Plano p1');
    await click(button('Plano p2'));
    expect(host.querySelector('h1')?.textContent).toBe('Plano p2');
    expect(host.textContent).toContain('Primeiro benefício');
    await click(button('aiPlanSubscribeButton'));
    expect(state.subscribed).toEqual([['p2', 1]]);
  });

  it('goes back from a plan to the plans, and from the plans to the list', async () => {
    await mount('/credits?section=plan&plan=p2');
    expect(host.querySelector('h1')?.textContent).toBe('Plano p2');
    await back();
    expect(host.querySelector('h1')?.textContent).toBe('aiPlansSectionTitle');
    await back();
    expect(host.querySelector('h1')?.textContent).toBe('aiCredits');
  });

  it('shows the plans when the link names a plan that does not exist', async () => {
    await mount('/credits?section=plan&plan=missing');
    expect(host.querySelector('h1')?.textContent).toBe('aiPlansSectionTitle');
    expect(host.textContent).toContain('Plano p1');
  });

  it('never offers the free plan as a subscription', async () => {
    await mount('/credits?section=plan&plan=p1');
    expect(button('aiPlanFreeBadge')?.disabled).toBe(true);
  });
});

describe('what the history shows', () => {
  it('marks a completed purchase and says the others in words', async () => {
    state.purchases = [
      { id: 'a', credits_amount: 100, amount_cents: 500, currency: 'usd', status: 'completed', created_at: '2026-10-01T10:00:00Z' },
      { id: 'b', credits_amount: 500, amount_cents: 2400, currency: 'usd', status: 'failed', created_at: '2026-10-02T10:00:00Z' },
    ];
    await mount('/credits?section=purchases');
    expect(host.querySelector('.ui-list-badge')?.textContent).toBe('statusCompleted');
    expect(host.textContent).toContain('statusFailed');
  });
});

describe('in the native app (credits and plans are bought on the website only)', () => {
  beforeEach(() => installNativeBridge({ platform: 'ios', appVersion: '1.0.0' } as unknown as NativeBridge));

  it('lists the balance and the usage but neither the plans nor the credit packs', async () => {
    await mount('/credits');
    expect(button('currentBalanceLabel')?.textContent).toContain('8');
    for (const tool of ['creditsCosts', 'usageHistory', 'purchaseHistory']) expect(button(tool)).toBeDefined();
    for (const tool of ['aiPlansSectionTitle', 'buyCredits']) expect(button(tool)).toBeUndefined();
  });

  it('the balance row leads to the usage, not to where credits are bought', async () => {
    await mount('/credits');
    await click(button('currentBalanceLabel'));
    expect(host.querySelector('h1')?.textContent).toBe('usageHistory');
  });

  it('a link to a screen that sells lands on the list', async () => {
    for (const entry of ['/credits?section=plans', '/credits?section=credits', '/credits?section=plan&plan=p2']) {
      await mount(entry);
      expect(host.querySelector('h1')?.textContent).toBe('aiCredits');
      expect(host.textContent).not.toContain('Plano p2');
    }
  });
});

describe('a pack waiting for a bank transfer (20261106150300)', () => {
  const waiting = (extra: Record<string, unknown> = {}) => ({
    id: 'r1', user_id: 'u1', package_id: 'k1', credits_amount: 500, status: 'pending', note: null, created_at: '2026-11-06T10:00:00Z', ...extra,
  });

  it('shows the reference to write on the transfer, with a way to copy it', async () => {
    state.pendingPurchase = waiting({ reference: 'HK-1A2B3C4D' });
    await mount('/credits?section=credits');
    const row = host.querySelector('[data-testid="credits-transfer-reference"]');
    expect(row?.textContent).toContain('HK-1A2B3C4D');
    expect(row?.textContent).toContain('aiTransferReference');
    expect(row?.querySelector('button[aria-label="copyText"]')).not.toBeNull();
  });

  it('takes the reference from the member\'s open references when the request row does not carry it', async () => {
    state.pendingPurchase = waiting();
    state.references = [{ reference: 'HK-9F8E7D6C', kind: 'credits', credits: 500, amount: 5, currency: 'USD', created_at: null }];
    await mount('/credits?section=credits');
    expect(host.querySelector('[data-testid="credits-transfer-reference"]')?.textContent).toContain('HK-9F8E7D6C');
  });

  it('works as before when the database hands out no reference', async () => {
    state.pendingPurchase = waiting();
    await mount('/credits?section=credits');
    expect(host.querySelector('[data-testid="credits-transfer-reference"]')).toBeNull();
    expect(host.textContent).toContain('aiPendingRequestPrefix');
  });
});
