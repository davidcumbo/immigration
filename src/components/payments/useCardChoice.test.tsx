// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MethodsResponse } from '../../lib/paymentContract';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const mocks = vi.hoisted(() => ({ getCardMethods: vi.fn() }));

vi.mock('../../lib/supabase', () => ({ supabase: {} }));
vi.mock('../../lib/paymentsClient', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/paymentsClient')>()),
  getCardMethods: mocks.getCardMethods,
}));
vi.mock('./PaymentMethodSheet', () => ({
  PaymentMethodSheet: ({ itemLabel }: { itemLabel: string }) => <div role="dialog">{itemLabel}</div>,
}));

import { installNativeBridge, resetNativeBridge, type NativeBridge } from '../../lib/nativeBridge';
import { useCardChoice } from './useCardChoice';

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
let choice: ReturnType<typeof useCardChoice>;
const onChooseManual = vi.fn();

function Harness({ userId }: { userId: string | undefined }) {
  choice = useCardChoice('credit_pack', userId);
  return <div>{choice.sheet}</div>;
}

const open = (items: MethodsResponse['card']['items']): MethodsResponse => ({ purpose: 'credit_pack', card: { open: true, items } });
const flush = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
const render = async (userId: string | undefined = 'user-1') => {
  await act(async () => { root.render(<Harness userId={userId} />); });
  await flush();
};
const choose = () => act(async () => { await choice.choose({ itemId: 'pack-1', itemLabel: 'Starter', onChooseManual }); });
const sheet = () => host.querySelector('[role="dialog"]');

beforeEach(() => {
  vi.clearAllMocks();
  onChooseManual.mockResolvedValue(undefined);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  resetNativeBridge();
});

describe('on the web', () => {
  it('asks the server which items can be paid by card, for the member', async () => {
    mocks.getCardMethods.mockResolvedValue(null);
    await render();
    expect(mocks.getCardMethods).toHaveBeenCalledWith('credit_pack', 'user-1');
  });

  it('runs the manual handler at once when card is closed for the item', async () => {
    mocks.getCardMethods.mockResolvedValue(open({}));
    await render();
    await choose();
    expect(onChooseManual).toHaveBeenCalledTimes(1);
    expect(sheet()).toBeNull();
  });

  it('opens the method sheet, and not the manual handler, when card is open for the item', async () => {
    mocks.getCardMethods.mockResolvedValue(open({ 'pack-1': { amount_minor: 499, currency: 'usd' } }));
    await render();
    await choose();
    expect(sheet()?.textContent).toBe('Starter');
    expect(onChooseManual).not.toHaveBeenCalled();
  });
});

describe('in the native app (it sells nothing, by card or by bank transfer)', () => {
  beforeEach(() => installNativeBridge({ platform: 'android', appVersion: '1.0.0' } as unknown as NativeBridge));

  it('never asks the server which items can be paid by card', async () => {
    mocks.getCardMethods.mockResolvedValue(open({ 'pack-1': { amount_minor: 499, currency: 'usd' } }));
    await render();
    await choose();
    expect(mocks.getCardMethods).not.toHaveBeenCalled();
  });

  it('opens no sheet and runs no manual handler, even when it is called', async () => {
    mocks.getCardMethods.mockResolvedValue(open({ 'pack-1': { amount_minor: 499, currency: 'usd' } }));
    await render();
    await choose();
    expect(sheet()).toBeNull();
    expect(onChooseManual).not.toHaveBeenCalled();
    expect(choice.choosing).toBe(false);
  });
});
