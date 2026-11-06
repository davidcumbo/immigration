import { describe, expect, it, vi } from 'vitest';
import { readSource } from '../test/readSource';
import type { CheckoutState, ConfirmResponse } from './paymentContract';
import { PAYMENT_RESUME_OFFSETS_MS, PAYMENT_SETTLE_OFFSETS_MS, settleCheckout } from './paymentSettle';

const ID = '3f2b8c1e-9d4a-4b6e-8f10-2a5c7d9e1b34';

function answer(state: CheckoutState): ConfirmResponse {
  return {
    checkout: { id: ID, purpose: 'credit_pack', state, amount_minor: 500, currency: 'usd', completed_at: null, failure_code: null, superseded_request: false },
    settled: state === 'completed',
  };
}

class FailedConfirm extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

/** A loop whose clock is a list: every wait is recorded and returns at once. */
function harness(steps: Array<ConfirmResponse | Error>, cancelAfterConfirms = Infinity) {
  const waits: number[] = [];
  let confirms = 0;
  return {
    waits,
    confirms: () => confirms,
    options: {
      sleep: async (ms: number) => { waits.push(ms); },
      isCancelled: () => confirms >= cancelAfterConfirms,
      confirm: async () => {
        const step = steps[Math.min(confirms, steps.length - 1)];
        confirms += 1;
        if (step instanceof Error) throw step;
        return step;
      },
    },
  };
}

describe('settleCheckout', () => {
  it('asks at 0, 3, 8, 16, 29 and 45 seconds, no more than six times, and then says it is still confirming', async () => {
    expect(PAYMENT_SETTLE_OFFSETS_MS).toEqual([0, 3000, 8000, 16000, 29000, 45000]);
    const run = harness([answer('processing')]);
    expect(await settleCheckout(run.options)).toBeNull();
    expect(run.confirms()).toBe(6);
    // The first attempt is immediate; each wait is the gap since the previous attempt.
    expect(run.waits).toEqual([3000, 5000, 8000, 13000, 16000]);
  });

  it('asks a checkout found without the hosted-page return link exactly once, and never waits', async () => {
    expect(PAYMENT_RESUME_OFFSETS_MS).toEqual([0]);
    const run = harness([answer('processing')]);
    expect(await settleCheckout({ ...run.options, offsetsMs: PAYMENT_RESUME_OFFSETS_MS })).toBeNull();
    expect(run.confirms()).toBe(1);
    expect(run.waits).toEqual([]);
  });

  it('stops at the first terminal state and hands back the answer that proved it', async () => {
    for (const state of ['completed', 'expired', 'failed', 'review', 'closed'] as const) {
      const run = harness([answer('processing'), answer('creating'), answer(state), answer('processing')]);
      const result = await settleCheckout(run.options);
      expect(result?.checkout.state, state).toBe(state);
      expect(run.confirms(), state).toBe(3);
      expect(run.waits, state).toEqual([3000, 5000]);
    }
  });

  it('completes on the very first look without waiting at all', async () => {
    const run = harness([answer('completed')]);
    expect((await settleCheckout(run.options))?.settled).toBe(true);
    expect(run.confirms()).toBe(1);
    expect(run.waits).toEqual([]);
  });

  it('counts a failed or unreadable confirm as still processing and tries again', async () => {
    const run = harness([new TypeError('Load failed'), new FailedConfirm('provider_unavailable'), { settled: false } as unknown as ConfirmResponse, answer('completed')]);
    expect((await settleCheckout(run.options))?.checkout.state).toBe('completed');
    expect(run.confirms()).toBe(4);
  });

  it('never throws, even when every attempt fails', async () => {
    const run = harness([new TypeError('Load failed')]);
    await expect(settleCheckout(run.options)).resolves.toBeNull();
    expect(run.confirms()).toBe(6);
  });

  it('gives up at once on a checkout the server does not know, instead of asking five more times', async () => {
    const run = harness([new FailedConfirm('not_found'), answer('completed')]);
    expect(await settleCheckout(run.options)).toBeNull();
    expect(run.confirms()).toBe(1);
  });

  it('does not recognise an unknown checkout by its sentence', async () => {
    const run = harness([new Error('not_found'), answer('completed')]);
    expect((await settleCheckout(run.options))?.checkout.state).toBe('completed');
    expect(run.confirms()).toBe(2);
  });

  it('does nothing once the screen is gone: no wait, no confirm, and a late answer is dropped', async () => {
    const before = harness([answer('completed')], 0);
    expect(await settleCheckout(before.options)).toBeNull();
    expect(before.confirms()).toBe(0);
    expect(before.waits).toEqual([]);

    const during = harness([answer('completed')], 1);
    expect(await settleCheckout(during.options)).toBeNull();
    expect(during.confirms()).toBe(1);
  });

  it('stops waiting when the screen goes away during a wait', async () => {
    let cancelled = false;
    const confirm = vi.fn(async () => answer('processing'));
    const result = await settleCheckout({
      confirm,
      sleep: async () => { cancelled = true; },
      isCancelled: () => cancelled,
    });
    expect(result).toBeNull();
    expect(confirm).toHaveBeenCalledTimes(1);
  });

  it('takes its own schedule when one is given', async () => {
    const run = harness([answer('processing')]);
    await settleCheckout({ ...run.options, offsetsMs: [0, 10, 25] });
    expect(run.confirms()).toBe(3);
    expect(run.waits).toEqual([10, 15]);
  });

  it('is plain async code: no React, no query library, no polling interval, no storage', () => {
    const source = readSource('src/lib/paymentSettle.ts');
    const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    expect(code).not.toMatch(/refetchInterval|setInterval|localStorage|sessionStorage/);
    expect([...source.matchAll(/^import\s[^;]*?from\s*['"]([^'"]+)['"]/gm)].map((m) => m[1])).toEqual(['./paymentContract']);
  });
});
