// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const mocks = vi.hoisted(() => ({
  options: { isError: false, data: undefined as unknown },
  requestPurchase: vi.fn(),
  openMessages: vi.fn(),
  getCardMethods: vi.fn(),
}));

vi.mock('../../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key, language: 'pt' }) }));
vi.mock('../../lib/AuthContext', () => ({ useAuth: () => ({ session: { user: { id: 'viewer-1' } } }) }));
vi.mock('../../lib/paymentsClient', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/paymentsClient')>()),
  getCardMethods: mocks.getCardMethods,
}));
vi.mock('../../lib/desktopMessages', () => ({ openMessages: mocks.openMessages }));
vi.mock('../../hooks/useAiBuyOptions', () => ({ useAiBuyOptions: () => mocks.options }));
vi.mock('../ui/Modal', () => ({
  Modal: ({ title, children, layer }: { title: React.ReactNode; children: React.ReactNode; layer?: string }) => <div role="dialog" data-layer={layer}><h2>{title}</h2>{children}</div>,
}));
vi.mock('../../hooks/useAiPurchase', () => ({ useAiPurchase: () => ({ busyId: null, requestPurchase: mocks.requestPurchase, subscribe: vi.fn() }) }));

import { PanfiloQuickAdd } from './PanfiloQuickAdd';
import type { AiUsageStatus } from '../../lib/aiUsageClient';
import { installNativeBridge, resetNativeBridge, type NativeBridge } from '../../lib/nativeBridge';

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  mocks.options = { isError: false, data: undefined };
  vi.clearAllMocks();
  mocks.getCardMethods.mockResolvedValue(null);
});
afterEach(() => { act(() => root.unmount()); host.remove(); resetNativeBridge(); });

const LOW = { plan: null, subscription: null, credits: { balance: 3 }, session: { limit: 0, remaining: 0 }, week: { limit: 0, remaining: 0 } } as unknown as AiUsageStatus;
const FINE = { ...LOW, credits: { balance: 900 } } as unknown as AiUsageStatus;
const pack = (id: string, credits: number, cents: number) => ({ id, name: id, credits_amount: credits, price_cents: cents, currency: 'EUR', is_active: true, sort_order: 0 });

function render(usage: AiUsageStatus | null) {
  act(() => root.render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter><PanfiloQuickAdd usage={usage} /></MemoryRouter>
    </QueryClientProvider>,
  ));
}

const flush = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });

describe('the composer\'s one-click credits', () => {
  it('draws nothing while the wallet is not running out, and reads nothing', () => {
    render(FINE);
    expect(host.innerHTML).toBe('');
    render(null);
    expect(host.innerHTML).toBe('');
  });

  it('shows "Adicionar" with the CHEAPEST pack in front of it, and one tap asks for that pack without leaving the chat', async () => {
    mocks.options = { isError: false, data: { packages: [pack('big', 1000, 1000), pack('small', 100, 150), pack('mid', 500, 600)], pendingPurchase: null } };
    render(LOW);
    await flush();
    const button = host.querySelector('button.pf-quickadd-button') as HTMLButtonElement;
    // A thick "+" and the pack: no word, no pill class — nothing that would outline it or give the box a taller row.
    expect(button.querySelector('svg')).not.toBeNull();
    expect(button.className).toBe('pf-quickadd-button');
    expect(button.getAttribute('aria-label')).toContain('aiQuickAddButton');
    expect(host.querySelector('.pf-quickadd-pack')?.textContent).toContain('100 creditsUnit');
    expect(host.querySelector('.pf-quickadd-pack')?.textContent).toContain('·');
    act(() => button.click());
    expect(mocks.requestPurchase).toHaveBeenCalledTimes(1);
    expect(mocks.requestPurchase).toHaveBeenCalledWith(expect.objectContaining({ id: 'small' }), { stay: true });
    expect(mocks.openMessages).not.toHaveBeenCalled();
  });

  it('opens the card-or-transfer sheet, above the chat, when card is open for the cheapest pack; the transfer choice is the same one-tap request', async () => {
    mocks.options = { isError: false, data: { packages: [pack('small', 100, 150), pack('big', 1000, 1000)], pendingPurchase: null } };
    mocks.getCardMethods.mockResolvedValue({ purpose: 'credit_pack', card: { open: true, items: { small: { amount_minor: 150, currency: 'usd' } } } });
    render(LOW);
    await flush();
    expect(mocks.getCardMethods).toHaveBeenCalledWith('credit_pack', 'viewer-1');
    await act(async () => (host.querySelector('button.pf-quickadd-button') as HTMLButtonElement).click());
    await flush();
    expect(mocks.requestPurchase).not.toHaveBeenCalled();
    const sheet = document.body.querySelector<HTMLElement>('[role="dialog"]');
    expect(sheet?.dataset.layer).toBe('z-[10001]');
    const manual = Array.from(sheet?.querySelectorAll('button') ?? []).find((button) => button.textContent?.includes('payMethodManualTitle')) as HTMLButtonElement;
    await act(async () => manual.click());
    expect(mocks.requestPurchase).toHaveBeenCalledWith(expect.objectContaining({ id: 'small' }), { stay: true });
  });

  it('asks the server nothing about card while a request is already waiting', async () => {
    mocks.options = { isError: false, data: { packages: [pack('small', 100, 150)], pendingPurchase: { id: 'r1', credits_amount: 100 } } };
    render(LOW);
    await flush();
    expect(mocks.getCardMethods).not.toHaveBeenCalled();
  });

  it('says the request was sent and offers the support chat when one is already waiting, instead of a second button', () => {
    mocks.options = { isError: false, data: { packages: [pack('small', 100, 150)], pendingPurchase: { id: 'r1', credits_amount: 100 } } };
    render(LOW);
    expect(host.querySelector('[data-testid="pf-quickadd"]')).toBeNull();
    expect(host.querySelector('[role="status"]')?.textContent).toBe('aiQuickAddPending');
    expect(host.querySelector('.pf-quickadd-link')?.textContent).toBe('aiGoToChat');
    act(() => (host.querySelector('button') as HTMLButtonElement).click());
    expect(mocks.openMessages).toHaveBeenCalledWith(expect.anything(), '/messages?type=admin');
  });

  it('offers no pack in the native app: credits are bought on the website only', () => {
    installNativeBridge({ platform: 'android', appVersion: '1.0.0' } as unknown as NativeBridge);
    mocks.options = { isError: false, data: { packages: [pack('small', 100, 150)], pendingPurchase: null } };
    render(LOW);
    expect(host.innerHTML).toBe('');
  });

  it('offers nothing when there is no pack, or while the packs could not be read', () => {
    mocks.options = { isError: false, data: { packages: [], pendingPurchase: null } };
    render(LOW);
    expect(host.querySelector('button')).toBeNull();
    mocks.options = { isError: true, data: undefined };
    render(LOW);
    expect(host.querySelector('button')).toBeNull();
  });
});
