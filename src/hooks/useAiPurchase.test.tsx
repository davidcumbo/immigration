// @vitest-environment jsdom
import React from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  requestCreditPurchase: vi.fn(),
  requestSubscription: vi.fn(),
  getMyPaymentReference: vi.fn(),
  openMessages: vi.fn(),
  addToast: vi.fn(),
}));
vi.mock('../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => (key === 'aiRequestReferenceToast' ? 'ref {reference}' : key) }) }));
vi.mock('../lib/ToastContext', () => ({ useToast: () => ({ addToast: mocks.addToast }) }));
vi.mock('../lib/creditsClient', () => ({ requestCreditPurchase: mocks.requestCreditPurchase }));
vi.mock('../lib/aiUsageClient', () => ({ requestSubscription: mocks.requestSubscription }));
vi.mock('../lib/financeClient', () => ({ getMyPaymentReference: mocks.getMyPaymentReference }));
vi.mock('../lib/desktopMessages', () => ({ openMessages: mocks.openMessages }));

import { useAiPurchase } from './useAiPurchase';
import type { CreditPackage } from '../lib/creditsClient';
import type { AiPlan } from '../lib/aiUsageClient';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
let api: ReturnType<typeof useAiPurchase>;
const onRequested = vi.fn();

function Probe() {
  api = useAiPurchase(onRequested);
  return null;
}

beforeEach(async () => {
  vi.clearAllMocks();
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => root.render(<Probe />));
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('choosing a plan or a pack (the owner, 2026-11-06: the chat never opens by itself)', () => {
  it('a plan request says its reference and keeps the member on the page', async () => {
    mocks.requestSubscription.mockResolvedValue({ success: true });
    mocks.getMyPaymentReference.mockResolvedValue('HP-JANETH-BEKOMBE-0CCCEE');
    await act(async () => api.subscribe({ id: 'plan-1' } as AiPlan));
    expect(mocks.requestSubscription).toHaveBeenCalledWith('plan-1', 1);
    expect(mocks.addToast).toHaveBeenCalledWith('ref HP-JANETH-BEKOMBE-0CCCEE', 'success');
    expect(mocks.openMessages).not.toHaveBeenCalled();
    expect(onRequested).toHaveBeenCalledTimes(1);
  });

  it('a pack request does the same', async () => {
    mocks.requestCreditPurchase.mockResolvedValue({ success: true });
    mocks.getMyPaymentReference.mockResolvedValue(null);
    await act(async () => api.requestPurchase({ id: 'pack-1' } as CreditPackage));
    expect(mocks.requestCreditPurchase).toHaveBeenCalledWith('pack-1');
    expect(mocks.addToast).toHaveBeenCalledWith('aiCreditPurchaseRequestedToast', 'success');
    expect(mocks.openMessages).not.toHaveBeenCalled();
  });
});
