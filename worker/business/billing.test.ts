import { describe, expect, it, vi } from 'vitest';
import { BUSINESS_CREDITS_PURPOSE, BUSINESS_PLAN_PURPOSE, businessCreditsCheckoutForm, businessPlanCheckoutForm, handleBusinessPlanStripeEvent, readCreditCheckout, readPlanCheckout, type BusinessPlanBillingDeps } from './billing';

const CHECKOUT = '44444444-4444-4444-8444-444444444444';
const ORG = '33333333-3333-4333-8333-333333333333';

function deps(answer: { ok: boolean; status?: number; data?: unknown } = { ok: true, data: { ok: true } }) {
  const calls: Array<{ fn: string; args: Record<string, unknown> }> = [];
  const logs: string[] = [];
  const value: BusinessPlanBillingDeps = {
    serviceRpc: vi.fn(async (fn: string, args: Record<string, unknown>) => {
      calls.push({ fn, args });
      return { ok: answer.ok, status: answer.status ?? (answer.ok ? 200 : 503), data: answer.data ?? null };
    }),
    log: (event) => { logs.push(event); },
  };
  return { value, calls, logs };
}

function sessionEvent(type: string, overrides: Record<string, unknown> = {}, metadata: Record<string, unknown> = { purpose: BUSINESS_PLAN_PURPOSE, business_plan_checkout_id: CHECKOUT }) {
  return {
    id: 'evt_1234567890',
    type,
    data: {
      object: {
        object: 'checkout.session', id: 'cs_test_abcdefgh123', mode: 'payment', payment_status: 'paid',
        amount_total: 14900, currency: 'usd', payment_intent: 'pi_abcdefgh123', metadata, ...overrides,
      },
    },
  };
}

describe('the Checkout Session a plan opens', () => {
  const checkout = { checkout_id: CHECKOUT, plan_name: 'Trip', duration_months: 6, amount_cents: 14900, currency: 'USD' };

  it('charges exactly the amount the database fixed, in dollars, for one plan line', () => {
    const form = businessPlanCheckoutForm(checkout, ORG, 'https://business.immitrip.com');
    expect(form.get('mode')).toBe('payment');
    expect(form.get('line_items[0][price_data][currency]')).toBe('usd');
    expect(form.get('line_items[0][price_data][unit_amount]')).toBe('14900');
    expect(form.get('line_items[0][quantity]')).toBe('1');
    expect(form.get('line_items[0][price_data][product_data][name]')).toBe('HIMMIH Business Trip (6 months)');
    expect(businessPlanCheckoutForm({ ...checkout, duration_months: 1, plan_name: 'Passaport' }, ORG, 'https://business.immitrip.com')
      .get('line_items[0][price_data][product_data][name]')).toBe('HIMMIH Business Passaport (1 month)');
  });

  it('marks the session and its PaymentIntent as a plan, and comes back to the plan page', () => {
    const form = businessPlanCheckoutForm(checkout, ORG, 'https://business.immitrip.com');
    expect(form.get('metadata[purpose]')).toBe('business_plan');
    expect(form.get('metadata[business_plan_checkout_id]')).toBe(CHECKOUT);
    expect(form.get('metadata[organization_id]')).toBe(ORG);
    expect(form.get('payment_intent_data[metadata][purpose]')).toBe('business_plan');
    expect(form.get('payment_intent_data[metadata][business_plan_checkout_id]')).toBe(CHECKOUT);
    expect(form.get('client_reference_id')).toBe(CHECKOUT);
    expect(form.get('success_url')).toBe('https://business.immitrip.com/plan?checkout=success');
    expect(form.get('cancel_url')).toBe('https://business.immitrip.com/plan?checkout=cancelled');
  });

  it('accepts only a well-formed attempt from the database', () => {
    expect(readPlanCheckout(checkout)).toEqual(checkout);
    for (const bad of [null, 'x', { ...checkout, checkout_id: 'nope' }, { ...checkout, amount_cents: 0 }, { ...checkout, amount_cents: 14.9 },
      { ...checkout, currency: 'dollars' }, { ...checkout, duration_months: 0 }, { ...checkout, plan_name: '' }]) {
      expect(readPlanCheckout(bad), JSON.stringify(bad)).toBeNull();
    }
  });
});

describe('Stripe events for plans', () => {
  it('records a paid session with its amount, currency, session and PaymentIntent', async () => {
    const d = deps();
    expect(await handleBusinessPlanStripeEvent(sessionEvent('checkout.session.completed'), d.value)).toBe('handled');
    expect(d.calls).toEqual([{ fn: 'business_plan_complete_checkout', args: {
      p_checkout_id: CHECKOUT, p_session_id: 'cs_test_abcdefgh123', p_amount_cents: 14900, p_currency: 'usd', p_payment_intent: 'pi_abcdefgh123',
    } }]);
  });

  it('waits for an asynchronous payment to settle, then records it', async () => {
    const d = deps();
    expect(await handleBusinessPlanStripeEvent(sessionEvent('checkout.session.completed', { payment_status: 'unpaid' }), d.value)).toBe('handled');
    expect(d.calls).toEqual([]);
    expect(await handleBusinessPlanStripeEvent(sessionEvent('checkout.session.async_payment_succeeded'), d.value)).toBe('handled');
    expect(d.calls.map((c) => c.fn)).toEqual(['business_plan_complete_checkout']);
  });

  it('asks Stripe to deliver again when the database fails, and logs a refusal it cannot apply', async () => {
    expect(await handleBusinessPlanStripeEvent(sessionEvent('checkout.session.completed'), deps({ ok: false }).value)).toBe('retry');
    const refused = deps({ ok: true, data: { ok: false, reason: 'amount_mismatch' } });
    expect(await handleBusinessPlanStripeEvent(sessionEvent('checkout.session.completed'), refused.value)).toBe('handled');
    expect(refused.logs).toEqual(['business_plan_payment_not_applied']);
  });

  it('never trusts a malformed session', async () => {
    for (const event of [
      sessionEvent('checkout.session.completed', {}, { purpose: BUSINESS_PLAN_PURPOSE, business_plan_checkout_id: 'not-a-uuid' }),
      sessionEvent('checkout.session.completed', { amount_total: '14900' }),
      sessionEvent('checkout.session.completed', { id: 'evil' }),
    ]) {
      const d = deps();
      expect(await handleBusinessPlanStripeEvent(event, d.value)).toBe('handled');
      expect(d.calls).toEqual([]);
    }
  });

  it('leaves every other payment to the flows after it', async () => {
    const d = deps();
    expect(await handleBusinessPlanStripeEvent(sessionEvent('checkout.session.completed', {}, { package_id: 'x', user_id: 'y' }), d.value)).toBe('not_business');
    expect(await handleBusinessPlanStripeEvent(sessionEvent('checkout.session.completed', {}, { purpose: 'ad_deposit' }), d.value)).toBe('not_business');
    expect(await handleBusinessPlanStripeEvent({ type: 'invoice.paid', data: { object: {} } }, d.value)).toBe('not_business');
    expect(d.calls).toEqual([]);
  });

  it('expires an abandoned plan checkout', async () => {
    const d = deps();
    expect(await handleBusinessPlanStripeEvent(sessionEvent('checkout.session.expired'), d.value)).toBe('handled');
    expect(d.calls).toEqual([{ fn: 'business_plan_expire_checkout', args: { p_session_id: 'cs_test_abcdefgh123' } }]);
  });

  it('matches refunds and disputes by PaymentIntent, and hands back a charge that is not a plan', async () => {
    const refund = { type: 'charge.refunded', data: { object: { id: 'ch_1', payment_intent: 'pi_abcdefgh123', amount_refunded: 14900 } } };
    const ours = deps({ ok: true, data: { ok: true } });
    expect(await handleBusinessPlanStripeEvent(refund, ours.value)).toBe('handled');
    expect(ours.calls).toEqual([{ fn: 'business_plan_record_reversal', args: {
      p_payment_intent: 'pi_abcdefgh123', p_total_reversed_cents: 14900, p_kind: 'refund', p_provider_ref: 'ch_1',
    } }]);

    const dispute = { type: 'charge.dispute.created', data: { object: { id: 'dp_1', payment_intent: 'pi_abcdefgh123', amount: 14900 } } };
    const disputed = deps();
    expect(await handleBusinessPlanStripeEvent(dispute, disputed.value)).toBe('handled');
    expect(disputed.calls[0].args.p_kind).toBe('dispute');

    expect(await handleBusinessPlanStripeEvent(refund, deps({ ok: true, data: { ok: false, reason: 'unknown_payment' } }).value)).toBe('not_business');
    expect(await handleBusinessPlanStripeEvent(refund, deps({ ok: false }).value)).toBe('retry');
    const zero = deps();
    expect(await handleBusinessPlanStripeEvent({ type: 'charge.refunded', data: { object: { payment_intent: 'pi_abcdefgh123', amount_refunded: 0 } } }, zero.value)).toBe('not_business');
    expect(zero.calls).toEqual([]);
  });
});

describe('Panfilo.ai credits by card', () => {
  const CREDIT_CHECKOUT = '88888888-8888-4888-8888-888888888888';
  const pack = { checkout_id: CREDIT_CHECKOUT, pack_name: 'Growth', credits: 10000, amount_cents: 1800, currency: 'USD' };
  const creditsSession = (type: string, overrides: Record<string, unknown> = {}) =>
    sessionEvent(type, { amount_total: 1800, ...overrides }, { purpose: BUSINESS_CREDITS_PURPOSE, business_credit_checkout_id: CREDIT_CHECKOUT });

  it('charges the pack the database fixed and comes back to the Panfilo.ai page', () => {
    const form = businessCreditsCheckoutForm(pack, ORG, 'https://business.immitrip.com');
    expect(form.get('line_items[0][price_data][unit_amount]')).toBe('1800');
    expect(form.get('line_items[0][price_data][currency]')).toBe('usd');
    expect(form.get('line_items[0][price_data][product_data][name]')).toBe('Panfilo.ai for business — Growth (10000 credits)');
    expect(form.get('metadata[purpose]')).toBe('business_credits');
    expect(form.get('metadata[business_credit_checkout_id]')).toBe(CREDIT_CHECKOUT);
    expect(form.get('payment_intent_data[metadata][purpose]')).toBe('business_credits');
    expect(form.get('success_url')).toBe('https://business.immitrip.com/panfilo?credits=success');
    expect(readCreditCheckout(pack)).toEqual(pack);
    for (const bad of [null, { ...pack, credits: 0 }, { ...pack, checkout_id: 'x' }, { ...pack, amount_cents: -1 }, { ...pack, pack_name: '' }]) {
      expect(readCreditCheckout(bad), JSON.stringify(bad)).toBeNull();
    }
  });

  it('records a paid pack, expires an abandoned one, and never mixes it with a plan', async () => {
    const paid = deps();
    expect(await handleBusinessPlanStripeEvent(creditsSession('checkout.session.completed'), paid.value)).toBe('handled');
    expect(paid.calls).toEqual([{ fn: 'business_credit_complete_checkout', args: {
      p_checkout_id: CREDIT_CHECKOUT, p_session_id: 'cs_test_abcdefgh123', p_amount_cents: 1800, p_currency: 'usd', p_payment_intent: 'pi_abcdefgh123',
    } }]);
    const expired = deps();
    expect(await handleBusinessPlanStripeEvent(creditsSession('checkout.session.expired'), expired.value)).toBe('handled');
    expect(expired.calls).toEqual([{ fn: 'business_credit_expire_checkout', args: { p_session_id: 'cs_test_abcdefgh123' } }]);
    expect(await handleBusinessPlanStripeEvent(creditsSession('checkout.session.completed'), deps({ ok: false }).value)).toBe('retry');
    const malformed = deps();
    expect(await handleBusinessPlanStripeEvent(creditsSession('checkout.session.completed', { amount_total: 'x' }), malformed.value)).toBe('handled');
    expect(malformed.calls).toEqual([]);
  });

  it('takes a refund to a plan first, then to a pack, then hands it on', async () => {
    const refund = { type: 'charge.refunded', data: { object: { id: 'ch_9', payment_intent: 'pi_abcdefgh123', amount_refunded: 1800 } } };
    const calls: string[] = [];
    const answers: Record<string, { ok: boolean; status: number; data: unknown }> = {
      business_plan_record_reversal: { ok: true, status: 200, data: { ok: false, reason: 'unknown_payment' } },
      business_credit_record_reversal: { ok: true, status: 200, data: { ok: true } },
    };
    const value = { serviceRpc: vi.fn(async (fn: string) => { calls.push(fn); return answers[fn]; }) };
    expect(await handleBusinessPlanStripeEvent(refund, value)).toBe('handled');
    expect(calls).toEqual(['business_plan_record_reversal', 'business_credit_record_reversal']);

    answers.business_credit_record_reversal = { ok: true, status: 200, data: { ok: false, reason: 'unknown_payment' } };
    expect(await handleBusinessPlanStripeEvent(refund, value)).toBe('not_business');
    answers.business_credit_record_reversal = { ok: false, status: 503, data: null };
    expect(await handleBusinessPlanStripeEvent(refund, value)).toBe('retry');
  });

  it('hands a refund on to the platform while the Business migrations are not applied (never an endless retry)', async () => {
    const refund = { type: 'charge.dispute.created', data: { object: { id: 'dp_9', payment_intent: 'pi_abcdefgh123', amount: 500 } } };
    const missing = { ok: false, status: 404, data: { code: 'PGRST202', message: 'Could not find the function' } };
    const value = { serviceRpc: vi.fn(async () => missing) };
    expect(await handleBusinessPlanStripeEvent(refund, value)).toBe('not_business');
    expect(value.serviceRpc).toHaveBeenCalledTimes(2);
  });
});
