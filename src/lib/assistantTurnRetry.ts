import { toAssistantError, type AssistantError, type AssistantErrorKind } from './aiAssistantClient';

/**
 * What a journey chat does when a turn fails (useAssistantTurn): wait and send the same question
 * again, refresh the session once, or stop and say why — where the answer would have been.
 *
 * Measured against what the server does (worker/ai/turn.ts):
 * - busy: another answer of this account is still being written. The server holds that lock at
 *   most ~30 s after a dead turn and says how long to wait (Retry-After): the chat waits that, at
 *   most 10 s plus a little jitter (two tabs must not collide again), and asks again — 3 times or
 *   45 s in all.
 * - network, suspended, interrupted, empty, timeout: the answer was lost on the way, or never
 *   started. One quiet resend with the same clientMessageId: a question the server had already
 *   answered comes back as the answer it stored, never as a second one.
 * - upstream, unavailable: no model, or the assistant itself, answered. One resend a few seconds on.
 * - session: one fresh token and a resend; after that the member signs in again.
 * - limit, compliance, invalid: waiting cannot help.
 */
export const TURN_RETRY = Object.freeze({
  busyMaxWaits: 3,
  busyMaxTotalMs: 45_000,
  busyWaitCapMs: 10_000,
  /** When the server said "busy" without saying for how long. */
  busyDefaultWaitMs: 2_000,
  busyJitterMs: 1_000,
  quickResendMs: 1_000,
  slowResendMs: 5_000,
  /** A request refused as too many: the button to try again unlocks after this. */
  rateLimitCooldownMs: 10_000,
});

/** What one turn has already spent on trying again. */
export interface RetryLog {
  busyWaits: number;
  busyWaitedMs: number;
  quickResent: boolean;
  slowResent: boolean;
  sessionRefreshed: boolean;
}

export const FRESH_RETRY_LOG: RetryLog = Object.freeze({
  busyWaits: 0,
  busyWaitedMs: 0,
  quickResent: false,
  slowResent: false,
  sessionRefreshed: false,
});

export type RetryStep =
  | { kind: 'wait'; delayMs: number; log: RetryLog }
  | { kind: 'refresh_session'; log: RetryLog }
  | { kind: 'stop' };

/** `random`: 0–1, for the jitter of a busy wait. */
export function nextRetryStep(error: AssistantError, log: RetryLog, random: () => number): RetryStep {
  switch (error.kind) {
    case 'busy': {
      const delayMs = Math.min(error.retryAfterMs ?? TURN_RETRY.busyDefaultWaitMs, TURN_RETRY.busyWaitCapMs)
        + Math.round(random() * TURN_RETRY.busyJitterMs);
      if (log.busyWaits >= TURN_RETRY.busyMaxWaits || log.busyWaitedMs + delayMs > TURN_RETRY.busyMaxTotalMs) return { kind: 'stop' };
      return { kind: 'wait', delayMs, log: { ...log, busyWaits: log.busyWaits + 1, busyWaitedMs: log.busyWaitedMs + delayMs } };
    }
    case 'network':
    case 'suspended':
    case 'interrupted':
    case 'empty':
    case 'timeout':
      return log.quickResent ? { kind: 'stop' } : { kind: 'wait', delayMs: TURN_RETRY.quickResendMs, log: { ...log, quickResent: true } };
    case 'upstream':
    case 'unavailable':
      return log.slowResent ? { kind: 'stop' } : { kind: 'wait', delayMs: TURN_RETRY.slowResendMs, log: { ...log, slowResent: true } };
    case 'session':
      return log.sessionRefreshed ? { kind: 'stop' } : { kind: 'refresh_session', log: { ...log, sessionRefreshed: true } };
    default:
      return { kind: 'stop' };
  }
}

function pause(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const cancel = () => {
      clearTimeout(timer);
      reject(new DOMException('The turn was cancelled.', 'AbortError'));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', cancel);
      resolve();
    }, ms);
    if (signal.aborted) cancel();
    else signal.addEventListener('abort', cancel, { once: true });
  });
}

/**
 * Runs `attempt` until it answers or the rules above say to stop. The caller's cancellation (its
 * `signal`) is not a failure: it rejects with the AbortError it came with, waits included.
 */
export async function runWithRetries<T>(
  attempt: () => Promise<T>,
  deps: { signal: AbortSignal; refreshSession: () => Promise<boolean>; random?: () => number },
): Promise<{ answer: T } | { error: AssistantError }> {
  let log = FRESH_RETRY_LOG;
  for (;;) {
    try {
      return { answer: await attempt() };
    } catch (raw) {
      if (deps.signal.aborted) throw raw;
      const error = toAssistantError(raw);
      const step = nextRetryStep(error, log, deps.random ?? Math.random);
      if (step.kind === 'stop') return { error };
      log = step.log;
      if (step.kind === 'refresh_session') {
        if (!(await deps.refreshSession())) return { error };
      } else {
        await pause(step.delayMs, deps.signal);
      }
    }
  }
}

/** What the chat shows where the answer would have been. */
export interface TurnFailure {
  /** The sentence, as an i18n key. */
  messageKey: string;
  /** Words that say what to fix, shown under it (the server's, about a document). */
  detail: string | null;
  /** retry: [Tentar novamente]; retry_later: the same button, from `retryAt`; signin: a way back in; none: nothing to press. */
  action: 'retry' | 'retry_later' | 'signin' | 'none';
  retryAt: number | null;
}

const FAILURE_KEYS: Record<AssistantErrorKind, string> = {
  network: 'assistantErrorNetwork',
  timeout: 'assistantErrorTimeout',
  suspended: 'assistantErrorInterrupted',
  interrupted: 'assistantErrorInterrupted',
  empty: 'discoveryReplyFailed',
  busy: 'assistantErrorBusy',
  upstream: 'assistantErrorUnavailable',
  unavailable: 'assistantErrorUnavailable',
  // v2 being off never stops a turn — the chat answers through /api/chat — so this only reaches
  // a toast of a page without that path.
  assistant_off: 'assistantErrorUnavailable',
  limit: 'assistantErrorRateLimited',
  compliance: 'assistantErrorAccountLocked',
  session: 'assistantErrorSession',
  invalid: 'assistantErrorInvalid',
};

export function turnFailureOf(error: AssistantError, now: number): TurnFailure {
  const messageKey = FAILURE_KEYS[error.kind];
  switch (error.kind) {
    case 'limit':
      return { messageKey, detail: null, action: 'retry_later', retryAt: now + TURN_RETRY.rateLimitCooldownMs };
    case 'session':
      return { messageKey, detail: null, action: 'signin', retryAt: null };
    case 'compliance':
    case 'assistant_off':
      return { messageKey, detail: null, action: 'none', retryAt: null };
    // The server's own words say what to fix (a document without a file, too large, unreadable);
    // a malformed request (400) is ours to fix, not the member's, so it says nothing more.
    case 'invalid':
      return { messageKey, detail: error.status === 400 ? null : error.detail, action: 'none', retryAt: null };
    default:
      return { messageKey, detail: null, action: 'retry', retryAt: null };
  }
}

/** The chat's conversation could not be read: it says so, and its button reads it again. */
export const CONVERSATION_LOAD_FAILURE: TurnFailure = Object.freeze({
  messageKey: 'assistantErrorLoadConversation',
  detail: null,
  action: 'retry',
  retryAt: null,
});

/** A failed assistant call in one line of the member's language, for a place that has no row of its own (a toast). */
export function assistantErrorText(error: AssistantError, t: (key: string) => string): string {
  if (error.limitError) return error.limitError.message;
  const failure = turnFailureOf(error, 0);
  return failure.detail ?? t(failure.messageKey);
}
