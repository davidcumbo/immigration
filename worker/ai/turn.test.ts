import { describe, expect, it, vi } from 'vitest';
import { AiAssistant, AI_USER_HEADER } from './assistant';
import { sqliteState } from './testSupport';
import { readProviderUsage, runAssistantTurn, type TurnDeps, type ModelMessage } from './turn';
import { AI_SERVER_SAFETY_RULES } from './safety';
import { getDiscoveryOpening } from '../../src/lib/panfiloDiscovery';
import type { DiscoveryState, LegacyMessage } from './journeyContext';

const OWNER = '11111111-1111-4111-8111-111111111111';
const GLM = '@cf/zai-org/glm-4.7-flash';
const LLAMA = '@cf/meta/llama-3.2-3b-instruct';
const RESERVATION = '77777777-7777-4777-8777-777777777777';
const USAGE_AFTER = { session: { used: 2 } };

const STATE: DiscoveryState = {
  profile: { full_name: 'Ana', destination_country: 'Portugal', purpose: 'Estudar' },
  documents: [{ title: 'Passaporte', level: 1, status: 'approved', image_url: 'private/p', is_completed: true }],
  brain: [{ id: 'b1', title: 'Tom', category: 'regra', content: 'Sê caloroso.' }],
};

/** An OpenAI-compatible SSE upstream. `hangAfter` stops producing until cancelled. */
function sseUpstream(
  events: unknown[],
  options: { breakAfter?: number; hangAfter?: number; onCancel?: () => void } = {},
): Response {
  const encoder = new TextEncoder();
  let index = 0;
  let release: (() => void) | null = null;
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (options.hangAfter !== undefined && index === options.hangAfter) {
        await new Promise<void>((resolve) => { release = resolve; });
        return;
      }
      if (options.breakAfter !== undefined && index === options.breakAfter) {
        controller.error(new Error('network'));
        return;
      }
      if (index >= events.length) {
        controller.enqueue(encoder.encode('data: [DONE]\n\n'));
        controller.close();
        return;
      }
      controller.enqueue(encoder.encode(`data: ${JSON.stringify(events[index])}\n\n`));
      index += 1;
    },
    cancel() {
      options.onCancel?.();
      release?.();
    },
  });
  return new Response(stream, { status: 200 });
}

const delta = (content: string) => ({ choices: [{ delta: { content } }] });

function setup(overrides: Partial<TurnDeps> = {}, opts: { legacy?: LegacyMessage[] | null } = {}) {
  const object = new AiAssistant(sqliteState());
  const background: Promise<unknown>[] = [];
  const modelCalls: ModelMessage[][] = [];
  const assistant: TurnDeps['assistant'] = (op, init = {}) => {
    const query = new URLSearchParams(init.params ?? {}).toString();
    return object.fetch(new Request(`https://ai-assistant${op}${query ? `?${query}` : ''}`, {
      method: init.method ?? 'GET',
      headers: { [AI_USER_HEADER]: OWNER, 'Content-Type': 'application/json' },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    }));
  };
  const deps: TurnDeps = {
    assistant,
    loadState: vi.fn(async () => STATE),
    loadCatalog: vi.fn(async () => ({ groups: [], specialists: [], scholarships: [], jobs: [] })),
    loadLegacy: vi.fn(async () => (opts.legacy === undefined ? [] : opts.legacy)),
    logBrainUsage: vi.fn(async () => {}),
    usage: {
      begin: vi.fn(async () => ({ ok: true as const, reservationId: RESERVATION, heldUnits: 2, source: 'plan' as const, limitHit: null, usage: { session: { used: 3 } } })),
      settle: vi.fn(async () => ({ ok: true as const, settledUnits: 1, returnedUnits: 1, alreadySettled: false, usage: USAGE_AFTER })),
      release: vi.fn(async () => ({ ok: true as const, returnedUnits: 2, alreadySettled: false, usage: null })),
    },
    models: { fast: LLAMA, reasoning: GLM },
    callModel: vi.fn(async ({ conversation }) => {
      modelCalls.push(conversation);
      return {
        upstream: sseUpstream([delta('Olá'), delta(', '), delta('Ana!'), { choices: [], usage: { prompt_tokens: 1200, completion_tokens: 40, total_tokens: 1500 } }]),
        stage: 'primary:reasoning',
        modelId: GLM,
      };
    }),
    classifyTier: () => 'reasoning',
    boundHistory: (messages) => messages,
    limitResponse: (limit) => new Response(JSON.stringify({ error: 'limit', limit }), { status: 429 }),
    error: (status, message, headers = {}) => new Response(JSON.stringify({ error: message }), { status, headers }),
    sseHeaders: { 'Content-Type': 'text/event-stream' },
    encodeUsage: (usage) => JSON.stringify(usage),
    complianceMessage: 'locked',
    waitUntil: (promise) => { background.push(promise); },
    ...overrides,
  };
  const settle = async () => { await Promise.all(background); };
  const conversation = async () => {
    const res = await assistant('/conversation/by-kind', { params: { kind: 'discovery' } });
    return (await res.json() as any).conversation;
  };
  return { deps, object, settle, modelCalls, conversation, assistant };
}

const input = (message = 'Quero estudar em Lisboa') => ({
  assistant: 'discovery' as const,
  message,
  language: 'pt',
  dateContext: '\n\n[now: 2026-10-04]',
});

async function readEvents(response: Response): Promise<any[]> {
  const text = await response.text();
  return text.split('\n\n').filter((chunk) => chunk.startsWith('data: ')).map((chunk) => JSON.parse(chunk.slice(6)));
}

describe('runAssistantTurn — a full turn', () => {
  it('streams the answer, settles from the provider counts, and stores the exchange under the streamed ids', async () => {
    const { deps, settle, modelCalls, conversation } = setup();
    const response = await runAssistantTurn(input(), deps);
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toBe('text/event-stream');
    expect(response.headers.get('X-AI-Usage-Status')).toBe(JSON.stringify({ session: { used: 3 } }));

    const events = await readEvents(response);
    await settle();
    expect(events.map((e) => e.type)).toEqual(['start', 'delta', 'delta', 'delta', 'done']);
    expect(events.filter((e) => e.type === 'delta').map((e) => e.text).join('')).toBe('Olá, Ana!');
    const [start] = events;
    expect(events[4]).toMatchObject({ conversationId: start.conversationId, usage: USAGE_AFTER });

    // Money: reserved for the model the tier picked, settled with the provider's counts
    // (the 260 hidden reasoning tokens in total_tokens are billed as output).
    expect(deps.usage.begin).toHaveBeenCalledWith(expect.objectContaining({ feature: 'glm_chat', modelId: GLM, maxOutputTokens: 1536 }));
    expect((deps.usage.begin as any).mock.calls[0][0].estimatedInputTokens).toBeGreaterThan(100);
    expect(deps.usage.settle).toHaveBeenCalledWith({
      reservationId: RESERVATION, inputTokens: 1200, outputTokens: 300, modelId: GLM, tokensEstimated: false, promptVersion: 'discovery@1',
    });
    expect(deps.usage.release).not.toHaveBeenCalled();

    // The prompt: server rules first, then Panfilo's, with the state read on the server.
    const [system, ...messages] = modelCalls[0];
    expect(system.role).toBe('system');
    expect(system.content.startsWith(AI_SERVER_SAFETY_RULES)).toBe(true);
    // Keys follow DISCOVERY_UPDATABLE_FIELDS (purpose comes before destination_country), as on the page.
    expect(system.content).toContain('Perfil preenchido: {"full_name":"Ana","purpose":"Estudar","destination_country":"Portugal"}');
    expect(system.content).toContain('[REGRA: Tom] Sê caloroso.');
    expect(messages[0]).toEqual({ role: 'assistant', content: getDiscoveryOpening('pt') });
    expect(messages.at(-1)).toEqual({ role: 'user', content: 'Quero estudar em Lisboa\n\n[now: 2026-10-04]' });
    expect(deps.logBrainUsage).toHaveBeenCalledWith(STATE.brain);

    // Storage: the opening, then the question (without the date context) and the answer.
    const stored = await conversation();
    expect(stored.messages.map((m: any) => [m.role, m.content])).toEqual([
      ['assistant', getDiscoveryOpening('pt')],
      ['user', 'Quero estudar em Lisboa'],
      ['assistant', 'Olá, Ana!'],
    ]);
    expect(stored.messages[1].id).toBe(start.userMessageId);
    expect(stored.messages[2].id).toBe(start.assistantMessageId);
    expect(stored.messages[2]).toMatchObject({ model: GLM, promptVersion: 'discovery@1' });
  });

  it('frees the lock at the end, so the next turn starts and reads the previous exchange', async () => {
    const { deps, settle, modelCalls } = setup();
    await readEvents(await runAssistantTurn(input('Primeira'), deps));
    await settle();
    await readEvents(await runAssistantTurn(input('Segunda'), deps));
    await settle();
    expect(modelCalls[1].slice(1).map((m) => m.content)).toEqual([
      getDiscoveryOpening('pt'), 'Primeira', 'Olá, Ana!', 'Segunda\n\n[now: 2026-10-04]',
    ]);
  });

  it('loads the platform catalog only once Panfilo can recommend from it', async () => {
    const early = setup();
    await readEvents(await runAssistantTurn(input(), early.deps));
    expect(early.deps.loadCatalog).not.toHaveBeenCalled();

    const late = setup({}, {
      legacy: [
        { role: 'assistant', content: 'Percebes? [YESNO_CHECK][/YESNO_CHECK]', createdAt: null },
        { role: 'user', content: 'Sim', createdAt: null },
      ],
    });
    await readEvents(await runAssistantTurn(input(), late.deps));
    expect(late.deps.loadCatalog).toHaveBeenCalledTimes(1);
  });
});

describe('runAssistantTurn — the pre-v2 history', () => {
  it('copies the old conversation in before the first turn and answers in its context', async () => {
    const legacy: LegacyMessage[] = [
      { role: 'assistant', content: 'Olá! (antigo)', createdAt: '2026-09-01T10:00:00.000Z' },
      { role: 'user', content: 'Sou de Angola', createdAt: '2026-09-01T10:01:00.000Z' },
    ];
    const { deps, settle, modelCalls, conversation } = setup({}, { legacy });
    await readEvents(await runAssistantTurn(input('E agora?'), deps));
    await settle();
    expect(deps.loadLegacy).toHaveBeenCalledTimes(1);
    expect(modelCalls[0].slice(1).map((m) => m.content)).toEqual(['Olá! (antigo)', 'Sou de Angola', 'E agora?\n\n[now: 2026-10-04]']);
    const stored = await conversation();
    expect(stored.messages.map((m: any) => m.content)).toEqual(['Olá! (antigo)', 'Sou de Angola', 'E agora?', 'Olá, Ana!']);
  });

  it('stops before spending anything when the old history cannot be read, and keeps it importable', async () => {
    const { deps, assistant } = setup({}, { legacy: null });
    const response = await runAssistantTurn(input(), deps);
    expect(response.status).toBe(503);
    expect(deps.usage.begin).not.toHaveBeenCalled();
    const byKind = await (await assistant('/conversation/by-kind', { params: { kind: 'discovery', legacy: '1' } })).json();
    expect(byKind).toEqual({ status: 'needs_import' });
  });
});

describe('runAssistantTurn — refusals before the model runs', () => {
  it('answers 409 while another turn holds the lock, without reserving', async () => {
    const { deps, assistant } = setup();
    await assistant('/conversation/import', { method: 'POST', body: { kind: 'discovery', messages: [] } });
    await assistant('/turn/begin', { method: 'POST', body: { kind: 'discovery', turnId: '88888888-8888-4888-8888-888888888888', ttlMs: 60_000 } });
    const response = await runAssistantTurn(input(), deps);
    expect(response.status).toBe(409);
    expect(Number(response.headers.get('Retry-After'))).toBeGreaterThan(0);
    expect(deps.usage.begin).not.toHaveBeenCalled();
  });

  it('answers 503 and frees the lock when the journey state cannot be read', async () => {
    const { deps, settle } = setup({ loadState: vi.fn(async () => null) });
    expect((await runAssistantTurn(input(), deps)).status).toBe(503);
    await settle();
    expect(deps.usage.begin).not.toHaveBeenCalled();
    const retry = setup();
    retry.deps.assistant = deps.assistant;
    expect((await runAssistantTurn(input(), retry.deps)).status).toBe(200);
  });

  it('returns the plan/credit limit unchanged and frees the lock, without calling the model', async () => {
    const limit = { type: 'session', resetsAt: null, planCode: null, planName: null, sessionLimit: 150, weeklyLimit: 0, weeklyAdvancedLimit: 0, cost: 2, balance: 0 } as const;
    const { deps, settle } = setup({
      usage: {
        begin: vi.fn(async () => ({ ok: false as const, kind: 'limit' as const, status: 429 as const, limit })),
        settle: vi.fn(),
        release: vi.fn(),
      } as unknown as TurnDeps['usage'],
    });
    const response = await runAssistantTurn(input(), deps);
    await settle();
    expect(response.status).toBe(429);
    expect((await response.json() as any).limit).toEqual(limit);
    expect(deps.callModel).not.toHaveBeenCalled();
  });

  it('maps a compliance lock to 423', async () => {
    const { deps } = setup({
      usage: {
        begin: vi.fn(async () => ({ ok: false as const, kind: 'compliance' as const, status: 423 as const })),
        settle: vi.fn(),
        release: vi.fn(),
      } as unknown as TurnDeps['usage'],
    });
    const response = await runAssistantTurn(input(), deps);
    expect(response.status).toBe(423);
    expect(await response.json()).toEqual({ error: 'locked' });
  });

  it('gives the whole reservation back when no provider answers, and stores nothing', async () => {
    const { deps, settle, conversation } = setup({ callModel: vi.fn(async () => ({ upstream: null, stage: 'fallback:chatgpt', modelId: GLM })) });
    expect((await runAssistantTurn(input(), deps)).status).toBe(502);
    await settle();
    expect(deps.usage.release).toHaveBeenCalledWith(RESERVATION, expect.any(String));
    expect(deps.usage.settle).not.toHaveBeenCalled();
    expect((await conversation()).messages).toHaveLength(1);
  });
});

describe('runAssistantTurn — turns that end without an answer', () => {
  it('reports an empty completion so the page can retry, settles what the provider billed, stores nothing', async () => {
    const { deps, settle, conversation } = setup({
      callModel: vi.fn(async () => ({
        upstream: sseUpstream([{ choices: [], usage: { prompt_tokens: 900, completion_tokens: 1536 } }]),
        stage: 'primary:reasoning',
        modelId: GLM,
      })),
    });
    const events = await readEvents(await runAssistantTurn(input(), deps));
    await settle();
    expect(events.map((e) => e.type)).toEqual(['start', 'error']);
    expect(events[1].code).toBe('empty');
    expect(deps.usage.settle).toHaveBeenCalledWith(expect.objectContaining({ inputTokens: 900, outputTokens: 1536, tokensEstimated: false }));
    expect((await conversation()).messages).toHaveLength(1);
  });

  it('reports an interrupted stream, settles an estimate of what was produced, stores nothing', async () => {
    const { deps, settle, conversation } = setup({
      callModel: vi.fn(async () => ({ upstream: sseUpstream([delta('Meia resposta')], { breakAfter: 1 }), stage: 'primary:reasoning', modelId: GLM })),
    });
    const events = await readEvents(await runAssistantTurn(input(), deps));
    await settle();
    expect(events.map((e) => e.type)).toEqual(['start', 'delta', 'error']);
    expect(events[2].code).toBe('interrupted');
    expect(deps.usage.settle).toHaveBeenCalledWith(expect.objectContaining({ tokensEstimated: true, outputTokens: Math.ceil('Meia resposta'.length / 4) }));
    expect((await conversation()).messages).toHaveLength(1);
  });

  it('cancels the model call when the browser goes away, settles, stores nothing and frees the lock', async () => {
    const onCancel = vi.fn();
    const { deps, settle, conversation } = setup({
      callModel: vi.fn(async () => ({ upstream: sseUpstream([delta('Começo')], { hangAfter: 1, onCancel }), stage: 'primary:reasoning', modelId: GLM })),
    });
    const response = await runAssistantTurn(input(), deps);
    const reader = response.body!.getReader();
    await reader.read(); // start
    await reader.read(); // first delta
    await reader.cancel();
    await settle();
    expect(onCancel).toHaveBeenCalled();
    expect(deps.usage.settle).toHaveBeenCalledWith(expect.objectContaining({ tokensEstimated: true }));
    expect((await conversation()).messages).toHaveLength(1);

    const next = await runAssistantTurn(input('De novo'), { ...deps, callModel: setup().deps.callModel });
    expect(next.status).toBe(200);
  });
});

describe('runAssistantTurn — keeping a silent answer alive', () => {
  it('sends a keep-alive comment while the model reasons without visible text', async () => {
    let now = 1_000_000;
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => (now += 6_000));
    try {
      const reasoning = { choices: [{ delta: { reasoning_content: 'a pensar…' } }] };
      const { deps } = setup({
        callModel: vi.fn(async () => ({ upstream: sseUpstream([reasoning, reasoning, delta('Pronto.')]), stage: 'primary:reasoning', modelId: GLM })),
      });
      const raw = await (await runAssistantTurn(input(), deps)).text();
      expect(raw).toContain(': keep-alive');
      expect(raw).not.toContain('a pensar');
    } finally {
      clock.mockRestore();
    }
  });
});

describe('readProviderUsage', () => {
  it('bills hidden reasoning tokens reported only in total_tokens', () => {
    expect(readProviderUsage({ prompt_tokens: 100, completion_tokens: 20, total_tokens: 400 })).toEqual({ inputTokens: 100, outputTokens: 300 });
    expect(readProviderUsage({ prompt_tokens: 100, completion_tokens: 300, total_tokens: 400 })).toEqual({ inputTokens: 100, outputTokens: 300 });
    expect(readProviderUsage({ prompt_tokens: 100, completion_tokens: 20 })).toEqual({ inputTokens: 100, outputTokens: 20 });
  });

  it('ignores anything that is not a usable usage object', () => {
    expect(readProviderUsage(null)).toBeNull();
    expect(readProviderUsage({ prompt_tokens: -1, completion_tokens: 2 })).toBeNull();
    expect(readProviderUsage({ prompt_tokens: 'x', completion_tokens: 2 })).toBeNull();
  });
});
