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
  addToast: vi.fn(),
  getCardMethods: vi.fn(),
  startCardCheckout: vi.fn(),
  optionReads: 0,
}));

vi.mock('../../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key, language: 'pt' }) }));
vi.mock('../../lib/AuthContext', () => ({ useAuth: () => ({ session: { user: { id: 'viewer-1' } } }) }));
vi.mock('../../lib/ToastContext', () => ({ useToast: () => ({ addToast: mocks.addToast }) }));
vi.mock('../../lib/paymentsClient', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/paymentsClient')>()),
  getCardMethods: mocks.getCardMethods,
  startCardCheckout: mocks.startCardCheckout,
}));
vi.mock('../../hooks/useAiBuyOptions', () => ({ useAiBuyOptions: () => { mocks.optionReads += 1; return mocks.options; } }));
vi.mock('../../hooks/useAiPurchase', () => ({
  useAiPurchase: () => ({ busyId: null, requestPurchase: mocks.requestPurchase, subscribe: mocks.subscribe }),
}));
vi.mock('../ui/Modal', () => ({
  Modal: ({ title, children, footer, layer }: { title: React.ReactNode; children: React.ReactNode; footer?: React.ReactNode; layer?: string }) => (
    <div role="dialog" data-layer={layer}><h2>{title}</h2>{children}{footer}</div>
  ),
}));

import { AiBuyModal } from './AiBuyModal';
import { installNativeBridge, resetNativeBridge, type NativeBridge } from '../../lib/nativeBridge';

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  mocks.options = { isPending: false, isError: false, data: undefined, refetch: vi.fn() };
  mocks.optionReads = 0;
  vi.clearAllMocks();
  mocks.getCardMethods.mockResolvedValue(null);
});
afterEach(() => { act(() => root.unmount()); host.remove(); resetNativeBridge(); });

const plan = (overrides: Record<string, unknown>) => ({
  id: 'p', code: 'p', name: 'Plano', price_amount: 5, currency: 'EUR', billing_interval: 'monthly', is_default: false, ...overrides,
});
const pack = (id: string, credits: number, cents: number) => ({ id, name: id, credits_amount: credits, price_cents: cents, currency: 'EUR', is_active: true, sort_order: 0 });
const DATA = {
  plans: [plan({ id: 'free', name: 'Grátis', price_amount: 0, is_default: true }), plan({ id: 'pro', name: 'Pro' }), plan({ id: 'max', name: 'Max', price_amount: 15 })],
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
const flush = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
const buttons = () => Array.from(host.querySelectorAll('button'));
const dialogs = () => Array.from(document.body.querySelectorAll<HTMLElement>('[role="dialog"]'));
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

  it('with card closed, chooses a pack or a plan by bank transfer with one tap each, exactly as before', async () => {
    mocks.options = { isPending: false, isError: false, data: DATA, refetch: vi.fn() };
    render('credits');
    await flush();
    act(() => (host.querySelector('[aria-label="buyNow: big"]') as HTMLButtonElement).click());
    expect(mocks.requestPurchase).toHaveBeenCalledWith(expect.objectContaining({ id: 'big' }));
    act(() => (host.querySelector('[aria-label="aiPlanSubscribeButton: Max"]') as HTMLButtonElement).click());
    expect(mocks.subscribe).toHaveBeenCalledWith(expect.objectContaining({ id: 'max' }));
    expect(dialogs()).toHaveLength(1);
  });

  describe('with card open for an item (R2: both ways, the member picks)', () => {
    const open = (purpose: 'credit_pack' | 'ai_plan', items: Record<string, { amount_minor: number; currency: string }>, extra = {}) =>
      ({ purpose, card: { open: true, items }, ...extra });

    beforeEach(() => {
      mocks.getCardMethods.mockImplementation(async (purpose: string) => (purpose === 'credit_pack'
        ? open('credit_pack', { big: { amount_minor: 999, currency: 'usd' } })
        : open('ai_plan', { max: { amount_minor: 1499, currency: 'usd' } })));
      mocks.options = { isPending: false, isError: false, data: DATA, refetch: vi.fn() };
    });

    it('a pack card is open for opens the method sheet above the modal instead of recording a request; a pack it is not open for stays one tap', async () => {
      render('credits');
      await flush();
      act(() => (host.querySelector('[aria-label="buyNow: small"]') as HTMLButtonElement).click());
      expect(mocks.requestPurchase).toHaveBeenCalledWith(expect.objectContaining({ id: 'small' }));
      mocks.requestPurchase.mockClear();

      await act(async () => (host.querySelector('[aria-label="buyNow: big"]') as HTMLButtonElement).click());
      await flush();
      expect(mocks.requestPurchase).not.toHaveBeenCalled();
      const [modal, sheet] = dialogs();
      expect(modal.dataset.layer).toBe('z-[10000]');
      expect(sheet.dataset.layer).toBe('z-[10001]');
      expect(sheet.textContent).toContain('payMethodCardPromise');
      expect(sheet.textContent).toContain('payMethodManualPromise');

      const manual = Array.from(sheet.querySelectorAll('button')).find((button) => button.textContent?.includes('payMethodManualTitle')) as HTMLButtonElement;
      await act(async () => manual.click());
      expect(mocks.requestPurchase).toHaveBeenCalledWith(expect.objectContaining({ id: 'big' }));
    });

    it('a plan card is open for opens the sheet with the renewal terms; the bank-transfer choice is the unchanged subscribe', async () => {
      render('plan');
      await flush();
      await act(async () => (host.querySelector('[aria-label="aiPlanSubscribeButton: Max"]') as HTMLButtonElement).click());
      await flush();
      expect(mocks.subscribe).not.toHaveBeenCalled();
      const sheet = dialogs()[1];
      expect(sheet.textContent).toContain('payPlanCardTerms');
      const manual = Array.from(sheet.querySelectorAll('button')).find((button) => button.textContent?.includes('payMethodManualTitle')) as HTMLButtonElement;
      await act(async () => manual.click());
      expect(mocks.subscribe).toHaveBeenCalledWith(expect.objectContaining({ id: 'max' }));
    });

    it('does not offer a second plan while one is paid by card: it says so, and sends nothing', async () => {
      mocks.getCardMethods.mockImplementation(async (purpose: string) => (purpose === 'ai_plan'
        ? open('ai_plan', {}, { subscription: { card_active: true, plan_id: 'pro', current_period_end: '2027-03-14T12:00:00.000Z', cancel_at_period_end: false } })
        : null));
      render('plan');
      await flush();
      await act(async () => (host.querySelector('[aria-label="aiPlanSubscribeButton: Max"]') as HTMLButtonElement).click());
      expect(mocks.addToast).toHaveBeenCalledWith('payAlreadySubscribedByCard', 'error');
      expect(mocks.subscribe).not.toHaveBeenCalled();
      expect(dialogs()).toHaveLength(1);
    });

    it('a tap that comes before the methods answer waits for it, so the card choice is not skipped', async () => {
      let answer!: (value: unknown) => void;
      mocks.getCardMethods.mockImplementation((purpose: string) => (purpose === 'credit_pack'
        ? new Promise((resolve) => { answer = resolve; })
        : Promise.resolve(null)));
      render('credits');
      await flush();
      await act(async () => (host.querySelector('[aria-label="buyNow: big"]') as HTMLButtonElement).click());
      expect(mocks.requestPurchase).not.toHaveBeenCalled();
      expect((host.querySelector('[aria-label="buyNow: big"]') as HTMLButtonElement).disabled).toBe(true);
      await act(async () => answer(open('credit_pack', { big: { amount_minor: 999, currency: 'usd' } })));
      await flush();
      expect(mocks.requestPurchase).not.toHaveBeenCalled();
      expect(dialogs()).toHaveLength(2);
    });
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

describe('in the native app (credits and plans are bought on the website only)', () => {
  beforeEach(() => installNativeBridge({ platform: 'ios', appVersion: '1.0.0' } as unknown as NativeBridge));

  it('renders nothing and reads nothing: no modal, no offers, no card question', async () => {
    mocks.options = { isPending: false, isError: false, data: DATA, refetch: vi.fn() };
    render('credits');
    await flush();
    expect(dialogs()).toHaveLength(0);
    // Only the harness's own location probe is on the screen.
    expect(host.innerHTML).toBe('<span data-testid="where">/chat</span>');
    expect(mocks.optionReads).toBe(0);
    expect(mocks.getCardMethods).not.toHaveBeenCalled();
  });

  it('is the same render on the web that offers the packs and asks about card (the control of the test above)', async () => {
    resetNativeBridge();
    mocks.options = { isPending: false, isError: false, data: DATA, refetch: vi.fn() };
    render('credits');
    await flush();
    expect(dialogs()).toHaveLength(1);
    expect(mocks.optionReads).toBeGreaterThan(0);
    expect(mocks.getCardMethods).toHaveBeenCalled();
  });
});
