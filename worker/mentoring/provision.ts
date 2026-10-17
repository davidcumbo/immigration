/**
 * The cron half of video mentoring (worker/mentoring/): every five minutes, on the Worker's existing
 * `*\/5` tick beside the database jobs, this turns approved bookings into sessions, sessions into
 * meetings with two sealed tokens, and finished sessions into closed meetings.
 *
 * WHY A CRON AT ALL. A join that has to create the meeting and mint a token costs two provider
 * calls on the critical path of a person who is already waiting, and the provider's limits are per
 * five minutes for the whole platform (budget.ts). Preparing sessions hours ahead, at a measured
 * pace, keeps the join path at zero provider calls and keeps bursts — a hundred sessions starting
 * at nine — out of the moment people press the button.
 *
 * THE LEASE PROTOCOL is the database's (supabase/migrations/20261015120000_mentoring_video_sessions
 * .sql): claim rows FOR UPDATE SKIP LOCKED with a lease token, record each step under that token or
 * fail it with a retry. Two ticks overlapping, or a tick and an on-demand join, never work the same
 * row at once, and a tick that dies half-way leaves rows whose lease expires on its own. The claim
 * itself skips what is not worth a call: a session already over, or whose booking was withdrawn,
 * is never provisioned — it goes to closing.
 *
 * WHAT ONE TICK DOES, in order, each step bounded:
 *   1. materialize sessions for approved bookings starting within 72 h (30 min back), under the
 *      day's cap — a counter in KV keyed by the UTC day, the one piece of state this file keeps;
 *   2. take a chunk of the cron's share (two thirds of the budget) AND of the total (budget.ts),
 *      halving until granted;
 *   3. close FIRST, with a reserve of two fifths of the chunk: every session the database marked
 *      as over, cancelled or orphaned AND that got a meeting — joined or not, a room the provider
 *      holds is a room to end — is kicked empty and set INACTIVE, two calls, and the row closed.
 *      Rows that never got a meeting the database closes by itself without a provider call;
 *   4. claim floor(calls left / 3) sessions — three calls each at the most, and closing's unused
 *      reserve counts — capped by the batch var;
 *   5. provision them six at a time: meeting, mentor, client, skipping what a row already has and
 *      recording after every call, so a resumed row never creates a second meeting.
 *
 * On a 429 the tick stops: the total bucket is drained so no join spends this window either, every
 * remaining claimed row is released with the provider's retry-after plus jitter, and the next tick
 * starts over. 5xx and timeouts back off exponentially per row (60 s · 2^attempts, at most 30 min);
 * any other 4xx is terminal for the row — the answer will not change — and is for the operator to
 * read in last_error. Logs: one payload-free line of counts per tick; never an id, a name, a token.
 */

import { cacheKeys } from '../cache/keys';
import { mentoringServiceRpc, participantName, type MentoringRole } from './api';
import {
  acquireBudget, BACKGROUND_BUDGET_BUCKET, backgroundBudget, closeReserve, drainBudget, TOTAL_BUDGET_BUCKET, withCloseReserve, type BudgetLimiter,
} from './budget';
import { isConfigured, mentoringMode, mentoringNumbers, pilotBusinessIds, type MentoringEnv } from './config';
import { addParticipant, createMeeting, kickAllParticipants, setMeetingInactive, type ProviderResult } from './provider';
import { seal, sealAad, toDatabaseBase64 } from './seal';

/** The cron expression this runs on — the Worker's existing five-minute tick (the database jobs' one). */
export const MENTORING_CRON = '*/5 * * * *';
export const MATERIALIZE_HORIZON_HOURS = 72;
export const MATERIALIZE_MAX_PER_TICK = 1_000;
/** Longer than the slowest tick can be: six lanes of three 10-second calls plus their RPCs. */
export const PROVISION_LEASE_SECONDS = 300;
export const CLOSE_LEASE_SECONDS = 300;
export const PROVISION_CONCURRENCY = 6;
/** Meeting, mentor, client. */
export const CALLS_PER_SESSION = 3;
/** Kick-all, then INACTIVE: the first alone leaves the door open, the second alone leaves people inside. */
export const CALLS_PER_CLOSE = 2;
/** Rows one tick asks the database to hand over for closing (its function clamps at 500). */
export const CLOSE_MAX_PER_TICK = 200;
export const BACKOFF_BASE_SECONDS = 60;
export const BACKOFF_MAX_SECONDS = 1_800;
/** Spread over which released rows come back, so a burst does not return as one. */
export const RETRY_JITTER_SECONDS = 30;
/** The daily counter outlives the day it names by this much, then expires on its own. */
const DAY_COUNTER_TTL_SECONDS = 2 * 86_400;

export interface ProvisionDeps {
  /** The RateLimiter Durable Object (worker/index.ts allowRateLimit); false = refuse. */
  allowRateLimit: BudgetLimiter;
  fetch?: typeof fetch;
  now?: () => number;
  random?: () => number;
}

export interface ProvisionOutcome {
  enabled: boolean;
  reason?: 'switch_off' | 'unconfigured' | 'no_service_role_key';
  /** Why no session was materialized this tick, when none was. */
  materializeSkipped?: 'pilot_empty' | 'cap' | 'no_counter';
  materialized: number;
  /** The chunk of provider calls this tick took out of the budget. */
  budget: number;
  /** The part of the chunk that was closing's before provisioning could claim anything. */
  closeReserve: number;
  claimed: number;
  /** Rows that reached `ready` this tick. */
  provisioned: number;
  /** Rows released with a retry (a provider failure, or the stop after a 429). */
  released: number;
  rateLimited: boolean;
  closeClaimed: number;
  closed: number;
  closeDeferred: number;
  /** Provider calls made. */
  calls: number;
}

export function backoffSeconds(attempts: number): number {
  const exponent = Math.max(0, Math.min(30, Math.floor(attempts)));
  return Math.min(BACKOFF_MAX_SECONDS, BACKOFF_BASE_SECONDS * 2 ** exponent);
}

export function jitterSeconds(random: () => number): number {
  return Math.floor(Math.max(0, Math.min(0.999_999, random())) * RETRY_JITTER_SECONDS);
}

export function utcDay(now: number): string {
  return new Date(now).toISOString().slice(0, 10);
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ROLES: readonly MentoringRole[] = ['mentor', 'client'];

interface ClaimRow {
  sessionId: string;
  lease: string;
  meetingId: string | null;
  mentorName: unknown;
  clientName: unknown;
  hasToken: Record<MentoringRole, boolean>;
  /** Already incremented by the claim; absent from an older function → 1. */
  attempts: number;
}

function readClaimRow(raw: unknown): ClaimRow | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const row = raw as Record<string, unknown>;
  if (typeof row.session_id !== 'string' || !UUID_RE.test(row.session_id)) return null;
  if (typeof row.lease_token !== 'string' || !UUID_RE.test(row.lease_token)) return null;
  return {
    sessionId: row.session_id,
    lease: row.lease_token,
    meetingId: typeof row.provider_meeting_id === 'string' && row.provider_meeting_id ? row.provider_meeting_id : null,
    mentorName: row.mentor_name,
    clientName: row.client_name,
    hasToken: { mentor: row.has_mentor_token === true, client: row.has_client_token === true },
    attempts: typeof row.attempts === 'number' && row.attempts >= 1 ? Math.floor(row.attempts) : 1,
  };
}

interface CloseRow {
  sessionId: string;
  lease: string;
  meetingId: string | null;
}

function readCloseRow(raw: unknown): CloseRow | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const row = raw as Record<string, unknown>;
  if (typeof row.session_id !== 'string' || !UUID_RE.test(row.session_id)) return null;
  if (typeof row.lease_token !== 'string' || !UUID_RE.test(row.lease_token)) return null;
  return {
    sessionId: row.session_id,
    lease: row.lease_token,
    meetingId: typeof row.provider_meeting_id === 'string' && row.provider_meeting_id ? row.provider_meeting_id : null,
  };
}

/** What one tick shares between its lanes: the calls it may still make, and the stop after a 429. */
interface Tick {
  env: MentoringEnv;
  doFetch: typeof fetch;
  random: () => number;
  callsLeft: number;
  calls: number;
  stopped: boolean;
  retryAfterSeconds: number;
  released: number;
}

/** Runs `work` over `items` with at most `lanes` in flight. A failure in one item never stops the others. */
async function eachWithConcurrency<T>(items: readonly T[], lanes: number, work: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const lane = async () => {
    while (next < items.length) {
      const item = items[next];
      next += 1;
      try {
        await work(item);
      } catch {
        // Reported by the step itself through the outcome; a thrown error must not end the lane.
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(lanes, items.length)) }, lane));
}

/** The provider asked for a pause: this tick makes no further call, and remembers the longest wait it was given. */
function noteRateLimit(tick: Tick, failure: ProviderResult<unknown>): void {
  tick.stopped = true;
  tick.retryAfterSeconds = Math.max(tick.retryAfterSeconds, failure.retryAfterSeconds ?? 60);
}

/** One provider call's worth, taken from what the tick has left. */
function spend(tick: Tick, calls = 1): void {
  tick.callsLeft -= calls;
  tick.calls += calls;
}

async function releaseRow(tick: Tick, row: ClaimRow, retryAfterSeconds: number, code: string, terminal: boolean): Promise<void> {
  tick.released += 1;
  await mentoringServiceRpc(tick.env, 'mentoring_provision_fail', {
    p_session_id: row.sessionId,
    p_lease: row.lease,
    p_retry_after_seconds: Math.max(1, Math.floor(retryAfterSeconds)),
    p_code: code.slice(0, 64),
    p_terminal: terminal,
  }, tick.doFetch).catch(() => null);
}

/** A provider failure for one row: stop the tick on 429, back off on 5xx/timeout, give up on another 4xx. */
async function failRow(tick: Tick, row: ClaimRow, failure: ProviderResult<unknown>): Promise<void> {
  if (failure.code === 'rate_limited') {
    noteRateLimit(tick, failure);
    await releaseRow(tick, row, tick.retryAfterSeconds + jitterSeconds(tick.random), 'provider_rate_limited', false);
    return;
  }
  const terminal = failure.code === 'client_error' || failure.code === 'unconfigured';
  await releaseRow(tick, row, backoffSeconds(row.attempts) + jitterSeconds(tick.random), `provider_${failure.code}`, terminal);
}

/** The cron's record keeps its lease until the row is ready (the function clears it then); on demand is the path that releases early. */
async function recordStep(tick: Tick, row: ClaimRow, meetingId: string, role: MentoringRole | null, participantId: string | null, tokenSealed: string | null): Promise<boolean> {
  const result = await mentoringServiceRpc(tick.env, 'mentoring_provision_record', {
    p_session_id: row.sessionId, p_lease: row.lease, p_meeting_id: meetingId, p_role: role, p_participant_id: participantId, p_token_sealed: tokenSealed,
  }, tick.doFetch).catch(() => null);
  return Boolean(result?.ok && result.data === true);
}

/** True when the row may make one more provider call now; otherwise it has been released. */
async function mayCall(tick: Tick, row: ClaimRow): Promise<boolean> {
  if (tick.stopped) {
    await releaseRow(tick, row, tick.retryAfterSeconds + jitterSeconds(tick.random), 'provider_rate_limited', false);
    return false;
  }
  if (tick.callsLeft <= 0) {
    await releaseRow(tick, row, BACKOFF_BASE_SECONDS + jitterSeconds(tick.random), 'budget', false);
    return false;
  }
  spend(tick);
  return true;
}

/** Meeting, then each missing participant, recording after every call. True when the row is ready. */
async function provisionRow(tick: Tick, row: ClaimRow): Promise<boolean> {
  let meetingId = row.meetingId;
  if (!meetingId) {
    if (!(await mayCall(tick, row))) return false;
    const created = await createMeeting(tick.env, `Mentoring ${row.sessionId}`, tick.doFetch);
    if (!created.ok || !created.data) {
      await failRow(tick, row, created);
      return false;
    }
    meetingId = created.data.id;
    // A lease that ran out leaves nothing to release; the meeting id is lost and the next claim
    // creates another, which is why recording comes right after the call and never later.
    if (!(await recordStep(tick, row, meetingId, null, null, null))) return false;
  }
  for (const role of ROLES) {
    if (row.hasToken[role]) continue;
    if (!(await mayCall(tick, row))) return false;
    const participant = await addParticipant(tick.env, meetingId, {
      name: participantName(role === 'mentor' ? row.mentorName : row.clientName, role),
      presetName: role === 'mentor' ? tick.env.REALTIMEKIT_PRESET_MENTOR! : tick.env.REALTIMEKIT_PRESET_CLIENT!,
      // No account id leaves the platform: the session and the role tell the participants apart.
      customParticipantId: `${row.sessionId}:${role}`,
    }, tick.doFetch);
    if (!participant.ok || !participant.data) {
      await failRow(tick, row, participant);
      return false;
    }
    const sealed = await seal(participant.data.token, sealAad(row.sessionId, role), tick.env.MENTORING_TOKEN_KEY!);
    if (!(await recordStep(tick, row, meetingId, role, participant.data.id, toDatabaseBase64(sealed)))) return false;
    row.hasToken[role] = true;
  }
  return true;
}

/**
 * Step 1. The day's counter is the cap's memory: without it the cap cannot be honoured, so a
 * missing or unreadable counter materializes nothing (the sessions wait for the next tick, and a
 * join still works on demand). Written back after the insert; a write that fails costs at most
 * one batch of over-count, never a session.
 */
async function materialize(env: MentoringEnv, doFetch: typeof fetch, now: number, outcome: ProvisionOutcome): Promise<void> {
  const pilot = mentoringMode(env) === 'pilot' ? [...pilotBusinessIds(env)] : null;
  if (pilot && pilot.length === 0) {
    outcome.materializeSkipped = 'pilot_empty';
    return;
  }
  if (!env.CACHE_KV) {
    outcome.materializeSkipped = 'no_counter';
    return;
  }
  const key = cacheKeys.mentoringMaterializedDay(utcDay(now));
  let used: number;
  try {
    const raw = await env.CACHE_KV.get(key);
    used = raw ? Math.max(0, Math.floor(Number(raw)) || 0) : 0;
  } catch {
    outcome.materializeSkipped = 'no_counter';
    return;
  }
  const limit = Math.min(MATERIALIZE_MAX_PER_TICK, mentoringNumbers(env).dailyCap - used);
  if (limit <= 0) {
    outcome.materializeSkipped = 'cap';
    return;
  }
  const result = await mentoringServiceRpc(env, 'mentoring_materialize_due', {
    p_horizon_hours: MATERIALIZE_HORIZON_HOURS, p_business_ids: pilot, p_limit: limit,
  }, doFetch).catch(() => null);
  const inserted = result?.ok && typeof result.data === 'number' && result.data > 0 ? Math.floor(result.data) : 0;
  outcome.materialized = inserted;
  if (inserted > 0) {
    await env.CACHE_KV.put(key, String(used + inserted), { expirationTtl: DAY_COUNTER_TTL_SECONDS }).catch(() => {});
  }
}

/**
 * Step 2. The cron's chunk: enough for the batch once closing's reserve is taken out of it, never
 * more than the cron's share (two thirds of the budget) — asked of the share first, then of the
 * total. A chunk under three calls fits neither a session nor a close, so that is the floor.
 */
async function takeBudget(env: MentoringEnv, limiter: BudgetLimiter): Promise<number> {
  const numbers = mentoringNumbers(env);
  const share = backgroundBudget(numbers.apiBudgetPer5Min);
  const want = Math.min(withCloseReserve(numbers.provisionBatch * CALLS_PER_SESSION), share, numbers.apiBudgetPer5Min);
  const background = await acquireBudget(limiter, BACKGROUND_BUDGET_BUCKET, share, want, CALLS_PER_SESSION);
  if (background === 0) return 0;
  // What the total refuses stays unused in the cron's share this window — a bounded waste.
  return acquireBudget(limiter, TOTAL_BUDGET_BUCKET, numbers.apiBudgetPer5Min, background, CALLS_PER_SESSION);
}

/**
 * A room ended: everyone still connected is dropped, then the meeting is set INACTIVE so no token
 * opens it again. INACTIVE alone would leave the people inside; kick-all alone would let them back
 * in. A kick that fails leaves the meeting active for the next tick to retry both calls, rather
 * than half-closing a room now.
 */
async function endMeeting(tick: Tick, meetingId: string): Promise<boolean> {
  spend(tick);
  const kicked = await kickAllParticipants(tick.env, meetingId, tick.doFetch);
  if (kicked.code === 'rate_limited') noteRateLimit(tick, kicked);
  if (!kicked.ok) return false;
  spend(tick);
  const ended = await setMeetingInactive(tick.env, meetingId, tick.doFetch);
  if (ended.code === 'rate_limited') noteRateLimit(tick, ended);
  return ended.ok;
}

/**
 * Step 3. Only the rows the database handed over are touched — every one of them has a meeting,
 * joined or not — and each ends with its own record. At most `reserve` calls: two per row.
 */
async function closeDue(tick: Tick, outcome: ProvisionOutcome, reserve: number): Promise<void> {
  const limit = Math.min(CLOSE_MAX_PER_TICK, Math.floor(reserve / CALLS_PER_CLOSE));
  if (limit <= 0 || tick.stopped) return;
  const claimed = await mentoringServiceRpc(tick.env, 'mentoring_close_claim', {
    p_limit: limit, p_lease_seconds: CLOSE_LEASE_SECONDS,
  }, tick.doFetch).catch(() => null);
  const rows = (Array.isArray(claimed?.data) ? claimed.data : []).map(readCloseRow).filter((row): row is CloseRow => row !== null);
  outcome.closeClaimed = rows.length;
  await eachWithConcurrency(rows, PROVISION_CONCURRENCY, async (row) => {
    let ok = false;
    if (!row.meetingId) {
      ok = true; // nothing at the provider to end (the database closes these itself; handled in case it hands one over)
    } else if (!tick.stopped && tick.callsLeft >= CALLS_PER_CLOSE) {
      ok = await endMeeting(tick, row.meetingId);
    }
    const recorded = await mentoringServiceRpc(tick.env, 'mentoring_close_record', {
      p_session_id: row.sessionId, p_lease: row.lease, p_ok: ok,
    }, tick.doFetch).catch(() => null);
    if (ok && recorded?.ok) outcome.closed += 1;
    else outcome.closeDeferred += 1;
  });
}

/** Steps 4 and 5, with what closing left: its unused reserve included. */
async function provisionDue(tick: Tick, outcome: ProvisionOutcome): Promise<void> {
  const limit = Math.min(Math.floor(tick.callsLeft / CALLS_PER_SESSION), mentoringNumbers(tick.env).provisionBatch);
  if (limit <= 0 || tick.stopped) return;
  const claimed = await mentoringServiceRpc(tick.env, 'mentoring_provision_claim', {
    p_limit: limit, p_lease_seconds: PROVISION_LEASE_SECONDS,
  }, tick.doFetch).catch(() => null);
  const rows = (Array.isArray(claimed?.data) ? claimed.data : []).map(readClaimRow).filter((row): row is ClaimRow => row !== null);
  outcome.claimed = rows.length;
  await eachWithConcurrency(rows, PROVISION_CONCURRENCY, async (row) => {
    if (await provisionRow(tick, row)) outcome.provisioned += 1;
  });
}

/**
 * One tick. Never throws out of the scheduled handler: every failure is a count in the outcome,
 * and the next tick retries whatever the database still holds. Returns `enabled: false` with the
 * reason while the flag is off, the configuration incomplete or the service key absent.
 */
export async function runMentoringProvisioning(env: MentoringEnv, deps: ProvisionDeps): Promise<ProvisionOutcome> {
  const outcome: ProvisionOutcome = {
    enabled: false, materialized: 0, budget: 0, closeReserve: 0, claimed: 0, provisioned: 0, released: 0, rateLimited: false,
    closeClaimed: 0, closed: 0, closeDeferred: 0, calls: 0,
  };
  if (mentoringMode(env) === 'off') return { ...outcome, reason: 'switch_off' };
  if (!isConfigured(env)) return { ...outcome, reason: 'unconfigured' };
  if (!env.SUPABASE_SERVICE_ROLE_KEY) return { ...outcome, reason: 'no_service_role_key' };
  outcome.enabled = true;

  const doFetch = deps.fetch ?? fetch;
  const now = (deps.now ?? Date.now)();
  await materialize(env, doFetch, now, outcome);

  const budget = await takeBudget(env, deps.allowRateLimit);
  const reserve = closeReserve(budget);
  outcome.budget = budget;
  outcome.closeReserve = reserve;
  const tick: Tick = {
    env, doFetch, random: deps.random ?? Math.random, callsLeft: budget, calls: 0, stopped: false, retryAfterSeconds: 0, released: 0,
  };
  if (budget > 0) {
    // Closing first, within its reserve; provisioning gets the rest, the reserve's remainder included.
    await closeDue(tick, outcome, reserve);
    await provisionDue(tick, outcome);
    if (tick.stopped) {
      // The provider asked for a pause: nobody — no join either — spends the rest of this window.
      await drainBudget(deps.allowRateLimit, TOTAL_BUDGET_BUCKET, mentoringNumbers(env).apiBudgetPer5Min);
    }
  }
  outcome.rateLimited = tick.stopped;
  outcome.released = tick.released;
  outcome.calls = tick.calls;
  return outcome;
}
