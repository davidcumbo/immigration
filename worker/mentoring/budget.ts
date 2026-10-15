/**
 * The provider-call budget (worker/mentoring/): how many RealtimeKit requests this platform allows
 * itself per five minutes, and who gets them.
 *
 * The provider's own limits are 3 500 requests per five minutes for RealtimeKit and 1 200 for the
 * token's global Cloudflare API allowance — and the second one is shared with every other use of a
 * Cloudflare API token on the account. A 429 costs more than the request it refuses: the provider
 * asks for a pause, and until it ends no session can be prepared for anyone. So the Worker plans
 * well under both: MENTORING_API_BUDGET_PER_5MIN (default 900, never above the token's 1 200) in
 * total, of which the cron may take two thirds (`backgroundBudget`: 600 at the default) and the
 * rest stays for a person who presses "join" before the cron reached their session.
 *
 * Inside the cron's chunk, closing comes first: `closeReserve` — two fifths of whatever the tick
 * took — is set aside before provisioning sees any of it, so a backlog of sessions to prepare can
 * never starve the rooms waiting to be ended. Two fifths because a session costs five provider
 * calls over its life, three to prepare it (meeting, mentor, client) and two to end it (kick-all,
 * INACTIVE): at that split a tick ends as many rooms as it opens, and a saturated backlog of
 * sessions to prepare cannot outrun the rooms to close. Whatever closing does not use goes to
 * provisioning in the same tick, so an idle closer costs nothing. `withCloseReserve` is the
 * inverse, the chunk a batch has to ask for so that its sessions still fit after the reserve.
 *
 * The counters live in the RATE_LIMITER Durable Object — the same serialized counter every spend
 * control in this Worker uses — under one fixed subject, so every isolate in every colo draws from
 * ONE budget: `rtk-api` (the total) and `rtk-api-bg` (the cron's share). A join charges the total
 * only. The cron charges both, in chunks: it asks for the whole batch's worth at once and halves the
 * request until the counter says yes, so a tick is a handful of Durable Object calls, not one per
 * provider call. The same halving walk, started at the ceiling, is what drains a bucket when the
 * provider answers 429 — the counter has no "set" operation, and a binary decomposition of whatever
 * is left reaches zero in at most log2(max) + 1 calls.
 *
 * Fail closed: a limiter that cannot answer grants nothing.
 */

export const BUDGET_SUBJECT = 'global';
export const BUDGET_WINDOW_SECONDS = 300;
export const TOTAL_BUDGET_BUCKET = 'rtk-api';
export const BACKGROUND_BUDGET_BUCKET = 'rtk-api-bg';
/** The cron's share of the total, as a fraction: two thirds; the rest is for on-demand joins. */
export const BACKGROUND_SHARE = [2, 3] as const;
/** Of each chunk the cron takes, this percentage is closing's before provisioning sees any of it: 2 of the 5 calls a session costs. */
export const CLOSE_RESERVE_PERCENT = 40;
/** A join may need the meeting AND the caller's participant. */
export const JOIN_BUDGET_COST = 2;
/** The ceiling plus every power of two below it, for any budget up to the token's global limit (2^11 > 1 200 → 12 calls), with two spare. */
export const BUDGET_MAX_LIMITER_CALLS = 14;

export type BudgetLimiter = (subject: string, bucket: string, windowSeconds: number, max: number, cost?: number) => Promise<boolean>;

/** The cron's share of `totalMax`: floor(2/3 × total), at least 1. Integer arithmetic — 900 × (2/3) in floating point is 599.99…. */
export function backgroundBudget(totalMax: number): number {
  const total = Math.max(1, Math.floor(totalMax));
  return Math.max(1, Math.floor((total * BACKGROUND_SHARE[0]) / BACKGROUND_SHARE[1]));
}

/** Closing's part of a chunk the cron took: ceil(40 %), nothing of nothing. */
export function closeReserve(chunk: number): number {
  const calls = Math.floor(chunk);
  return calls > 0 ? Math.ceil((calls * CLOSE_RESERVE_PERCENT) / 100) : 0;
}

/**
 * The chunk that still leaves `provisionCalls` for provisioning once closing's reserve is taken
 * out of it: ceil(calls / 0.6). Exact in integers: 60 · ceil(100c / 60) ≥ 100c, so
 * chunk − closeReserve(chunk) = floor(60 · chunk / 100) ≥ c.
 */
export function withCloseReserve(provisionCalls: number): number {
  const calls = Math.max(0, Math.floor(provisionCalls));
  return Math.ceil((calls * 100) / (100 - CLOSE_RESERVE_PERCENT));
}

async function allow(limiter: BudgetLimiter, bucket: string, max: number, cost: number): Promise<boolean> {
  try {
    return await limiter(BUDGET_SUBJECT, bucket, BUDGET_WINDOW_SECONDS, max, cost);
  } catch {
    return false;
  }
}

/** Whether one on-demand join may spend its two calls out of the total. */
export function allowJoinBudget(limiter: BudgetLimiter, totalMax: number): Promise<boolean> {
  const max = Math.max(1, Math.floor(totalMax));
  return allow(limiter, TOTAL_BUDGET_BUCKET, max, Math.min(JOIN_BUDGET_COST, max));
}

/**
 * The largest chunk of `bucket`, at most `want`, the counter will grant right now — halving from
 * `want` down to `floor`. Returns 0 when nothing that size is left.
 */
export async function acquireBudget(limiter: BudgetLimiter, bucket: string, max: number, want: number, floor = 1): Promise<number> {
  const ceiling = Math.max(1, Math.floor(max));
  const least = Math.max(1, Math.floor(floor));
  let cost = Math.min(Math.floor(want), ceiling);
  for (let calls = 0; cost >= least && calls < BUDGET_MAX_LIMITER_CALLS; calls += 1) {
    if (await allow(limiter, bucket, ceiling, cost)) return cost;
    cost = Math.floor(cost / 2);
  }
  return 0;
}

/**
 * Spends whatever is left of `bucket` in this window, so every other caller is refused until the
 * window turns: the response to a 429 from the provider. The ceiling first (an untouched window
 * drains in one call), then the powers of two below it — a binary decomposition that reaches any
 * remainder exactly, where plain halving (900, 450, 225 … 3, 1) would leave gaps. Returns how much
 * was drained.
 */
export async function drainBudget(limiter: BudgetLimiter, bucket: string, max: number): Promise<number> {
  const ceiling = Math.max(1, Math.floor(max));
  if (await allow(limiter, bucket, ceiling, ceiling)) return ceiling;
  let cost = 2 ** Math.floor(Math.log2(ceiling));
  let drained = 0;
  for (let calls = 1; cost >= 1 && calls < BUDGET_MAX_LIMITER_CALLS; calls += 1) {
    if (await allow(limiter, bucket, ceiling, cost)) drained += cost;
    cost = Math.floor(cost / 2);
  }
  return drained;
}
