import { afterEach, describe, expect, it, vi } from 'vitest';
import { beginTurn, releaseTurn, reservedInputTokens, settleTurn } from './usage';

const env = { SUPABASE_URL: 'https://db.test', SUPABASE_ANON_KEY: 'anon-key' };
const noSleep = async () => undefined;

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Stubs PostgREST: each call to an RPC returns the next queued response for it. */
function stubRpc(queue: Record<string, Array<Response | Error>>) {
  const calls: Array<{ fn: string; body: any; auth: string | null }> = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const fn = url.slice(url.lastIndexOf('/') + 1);
    calls.push({ fn, body: JSON.parse(String(init?.body ?? '{}')), auth: new Headers(init?.headers).get('authorization') });
    const next = queue[fn]?.shift();
    if (!next) throw new Error(`unexpected call to ${fn}`);
    if (next instanceof Error) throw next;
    return next;
  }));
  return calls;
}

describe('reservedInputTokens', () => {
  it('holds a near-threshold premium prompt at the long rate and leaves every other count alone', () => {
    expect(reservedInputTokens('claude-haiku-5-5', 90_000)).toBe(100_001);
    expect(reservedInputTokens('claude-haiku-5-5', 140_000)).toBe(140_000);
    expect(reservedInputTokens('claude-haiku-5-5', 20_000)).toBe(20_000);
    expect(reservedInputTokens('@cf/zai-org/glm-5.3-flash', 90_000)).toBe(90_000);
  });
});

describe('beginTurn', () => {
  it('reserves as the user and returns the reservation', async () => {
    const calls = stubRpc({
      ai_begin_turn: [Response.json({ success: true, reservation_id: 'res-1', held_units: 10, source: 'credits', limit_hit: 'credits', status: { credits: { balance: 40 } } })],
    });
    const result = await beginTurn('user-jwt', { feature: 'glm_chat', modelId: '@cf/zai-org/glm-4.7-flash', estimatedInputTokens: 6000.7, maxOutputTokens: 1536 }, env);

    expect(result).toMatchObject({ ok: true, reservationId: 'res-1', heldUnits: 10, source: 'credits' });
    expect(calls[0].auth).toBe('Bearer user-jwt');
    expect(calls[0].body).toEqual({
      p_feature: 'glm_chat',
      p_model_id: '@cf/zai-org/glm-4.7-flash',
      p_estimated_input_tokens: 6000,
      p_max_output_tokens: 1536,
    });
  });

  it('turns the D0005 refusal into the same structured limit the UI already renders', async () => {
    stubRpc({
      ai_begin_turn: [Response.json({
        code: 'D0005',
        details: JSON.stringify({ limit_type: 'week', resets_at: '2026-10-10T00:00:00Z', plan_code: 'passaporte', session_limit: 150, weekly_limit: 1200, cost: 3, balance: 0 }),
      }, { status: 400 })],
    });
    const result = await beginTurn('jwt', { feature: 'glm_chat', modelId: 'm', estimatedInputTokens: 1, maxOutputTokens: 1 }, env);
    expect(result).toMatchObject({ ok: false, kind: 'limit', status: 429, limit: { type: 'week', resetsAt: '2026-10-10T00:00:00Z', planCode: 'passaporte', weeklyLimit: 1200, cost: 3 } });
  });

  it.each([
    ['D0006', 'compliance', 423],
    ['42501', 'auth', 401],
    ['P0002', 'invalid', 400],
    ['22023', 'invalid', 400],
  ])('maps %s to %s', async (code, kind, status) => {
    stubRpc({ ai_begin_turn: [Response.json({ code }, { status: 400 })] });
    expect(await beginTurn('jwt', { feature: 'f', modelId: 'm', estimatedInputTokens: 1, maxOutputTokens: 1 }, env))
      .toEqual({ ok: false, kind, status });
  });

  it('fails closed on anything it does not recognise, and on a network error', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    stubRpc({ ai_begin_turn: [Response.json({ code: 'XX000' }, { status: 500 }), new Error('network down')] });
    expect(await beginTurn('jwt', { feature: 'f', modelId: 'm', estimatedInputTokens: 1, maxOutputTokens: 1 }, env))
      .toEqual({ ok: false, kind: 'unavailable', status: 503 });
    expect(await beginTurn('jwt', { feature: 'f', modelId: 'm', estimatedInputTokens: 1, maxOutputTokens: 1 }, env))
      .toEqual({ ok: false, kind: 'unavailable', status: 503 });
  });

  it('never sends a negative or non-integer token count', async () => {
    const calls = stubRpc({ ai_begin_turn: [Response.json({ success: true, reservation_id: 'r', held_units: 1, source: 'plan' })] });
    await beginTurn('jwt', { feature: 'f', modelId: 'm', estimatedInputTokens: -50, maxOutputTokens: Number.NaN }, env);
    expect(calls[0].body.p_estimated_input_tokens).toBe(0);
    expect(calls[0].body.p_max_output_tokens).toBe(1);
  });
});

describe('settleTurn', () => {
  it('reports what was charged and returned', async () => {
    const calls = stubRpc({ ai_settle_turn: [Response.json({ success: true, settled_units: 1, returned_units: 9, already_settled: false, usage: { session: {} } })] });
    const result = await settleTurn('jwt', { reservationId: 'res-1', inputTokens: 6000, outputTokens: 800, modelId: null, promptVersion: 'general@1' }, env, noSleep);
    expect(result).toEqual({ ok: true, settledUnits: 1, returnedUnits: 9, alreadySettled: false, usage: { session: {} } });
    expect(calls[0].body).toMatchObject({ p_reservation_id: 'res-1', p_input_tokens: 6000, p_output_tokens: 800, p_tokens_estimated: false, p_prompt_version: 'general@1' });
  });

  it('retries transient failures — safe because settling is idempotent in the database', async () => {
    const calls = stubRpc({
      ai_settle_turn: [new Response('busy', { status: 503 }), new Error('reset'), Response.json({ success: true, settled_units: 2, returned_units: 0, already_settled: true })],
    });
    const result = await settleTurn('jwt', { reservationId: 'res-1', inputTokens: 1, outputTokens: 1 }, env, noSleep);
    expect(result).toMatchObject({ ok: true, settledUnits: 2, alreadySettled: true });
    expect(calls).toHaveLength(3);
  });

  it('does not retry a refusal that can never succeed', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const calls = stubRpc({ ai_settle_turn: [Response.json({ code: 'P0002' }, { status: 404 })] });
    expect(await settleTurn('jwt', { reservationId: 'other-users', inputTokens: 1, outputTokens: 1 }, env, noSleep))
      .toEqual({ ok: false, status: 404 });
    expect(calls).toHaveLength(1);
  });

  it('gives up after the bounded retries', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const calls = stubRpc({ ai_settle_turn: Array.from({ length: 4 }, () => new Response('down', { status: 502 })) });
    expect((await settleTurn('jwt', { reservationId: 'r', inputTokens: 1, outputTokens: 1 }, env, noSleep)).ok).toBe(false);
    expect(calls).toHaveLength(4);
  });
});

describe('releaseTurn', () => {
  it('returns the whole reservation', async () => {
    const calls = stubRpc({ ai_release_turn: [Response.json({ success: true, returned_units: 10, already_settled: false })] });
    expect(await releaseTurn('jwt', 'res-1', 'provider failed before first byte', env, noSleep))
      .toMatchObject({ ok: true, returnedUnits: 10, alreadySettled: false });
    expect(calls[0].body).toEqual({ p_reservation_id: 'res-1', p_reason: 'provider failed before first byte' });
  });
});
