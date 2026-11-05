/**
 * The HandyPay request budget (worker/billing/payments/): how many requests this platform allows itself
 * per five minutes against ONE API key, and who gets them.
 *
 * HandyPay counts per key — 1 000 requests an hour, then 429 for everybody — so the counters live in the
 * RATE_LIMITER Durable Object under one fixed subject, the same serialized counter every spend control
 * in this Worker uses (worker/mentoring/budget.ts is the pattern, and its helpers are reused, not copied).
 * Six independent lanes, so that one kind of caller can never starve another:
 *
 *   create       checkout creation (the calls a flood can multiply);
 *   confirm      the member's return-confirm and the verification of a stale attempt;
 *   hook         webhook-driven verification of ids that are OURS;
 *   manage       the member's cancel, a staff refund and a staff re-check;
 *   background   sweeper steps b to e (outbox, checkouts, subscriptions, events);
 *   health       the endpoint poll, alone in its bucket so nothing can starve it.
 *
 * 61 requests per window, and any 60 minutes touch at most 13 windows: at most 793 an hour, leaving about
 * 200 of the 1 000 for out-of-band use of the key (dashboard exports, scripts).
 *
 * Fail closed: a limiter that cannot answer grants nothing. A denied `take` surfaces from the client as
 * `budget_exhausted`, which callers must NEVER count as a provider failure: running out of OUR budget says
 * nothing about HandyPay's health. After a real 429 from HandyPay, `drainPaymentBudget` spends what is
 * left in every lane, so nothing else is sent until the window turns.
 */

import { drainBudget, type BudgetLimiter } from '../../mentoring/budget';
import type { RequestBudget } from '../handypay/client';

export const HP_BUDGET_SUBJECT = 'global';
export const HP_BUDGET_WINDOW_SECONDS = 300;
export const HP_BUCKETS = { create: 'hp-create', confirm: 'hp-confirm', hook: 'hp-hook', manage: 'hp-manage', background: 'hp-bg', health: 'hp-health' } as const;
export const HP_BUDGET_MAX = { create: 20, confirm: 10, hook: 15, manage: 5, background: 10, health: 1 } as const;
export type BudgetLane = keyof typeof HP_BUCKETS;

/**
 * What ONE member may take of a shared lane per window, asked BEFORE the lane itself. Without it a single account
 * pressing "confirm" every ten seconds spends the whole platform's confirm lane (10 reads in five minutes) and every
 * buyer after them is answered from the webhook alone; the same for 24 farmed accounts on the create lane (L1-2, L3-4).
 * Two reads of HandyPay in five minutes is all a real return from the hosted page needs.
 */
export const HP_MEMBER_SHARE = { confirm: 2, create: 3 } as const;

/** True when this member may still use the shared lane in this window. Fails closed, like the lanes. */
export async function takeMemberShare(limiter: BudgetLimiter, userId: string, lane: keyof typeof HP_MEMBER_SHARE): Promise<boolean> {
  try {
    return (await limiter(userId, `${HP_BUCKETS[lane]}-member`, HP_BUDGET_WINDOW_SECONDS, HP_MEMBER_SHARE[lane], 1)) === true;
  } catch {
    return false;
  }
}

function isLane(name: string): name is BudgetLane {
  return Object.hasOwn(HP_BUCKETS, name);
}

/** Every lane, derived from the bucket table so a lane added there is drained too. */
const LANES: readonly BudgetLane[] = Object.keys(HP_BUCKETS).filter(isLane);

/**
 * Permission to make one HandyPay request, charged to the lane's bucket whatever the client's
 * `RequestKind` is: the lane already says what the call is for.
 */
export function createPaymentBudget(limiter: BudgetLimiter, lane: BudgetLane): RequestBudget {
  return {
    async take(): Promise<boolean> {
      let granted: boolean;
      try {
        granted = (await limiter(HP_BUDGET_SUBJECT, HP_BUCKETS[lane], HP_BUDGET_WINDOW_SECONDS, HP_BUDGET_MAX[lane], 1)) === true;
      } catch {
        granted = false;
      }
      // The one signal that a lane is starved (the runbook counts these lines): the lane name and nothing else (L4-12).
      if (!granted) console.log(JSON.stringify({ msg: 'payment_budget_denied', lane }));
      return granted;
    },
  };
}

/** The answer to a HandyPay 429: every lane's remaining budget is spent, in all six buckets. */
export async function drainPaymentBudget(limiter: BudgetLimiter): Promise<void> {
  await Promise.all(LANES.map((lane) => drainBudget(limiter, HP_BUCKETS[lane], HP_BUDGET_MAX[lane])));
}
