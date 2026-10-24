import { describe, expect, it, vi } from 'vitest';

vi.mock('./supabase', () => ({ supabase: { auth: {} } }));

import en from './i18n/locales/en';
import es from './i18n/locales/es';
import fr from './i18n/locales/fr';
import pt from './i18n/locales/pt';
import { AiLimitError } from './aiClient';
import { AssistantError, type AssistantErrorKind } from './aiAssistantClient';
import {
  CONVERSATION_LOAD_FAILURE,
  FRESH_RETRY_LOG,
  TURN_RETRY,
  assistantErrorText,
  nextRetryStep,
  runWithRetries,
  turnFailureOf,
  type RetryLog,
} from './assistantTurnRetry';

const noJitter = () => 0;
const busy = (retryAfterMs: number | null) => new AssistantError('busy', { status: 409, retryAfterMs });

describe('nextRetryStep — what a failed turn does next', () => {
  it('waits what the server says when it is busy, at most 10 s, plus jitter so two tabs do not collide again', () => {
    expect(nextRetryStep(busy(3_000), FRESH_RETRY_LOG, noJitter)).toEqual({ kind: 'wait', delayMs: 3_000, log: { ...FRESH_RETRY_LOG, busyWaits: 1, busyWaitedMs: 3_000 } });
    expect(nextRetryStep(busy(120_000), FRESH_RETRY_LOG, noJitter)).toMatchObject({ kind: 'wait', delayMs: TURN_RETRY.busyWaitCapMs });
    expect(nextRetryStep(busy(null), FRESH_RETRY_LOG, noJitter)).toMatchObject({ kind: 'wait', delayMs: TURN_RETRY.busyDefaultWaitMs });
    expect(nextRetryStep(busy(3_000), FRESH_RETRY_LOG, () => 1)).toMatchObject({ kind: 'wait', delayMs: 3_000 + TURN_RETRY.busyJitterMs });
  });

  it('asks again at most 3 times, and never past 45 s of waiting in all', () => {
    const thrice: RetryLog = { ...FRESH_RETRY_LOG, busyWaits: 3, busyWaitedMs: 9_000 };
    expect(nextRetryStep(busy(3_000), thrice, noJitter)).toEqual({ kind: 'stop' });
    const longWait: RetryLog = { ...FRESH_RETRY_LOG, busyWaits: 2, busyWaitedMs: 40_000 };
    expect(nextRetryStep(busy(10_000), longWait, noJitter)).toEqual({ kind: 'stop' });
  });

  it.each<AssistantErrorKind>(['network', 'suspended', 'interrupted', 'empty', 'timeout'])(
    'sends a %s answer again once, quietly, a second on — and then stops',
    (kind) => {
      const first = nextRetryStep(new AssistantError(kind), FRESH_RETRY_LOG, noJitter);
      expect(first).toEqual({ kind: 'wait', delayMs: TURN_RETRY.quickResendMs, log: { ...FRESH_RETRY_LOG, quickResent: true } });
      expect(nextRetryStep(new AssistantError(kind), { ...FRESH_RETRY_LOG, quickResent: true }, noJitter)).toEqual({ kind: 'stop' });
    },
  );

  it.each<AssistantErrorKind>(['upstream', 'unavailable'])('gives a %s turn one more try a few seconds on', (kind) => {
    expect(nextRetryStep(new AssistantError(kind), FRESH_RETRY_LOG, noJitter)).toEqual({ kind: 'wait', delayMs: TURN_RETRY.slowResendMs, log: { ...FRESH_RETRY_LOG, slowResent: true } });
    expect(nextRetryStep(new AssistantError(kind), { ...FRESH_RETRY_LOG, slowResent: true }, noJitter)).toEqual({ kind: 'stop' });
  });

  it('refreshes the session once after a 401, then stops', () => {
    expect(nextRetryStep(new AssistantError('session', { status: 401 }), FRESH_RETRY_LOG, noJitter)).toEqual({ kind: 'refresh_session', log: { ...FRESH_RETRY_LOG, sessionRefreshed: true } });
    expect(nextRetryStep(new AssistantError('session'), { ...FRESH_RETRY_LOG, sessionRefreshed: true }, noJitter)).toEqual({ kind: 'stop' });
  });

  it.each<AssistantErrorKind>(['limit', 'compliance', 'invalid', 'assistant_off'])('never tries a %s refusal again by itself', (kind) => {
    expect(nextRetryStep(new AssistantError(kind), FRESH_RETRY_LOG, noJitter)).toEqual({ kind: 'stop' });
  });
});

describe('runWithRetries', () => {
  const never = new AbortController().signal;

  it('answers with what the attempt answered, after the rules let it try again', async () => {
    vi.useFakeTimers();
    try {
      const attempt = vi.fn()
        .mockRejectedValueOnce(new TypeError('Load failed'))
        .mockResolvedValueOnce('answer');
      const outcome = runWithRetries(attempt, { signal: never, refreshSession: async () => true, random: noJitter });
      await vi.advanceTimersByTimeAsync(TURN_RETRY.quickResendMs);
      await expect(outcome).resolves.toEqual({ answer: 'answer' });
      expect(attempt).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('stops with the failure the rules give up on', async () => {
    const refused = new AssistantError('compliance', { status: 423 });
    const outcome = await runWithRetries(async () => { throw refused; }, { signal: never, refreshSession: async () => true });
    expect(outcome).toEqual({ error: refused });
  });

  it('resends after a fresh session, and stops when there is none', async () => {
    const signedOut = new AssistantError('session', { status: 401 });
    const attempt = vi.fn().mockRejectedValueOnce(signedOut).mockResolvedValueOnce('answer');
    expect(await runWithRetries(attempt, { signal: never, refreshSession: async () => true })).toEqual({ answer: 'answer' });
    expect(await runWithRetries(async () => { throw signedOut; }, { signal: never, refreshSession: async () => false })).toEqual({ error: signedOut });
  });

  it('gives back the caller’s cancellation as it came — a wait included', async () => {
    const controller = new AbortController();
    const attempt = vi.fn(async () => { throw busy(10_000); });
    const outcome = runWithRetries(attempt, { signal: controller.signal, refreshSession: async () => true, random: noJitter });
    await new Promise((resolve) => setTimeout(resolve, 10));
    controller.abort();
    await expect(outcome).rejects.toMatchObject({ name: 'AbortError' });
    expect(attempt).toHaveBeenCalledTimes(1);
  });
});

describe('turnFailureOf — the row where the answer would have been', () => {
  const now = 1_000_000;

  it('offers to try again when trying again can help', () => {
    for (const kind of ['network', 'timeout', 'suspended', 'interrupted', 'busy', 'upstream', 'unavailable'] as const) {
      expect(turnFailureOf(new AssistantError(kind), now)).toMatchObject({ action: 'retry', retryAt: null, detail: null });
    }
    expect(turnFailureOf(new AssistantError('empty'), now)).toEqual({ messageKey: 'discoveryReplyFailed', detail: null, action: 'retry', retryAt: null });
    expect(turnFailureOf(new AssistantError('busy'), now).messageKey).toBe('assistantErrorBusy');
  });

  it('unlocks the button only after a short wait for a rate limit', () => {
    expect(turnFailureOf(new AssistantError('limit', { status: 429, retryAfterMs: 3_600_000 }), now)).toEqual({
      messageKey: 'assistantErrorRateLimited', detail: null, action: 'retry_later', retryAt: now + TURN_RETRY.rateLimitCooldownMs,
    });
  });

  it('offers no button where trying again cannot help — and a way back in for a lost session', () => {
    expect(turnFailureOf(new AssistantError('compliance'), now)).toMatchObject({ messageKey: 'assistantErrorAccountLocked', action: 'none' });
    expect(turnFailureOf(new AssistantError('session'), now)).toMatchObject({ messageKey: 'assistantErrorSession', action: 'signin' });
  });

  it('shows the server’s own words about a document, but not those of a malformed request', () => {
    expect(turnFailureOf(new AssistantError('invalid', { status: 409, detail: 'Este documento ainda não tem ficheiro.' }), now))
      .toEqual({ messageKey: 'assistantErrorInvalid', detail: 'Este documento ainda não tem ficheiro.', action: 'none', retryAt: null });
    expect(turnFailureOf(new AssistantError('invalid', { status: 400, detail: 'No message provided.' }), now).detail).toBeNull();
  });

  it('has its own row for a conversation that could not be read', () => {
    expect(CONVERSATION_LOAD_FAILURE).toEqual({ messageKey: 'assistantErrorLoadConversation', detail: null, action: 'retry', retryAt: null });
  });

  it('says every one of them in all four languages', () => {
    const kinds: AssistantErrorKind[] = ['network', 'timeout', 'suspended', 'busy', 'limit', 'compliance', 'session', 'invalid', 'unavailable', 'upstream', 'interrupted', 'empty', 'assistant_off'];
    const keys = [...kinds.map((kind) => turnFailureOf(new AssistantError(kind), now).messageKey), CONVERSATION_LOAD_FAILURE.messageKey, 'retry', 'signIn'];
    for (const [language, dictionary] of Object.entries({ en, pt, es, fr })) {
      for (const key of keys) expect(dictionary[key], `${language}: ${key}`).toMatch(/\S/);
    }
  });
});

describe('assistantErrorText — the same failure in one line (a toast)', () => {
  const t = (key: string) => `t:${key}`;

  it('says it in the member’s language, or in the words that say what to fix', () => {
    expect(assistantErrorText(new AssistantError('network'), t)).toBe('t:assistantErrorNetwork');
    expect(assistantErrorText(new AssistantError('invalid', { status: 404, detail: 'Documento não encontrado.' }), t)).toBe('Documento não encontrado.');
    const limitError = new AiLimitError('Atingiste o limite do teu plano.', {
      type: 'week', resetsAt: null, planCode: null, planName: null, sessionLimit: 0, weeklyLimit: 0, weeklyAdvancedLimit: 0, cost: 1, balance: 0,
    });
    expect(assistantErrorText(new AssistantError('limit', { status: 429, limitError }), t)).toBe('Atingiste o limite do teu plano.');
  });
});
