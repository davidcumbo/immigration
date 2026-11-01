import { describe, expect, it } from 'vitest';
import { cheapestCreditPackage, type CreditPackage } from './creditsClient';
import { creditsRunningLow, currentPlanIdOf, describePlanPrice, LOW_CREDIT_BALANCE, mergeUsageStatus, type AiPlan, type AiUsageStatus } from './aiUsageClient';

const window = (limit: number, remaining: number) => ({ used: limit - remaining, limit, remaining, percent: limit > 0 ? ((limit - remaining) / limit) * 100 : 0, resets_at: null });

function usage(overrides: { balance?: number; subscription?: 'active' | 'expired' | null; session?: [number, number]; week?: [number, number] } = {}): AiUsageStatus {
  const { balance = 3, subscription = null, session = [0, 0], week = [0, 0] } = overrides;
  return {
    plan: subscription ? { id: 'plan-pro', name: 'Pro', is_default: false } : null,
    subscription: subscription ? { id: 's1', status: subscription, current_period_start: '', current_period_end: '' } : null,
    session: { ...window(session[0], session[1]), window_hours: 5 },
    week: window(week[0], week[1]),
    credits: { balance },
  } as unknown as AiUsageStatus;
}

describe('when the chat offers the one-click credits (creditsRunningLow)', () => {
  it('is false with no reading, and with a wallet that is not low', () => {
    expect(creditsRunningLow(null)).toBe(false);
    expect(creditsRunningLow(undefined)).toBe(false);
    expect(creditsRunningLow(usage({ balance: LOW_CREDIT_BALANCE }))).toBe(false);
    expect(creditsRunningLow(usage({ balance: 500 }))).toBe(false);
  });

  it('is true for a low wallet with no active plan', () => {
    expect(creditsRunningLow(usage({ balance: LOW_CREDIT_BALANCE - 1 }))).toBe(true);
    expect(creditsRunningLow(usage({ balance: 0, subscription: 'expired' }))).toBe(true);
  });

  it('is false for a low wallet behind a plan that still has room, true once its session or week is nearly used', () => {
    expect(creditsRunningLow(usage({ balance: 2, subscription: 'active', session: [100, 80], week: [500, 400] }))).toBe(false);
    expect(creditsRunningLow(usage({ balance: 2, subscription: 'active', session: [100, 5], week: [500, 400] }))).toBe(true);
    expect(creditsRunningLow(usage({ balance: 2, subscription: 'active', session: [100, 80], week: [500, 20] }))).toBe(true);
  });
});

describe('the cheapest pack', () => {
  const pack = (id: string, price_cents: number): CreditPackage => ({ id, name: id, credits_amount: price_cents, price_cents, currency: 'EUR', is_active: true, sort_order: 0 });

  it('is the one with the lowest price, wherever it stands in the list', () => {
    expect(cheapestCreditPackage([pack('big', 2000), pack('small', 100), pack('mid', 500)])?.id).toBe('small');
  });

  it('is none when there are no packs', () => {
    expect(cheapestCreditPackage([])).toBeNull();
  });
});

describe('the plan helpers the Credits page and the buy modal share', () => {
  const plan = (overrides: Partial<AiPlan>): AiPlan => ({
    id: 'p', code: 'p', name: 'P', description_pt: null, description_en: null, price_amount: 5, currency: 'EUR', billing_interval: 'monthly',
    session_window_hours: 5, session_limit: 1, weekly_limit: 1, weekly_advanced_limit: 0, included_credits: 0, is_default: false, is_active: true,
    sort_order: 0, perks_pt: null, perks_en: null, ...overrides,
  });
  const t = (key: string) => key;

  it('writes a free plan as free and a paid plan with its interval', () => {
    expect(describePlanPrice(plan({ is_default: true, price_amount: 0 }), t)).toBe('aiPlanFreePrice');
    expect(describePlanPrice(plan({ price_amount: 0 }), t)).toBe('aiPlanFreePrice');
    expect(describePlanPrice(plan({ billing_interval: 'annual' }), t)).toMatch(/aiBillingIntervalAnnual$/);
  });

  it('names the current plan: the active subscription, or the free default, otherwise none', () => {
    expect(currentPlanIdOf(usage({ subscription: 'active' }))).toBe('plan-pro');
    expect(currentPlanIdOf(usage({ subscription: 'expired' }))).toBeNull();
    expect(currentPlanIdOf(null)).toBeNull();
  });
});

describe('the usage the session line keeps (mergeUsageStatus)', () => {
  const full = usage({ balance: 0, subscription: 'active', session: [300, 280] });

  it('takes a whole newer snapshot as it is, and ignores an empty one', () => {
    const newer = usage({ balance: 0, subscription: 'active', session: [300, 100] });
    expect(mergeUsageStatus(full, newer)).toEqual(newer);
    expect(mergeUsageStatus(full, null)).toBe(full);
    expect(mergeUsageStatus(null, newer)).toBe(newer);
    expect(mergeUsageStatus(null, null)).toBeNull();
  });

  it('never wipes the plan or the session a snapshot does not carry', () => {
    const partial = { credits: { balance: 7 }, plan: undefined, session: undefined } as unknown as AiUsageStatus;
    const merged = mergeUsageStatus(full, partial)!;
    expect(merged.plan).toBe(full.plan);
    expect(merged.session).toBe(full.session);
    expect(merged.credits.balance).toBe(7);
  });
});
