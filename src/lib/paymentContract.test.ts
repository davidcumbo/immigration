import { readFileSync } from 'node:fs';
import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  BUSINESS_PAYMENT_PURPOSES,
  CHECKOUT_STATUSES,
  isBusinessItemCode,
  isBusinessPaymentPurpose,
  isPaymentPurpose,
  isTerminalCheckoutState,
  PAYMENT_ERROR_CODES,
  PAYMENT_PURPOSES,
  toCheckoutState,
  type AdminRefundResult,
  type AdminWriteResult,
  type CheckoutState,
  type CheckoutStatus,
  type CheckoutView,
  type PaymentErrorBody,
  type PaymentPurpose,
} from './paymentContract';

// The browser, the Worker and the console all import this file, so what it exports is a wire format: a
// renamed string here is a payment screen that silently stops matching what the server sends.

describe('payment purposes', () => {
  it('are exactly the five the server accepts, in this order (the last two are HIMMIH Business, 20261106170300)', () => {
    expect([...PAYMENT_PURPOSES]).toEqual(['credit_pack', 'ai_plan', 'ad_deposit', 'business_plan', 'business_credits', 'service_booking']);
  });

  it('name the Business purposes and their item codes as the database does', () => {
    expect([...BUSINESS_PAYMENT_PURPOSES].every(isPaymentPurpose)).toBe(true);
    expect(isBusinessPaymentPurpose('business_plan') && isBusinessPaymentPurpose('business_credits')).toBe(true);
    expect(isBusinessPaymentPurpose('ad_deposit') || isBusinessPaymentPurpose('credit_pack') || isBusinessPaymentPurpose(null)).toBe(false);
    expect(['visa', 'trip', 'starter', 'pro_12'].every(isBusinessItemCode)).toBe(true);
    expect(['VISA', 'v', '1visa', "visa'", 'a'.repeat(32), '', 42].some(isBusinessItemCode)).toBe(false);
  });

  it.each(PAYMENT_PURPOSES)('accepts %s', (purpose) => {
    expect(isPaymentPurpose(purpose)).toBe(true);
  });

  it.each([
    ['another word', 'gift_card'],
    ['the wrong case', 'Credit_Pack'],
    ['padded with a space', 'ai_plan '],
    ['with a line break', 'ai_plan\n'],
    ['empty', ''],
    ['an inherited property name', 'constructor'],
    ['another inherited property name', '__proto__'],
    ['hasOwnProperty', 'hasOwnProperty'],
    ['a number', 1],
    ['null', null],
    ['undefined', undefined],
    ['an array holding a purpose', ['credit_pack']],
    ['an object', { purpose: 'credit_pack' }],
  ])('refuses %s', (_label, value) => {
    expect(isPaymentPurpose(value)).toBe(false);
  });

  it('narrows an unknown value to the purpose type', () => {
    const value: unknown = 'ad_deposit';
    if (!isPaymentPurpose(value)) throw new Error('expected a purpose');
    expectTypeOf(value).toEqualTypeOf<PaymentPurpose>();
  });
});

describe('payment error codes', () => {
  it('are the eleven the routes answer with', () => {
    expect([...PAYMENT_ERROR_CODES]).toEqual([
      'unauthorized',
      'invalid_request',
      'too_large',
      'forbidden',
      'not_found',
      'no_card_subscription',
      'card_unavailable',
      'already_subscribed',
      'checkout_in_progress',
      'rate_limited',
      'provider_unavailable',
    ]);
  });

  it('are unique machine tokens', () => {
    expect(new Set(PAYMENT_ERROR_CODES).size).toBe(PAYMENT_ERROR_CODES.length);
    for (const code of PAYMENT_ERROR_CODES) expect(code).toMatch(/^[a-z]+(?:_[a-z]+)*$/);
  });

  it('shape an error body: the legacy sentence, the code, and a retry hint only for a rate limit', () => {
    expectTypeOf<PaymentErrorBody['error']>().toEqualTypeOf<string>();
    expectTypeOf<PaymentErrorBody['code']>().toEqualTypeOf<(typeof PAYMENT_ERROR_CODES)[number]>();
    expectTypeOf<PaymentErrorBody['retry_after']>().toEqualTypeOf<number | undefined>();
  });
});

describe('checkout statuses', () => {
  it('are the eight the database holds, in lifecycle order', () => {
    expect([...CHECKOUT_STATUSES]).toEqual(['creating', 'open', 'completed', 'expired', 'failed', 'review', 'refunded', 'closed']);
  });
});

describe('toCheckoutState', () => {
  const expected: Record<CheckoutStatus, CheckoutState> = {
    creating: 'creating',
    open: 'processing',
    completed: 'completed',
    expired: 'expired',
    failed: 'failed',
    review: 'review',
    refunded: 'closed',
    closed: 'closed',
  };

  it.each(CHECKOUT_STATUSES)('maps the server status %s to what the browser shows', (status) => {
    expect(toCheckoutState(status)).toBe(expected[status]);
  });

  it('knows every status: the table above covers exactly the statuses of the contract', () => {
    expect(Object.keys(expected).sort()).toEqual([...CHECKOUT_STATUSES].sort());
  });

  it('never shows the server-only words "open" and "refunded" to a browser', () => {
    const shown = CHECKOUT_STATUSES.map(toCheckoutState) as string[];
    expect(shown).not.toContain('open');
    expect(shown).not.toContain('refunded');
  });

  it('is typed: the result is a CheckoutState, the argument a CheckoutStatus', () => {
    expectTypeOf(toCheckoutState).parameter(0).toEqualTypeOf<CheckoutStatus>();
    expectTypeOf(toCheckoutState).returns.toEqualTypeOf<CheckoutState>();
  });
});

describe('isTerminalCheckoutState', () => {
  it.each([
    ['creating', false],
    ['processing', false],
    ['completed', true],
    ['expired', true],
    ['failed', true],
    ['review', true],
    ['closed', true],
  ] as const)('%s -> %s', (state, terminal) => {
    expect(isTerminalCheckoutState(state)).toBe(terminal);
  });

  it('keeps polling for exactly the two states in which the answer can still change on its own', () => {
    const polling = CHECKOUT_STATUSES.map(toCheckoutState).filter((state) => !isTerminalCheckoutState(state));
    expect([...new Set(polling)].sort()).toEqual(['creating', 'processing']);
  });

  it('treats a refunded checkout as finished for the browser, like the closed one', () => {
    expect(isTerminalCheckoutState(toCheckoutState('refunded'))).toBe(true);
  });
});

describe('the wire types', () => {
  it('a checkout view carries no provider id, no user id and no URL', () => {
    expectTypeOf<keyof CheckoutView>().toEqualTypeOf<'id' | 'purpose' | 'state' | 'amount_minor' | 'currency' | 'completed_at' | 'failure_code' | 'superseded_request'>();
  });

  it('a refused staff write is data, discriminated by ok', () => {
    const refused: AdminWriteResult = { ok: false, reason: 'invalid_code' };
    const written: AdminWriteResult = { ok: true };
    expect([refused.ok, written.ok]).toEqual([false, true]);
    const refund: AdminRefundResult = { ok: true, refund_id: 'x', state: 'unknown', reversed_minor: 0 };
    if (refund.ok) expectTypeOf(refund.state).toEqualTypeOf<'done' | 'unknown' | 'rejected'>();
  });
});

describe('the contract file', () => {
  const source = readFileSync(new URL('./paymentContract.ts', import.meta.url), 'utf8');

  it('imports nothing and touches no browser or Worker global: it is shared by all three sides', () => {
    expect(source).not.toMatch(/^\s*import\s/m);
    expect(source).not.toMatch(/\b(?:window|document|localStorage|navigator|self|globalThis|caches|crypto)\b\s*[.[]/);
  });
});
