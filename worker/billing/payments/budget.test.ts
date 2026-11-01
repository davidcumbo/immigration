import { describe, expect, it } from 'vitest';
import { createHandyPayClient } from '../handypay/client';
import { createFakeHandyPay, TEST_API_KEY } from '../handypay/testkit';
import {
  createPaymentBudget,
  drainPaymentBudget,
  HP_BUCKETS,
  HP_BUDGET_MAX,
  HP_BUDGET_SUBJECT,
  HP_BUDGET_WINDOW_SECONDS,
  type BudgetLane,
} from './budget';
import { createWindowLimiter } from './testkit';

const LANES: BudgetLane[] = ['create', 'confirm', 'hook', 'manage', 'background', 'health'];

describe('the constants (D07)', () => {
  it('are the six lanes and the maxima of the design: 61 per window, at most 793 per hour', () => {
    expect(HP_BUDGET_SUBJECT).toBe('global');
    expect(HP_BUDGET_WINDOW_SECONDS).toBe(300);
    expect(HP_BUCKETS).toEqual({ create: 'hp-create', confirm: 'hp-confirm', hook: 'hp-hook', manage: 'hp-manage', background: 'hp-bg', health: 'hp-health' });
    expect(HP_BUDGET_MAX).toEqual({ create: 20, confirm: 10, hook: 15, manage: 5, background: 10, health: 1 });
    const perWindow = Object.values(HP_BUDGET_MAX).reduce((sum, max) => sum + max, 0);
    expect(perWindow).toBe(61);
    // Any 60 minutes touch at most 13 windows of 5 minutes.
    expect(perWindow * 13).toBe(793);
    expect(perWindow * 13).toBeLessThan(1000);
  });

  it('give every lane its own bucket, and the tests below walk every lane there is', () => {
    expect(Object.keys(HP_BUCKETS).sort()).toEqual([...LANES].sort());
    expect(new Set(Object.values(HP_BUCKETS)).size).toBe(LANES.length);
  });
});

describe('createPaymentBudget', () => {
  it.each(LANES)('charges the %s lane to its own bucket, under the global subject, for one unit', async (lane) => {
    const counter = createWindowLimiter();
    expect(await createPaymentBudget(counter.limiter, lane).take('read')).toBe(true);
    expect(counter.asks).toEqual([{ subject: 'global', bucket: HP_BUCKETS[lane], windowSeconds: 300, max: HP_BUDGET_MAX[lane], cost: 1, granted: true }]);
  });

  it.each(LANES)('grants exactly %s-lane maximum requests in a window and then refuses', async (lane) => {
    const counter = createWindowLimiter();
    const budget = createPaymentBudget(counter.limiter, lane);
    for (let spent = 0; spent < HP_BUDGET_MAX[lane]; spent += 1) expect(await budget.take('create')).toBe(true);
    expect(await budget.take('create')).toBe(false);
  });

  it('charges the lane, whatever the kind of request the client says it is', async () => {
    const counter = createWindowLimiter();
    const budget = createPaymentBudget(counter.limiter, 'confirm');
    await budget.take('create');
    await budget.take('read');
    await budget.take('manage');
    expect(counter.asks.map((ask) => ask.bucket)).toEqual(['hp-confirm', 'hp-confirm', 'hp-confirm']);
  });

  it('keeps the lanes independent: an exhausted lane does not touch another', async () => {
    const counter = createWindowLimiter();
    const confirm = createPaymentBudget(counter.limiter, 'confirm');
    const health = createPaymentBudget(counter.limiter, 'health');
    for (let index = 0; index < 50; index += 1) await confirm.take('read');
    expect(await confirm.take('read')).toBe(false);
    expect(await health.take('read')).toBe(true);
  });

  // The mutation "take returns true when the limiter errors" must turn these red.
  it('FAILS CLOSED when the limiter throws', async () => {
    const budget = createPaymentBudget(async () => {
      throw new Error('durable object unavailable');
    }, 'create');
    expect(await budget.take('create')).toBe(false);
  });

  it('FAILS CLOSED when the limiter rejects asynchronously', async () => {
    const budget = createPaymentBudget(() => Promise.reject(new Error('timeout')), 'hook');
    expect(await budget.take('read')).toBe(false);
  });

  it.each([undefined, null, 1, 'true', {}, 'allowed'])('takes only the boolean true for a yes (%j)', async (answer) => {
    // @ts-expect-error deliberately not a boolean
    const budget = createPaymentBudget(async () => answer, 'create');
    expect(await budget.take('create')).toBe(false);
  });

  it('is what the HandyPay client asks before every request: a refusal sends nothing and is budget_exhausted, not a provider failure', async () => {
    const counter = createWindowLimiter();
    const fake = createFakeHandyPay();
    const client = createHandyPayClient({ apiKey: TEST_API_KEY, fetch: fake.fetch, budget: createPaymentBudget(counter.limiter, 'health') });
    await client.listWebhookEndpoints();
    const refused = await client.listWebhookEndpoints().catch((error: unknown) => error);
    expect(refused).toMatchObject({ kind: 'budget_exhausted', status: null });
    expect(fake.requests).toHaveLength(1);
  });
});

describe('drainPaymentBudget (the answer to a HandyPay 429)', () => {
  it('spends what is left in every one of the six buckets, so nothing else is sent until the window turns', async () => {
    const counter = createWindowLimiter();
    await drainPaymentBudget(counter.limiter);
    for (const lane of LANES) expect(counter.used(HP_BUCKETS[lane])).toBe(HP_BUDGET_MAX[lane]);
    for (const lane of LANES) expect(await createPaymentBudget(counter.limiter, lane).take('read')).toBe(false);
  });

  it('drains a partly used window down to zero, whatever is left', async () => {
    const counter = createWindowLimiter();
    const create = createPaymentBudget(counter.limiter, 'create');
    const hook = createPaymentBudget(counter.limiter, 'hook');
    for (let index = 0; index < 7; index += 1) await create.take('create');
    for (let index = 0; index < 14; index += 1) await hook.take('read');
    await drainPaymentBudget(counter.limiter);
    expect(await create.take('create')).toBe(false);
    expect(await hook.take('read')).toBe(false);
    expect(counter.used('hp-create')).toBe(20);
    expect(counter.used('hp-hook')).toBe(15);
  });

  it('opens again when the window turns', async () => {
    const counter = createWindowLimiter();
    await drainPaymentBudget(counter.limiter);
    counter.reset();
    expect(await createPaymentBudget(counter.limiter, 'background').take('read')).toBe(true);
  });

  it('never throws, even when the limiter is down', async () => {
    await expect(
      drainPaymentBudget(async () => {
        throw new Error('down');
      }),
    ).resolves.toBeUndefined();
  });
});
