// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PAYMENT_ERROR_CODES } from '../../lib/paymentContract';
import type { MethodsResponse, StartCheckoutResponse } from '../../lib/paymentContract';

const CHECKOUT_ID = '3f2b8c1e-9d4a-4b6e-8f10-2a5c7d9e1b34';

const mocks = vi.hoisted(() => {
  class PaymentRequestError extends Error {
    readonly code: string;
    readonly retryAfter: number | null;
    constructor(code: string, retryAfter: number | null = null) {
      super(code);
      this.name = 'PaymentRequestError';
      this.code = code;
      this.retryAfter = retryAfter;
    }
  }
  return {
    // The translation function returns the KEY: these tests do not depend on the dictionaries.
    t: (key: string) => key,
    startCardCheckout: vi.fn(),
    getCardMethods: vi.fn(),
    navigateToCheckout: vi.fn(),
    rememberPendingCheckout: vi.fn(),
    forgetPendingCheckout: vi.fn(),
    PaymentRequestError,
  };
});
vi.mock('../../lib/LanguageContext', () => ({ useLanguage: () => ({ t: mocks.t, language: 'en' }) }));
vi.mock('../../lib/navigateToCheckout', () => ({ navigateToCheckout: mocks.navigateToCheckout }));
vi.mock('../../lib/paymentReturn', () => ({
  rememberPendingCheckout: mocks.rememberPendingCheckout,
  forgetPendingCheckout: mocks.forgetPendingCheckout,
}));
vi.mock('../../lib/paymentsClient', () => ({
  startCardCheckout: mocks.startCardCheckout,
  getCardMethods: mocks.getCardMethods,
  PaymentRequestError: mocks.PaymentRequestError,
}));
vi.mock('./PaymentElementModal', () => ({ PaymentElementModal: () => null }));

const PaymentRequestError = mocks.PaymentRequestError;
import { PaymentMethodSheet, type PaymentMethodSheetProps } from './PaymentMethodSheet';
import { CARD_ANSWER_PATIENCE_MS, cardQuoteFor, useCardMethods } from './useCardMethods';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.startCardCheckout.mockResolvedValue({ mode: 'hosted', url: 'https://pay.example/session', checkout_id: CHECKOUT_ID, reused: false } satisfies StartCheckoutResponse);
  mocks.navigateToCheckout.mockReturnValue(true);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = '';
});

const flush = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

function sheetProps(overrides: Partial<PaymentMethodSheetProps> = {}): PaymentMethodSheetProps {
  return {
    purpose: 'credit_pack', itemId: 'pack-1', itemLabel: '75 credits', priceLabel: '$4.99', currency: 'usd', userId: 'user-1',
    onChooseManual: vi.fn(async () => {}), onClose: vi.fn(), ...overrides,
  };
}

async function openSheet(overrides: Partial<PaymentMethodSheetProps> = {}) {
  const props = sheetProps(overrides);
  await act(async () => root.render(<PaymentMethodSheet {...props} />));
  return props;
}

const dialog = () => document.body.querySelector<HTMLElement>('[role="dialog"]');
const options = () => {
  const [card, manual] = Array.from(document.body.querySelectorAll<HTMLButtonElement>('[role="group"] button'));
  return { card, manual };
};
const alertText = () => document.body.querySelector('[role="alert"]')?.textContent ?? null;
const click = (element: Element) => act(async () => { (element as HTMLElement).click(); });
const pageshow = (persisted: boolean) => act(async () => { window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted })); });

describe('the sheet shows both ways to pay with the owner promises', () => {
  it('lists card and bank transfer side by side, each with its promise key', async () => {
    await openSheet();
    const { card, manual } = options();
    expect(card.textContent).toContain('payMethodCardTitle');
    expect(card.textContent).toContain('payMethodCardPromise');
    expect(manual.textContent).toContain('payMethodManualTitle');
    expect(manual.textContent).toContain('payMethodManualPromise');
    expect(dialog()?.textContent).toContain('payMethodTitle');
    const buttons = document.body.querySelectorAll('[role="group"] button');
    expect(buttons).toHaveLength(3);
    expect(buttons[2]?.textContent).toContain('payMethodCryptoTitle');
  });

  it('is titled with the item name and price', async () => {
    await openSheet();
    expect(dialog()?.getAttribute('aria-label')).toBe('75 credits · $4.99');
  });

  it('shows the pending-request and plan-replacement notes only when asked', async () => {
    await openSheet();
    expect(dialog()?.textContent).not.toContain('payPendingRequestNote');
    expect(dialog()?.textContent).not.toContain('payPlanReplaceNote');
    await openSheet({ pendingRequestNote: true, replaceNote: true });
    expect(dialog()?.textContent).toContain('payPendingRequestNote');
    expect(dialog()?.textContent).toContain('payPlanReplaceNote');
  });
});

describe('what the member is told before he commits (L8-3, L8-9)', () => {
  const RECURRING = '$74.99/quarter';

  it('says a plan paid by card renews by itself, at what price, how to stop it, and that bank transfer is one period', async () => {
    await openSheet({ purpose: 'ai_plan', recurringPriceLabel: RECURRING });
    const { card, manual } = options();
    expect(card.textContent).toContain('payPlanCardTerms');
    expect(manual.textContent).toContain('payPlanManualTerms');
  });

  it('shows no renewal sentence for a credit pack, which is paid once', async () => {
    await openSheet();
    expect(dialog()?.textContent).not.toContain('payPlanCardTerms');
    expect(dialog()?.textContent).not.toContain('payPlanManualTerms');
  });

  it('puts the renewal sentences into the description of their own option', async () => {
    await openSheet({ purpose: 'ai_plan', recurringPriceLabel: RECURRING });
    const { card, manual } = options();
    const described = (button: HTMLButtonElement) => (button.getAttribute('aria-describedby') ?? '').split(' ').map((id) => document.getElementById(id)?.textContent);
    expect(described(card)).toEqual(['payMethodCardPromise', 'payPlanCardTerms', 'payCardChargeNote']);
    expect(described(manual)).toEqual(['payMethodManualPromise', 'payPlanManualTerms']);
  });

  it('tells the member which currency the card is charged in, on the card option only', async () => {
    await openSheet({ currency: 'usd' });
    const { card, manual } = options();
    expect(card.textContent).toContain('payCardChargeNote');
    expect(manual.textContent).not.toContain('payCardChargeNote');
  });
});

describe('the sheet is an accessible dialog', () => {
  it('is a modal dialog with a name, moves focus in and gives it back on Escape', async () => {
    const opener = document.createElement('button');
    document.body.append(opener);
    opener.focus();
    const props = await openSheet();
    const panel = dialog();
    expect(panel?.getAttribute('aria-modal')).toBe('true');
    expect(panel?.getAttribute('aria-label')).toBeTruthy();
    expect(panel?.contains(document.activeElement)).toBe(true);
    await act(async () => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); });
    expect(props.onClose).toHaveBeenCalledTimes(1);
    await act(async () => root.render(<div />));
    expect(document.activeElement).toBe(opener);
  });

  it('gives each option an explicit accessible name and description, and 44 px touch targets', async () => {
    await openSheet();
    const { card, manual } = options();
    for (const [button, name, promise] of [[card, 'payMethodCardTitle', 'payMethodCardPromise'], [manual, 'payMethodManualTitle', 'payMethodManualPromise']] as const) {
      expect(document.getElementById(button.getAttribute('aria-labelledby') ?? '')?.textContent).toBe(name);
      // The promise is the first thing a screen reader adds to the name; the terms and the currency follow it.
      expect(document.getElementById((button.getAttribute('aria-describedby') ?? '').split(' ')[0])?.textContent).toBe(promise);
      expect(button.className).toContain('min-h-11');
    }
    expect(document.getElementById(dialog()?.querySelector('[role="group"]')?.getAttribute('aria-labelledby') ?? '')?.textContent).toBe('payMethodTitle');
  });

  it('keeps the progress text in a polite status region and the errors in an alert', async () => {
    const start = deferred<StartCheckoutResponse>();
    mocks.startCardCheckout.mockReturnValue(start.promise);
    await openSheet();
    const status = document.body.querySelector('[role="status"]');
    expect(status?.textContent).toBe('');
    await click(options().card);
    expect(document.body.querySelector('[role="status"]')?.textContent).toBe('payCardOpening');
    start.reject(new PaymentRequestError('card_unavailable'));
    await flush();
    expect(document.body.querySelector('[role="status"]')?.textContent).toBe('');
    expect(document.body.querySelector('[role="alert"]')).not.toBeNull();
  });

  it('answers a Close, Escape or backdrop press while the checkout opens with a sentence, and closes normally afterwards', async () => {
    const start = deferred<StartCheckoutResponse>();
    mocks.startCardCheckout.mockReturnValue(start.promise);
    const props = await openSheet();
    await click(options().card);
    await act(async () => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); });
    expect(props.onClose).not.toHaveBeenCalled();
    expect(document.body.querySelector('[role="status"]')?.textContent).toBe('payCardStillOpening');
    start.reject(new PaymentRequestError('card_unavailable'));
    await flush();
    expect(document.body.querySelector('[role="status"]')?.textContent).toBe('');
    await act(async () => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); });
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it('sets the failure and the notes on the recessed ground, with a red border and red text only, and hands the focus back to the card button', async () => {
    mocks.startCardCheckout.mockRejectedValue(new PaymentRequestError('card_unavailable'));
    await openSheet({ pendingRequestNote: true });
    await click(options().card);
    await flush();
    const alert = document.body.querySelector('[role="alert"]');
    // Not bg-surface: inside a liquid dialog that class becomes the lighter glass veil.
    expect(alert?.className).toContain('bg-input');
    expect(alert?.className).not.toContain('bg-surface');
    expect(alert?.className).toContain('border-error');
    expect(alert?.className).toContain('text-error');
    expect(alert?.className).not.toMatch(/bg-(error|red)/);
    const note = Array.from(dialog()?.querySelectorAll('p') ?? []).find((p) => p.textContent === 'payPendingRequestNote');
    expect(note?.className).toContain('bg-input');
    await flush();
    expect(document.activeElement).toBe(options().card);
  });

  it('names the busy spinner and marks the busy control', async () => {
    mocks.startCardCheckout.mockReturnValue(deferred<StartCheckoutResponse>().promise);
    await openSheet();
    await click(options().card);
    const { card, manual } = options();
    expect(card.getAttribute('aria-busy')).toBe('true');
    expect(card.querySelector('[role="img"]')?.getAttribute('aria-label')).toBe('payCardOpening');
    expect(card.disabled).toBe(true);
    expect(manual.disabled).toBe(true);
  });
});

describe('choosing card', () => {
  it('starts the checkout for the item, remembers it BEFORE leaving, then navigates and stays busy', async () => {
    const order: string[] = [];
    mocks.rememberPendingCheckout.mockImplementation(() => { order.push('remember'); });
    mocks.navigateToCheckout.mockImplementation(() => { order.push('navigate'); return true; });
    await openSheet({ purpose: 'ai_plan', itemId: 'plan-9' });
    await click(options().card);
    await flush();
    expect(mocks.startCardCheckout).toHaveBeenCalledWith('ai_plan', 'plan-9', 'user-1');
    expect(mocks.rememberPendingCheckout).toHaveBeenCalledWith({ checkoutId: CHECKOUT_ID, purpose: 'ai_plan' });
    expect(mocks.navigateToCheckout).toHaveBeenCalledWith('https://pay.example/session');
    expect(order).toEqual(['remember', 'navigate']);
    expect(options().card.disabled).toBe(true);
    expect(options().manual.disabled).toBe(true);
    expect(alertText()).toBeNull();
  });

  it('ignores a second click while the first is on its way', async () => {
    mocks.startCardCheckout.mockReturnValue(deferred<StartCheckoutResponse>().promise);
    await openSheet();
    const { card, manual } = options();
    await act(async () => { card.click(); card.click(); manual.click(); });
    expect(mocks.startCardCheckout).toHaveBeenCalledTimes(1);
  });

  it('does not close while the start is on its way', async () => {
    mocks.startCardCheckout.mockReturnValue(deferred<StartCheckoutResponse>().promise);
    const props = await openSheet();
    await click(options().card);
    await act(async () => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); });
    expect(props.onClose).not.toHaveBeenCalled();
  });

  it('shows the general failure and frees the buttons when the checkout address is refused', async () => {
    mocks.navigateToCheckout.mockReturnValue(false);
    await openSheet();
    await click(options().card);
    await flush();
    expect(alertText()).toBe('payCardFailed');
    expect(mocks.forgetPendingCheckout).toHaveBeenCalled();
    expect(options().card.disabled).toBe(false);
    expect(options().manual.disabled).toBe(false);
  });

  it.each([
    ['card_unavailable', 'payCardUnavailable'],
    ['already_subscribed', 'payAlreadySubscribed'],
    ['checkout_in_progress', 'payInProgress'],
    ['rate_limited', 'payTooManyAttempts'],
    ['provider_unavailable', 'payCardFailed'],
    ['forbidden', 'payCardFailed'],
  ] as const)('a %s refusal is the red sentence %s and the bank transfer stays enabled', async (code, key) => {
    mocks.startCardCheckout.mockRejectedValue(new PaymentRequestError(code));
    await openSheet();
    await click(options().card);
    await flush();
    const alert = document.body.querySelector('[role="alert"]');
    expect(alert?.textContent).toBe(key);
    expect(alert?.className).toContain('text-error');
    expect(options().manual.disabled).toBe(false);
    expect(options().card.disabled).toBe(false);
    expect(options().card.getAttribute('aria-busy')).toBe('false');
    expect(mocks.navigateToCheckout).not.toHaveBeenCalled();
  });

  it('maps every server code to some sentence, never to the server text', async () => {
    for (const code of PAYMENT_ERROR_CODES) {
      mocks.startCardCheckout.mockRejectedValue(new PaymentRequestError(code));
      await openSheet();
      await click(options().card);
      await flush();
      expect(alertText(), code).toMatch(/^pay[A-Z]\w+$/);
      await act(async () => root.render(<div />));
    }
  });

  it('treats anything that is not a payment error as the general failure', async () => {
    mocks.startCardCheckout.mockRejectedValue(new TypeError('Failed to fetch'));
    await openSheet();
    await click(options().card);
    await flush();
    expect(alertText()).toBe('payCardFailed');
  });

  it('clears the previous failure when the member tries again', async () => {
    mocks.startCardCheckout.mockRejectedValueOnce(new PaymentRequestError('rate_limited'));
    await openSheet();
    await click(options().card);
    await flush();
    expect(alertText()).toBe('payTooManyAttempts');
    mocks.startCardCheckout.mockReturnValue(deferred<StartCheckoutResponse>().promise);
    await click(options().card);
    expect(alertText()).toBeNull();
  });
});

describe('choosing bank transfer', () => {
  it('runs the unchanged manual handler once, forgets any pending card checkout and closes', async () => {
    const manual = deferred<void>();
    const props = await openSheet({ onChooseManual: vi.fn(() => manual.promise) });
    await act(async () => { options().manual.click(); options().manual.click(); });
    expect(props.onChooseManual).toHaveBeenCalledTimes(1);
    expect(mocks.forgetPendingCheckout).toHaveBeenCalled();
    expect(options().card.disabled).toBe(true);
    expect(props.onClose).not.toHaveBeenCalled();
    manual.resolve();
    await flush();
    expect(props.onClose).toHaveBeenCalledTimes(1);
    expect(mocks.startCardCheckout).not.toHaveBeenCalled();
  });

  it('is still usable after a card failure', async () => {
    mocks.startCardCheckout.mockRejectedValue(new PaymentRequestError('card_unavailable'));
    const props = await openSheet();
    await click(options().card);
    await flush();
    await click(options().manual);
    await flush();
    expect(props.onChooseManual).toHaveBeenCalledTimes(1);
  });
});

describe('coming back through the browser cache', () => {
  it('a persisted pageshow frees the buttons and closes the sheet', async () => {
    mocks.startCardCheckout.mockReturnValue(deferred<StartCheckoutResponse>().promise);
    const props = await openSheet();
    await click(options().card);
    expect(options().card.disabled).toBe(true);
    await pageshow(true);
    expect(props.onClose).toHaveBeenCalledTimes(1);
    expect(options().card.disabled).toBe(false);
    expect(options().manual.disabled).toBe(false);
  });

  it('a persisted pageshow forgets the remembered checkout: he left without paying', async () => {
    const props = await openSheet();
    await click(options().card);
    await flush();
    expect(mocks.rememberPendingCheckout).toHaveBeenCalledTimes(1);
    expect(mocks.forgetPendingCheckout).not.toHaveBeenCalled();
    await pageshow(false);
    expect(mocks.forgetPendingCheckout).not.toHaveBeenCalled();
    await pageshow(true);
    expect(props.onClose).toHaveBeenCalledTimes(1);
    expect(mocks.forgetPendingCheckout).toHaveBeenCalledTimes(1);
  });

  it('a pageshow that is not from the cache changes nothing', async () => {
    mocks.startCardCheckout.mockReturnValue(deferred<StartCheckoutResponse>().promise);
    const props = await openSheet();
    await click(options().card);
    await pageshow(false);
    expect(props.onClose).not.toHaveBeenCalled();
    expect(options().card.disabled).toBe(true);
  });

  it('stops listening when the sheet is gone', async () => {
    const props = await openSheet();
    await act(async () => root.render(<div />));
    await pageshow(true);
    expect(props.onClose).not.toHaveBeenCalled();
  });
});

describe('style rules (AGENTS.md)', () => {
  it('draws card as black bold letters on the blue accent and bank transfer in the call-to-action tokens', async () => {
    await openSheet();
    const { card, manual } = options();
    for (const name of ['bg-accent', 'text-black', 'font-bold', 'hover:bg-accent-hover']) expect(card.className.split(/\s+/)).toContain(name);
    for (const name of ['bg-cta', 'text-cta-foreground']) expect(manual.className.split(/\s+/)).toContain(name);
  });

  it('uses no yellow, amber, red fill or gradient anywhere in the sheet, even with an error showing', async () => {
    mocks.startCardCheckout.mockRejectedValue(new PaymentRequestError('card_unavailable'));
    await openSheet({ pendingRequestNote: true, replaceNote: true });
    await click(options().card);
    await flush();
    const markup = dialog()?.outerHTML ?? '';
    expect(markup).not.toMatch(/amber|yellow|gold|gradient|shadow-\[|glow/);
    expect(markup).not.toMatch(/bg-(red|error|danger|warning)/);
    expect(markup).toContain('text-error');
  });

  it('honours reduced motion: the press and the spinner animate only when motion is allowed', async () => {
    mocks.startCardCheckout.mockReturnValue(deferred<StartCheckoutResponse>().promise);
    await openSheet();
    await click(options().card);
    const markup = dialog()?.outerHTML ?? '';
    expect(markup).toContain('motion-safe:animate-spin');
    expect(markup).toContain('motion-safe:active:scale-95');
    expect(markup).not.toMatch(/(^|[\s"])animate-spin/);
  });
});

// --- useCardMethods ---------------------------------------------------------------------------

const OPEN: MethodsResponse = { purpose: 'credit_pack', card: { open: true, items: { 'pack-1': { amount_minor: 499, currency: 'usd' } } } };
const CLOSED: MethodsResponse = { purpose: 'credit_pack', card: { open: false, items: {} } };

function Probe({ purpose, userId, onReload }: { purpose: 'credit_pack' | 'ai_plan'; userId: string | undefined; onReload?: (reload: () => void) => void }) {
  const { methods, reload } = useCardMethods(purpose, userId);
  onReload?.(reload);
  return <div data-testid="probe">{methods === null || !methods.card.open ? 'closed' : `open:${Object.keys(methods.card.items).join(',')}`}</div>;
}
const probeText = () => host.querySelector('[data-testid="probe"]')?.textContent;

describe('useCardMethods', () => {
  it('reads the methods route once for the account and purpose, beside the page, and not again on re-render', async () => {
    const first = deferred<MethodsResponse | null>();
    mocks.getCardMethods.mockReturnValue(first.promise);
    await act(async () => root.render(<Probe purpose="credit_pack" userId="user-1" />));
    expect(probeText()).toBe('closed');
    first.resolve(OPEN);
    await flush();
    expect(probeText()).toBe('open:pack-1');
    await act(async () => root.render(<Probe purpose="credit_pack" userId="user-1" />));
    await flush();
    expect(mocks.getCardMethods).toHaveBeenCalledTimes(1);
    expect(mocks.getCardMethods).toHaveBeenCalledWith('credit_pack', 'user-1');
  });

  it('never polls: no timer re-reads it', async () => {
    vi.useFakeTimers();
    try {
      mocks.getCardMethods.mockResolvedValue(OPEN);
      await act(async () => root.render(<Probe purpose="credit_pack" userId="user-1" />));
      await act(async () => { await vi.advanceTimersByTimeAsync(10 * 60 * 1000); });
      expect(mocks.getCardMethods).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('is closed with no account, without asking', async () => {
    await act(async () => root.render(<Probe purpose="credit_pack" userId={undefined} />));
    await flush();
    expect(probeText()).toBe('closed');
    expect(mocks.getCardMethods).not.toHaveBeenCalled();
  });

  it('a failed read is closed, with no error', async () => {
    mocks.getCardMethods.mockResolvedValue(null);
    await act(async () => root.render(<Probe purpose="credit_pack" userId="user-1" />));
    await flush();
    expect(probeText()).toBe('closed');
  });

  it('reload reads again, and keeps showing the old answer until the new one arrives', async () => {
    let reload: () => void = () => {};
    mocks.getCardMethods.mockResolvedValueOnce(OPEN);
    await act(async () => root.render(<Probe purpose="credit_pack" userId="user-1" onReload={(fn) => { reload = fn; }} />));
    await flush();
    const next = deferred<MethodsResponse | null>();
    mocks.getCardMethods.mockReturnValueOnce(next.promise);
    await act(async () => reload());
    expect(probeText()).toBe('open:pack-1');
    next.resolve(CLOSED);
    await flush();
    expect(mocks.getCardMethods).toHaveBeenCalledTimes(2);
    expect(probeText()).toBe('closed');
  });

  it('never shows one account\'s card options to another account or purpose', async () => {
    mocks.getCardMethods.mockResolvedValueOnce(OPEN);
    await act(async () => root.render(<Probe purpose="credit_pack" userId="user-1" />));
    await flush();
    expect(probeText()).toBe('open:pack-1');
    const second = deferred<MethodsResponse | null>();
    mocks.getCardMethods.mockReturnValueOnce(second.promise);
    await act(async () => root.render(<Probe purpose="credit_pack" userId="user-2" />));
    expect(probeText()).toBe('closed');
    mocks.getCardMethods.mockResolvedValueOnce(CLOSED);
    await act(async () => root.render(<Probe purpose="ai_plan" userId="user-2" />));
    expect(probeText()).toBe('closed');
    second.resolve(OPEN);
    await flush();
    expect(probeText()).toBe('closed');
  });
});

describe('useCardMethods.whenAnswered (a tap before the answer)', () => {
  type Waiter = () => Promise<MethodsResponse | null>;
  const mountWaiter = async (userId: string | undefined) => {
    let whenAnswered: Waiter = async () => null;
    function Grab() {
      whenAnswered = useCardMethods('credit_pack', userId).whenAnswered;
      return null;
    }
    await act(async () => root.render(<Grab />));
    return () => whenAnswered();
  };

  it('is the answer itself as soon as it arrives', async () => {
    const first = deferred<MethodsResponse | null>();
    mocks.getCardMethods.mockReturnValue(first.promise);
    const wait = await mountWaiter('user-1');
    const pending = wait();
    first.resolve(OPEN);
    await expect(pending).resolves.toEqual(OPEN);
    await expect(wait()).resolves.toEqual(OPEN);
  });

  it('gives up after the patience with "closed", so a closed or slow card never blocks the manual way', async () => {
    vi.useFakeTimers();
    try {
      mocks.getCardMethods.mockReturnValue(new Promise(() => {}));
      const wait = await mountWaiter('user-1');
      const pending = wait();
      await vi.advanceTimersByTimeAsync(CARD_ANSWER_PATIENCE_MS - 1);
      let settled = false;
      void pending.then(() => { settled = true; });
      await vi.advanceTimersByTimeAsync(0);
      expect(settled).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      await expect(pending).resolves.toBeNull();
      expect(CARD_ANSWER_PATIENCE_MS).toBe(3000);
    } finally {
      vi.useRealTimers();
    }
  });

  it('is closed at once for a visitor with no account, without waiting', async () => {
    const wait = await mountWaiter(undefined);
    await expect(wait()).resolves.toBeNull();
  });
});

describe('cardQuoteFor', () => {
  it('quotes only an enabled item of an open card', () => {
    expect(cardQuoteFor(OPEN, 'pack-1')).toEqual({ amount_minor: 499, currency: 'usd' });
    expect(cardQuoteFor(OPEN, 'pack-2')).toBeUndefined();
    expect(cardQuoteFor(CLOSED, 'pack-1')).toBeUndefined();
    expect(cardQuoteFor(null, 'pack-1')).toBeUndefined();
  });

  it('does not mistake an inherited property for an item', () => {
    for (const id of ['toString', 'constructor', '__proto__', 'hasOwnProperty']) expect(cardQuoteFor(OPEN, id), id).toBeUndefined();
  });

  it('a closed card quotes nothing even if the answer still lists items', () => {
    expect(cardQuoteFor({ ...OPEN, card: { open: false, items: OPEN.card.items } }, 'pack-1')).toBeUndefined();
  });
});
