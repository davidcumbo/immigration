import { describe, expect, it, vi } from 'vitest';
import { handleSubscriptionStripeEvent, planSubscriptionAction } from './subscriptions';

const USER = '11111111-1111-4111-8111-111111111111';
const PLAN = '22222222-2222-4222-8222-222222222222';

function session(extra: Record<string, unknown> = {}, metadata: Record<string, string> = { purpose: 'ai_subscription', user_id: USER, plan_id: PLAN }) {
  return {
    id: 'evt_1Test0000000001',
    type: 'checkout.session.completed',
    data: { object: { object: 'checkout.session', id: 'cs_test_abc12345', mode: 'subscription', payment_status: 'paid', subscription: 'sub_1Test000001', customer: 'cus_1Test000001', metadata, ...extra } },
  };
}

/** A service-role RPC double: every call recorded, answers scripted per function. */
function rpcDouble(answers: Record<string, (args: Record<string, unknown>) => { ok: boolean; status: number; data: any }> = {}) {
  const calls: Array<{ fn: string; args: Record<string, unknown> }> = [];
  const serviceRpc = vi.fn(async (fn: string, args: Record<string, unknown>) => {
    calls.push({ fn, args });
    if (answers[fn]) return answers[fn](args);
    if (fn === 'ai_stripe_event_begin') return { ok: true, status: 200, data: { fresh: true } };
    if (fn === 'ai_stripe_event_finish') return { ok: true, status: 200, data: { success: true } };
    return { ok: true, status: 200, data: { success: true } };
  });
  return { serviceRpc, calls, log: vi.fn() };
}

describe('mapping Stripe events to the database', () => {
  it('activates from a paid subscription checkout the Worker created', () => {
    const action = planSubscriptionAction(session());
    expect(action).toMatchObject({ fn: 'ai_stripe_activate_subscription', args: { p_session_id: 'cs_test_abc12345', p_user_id: USER, p_plan_id: PLAN, p_stripe_subscription_id: 'sub_1Test000001', p_stripe_customer_id: 'cus_1Test000001', p_period_end: null } });
  });

  it('leaves credit packs and Ads deposits to their own flows', () => {
    expect(planSubscriptionAction(session({ mode: 'payment' }, { package_id: 'x', user_id: USER }))).toBe('not_subscription');
    expect(planSubscriptionAction(session({ mode: 'payment' }, { purpose: 'ad_deposit', ad_payment_id: PLAN }))).toBe('not_subscription');
    expect(planSubscriptionAction({ type: 'charge.refunded', data: { object: { id: 'ch_1', payment_intent: 'pi_9' } } })).toBe('not_subscription');
  });

  it('ignores an unpaid session and a session whose identifiers are not ours to trust', () => {
    expect(planSubscriptionAction(session({ payment_status: 'unpaid' }))).toBe('handled');
    expect(planSubscriptionAction(session({}, { purpose: 'ai_subscription', user_id: 'not-a-uuid', plan_id: PLAN }))).toBe('handled');
    expect(planSubscriptionAction(session({ subscription: 'weird' }))).toBe('handled');
    expect(planSubscriptionAction(session({ customer: 'odd' }))).toMatchObject({ args: { p_stripe_customer_id: null } });
  });

  it('renews from a paid invoice, granting credits only for renewals, with the invoice period', () => {
    const invoice = { type: 'invoice.paid', data: { object: { id: 'in_1Test00000001', subscription: 'sub_1Test000001', billing_reason: 'subscription_cycle', lines: { data: [{ period: { end: 1_800_000_000 } }] } } } };
    expect(planSubscriptionAction(invoice)).toMatchObject({ fn: 'ai_stripe_renew_subscription', args: { p_stripe_subscription_id: 'sub_1Test000001', p_invoice_id: 'in_1Test00000001', p_period_end: new Date(1_800_000_000 * 1000).toISOString(), p_grant_credits: true } });
    const first = { type: 'invoice.paid', data: { object: { id: 'in_1Test00000002', parent: { subscription_details: { subscription: { id: 'sub_1Test000001' } } }, billing_reason: 'subscription_create' } } };
    expect(planSubscriptionAction(first)).toMatchObject({ fn: 'ai_stripe_renew_subscription', args: { p_stripe_subscription_id: 'sub_1Test000001', p_grant_credits: false, p_period_end: null } });
    expect(planSubscriptionAction({ type: 'invoice.paid', data: { object: { id: 'in_1Test00000003' } } })).toBe('not_subscription');
  });

  it('syncs subscription updates and treats a deletion as cancelled', () => {
    const updated = { type: 'customer.subscription.updated', data: { object: { id: 'sub_1Test000001', status: 'active', cancel_at_period_end: true, items: { data: [{ current_period_end: 1_800_000_000 }] } } } };
    expect(planSubscriptionAction(updated)).toMatchObject({ fn: 'ai_stripe_sync_subscription', args: { p_status: 'active', p_cancel_at_period_end: true, p_period_end: new Date(1_800_000_000 * 1000).toISOString() } });
    const deleted = { type: 'customer.subscription.deleted', data: { object: { id: 'sub_1Test000001', status: 'canceled' } } };
    expect(planSubscriptionAction(deleted)).toMatchObject({ fn: 'ai_stripe_sync_subscription', args: { p_status: 'canceled', p_cancel_at_period_end: null, p_period_end: null } });
  });

  it('marks an abandoned subscription checkout expired', () => {
    expect(planSubscriptionAction({ ...session(), type: 'checkout.session.expired' })).toMatchObject({ fn: 'ai_stripe_expire_checkout', args: { p_session_id: 'cs_test_abc12345' } });
  });
});

describe('delivering an event once', () => {
  it('claims the event, applies it and finishes the claim', async () => {
    const rpc = rpcDouble();
    expect(await handleSubscriptionStripeEvent(session(), rpc)).toBe('handled');
    expect(rpc.calls.map((c) => c.fn)).toEqual(['ai_stripe_event_begin', 'ai_stripe_activate_subscription', 'ai_stripe_event_finish']);
    expect(rpc.calls[0].args).toEqual({ p_event_id: 'evt_1Test0000000001', p_type: 'checkout.session.completed' });
  });

  it('does nothing on a redelivery of a finished event', async () => {
    const rpc = rpcDouble({ ai_stripe_event_begin: () => ({ ok: true, status: 200, data: { fresh: false } }) });
    expect(await handleSubscriptionStripeEvent(session(), rpc)).toBe('handled');
    expect(rpc.calls.map((c) => c.fn)).toEqual(['ai_stripe_event_begin']);
  });

  it('asks Stripe to retry when the database fails, leaving the claim open', async () => {
    const rpc = rpcDouble({ ai_stripe_activate_subscription: () => ({ ok: false, status: 503, data: {} }) });
    expect(await handleSubscriptionStripeEvent(session(), rpc)).toBe('retry');
    expect(rpc.calls.map((c) => c.fn)).toEqual(['ai_stripe_event_begin', 'ai_stripe_activate_subscription']);
    const claimFailed = rpcDouble({ ai_stripe_event_begin: () => ({ ok: false, status: 500, data: {} }) });
    expect(await handleSubscriptionStripeEvent(session(), claimFailed)).toBe('retry');
    expect(claimFailed.calls).toHaveLength(1);
  });

  it('hands back an invoice of a subscription this product never created', async () => {
    const rpc = rpcDouble({ ai_stripe_renew_subscription: () => ({ ok: true, status: 200, data: { success: false, reason: 'unknown_subscription' } }) });
    const invoice = { id: 'evt_1Test0000000002', type: 'invoice.paid', data: { object: { id: 'in_1Test00000009', subscription: 'sub_1Other000001', billing_reason: 'subscription_cycle' } } };
    expect(await handleSubscriptionStripeEvent(invoice, rpc)).toBe('not_subscription');
    expect(rpc.calls.map((c) => c.fn)).toEqual(['ai_stripe_event_begin', 'ai_stripe_renew_subscription', 'ai_stripe_event_finish']);
  });

  it('never touches the database for events that are not ours or have no Stripe event id', async () => {
    const rpc = rpcDouble();
    expect(await handleSubscriptionStripeEvent({ type: 'charge.refunded', data: { object: { id: 'ch_1' } } }, rpc)).toBe('not_subscription');
    expect(await handleSubscriptionStripeEvent({ ...session(), id: 'forged' }, rpc)).toBe('handled');
    expect(rpc.calls).toHaveLength(0);
  });
});
