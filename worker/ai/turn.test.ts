import { afterEach, describe, expect, it, vi } from 'vitest';
import { AiAssistant, AI_USER_HEADER } from './assistant';
import { sqliteState } from './testSupport';
import {
  ABANDONED_CALL_WAIT_MS,
  ANSWER_START_DEADLINE_MS,
  CLIENT_STALL_MS,
  UPSTREAM_IDLE_MS,
  discoveryPlan,
  interviewPlan,
  readProviderUsage,
  runAssistantTurn,
  type DiscoveryPlanDeps,
  type InterviewPlanDeps,
  type ModelMessage,
  type TextModelDeps,
  type TurnDeps,
  type TurnModelCall,
} from './turn';
import { AI_SERVER_SAFETY_RULES } from './safety';
import { getDiscoveryOpening } from '../../src/lib/panfiloDiscovery';
import { buildInterviewSystemPrompt, getInterviewOpening, type InterviewMode, type InterviewRole } from '../../src/lib/panfiloInterview';
import { EMPTY_PLATFORM_FINDING, type PlatformFinding } from '../../src/lib/panfiloPlatform';
import type { DiscoveryState, LegacyMessage } from './journeyContext';

const OWNER = '11111111-1111-4111-8111-111111111111';
const DOC = '44444444-4444-4444-8444-444444444444';
const GLM = '@cf/zai-org/glm-5.3-flash';
const VISION = 'google-ai-studio/gemini-3.5-flash';
const RESERVATION = '77777777-7777-4777-8777-777777777777';
const USAGE_AFTER = { session: { used: 2 } };
const NOW = 'domingo, 4 de outubro de 2026, 10:00 (Europe/Lisbon)';
const ECHO = "[Current date and time (user's local time): 2026-10-03T17:35:02.896Z (timezone: Europe/Lisbon)]";

const STATE: DiscoveryState = {
  profile: { full_name: 'Ana', destination_country: 'Portugal', purpose: 'Estudar' },
  documents: [{ title: 'Passaporte', level: 1, status: 'approved', image_url: 'private/p', is_completed: true }],
  brain: [{ id: 'b1', title: 'Tom', category: 'regra', content: 'Sê caloroso.' }],
};

/** An upstream in the chat-completions stream shape. `hangAfter` stops producing until cancelled. */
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
const okAnswer = () => sseUpstream([delta('Olá'), delta(', '), delta('Ana!'), { choices: [], usage: { prompt_tokens: 1200, completion_tokens: 40, total_tokens: 1500 } }]);

function harness(opts: { legacy?: LegacyMessage[] | null; text?: Partial<TextModelDeps>; discovery?: Partial<DiscoveryPlanDeps>; turn?: Partial<TurnDeps> } = {}) {
  const object = new AiAssistant(sqliteState());
  const background: Promise<unknown>[] = [];
  const modelCalls: Array<{ conversation: ModelMessage[]; temperature?: number; maxTokens: number }> = [];
  const assistant: TurnDeps['assistant'] = (op, init = {}) => {
    const query = new URLSearchParams(init.params ?? {}).toString();
    return object.fetch(new Request(`https://ai-assistant${op}${query ? `?${query}` : ''}`, {
      method: init.method ?? 'GET',
      headers: { [AI_USER_HEADER]: OWNER, 'Content-Type': 'application/json' },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    }));
  };
  const error = (status: number, message: string, headers: Record<string, string> = {}, code?: string) =>
    new Response(JSON.stringify(code ? { error: message, code } : { error: message }), { status, headers });
  const text: TextModelDeps = {
    modelId: GLM,
    callModel: vi.fn(async ({ conversation, temperature, maxTokens }) => {
      modelCalls.push({ conversation, temperature, maxTokens });
      return { upstream: okAnswer(), stage: 'primary:journey', modelId: GLM };
    }),
    boundHistory: (messages) => messages,
    error,
    ...opts.text,
  };
  const waitUntil = (promise: Promise<unknown>) => { background.push(promise); };
  const legacy = opts.legacy === undefined ? [] : opts.legacy;
  const discovery: DiscoveryPlanDeps = {
    ...text,
    loadState: vi.fn(async () => STATE),
    findPlatform: vi.fn(async () => EMPTY_PLATFORM_FINDING),
    loadLegacy: vi.fn(async () => legacy),
    logBrainUsage: vi.fn(async () => {}),
    waitUntil,
    ...opts.discovery,
  };
  const turn: TurnDeps = {
    assistant,
    usage: {
      begin: vi.fn(async () => ({ ok: true as const, reservationId: RESERVATION, heldUnits: 2, source: 'plan' as const, limitHit: null, usage: { session: { used: 3 } } })),
      settle: vi.fn(async () => ({ ok: true as const, settledUnits: 1, returnedUnits: 1, alreadySettled: false, usage: USAGE_AFTER })),
      release: vi.fn(async () => ({ ok: true as const, returnedUnits: 2, alreadySettled: false, usage: null })),
    },
    limitResponse: (limit) => new Response(JSON.stringify({ error: 'limit', limit }), { status: 429 }),
    error,
    sseHeaders: { 'Content-Type': 'text/event-stream' },
    complianceMessage: 'locked',
    waitUntil,
    ...opts.turn,
  };
  const settle = async () => { await Promise.all(background); };
  const conversation = async (kind = 'discovery') => {
    const res = await assistant('/conversation/by-kind', { params: { kind } });
    return (await res.json() as any).conversation;
  };
  const runDiscovery = (message = 'Quero estudar em Lisboa', deps: DiscoveryPlanDeps = discovery, clientMessageId: string | null = null) =>
    runAssistantTurn(message, discoveryPlan({ language: 'pt', now: NOW }, deps), turn, clientMessageId);
  return { discovery, turn, text, settle, modelCalls, conversation, assistant, runDiscovery, waitUntil };
}

async function readEvents(response: Response): Promise<any[]> {
  const raw = await response.text();
  return raw.split('\n\n').filter((chunk) => chunk.startsWith('data: ')).map((chunk) => JSON.parse(chunk.slice(6)));
}

describe('runAssistantTurn + discoveryPlan — a full turn', () => {
  it('streams the answer, settles from the provider counts, and stores the exchange under the streamed ids', async () => {
    const { discovery, turn, settle, modelCalls, conversation, runDiscovery } = harness();
    const response = await runDiscovery();
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toBe('text/event-stream');
    // No hold in a header: the stream answers 200 even when the turn then fails, and the page would
    // show the hold as spent until the next turn. The settled figures ride on `done` (below).
    expect(response.headers.get('X-AI-Usage-Status')).toBeNull();

    const events = await readEvents(response);
    await settle();
    expect(events.map((e) => e.type)).toEqual(['start', 'delta', 'delta', 'delta', 'done']);
    expect(events.filter((e) => e.type === 'delta').map((e) => e.text).join('')).toBe('Olá, Ana!');
    const [start] = events;
    expect(events[4]).toMatchObject({ conversationId: start.conversationId, usage: USAGE_AFTER });

    // Money: reserved for the journey model with room for a long answer, settled with the
    // provider's counts (the 260 hidden reasoning tokens in total_tokens are billed as output).
    expect(turn.usage.begin).toHaveBeenCalledWith(expect.objectContaining({ feature: 'glm_chat', modelId: GLM, maxOutputTokens: 4096 }));
    expect((turn.usage.begin as any).mock.calls[0][0].estimatedInputTokens).toBeGreaterThan(100);
    expect(turn.usage.settle).toHaveBeenCalledWith({
      reservationId: RESERVATION, inputTokens: 1200, outputTokens: 300, modelId: GLM, tokensEstimated: false, promptVersion: 'discovery@21',
    });
    expect(turn.usage.release).not.toHaveBeenCalled();

    // The prompt: server rules first, then Panfilo's, with the state read on the server.
    const [system, ...messages] = modelCalls[0].conversation;
    expect(system.role).toBe('system');
    expect(system.content.startsWith(AI_SERVER_SAFETY_RULES)).toBe(true);
    // Keys follow DISCOVERY_UPDATABLE_FIELDS (purpose comes before destination_country), as on the page.
    expect(system.content).toContain('Perfil preenchido: {"full_name":"Ana","purpose":"Estudar","destination_country":"Portugal"}');
    expect(system.content).toContain('INSTRUÇÕES DO ADMINISTRADOR (Panfilo.ai Brain)');
    expect(system.content).toContain('[REGRA: Tom]\nSê caloroso.');
    // The user's date and time live in the state section; the message is exactly what they wrote.
    expect(system.content).toContain(`Data e hora atuais do utilizador: ${NOW}.`);
    expect(messages[0]).toEqual({ role: 'assistant', content: getDiscoveryOpening('pt') });
    expect(messages.at(-1)).toEqual({ role: 'user', content: 'Quero estudar em Lisboa' });
    expect(modelCalls[0].temperature).toBeUndefined();
    expect(modelCalls[0].maxTokens).toBe(4096);
    expect(discovery.logBrainUsage).toHaveBeenCalledWith(STATE.brain);

    // Storage: the opening, then the question and the answer.
    const stored = await conversation();
    expect(stored.messages.map((m: any) => [m.role, m.content])).toEqual([
      ['assistant', getDiscoveryOpening('pt')],
      ['user', 'Quero estudar em Lisboa'],
      ['assistant', 'Olá, Ana!'],
    ]);
    expect(stored.messages[1].id).toBe(start.userMessageId);
    expect(stored.messages[2].id).toBe(start.assistantMessageId);
    expect(stored.messages[2]).toMatchObject({ model: GLM, promptVersion: 'discovery@21' });
    // The answer arrived complete and clean, so the page keeps what it painted.
    expect(events[4].text).toBeUndefined();
  });

  it('remembers the understanding check of a conversation longer than the history window', async () => {
    // 230 messages: the check and its "Sim" are long out of the newest 200.
    const legacy: LegacyMessage[] = [
      { role: 'assistant', content: 'Percebes como funciona? [YESNO_CHECK][/YESNO_CHECK]', createdAt: null },
      { role: 'user', content: 'Sim', createdAt: null },
      ...Array.from({ length: 228 }, (_, i): LegacyMessage => ({ role: i % 2 === 0 ? 'assistant' : 'user', content: `conversa ${i}`, createdAt: null })),
    ];
    const { discovery, settle, modelCalls, runDiscovery } = harness({ legacy });
    await readEvents(await runDiscovery('E agora?'));
    await settle();
    const [system, ...messages] = modelCalls[0].conversation;
    expect(system.content).toContain('Verificação inicial concluída: sim.');
    expect(discovery.findPlatform).toHaveBeenCalledTimes(1);
    // The model itself still gets the newest messages only.
    expect(messages).toHaveLength(201);
    expect(messages[0].content).toBe('conversa 28');
  });

  it('frees the lock at the end, so the next turn starts and reads the previous exchange', async () => {
    const { settle, modelCalls, runDiscovery } = harness();
    await readEvents(await runDiscovery('Primeira'));
    await settle();
    await readEvents(await runDiscovery('Segunda'));
    await settle();
    expect(modelCalls[1].conversation.slice(1).map((m) => m.content)).toEqual([
      getDiscoveryOpening('pt'), 'Primeira', 'Olá, Ana!', 'Segunda',
    ]);
  });

  it('looks the platform up from the user’s own words, from the first message on — never from the profile', async () => {
    const JOB = '/jobs/2b7c3e3a-1d2f-4c5b-9a8e-7f6d5c4b3a21';
    const finding: PlatformFinding = { needs: ['jobs'], items: [{ kind: 'job', title: 'Pedreiro (M/F)', link: JOB, facts: ['Paris, França'] }] };
    const { discovery, settle, modelCalls, runDiscovery } = harness({ discovery: { findPlatform: vi.fn(async () => finding) } });
    await readEvents(await runDiscovery('Quero trabalhar em Paris'));
    await settle();
    // Only what the user wrote — before the opening check, with a profile that says Portugal.
    expect(discovery.findPlatform).toHaveBeenCalledWith(['Quero trabalhar em Paris']);
    const system = modelCalls[0].conversation[0].content;
    expect(system).toContain('COMO RECOMENDAR A HIMMIH');
    expect(system).toContain(`- Vaga: [Pedreiro (M/F)](${JOB}) — Paris, França`);
  });

  it('answers without the platform when the lookup fails, rather than failing the turn', async () => {
    const { settle, modelCalls, runDiscovery } = harness({ discovery: { findPlatform: vi.fn(async () => { throw new Error('down'); }) } });
    const events = await readEvents(await runDiscovery('Tem empregos?'));
    await settle();
    expect(events.at(-1).type).toBe('done');
    expect(modelCalls[0].conversation[0].content).not.toContain('ENCONTRADO NA HIMMIH PARA');
  });

  it('keeps only links that exist: an invented item becomes its words, sections and given items stay', async () => {
    const GIVEN = '/jobs/2b7c3e3a-1d2f-4c5b-9a8e-7f6d5c4b3a21';
    const INVENTED = '/jobs/99999999-9999-4999-8999-999999999999';
    const answer = `Vê [Pedreiro](${GIVEN}), [Soldador](${INVENTED}) e a secção [Empregos](/jobs). Fonte: [AIMA](https://aima.gov.pt).`;
    const { settle, conversation, runDiscovery } = harness({
      discovery: { findPlatform: vi.fn(async () => ({ needs: ['jobs'], items: [{ kind: 'job', title: 'Pedreiro', link: GIVEN, facts: [] }] }) as PlatformFinding) },
      text: { callModel: vi.fn(async () => ({ upstream: sseUpstream([delta(answer), { choices: [], usage: { prompt_tokens: 10, completion_tokens: 5 } }]), stage: 'primary:journey', modelId: GLM })) },
    });
    const events = await readEvents(await runDiscovery('Quero trabalhar em Paris'));
    await settle();
    const kept = `Vê [Pedreiro](${GIVEN}), Soldador e a secção [Empregos](/jobs). Fonte: [AIMA](https://aima.gov.pt).`;
    // The page replaces what it painted with the checked text; the stored answer is the checked one.
    expect(events.at(-1)).toMatchObject({ type: 'done', text: kept });
    expect((await conversation()).messages.at(-1).content).toBe(kept);
  });

  it('never shows a listed item that does not exist, and opens the platform’s own addresses inside the app', async () => {
    // GLM-5.3-Flash, told there were 9 jobs and given 5, once wrote the other 4 itself.
    const GIVEN = '/jobs/2b7c3e3a-1d2f-4c5b-9a8e-7f6d5c4b3a21';
    const answer = [
      'Há 9 vagas abertas:',
      `- [Pedreiro (M/F)](https://immitrip.com${GIVEN}) — Paris`,
      '- [Cozinheiro (M/F)](/jobs/1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d) — Paris',
      '- [Técnico de Soldador](https://www.himmih.com/jobs/paris-tecnico-soldador) — Paris',
      'Qual te interessa?',
    ].join('\n');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { settle, conversation, runDiscovery } = harness({
      discovery: { findPlatform: vi.fn(async () => ({ needs: ['jobs'], items: [{ kind: 'job', title: 'Pedreiro (M/F)', link: GIVEN, facts: [] }] }) as PlatformFinding) },
      text: { callModel: vi.fn(async () => ({ upstream: sseUpstream([delta(answer), { choices: [], usage: { prompt_tokens: 10, completion_tokens: 5 } }]), stage: 'primary:journey', modelId: GLM })) },
    });
    const events = await readEvents(await runDiscovery('Que vagas existem?'));
    await settle();
    const kept = `Há 9 vagas abertas:\n- [Pedreiro (M/F)](${GIVEN}) — Paris\nQual te interessa?`;
    expect(events.at(-1)).toMatchObject({ type: 'done', text: kept });
    expect((await conversation()).messages.at(-1).content).toBe(kept);
    expect(warn).toHaveBeenCalledWith(JSON.stringify({ event: 'ai_turn_unknown_link_removed', linesDropped: 2 }));
    warn.mockRestore();
  });

  it('keeps an item an earlier answer already linked, even when this turn found nothing', async () => {
    const EARLIER = '/accommodations/5a6b7c8d-1e2f-4a3b-8c9d-0e1f2a3b4c5d';
    const answer = `Sim, é o [Apartamento T2](${EARLIER}) de que falámos.`;
    const { settle, conversation, runDiscovery } = harness({
      legacy: [
        { role: 'assistant', content: 'Olá!', createdAt: null },
        { role: 'user', content: 'Procuro alojamento em Chaves', createdAt: null },
        { role: 'assistant', content: `Há o [Apartamento T2](${EARLIER}).`, createdAt: null },
      ],
      text: { callModel: vi.fn(async () => ({ upstream: sseUpstream([delta(answer), { choices: [], usage: { prompt_tokens: 10, completion_tokens: 5 } }]), stage: 'primary:journey', modelId: GLM })) },
    });
    await readEvents(await runDiscovery('Esse ainda está livre?'));
    await settle();
    expect((await conversation()).messages.at(-1).content).toBe(answer);
  });
});

describe('runAssistantTurn — the pre-v2 history', () => {
  it('copies the old conversation in before the first turn and answers in its context', async () => {
    const legacy: LegacyMessage[] = [
      { role: 'assistant', content: 'Olá! (antigo)', createdAt: '2026-09-01T10:00:00.000Z' },
      { role: 'user', content: 'Sou de Angola', createdAt: '2026-09-01T10:01:00.000Z' },
    ];
    const { discovery, settle, modelCalls, conversation, runDiscovery } = harness({ legacy });
    await readEvents(await runDiscovery('E agora?'));
    await settle();
    expect(discovery.loadLegacy).toHaveBeenCalledTimes(1);
    expect(modelCalls[0].conversation.slice(1).map((m) => m.content)).toEqual(['Olá! (antigo)', 'Sou de Angola', 'E agora?']);
    const stored = await conversation();
    expect(stored.messages.map((m: any) => m.content)).toEqual(['Olá! (antigo)', 'Sou de Angola', 'E agora?', 'Olá, Ana!']);
  });

  it('stops before spending anything when the old history cannot be read, and keeps it importable', async () => {
    const { turn, assistant, runDiscovery } = harness({ legacy: null });
    const response = await runDiscovery();
    expect(response.status).toBe(503);
    expect(turn.usage.begin).not.toHaveBeenCalled();
    const byKind = await (await assistant('/conversation/by-kind', { params: { kind: 'discovery', legacy: '1' } })).json();
    expect(byKind).toEqual({ status: 'needs_import' });
  });
});

describe('runAssistantTurn — what the user sees', () => {
  const answering = (events: unknown[]) => ({ callModel: vi.fn(async () => ({ upstream: sseUpstream(events), stage: 'primary:journey', modelId: GLM })) });

  it('cuts an answer that ran out of room back to its last complete sentence, stores that, and tells the page', async () => {
    const { settle, conversation, runDiscovery } = harness({
      text: answering([
        delta('Sem oferta, há boas vias. '),
        delta('A mais comum é procurar um'),
        { choices: [{ delta: {}, finish_reason: 'length' }], usage: { prompt_tokens: 900, completion_tokens: 4096 } },
      ]),
    });
    const events = await readEvents(await runDiscovery('Não tenho oferta'));
    await settle();
    expect(events.map((e) => e.type)).toEqual(['start', 'delta', 'delta', 'done']);
    expect(events[3].text).toBe('Sem oferta, há boas vias.');
    expect((await conversation()).messages.at(-1).content).toBe('Sem oferta, há boas vias.');
  });

  it('never stores or shows a date line the model echoed', async () => {
    const { settle, conversation, runDiscovery } = harness({
      legacy: [{ role: 'assistant', content: `Olá! Qual é o teu país?\n${ECHO}`, createdAt: null }],
      text: answering([delta(`Ótimo, Angola. ${ECHO}`), delta(' Para onde queres ir?')]),
    });
    const events = await readEvents(await runDiscovery('Angola'));
    await settle();
    const stored = await conversation();
    expect(stored.messages.at(-1).content).toBe('Ótimo, Angola. Para onde queres ir?');
    expect(events.at(-1)).toMatchObject({ type: 'done', text: 'Ótimo, Angola. Para onde queres ir?' });
  });

  it('cleans echoed context out of the history the model reads back', async () => {
    const { settle, modelCalls, runDiscovery } = harness({
      legacy: [
        { role: 'assistant', content: `Olá! Qual é o teu país?\n${ECHO}`, createdAt: null },
        { role: 'user', content: 'Angola', createdAt: null },
        { role: 'assistant', content: ECHO, createdAt: null },
      ],
    });
    await readEvents(await runDiscovery('E agora?'));
    await settle();
    expect(modelCalls[0].conversation.slice(1).map((m) => m.content)).toEqual(['Olá! Qual é o teu país?', 'Angola', 'E agora?']);
  });

  it('replaces an answer that is only internal context with a real reply', async () => {
    const { settle, conversation, runDiscovery } = harness({ text: answering([delta(ECHO)]) });
    const events = await readEvents(await runDiscovery('Olá'));
    await settle();
    expect(events.at(-1)).toMatchObject({ type: 'done' });
    expect(String(events.at(-1).text)).toContain('Posso continuar');
    expect((await conversation()).messages.at(-1).content).toContain('Posso continuar');
  });
});

describe('runAssistantTurn — refusals before the model runs', () => {
  it('answers 409 while another turn holds the lock, without reserving', async () => {
    const { turn, assistant, runDiscovery } = harness();
    await assistant('/conversation/import', { method: 'POST', body: { kind: 'discovery', messages: [] } });
    await assistant('/turn/begin', { method: 'POST', body: { kind: 'discovery', turnId: '88888888-8888-4888-8888-888888888888', ttlMs: 60_000 } });
    const response = await runDiscovery();
    expect(response.status).toBe(409);
    expect(Number(response.headers.get('Retry-After'))).toBeGreaterThan(0);
    // The page waits and retries on "busy"; it is not an error to show.
    expect(await response.json()).toMatchObject({ code: 'busy' });
    expect(turn.usage.begin).not.toHaveBeenCalled();
  });

  it('answers 503 and frees the lock when the journey state cannot be read', async () => {
    const h = harness();
    const broken = { ...h.discovery, loadState: vi.fn(async () => null) };
    expect((await h.runDiscovery('oi', broken)).status).toBe(503);
    await h.settle();
    expect(h.turn.usage.begin).not.toHaveBeenCalled();
    expect((await h.runDiscovery()).status).toBe(200);
  });

  it('returns the plan/credit limit unchanged and frees the lock, without calling the model', async () => {
    const limit = { type: 'session', resetsAt: null, planCode: null, planName: null, sessionLimit: 150, weeklyLimit: 0, weeklyAdvancedLimit: 0, cost: 2, balance: 0 } as const;
    const { text, discovery, settle, runDiscovery } = harness({
      turn: {
        usage: {
          begin: vi.fn(async () => ({ ok: false as const, kind: 'limit' as const, status: 429 as const, limit })),
          settle: vi.fn(),
          release: vi.fn(),
        } as unknown as TurnDeps['usage'],
      },
    });
    const response = await runDiscovery();
    await settle();
    expect(response.status).toBe(429);
    expect((await response.json() as any).limit).toEqual(limit);
    expect(text.callModel).not.toHaveBeenCalled();
    // A refused turn never reached the model, so the brain charts do not count it.
    expect(discovery.logBrainUsage).not.toHaveBeenCalled();
  });

  it('maps a compliance lock to 423', async () => {
    const { runDiscovery } = harness({
      turn: {
        usage: {
          begin: vi.fn(async () => ({ ok: false as const, kind: 'compliance' as const, status: 423 as const })),
          settle: vi.fn(),
          release: vi.fn(),
        } as unknown as TurnDeps['usage'],
      },
    });
    const response = await runDiscovery();
    expect(response.status).toBe(423);
    expect(await response.json()).toEqual({ error: 'locked' });
  });

  it('gives the whole reservation back when no provider answers, says so on the open stream, and stores nothing', async () => {
    const { turn, settle, conversation, runDiscovery } = harness({ text: { callModel: vi.fn(async () => ({ upstream: null, stage: 'fallback:third-tier', modelId: GLM })) } });
    const events = await readEvents(await runDiscovery());
    await settle();
    expect(events.map((e) => e.type)).toEqual(['start', 'error']);
    expect(events[1].code).toBe('upstream');
    expect(turn.usage.release).toHaveBeenCalledWith(RESERVATION, expect.any(String));
    expect(turn.usage.settle).not.toHaveBeenCalled();
    expect((await conversation()).messages).toHaveLength(1);
  });
});

describe('runAssistantTurn — turns that end without an answer', () => {
  it('answers when the model finishes with nothing, and does not charge that empty completion', async () => {
    const { turn, settle, conversation, runDiscovery } = harness({
      text: {
        callModel: vi.fn(async () => ({
          upstream: sseUpstream([{ choices: [], usage: { prompt_tokens: 900, completion_tokens: 1536 } }]),
          stage: 'primary:reasoning',
          modelId: GLM,
        })),
      },
    });
    const events = await readEvents(await runDiscovery());
    await settle();
    expect(events.map((e) => e.type)).toEqual(['start', 'delta', 'done']);
    expect(events[1].text).toContain('Posso continuar');
    expect(turn.usage.release).toHaveBeenCalledWith(RESERVATION, expect.any(String));
    expect(turn.usage.settle).not.toHaveBeenCalled();
    expect((await conversation()).messages.at(-1).content).toContain('Posso continuar');
  });

  it('reports an interrupted stream, settles an estimate of what was produced, stores nothing', async () => {
    const { turn, settle, conversation, runDiscovery } = harness({
      text: { callModel: vi.fn(async () => ({ upstream: sseUpstream([delta('Meia resposta')], { breakAfter: 1 }), stage: 'primary:reasoning', modelId: GLM })) },
    });
    const events = await readEvents(await runDiscovery());
    await settle();
    expect(events.map((e) => e.type)).toEqual(['start', 'delta', 'error']);
    expect(events[2].code).toBe('interrupted');
    expect(turn.usage.settle).toHaveBeenCalledWith(expect.objectContaining({ tokensEstimated: true, outputTokens: Math.ceil('Meia resposta'.length / 4) }));
    expect((await conversation()).messages).toHaveLength(1);
  });

  it('keeps the model call when the browser goes away mid-answer, then stores and settles', async () => {
    const onCancel = vi.fn();
    const streaming = vi.fn(async () => ({
      upstream: sseUpstream(
        [delta('Começo'), delta(' e fim'), { choices: [], usage: { prompt_tokens: 100, completion_tokens: 10, total_tokens: 110 } }],
        { onCancel },
      ),
      stage: 'primary:reasoning',
      modelId: GLM,
    }));
    const h = harness({ text: { callModel: streaming } });
    const response = await h.runDiscovery();
    const reader = response.body!.getReader();
    await reader.read(); // start
    await reader.read(); // first delta
    await reader.cancel();
    await h.settle();
    expect(onCancel).not.toHaveBeenCalled();
    expect(h.turn.usage.settle).toHaveBeenCalled();
    expect((await h.conversation()).messages).toHaveLength(3);

    const next = await h.runDiscovery('De novo', { ...h.discovery, callModel: vi.fn(async () => ({ upstream: okAnswer(), stage: 'primary:reasoning', modelId: GLM })) });
    expect(next.status).toBe(200);
  });
});

describe('runAssistantTurn — the browser always hears from the server, and nothing is ever left held', () => {
  afterEach(() => { vi.useRealTimers(); });

  const parse = (raw: string) => raw.split('\n\n').filter((chunk) => chunk.startsWith('data: ')).map((chunk) => JSON.parse(chunk.slice(6)));
  const okModel = () => vi.fn(async () => ({ upstream: okAnswer(), stage: 'primary:journey', modelId: GLM }));

  it('opens the stream before the model answers, and keeps it alive while the model call runs (the 2026-10-24 incident)', async () => {
    vi.useFakeTimers();
    let answer: (call: TurnModelCall) => void = () => {};
    const slow = vi.fn(() => new Promise<TurnModelCall>((resolve) => { answer = resolve; }));
    const h = harness({ text: { callModel: slow } });
    const response = await h.runDiscovery();
    const reader = response.body!.getReader();
    const decoder = new TextDecoder();
    // The ids reach the browser at once — the model has not said a word yet.
    expect(decoder.decode((await reader.read()).value)).toContain('"type":"start"');
    // A provider timing out and its fallback taking over: the browser keeps hearing from the server.
    await vi.advanceTimersByTimeAsync(24_000);
    expect(decoder.decode((await reader.read()).value)).toContain(': keep-alive');
    answer({ upstream: okAnswer(), stage: 'fallback:glm-4.7', modelId: GLM });
    let rest = '';
    for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) rest += decoder.decode(chunk.value);
    expect(parse(rest).map((e) => e.type)).toEqual(['delta', 'delta', 'delta', 'done']);
    await h.settle();
    expect(h.turn.usage.settle).toHaveBeenCalled();
  });

  it('gives the money and the lock back, and tells the page "timeout", when the answer never starts', async () => {
    vi.useFakeTimers();
    const never = vi.fn((_input: { signal?: AbortSignal }) => new Promise<TurnModelCall>(() => {}));
    const h = harness({ text: { callModel: never } });
    const raw = (await h.runDiscovery()).text();
    // A call that ignores its cancellation is waited for only briefly (what its tool rounds spent).
    await vi.advanceTimersByTimeAsync(ANSWER_START_DEADLINE_MS + ABANDONED_CALL_WAIT_MS + 1_000);
    const events = parse(await raw);
    expect(events.map((e) => e.type)).toEqual(['start', 'error']);
    expect(events[1].code).toBe('timeout');
    // The model call itself was cancelled: nothing more is generated or billed.
    expect(never.mock.calls[0][0].signal?.aborted).toBe(true);
    await h.settle();
    expect(h.turn.usage.release).toHaveBeenCalledWith(RESERVATION, expect.any(String));
    expect(h.turn.usage.settle).not.toHaveBeenCalled();
    // The lock is free: the very next message is answered.
    expect((await h.runDiscovery('De novo', { ...h.discovery, callModel: okModel() })).status).toBe(200);
  });

  it('keeps the call going when the member leaves before the answer starts, then stores and settles it', async () => {
    let answer: (call: TurnModelCall) => void = () => {};
    const pending = vi.fn((signal?: AbortSignal) => new Promise<TurnModelCall>((resolve) => { answer = resolve; void signal; }));
    const h = harness({ text: { callModel: pending } });
    const reader = (await h.runDiscovery()).body!.getReader();
    await reader.read(); // start
    await vi.waitFor(() => expect(pending).toHaveBeenCalled());
    await reader.cancel(); // tab closed — the Worker must not stop
    expect((pending.mock.calls[0]?.[0] as { signal?: AbortSignal } | undefined)?.signal?.aborted).toBe(false);
    answer({ upstream: okAnswer(), stage: 'primary:journey', modelId: GLM });
    await h.settle();
    await vi.waitFor(() => expect(h.turn.usage.settle).toHaveBeenCalled());
    expect(h.turn.usage.release).not.toHaveBeenCalled();
    expect((await h.conversation()).messages).toHaveLength(3);
    expect((await h.runDiscovery('De novo', { ...h.discovery, callModel: okModel() })).status).toBe(200);
  });

  it('answers a retried question that was already answered with the stored answer — no model, no money', async () => {
    const h = harness();
    const question = '12345678-1234-4234-8234-123456789abc';
    const first = await readEvents(await h.runDiscovery('Olá', h.discovery, question));
    await h.settle();
    expect(first[0]).toMatchObject({ type: 'start', userMessageId: question });
    const again = await readEvents(await h.runDiscovery('Olá', h.discovery, question));
    expect(again.map((e) => e.type)).toEqual(['start', 'delta', 'done']);
    expect(again[0]).toEqual(first[0]);
    expect(again[1].text).toBe('Olá, Ana!');
    expect(again[2]).toMatchObject({ replayed: true, assistantMessageId: first[0].assistantMessageId });
    expect(h.text.callModel).toHaveBeenCalledTimes(1);
    expect(h.turn.usage.begin).toHaveBeenCalledTimes(1);
    // Stored once: the opening, the question, the answer.
    expect((await h.conversation()).messages).toHaveLength(3);
  });

  it('gives back the credit hold of a turn whose Worker died, before the next turn reserves its own', async () => {
    vi.useFakeTimers();
    const h = harness();
    const deadTurn = '88888888-8888-4888-8888-888888888888';
    const deadHold = '66666666-6666-4666-8666-666666666666';
    await h.assistant('/conversation/import', { method: 'POST', body: { kind: 'discovery', messages: [] } });
    await h.assistant('/turn/begin', { method: 'POST', body: { kind: 'discovery', turnId: deadTurn, ttlMs: 30_000 } });
    await h.assistant('/turn/reserved', { method: 'POST', body: { turnId: deadTurn, reservationId: deadHold } });
    // No renewal ever came: the lock lapsed.
    await vi.advanceTimersByTimeAsync(31_000);
    const response = await h.runDiscovery();
    expect(response.status).toBe(200);
    await response.text();
    await h.settle();
    expect(h.turn.usage.release).toHaveBeenCalledWith(deadHold, expect.any(String));
    const release = vi.mocked(h.turn.usage.release).mock.invocationCallOrder[0];
    expect(release).toBeLessThan(vi.mocked(h.turn.usage.begin).mock.invocationCallOrder[0]);
  });

  it('keeps its lock through a long turn by renewing it, so a second message waits instead of starting a second turn', async () => {
    vi.useFakeTimers();
    let answer: (call: TurnModelCall) => void = () => {};
    const h = harness({ text: { callModel: vi.fn(() => new Promise<TurnModelCall>((resolve) => { answer = resolve; })) } });
    const reader = (await h.runDiscovery()).body!.getReader();
    // A live browser: it reads all along, the keep-alives included.
    const reading = (async () => { for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) { /* the turn */ } })();
    // Well past the lock's own lifetime: only the renewals keep it.
    await vi.advanceTimersByTimeAsync(45_000);
    expect((await h.runDiscovery('Outra pergunta')).status).toBe(409);
    answer({ upstream: okAnswer(), stage: 'primary:journey', modelId: GLM });
    await reading;
    await h.settle();
    expect((await h.runDiscovery('Agora sim', { ...h.discovery, callModel: okModel() })).status).toBe(200);
  });

  it('finishes and stores the answer when a browser stops reading without closing (half-open connection)', async () => {
    vi.useFakeTimers();
    const h = harness();
    const reader = (await h.runDiscovery()).body!.getReader();
    await reader.read(); // start — and this browser never takes another byte
    await vi.advanceTimersByTimeAsync(CLIENT_STALL_MS + 5_000);
    await h.settle();
    expect((await h.conversation()).messages).toHaveLength(3);
    expect(h.turn.usage.settle).toHaveBeenCalled();
    expect((await h.runDiscovery('De novo', { ...h.discovery, callModel: okModel() })).status).toBe(200);
  });

  it('ends an answer whose provider went silent mid-way as interrupted — the server decides, the browser is told', async () => {
    vi.useFakeTimers();
    const h = harness({ text: { callModel: vi.fn(async () => ({ upstream: sseUpstream([delta('Meia')], { hangAfter: 1 }), stage: 'primary:journey', modelId: GLM })) } });
    const raw = (await h.runDiscovery()).text();
    await vi.advanceTimersByTimeAsync(UPSTREAM_IDLE_MS + 1_000);
    const events = parse(await raw);
    expect(events.map((e) => e.type)).toEqual(['start', 'delta', 'error']);
    expect(events[2].code).toBe('interrupted');
    await h.settle();
    // What was produced is paid for; nothing is stored.
    expect(h.turn.usage.settle).toHaveBeenCalledWith(expect.objectContaining({ tokensEstimated: true }));
    expect((await h.conversation()).messages).toHaveLength(1);
  });

  it('stops an answer whose lock went to another turn: model cancelled, nothing stored, the page told', async () => {
    vi.useFakeTimers();
    const onCancel = vi.fn();
    const h = harness({ text: { callModel: vi.fn(async () => ({ upstream: sseUpstream([delta('Começo')], { hangAfter: 1, onCancel }), stage: 'primary:journey', modelId: GLM })) } });
    // From now on the object answers that the lock is no longer this turn's.
    const inner = h.turn.assistant;
    let taken = false;
    h.turn.assistant = (op, init) => (taken && op === '/turn/renew' ? Promise.resolve(Response.json({ renewed: false })) : inner(op, init));
    const raw = (await h.runDiscovery()).text();
    await vi.advanceTimersByTimeAsync(1_000);
    taken = true;
    // The next renewal (every 10 s) hears it — well before the provider's own silence limit.
    await vi.advanceTimersByTimeAsync(10_000);
    const events = parse(await raw);
    expect(events.map((e) => e.type)).toEqual(['start', 'delta', 'error']);
    expect(events[2].code).toBe('interrupted');
    expect(onCancel).toHaveBeenCalled();
    await h.settle();
    expect((await h.conversation()).messages).toHaveLength(1);
    // The text it showed is settled (a no-op if the other turn already released the hold).
    expect(h.turn.usage.settle).toHaveBeenCalledWith(expect.objectContaining({ tokensEstimated: true }));
    expect(h.turn.usage.release).not.toHaveBeenCalled();
  });

  it('stops before the answer starts when the lock is lost: the call cancelled, the money back, the page told', async () => {
    vi.useFakeTimers();
    const never = vi.fn((_input: { signal?: AbortSignal }) => new Promise<TurnModelCall>(() => {}));
    const h = harness({ text: { callModel: never } });
    const inner = h.turn.assistant;
    h.turn.assistant = (op, init) => (op === '/turn/renew' ? Promise.resolve(Response.json({ renewed: false })) : inner(op, init));
    const raw = (await h.runDiscovery()).text();
    await vi.advanceTimersByTimeAsync(10_500 + ABANDONED_CALL_WAIT_MS);
    const events = parse(await raw);
    expect(events.map((e) => e.type)).toEqual(['start', 'error']);
    expect(events[1].code).toBe('interrupted');
    expect(never.mock.calls[0][0].signal?.aborted).toBe(true);
    await h.settle();
    expect(h.turn.usage.release).toHaveBeenCalledWith(RESERVATION, expect.any(String));
    expect(h.turn.usage.settle).not.toHaveBeenCalled();
  });

  it('reserves nothing when the lock is lost while the turn is still being prepared', async () => {
    vi.useFakeTimers();
    const h = harness();
    const inner = h.turn.assistant;
    h.turn.assistant = (op, init) => (op === '/turn/renew' ? Promise.resolve(Response.json({ renewed: false })) : inner(op, init));
    const plan = discoveryPlan({ language: 'pt', now: NOW }, h.discovery);
    const slow: typeof plan = {
      ...plan,
      prepare: async (...args) => {
        await new Promise((resolve) => setTimeout(resolve, 11_000));
        return plan.prepare(...args);
      },
    };
    const response = runAssistantTurn('Olá', slow, h.turn);
    await vi.advanceTimersByTimeAsync(12_000);
    expect((await response).status).toBe(503);
    await h.settle();
    expect(h.turn.usage.begin).not.toHaveBeenCalled();
  });

  it('does not take a renewal that went unanswered for a lost lock: the answer completes and is stored', async () => {
    vi.useFakeTimers();
    let answer: (call: TurnModelCall) => void = () => {};
    const h = harness({ text: { callModel: vi.fn(() => new Promise<TurnModelCall>((resolve) => { answer = resolve; })) } });
    const inner = h.turn.assistant;
    h.turn.assistant = (op, init) => (op === '/turn/renew' ? Promise.reject(new Error('the object did not answer')) : inner(op, init));
    const reader = (await h.runDiscovery()).body!.getReader();
    const decoder = new TextDecoder();
    let raw = '';
    const reading = (async () => { for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) raw += decoder.decode(chunk.value); })();
    await vi.advanceTimersByTimeAsync(25_000);
    answer({ upstream: okAnswer(), stage: 'primary:journey', modelId: GLM });
    await reading;
    expect(parse(raw).map((e) => e.type)).toEqual(['start', 'delta', 'delta', 'delta', 'done']);
    await h.settle();
    expect((await h.conversation()).messages).toHaveLength(3);
  });

  it('records the credit hold in the same background chain that makes it — a browser leaving mid-reservation cannot lose it', async () => {
    const h = harness();
    const registered: Array<{ promise: Promise<unknown>; settled: boolean }> = [];
    h.turn.waitUntil = (promise) => {
      const entry = { promise, settled: false };
      promise.then(() => { entry.settled = true; }, () => { entry.settled = true; });
      registered.push(entry);
      h.waitUntil(promise);
    };
    const recorded: unknown[] = [];
    const inner = h.turn.assistant;
    h.turn.assistant = (op, init) => {
      if (op === '/turn/reserved') recorded.push(init?.body);
      return inner(op, init);
    };
    let reserve: (result: Awaited<ReturnType<TurnDeps['usage']['begin']>>) => void = () => {};
    h.turn.usage.begin = vi.fn(() => new Promise((resolve) => { reserve = resolve; }));
    const pending = h.runDiscovery();
    await vi.waitFor(() => expect(h.turn.usage.begin).toHaveBeenCalled());
    // Before Postgres answers, the record already waits on it in the background — not on the
    // request, which a browser that leaves cancels.
    const waiting = registered.filter((entry) => !entry.settled);
    expect(waiting).toHaveLength(1);
    reserve({ ok: true, reservationId: RESERVATION, heldUnits: 2, source: 'plan', limitHit: null, usage: null });
    await waiting[0].promise;
    expect(recorded).toEqual([{ turnId: expect.any(String), reservationId: RESERVATION }]);
    await (await pending).text();
    await h.settle();
  });

  it('lets go of a lock a lost begin may have taken, so the member is not refused as busy afterwards', async () => {
    const h = harness();
    await h.assistant('/conversation/import', { method: 'POST', body: { kind: 'discovery', messages: [] } });
    const inner = h.turn.assistant;
    // The object takes the lock, but its answer never reaches the Worker — twice.
    h.turn.assistant = async (op, init) => {
      const response = await inner(op, init);
      if (op === '/turn/begin') throw new Error('the answer was lost');
      return response;
    };
    expect((await h.runDiscovery()).status).toBe(503);
    await h.settle();
    h.turn.assistant = inner;
    const next = await h.runDiscovery('De novo');
    expect(next.status).toBe(200);
    await next.text();
    await h.settle();
  });

  it('settles what an answer already showed when the turn fails after the text — never a full refund for words the member read', async () => {
    const h = harness();
    const plan = discoveryPlan({ language: 'pt', now: NOW }, h.discovery);
    const failing: typeof plan = {
      ...plan,
      prepare: async (...args) => {
        const prepared = await plan.prepare(...args);
        return prepared instanceof Response ? prepared : { ...prepared, finalize: () => { throw new Error('finalize'); } };
      },
    };
    const events = await readEvents(await runAssistantTurn('Olá', failing, h.turn));
    await h.settle();
    expect(events.map((e) => e.type)).toEqual(['start', 'delta', 'delta', 'delta', 'error']);
    // At the provider's own counts (the read was over): 1200 in, 40 + 260 hidden reasoning out.
    expect(h.turn.usage.settle).toHaveBeenCalledWith(expect.objectContaining({ tokensEstimated: false, modelId: GLM, outputTokens: 300 }));
    expect(h.turn.usage.release).not.toHaveBeenCalled();
    expect((await h.conversation()).messages).toHaveLength(1);
  });
});

describe('runAssistantTurn — the tool rounds that already ran are paid for on every way out', () => {
  afterEach(() => { vi.useRealTimers(); });

  /** What four tool rounds spent before the answer would stream (TurnModelCall.extraUsage). */
  const ROUNDS = { inputTokens: 5_000, outputTokens: 300 };
  const parse = (raw: string) => raw.split('\n\n').filter((chunk) => chunk.startsWith('data: ')).map((chunk) => JSON.parse(chunk.slice(6)));
  /** The discovery turn with its model call replaced: a tool turn whose rounds ran before `call` answers. */
  const withCall = (h: ReturnType<typeof harness>, call: (signal?: AbortSignal) => Promise<TurnModelCall>) => {
    const plan = discoveryPlan({ language: 'pt', now: NOW }, h.discovery);
    return {
      ...plan,
      prepare: async (...args: Parameters<typeof plan.prepare>) => {
        const prepared = await plan.prepare(...args);
        return prepared instanceof Response ? prepared : { ...prepared, call };
      },
    };
  };
  /** A call that gives up when the turn cancels it, reporting what its rounds had spent. */
  const windsDownOnCancel = (extraUsage: TurnModelCall['extraUsage']) => (signal?: AbortSignal) => new Promise<TurnModelCall>((resolve) => {
    const stop = () => resolve({ upstream: null, stage: 'tools', modelId: GLM, extraUsage });
    if (signal?.aborted) stop();
    else signal?.addEventListener('abort', stop, { once: true });
  });
  const roundsSettled = (h: ReturnType<typeof harness>) => {
    expect(h.turn.usage.settle).toHaveBeenCalledTimes(1);
    expect(h.turn.usage.settle).toHaveBeenCalledWith(expect.objectContaining({ reservationId: RESERVATION, ...ROUNDS, modelId: GLM, tokensEstimated: false }));
    expect(h.turn.usage.release).not.toHaveBeenCalled();
  };

  it('finishes tool rounds and stores the answer when the member leaves before it streams', async () => {
    let answer: (call: TurnModelCall) => void = () => {};
    const h = harness();
    const call = vi.fn((_signal?: AbortSignal) => new Promise<TurnModelCall>((resolve) => { answer = resolve; }));
    const reader = (await runAssistantTurn('Marca-me uma consulta', withCall(h, call), h.turn)).body!.getReader();
    await reader.read(); // start
    await vi.waitFor(() => expect(call).toHaveBeenCalled());
    await reader.cancel(); // leave — work continues
    answer({ upstream: okAnswer(), stage: 'tools', modelId: GLM, extraUsage: ROUNDS });
    await h.settle();
    await vi.waitFor(() => expect(h.turn.usage.settle).toHaveBeenCalled());
    expect(h.turn.usage.settle).toHaveBeenCalledWith(expect.objectContaining({
      reservationId: RESERVATION,
      inputTokens: 1200 + ROUNDS.inputTokens,
      modelId: GLM,
    }));
    expect(h.turn.usage.release).not.toHaveBeenCalled();
    expect((await h.conversation()).messages).toHaveLength(3);
    expect((await h.runDiscovery('De novo')).status).toBe(200);
  }, 30_000);

  it('gives the hold back when a timed-out call does not wind down in time — the turn waits only briefly', async () => {
    vi.useFakeTimers();
    const h = harness();
    const late = (signal?: AbortSignal) => new Promise<TurnModelCall>((resolve) => {
      const stop = () => setTimeout(() => resolve({ upstream: null, stage: 'tools', modelId: GLM, extraUsage: ROUNDS }), ABANDONED_CALL_WAIT_MS + 5_000);
      if (signal?.aborted) stop();
      else signal?.addEventListener('abort', stop, { once: true });
    });
    const raw = (await runAssistantTurn('Olá', withCall(h, late), h.turn)).text();
    await vi.advanceTimersByTimeAsync(ANSWER_START_DEADLINE_MS + ABANDONED_CALL_WAIT_MS + 100);
    const events = parse(await raw);
    expect(events.map((e) => e.type)).toEqual(['start', 'error']);
    expect(events[1].code).toBe('timeout');
    await vi.waitFor(() => expect(h.turn.usage.release).toHaveBeenCalledWith(RESERVATION, expect.any(String)));
    expect(h.turn.usage.settle).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(10_000);
    await h.settle();
  });

  it('settles them when the answer never starts (timeout)', async () => {
    vi.useFakeTimers();
    const h = harness();
    const raw = (await runAssistantTurn('Olá', withCall(h, windsDownOnCancel(ROUNDS)), h.turn)).text();
    await vi.advanceTimersByTimeAsync(ANSWER_START_DEADLINE_MS + 1_000);
    const events = parse(await raw);
    expect(events.map((e) => e.type)).toEqual(['start', 'error']);
    expect(events[1].code).toBe('timeout');
    await h.settle();
    roundsSettled(h);
  });

  it('settles them when the answer\'s own call fails after the rounds ran', async () => {
    const h = harness();
    for (const upstream of [null, new Response('busy', { status: 503 })]) {
      vi.mocked(h.turn.usage.settle).mockClear();
      const events = await readEvents(await runAssistantTurn('Olá', withCall(h, async () => ({ upstream, stage: 'fallback:third-tier', modelId: GLM, extraUsage: ROUNDS })), h.turn));
      await h.settle();
      expect(events.map((e) => e.type)).toEqual(['start', 'error']);
      expect(events[1].code).toBe('upstream');
      roundsSettled(h);
    }
  });

  it('settles only them when the answer comes back empty: the empty answer itself costs nothing', async () => {
    const h = harness();
    const empty = async (): Promise<TurnModelCall> => ({
      upstream: sseUpstream([{ choices: [], usage: { prompt_tokens: 900, completion_tokens: 1536 } }]),
      stage: 'tools:streamed',
      modelId: GLM,
      extraUsage: ROUNDS,
    });
    const events = await readEvents(await runAssistantTurn('Olá', withCall(h, empty), h.turn));
    await h.settle();
    expect(events.map((e) => e.type)).toEqual(['start', 'delta', 'done']);
    expect(events[1].text).toContain('Posso continuar');
    roundsSettled(h);
    expect((await h.conversation()).messages.at(-1).content).toContain('Posso continuar');
  });

  it('settles them when the turn fails after the answer started but before any word was shown', async () => {
    const h = harness();
    // An answer whose stream cannot be read (already locked): the turn fails with nothing shown.
    const unreadable = async (): Promise<TurnModelCall> => {
      const upstream = sseUpstream([{ choices: [{ delta: { content: 'Olá' } }] }]);
      upstream.body!.getReader();
      return { upstream, stage: 'tools:streamed', modelId: GLM, extraUsage: ROUNDS };
    };
    const events = await readEvents(await runAssistantTurn('Olá', withCall(h, unreadable), h.turn));
    await h.settle();
    expect(events.map((e) => e.type)).toEqual(['start', 'error']);
    expect(events[1].code).toBe('interrupted');
    roundsSettled(h);
    expect((await h.conversation()).messages).toHaveLength(1);
  });

  it('still gives the whole hold back when no round spent anything', async () => {
    const h = harness();
    const events = await readEvents(await runAssistantTurn('Olá', withCall(h, async () => ({ upstream: null, stage: 'tools', modelId: GLM, extraUsage: { inputTokens: 0, outputTokens: 0 } })), h.turn));
    await h.settle();
    expect(events[1].code).toBe('upstream');
    expect(h.turn.usage.release).toHaveBeenCalledWith(RESERVATION, expect.any(String));
    expect(h.turn.usage.settle).not.toHaveBeenCalled();
  });
});

describe('runAssistantTurn — keeping a silent answer alive', () => {
  it('sends a keep-alive comment while the model reasons without visible text', async () => {
    let now = 1_000_000;
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => (now += 6_000));
    try {
      const reasoning = { choices: [{ delta: { reasoning_content: 'a pensar…' } }] };
      const { runDiscovery } = harness({
        text: { callModel: vi.fn(async () => ({ upstream: sseUpstream([reasoning, reasoning, delta('Pronto.')]), stage: 'primary:reasoning', modelId: GLM })) },
      });
      const raw = await (await runDiscovery()).text();
      expect(raw).toContain(': keep-alive');
      expect(raw).not.toContain('a pensar');
    } finally {
      clock.mockRestore();
    }
  });
});

describe('interviewPlan — the interview simulation', () => {
  const PROFILE = { origin_country: 'Angola', destination_country: 'Canadá', visa_type: 'Estudante', goal_type: 'Estudo', purpose: 'Mestrado', initial_budget: 8000, budget_currency: 'CAD' };
  const BRAIN = [{ id: 'b1', title: 'Vistos de estudo', category: 'update', content: 'Desde 2026 o Canadá exige prova de 20 635 CAD.', created_at: '2026-09-01T00:00:00Z' }];
  const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 7, 8]);

  function interviewHarness(input: { documentId?: string | null; legacy?: LegacyMessage[] | null; deps?: Partial<InterviewPlanDeps> } = {}) {
    const h = harness();
    const visionBodies: any[] = [];
    const deps: InterviewPlanDeps = {
      ...h.text,
      userId: OWNER,
      loadProfile: vi.fn(async () => PROFILE),
      loadBrain: vi.fn(async () => BRAIN),
      logBrainUsage: vi.fn(async () => {}),
      waitUntil: h.waitUntil,
      loadLegacy: vi.fn(async () => (input.legacy === undefined ? [] : input.legacy)),
      loadDocument: vi.fn(async () => ({ id: DOC, title: 'Passaporte', storage_key: `private/journey/${OWNER}/pass.jpg` })),
      readFile: vi.fn(async () => JPEG),
      visionModelId: VISION,
      callVision: vi.fn(async (body) => {
        visionBodies.push(body);
        return { ok: true, status: 200, text: 'Obrigado. O passaporte é válido. Quanto tempo pretende ficar?', usage: { inputTokens: 2500, outputTokens: 60 } };
      }),
      findPlatform: vi.fn(async () => EMPTY_PLATFORM_FINDING),
      ...input.deps,
    };
    const run = (message: string, role: InterviewRole = 'embassy_agent', mode: InterviewMode = 'interview') =>
      runAssistantTurn(message, interviewPlan({ language: 'pt', now: NOW, role, mode, documentId: input.documentId ?? null }, deps), h.turn);
    return { ...h, deps, run, visionBodies };
  }

  it('answers in character: the persona prompt with the profile and the brain, temperature 0.5, the opening stored first', async () => {
    const { run, settle, modelCalls, conversation, turn, deps } = interviewHarness();
    const events = await readEvents(await run('Vou estudar em Toronto.'));
    await settle();
    expect(events.at(-1).type).toBe('done');
    const [system] = modelCalls[0].conversation;
    expect(system.content).toBe(`${AI_SERVER_SAFETY_RULES}\n\n${buildInterviewSystemPrompt('interview', 'embassy_agent', 'pt', PROFILE, BRAIN, NOW)}`);
    // The officer knows what the admin taught Panfilo, without stepping out of the role.
    expect(system.content).toContain('[UPDATE: Vistos de estudo]\nDesde 2026 o Canadá exige prova de 20 635 CAD.');
    expect(system.content).toContain('sem nunca saíres da tua personagem de oficial');
    expect(deps.logBrainUsage).toHaveBeenCalledWith(BRAIN);
    expect(modelCalls[0].temperature).toBe(0.5);
    expect(modelCalls[0].conversation[1]).toEqual({ role: 'assistant', content: getInterviewOpening('embassy_agent', 'interview', 'pt') });
    expect(turn.usage.settle).toHaveBeenCalledWith(expect.objectContaining({ promptVersion: 'interview@7' }));
    const stored = await conversation('interview');
    expect(stored.messages.map((m: any) => m.role)).toEqual(['assistant', 'user', 'assistant']);
    // The officer of the simulation never looks the platform up, and never sees it.
    expect(deps.findPlatform).not.toHaveBeenCalled();
    expect(system.content).not.toContain('COMO RECOMENDAR A HIMMIH');
  });

  it('knows the platform in the questions mode, from the candidate’s own words', async () => {
    const LAWYER = '/specialists/3c4d5e6f-7a8b-4c9d-8e0f-1a2b3c4d5e6f';
    const finding: PlatformFinding = { needs: ['specialists'], items: [{ kind: 'specialist', title: 'Advogado de Emigração', link: LAWYER, facts: ['lawyer'] }] };
    const { run, settle, modelCalls, deps } = interviewHarness({ deps: { findPlatform: vi.fn(async () => finding) } });
    await readEvents(await run('Preciso de um advogado para o visto?', 'embassy_agent', 'doubts'));
    await settle();
    expect(deps.findPlatform).toHaveBeenCalledWith(['Preciso de um advogado para o visto?']);
    const [system] = modelCalls[0].conversation;
    expect(system.content).toBe(`${AI_SERVER_SAFETY_RULES}\n\n${buildInterviewSystemPrompt('doubts', 'embassy_agent', 'pt', PROFILE, BRAIN, NOW, finding)}`);
    expect(system.content).toContain(`- Especialista: [Advogado de Emigração](${LAWYER}) — lawyer`);
  });

  it('stops before any money when the brain cannot be read, rather than answer without it', async () => {
    const { run, turn, text, deps } = interviewHarness({ deps: { loadBrain: vi.fn(async () => null) } });
    expect((await run('Olá')).status).toBe(503);
    expect(turn.usage.begin).not.toHaveBeenCalled();
    expect(text.callModel).not.toHaveBeenCalled();
    expect(deps.logBrainUsage).not.toHaveBeenCalled();
  });

  it('lets the officer look at a document the server read from private storage', async () => {
    const { run, settle, conversation, turn, visionBodies, deps } = interviewHarness({ documentId: DOC });
    const events = await readEvents(await run('📎 Documento enviado: Passaporte'));
    await settle();
    expect(events.map((e) => e.type)).toEqual(['start', 'delta', 'done']);
    expect(events[1].text).toBe('Obrigado. O passaporte é válido. Quanto tempo pretende ficar?');

    expect(deps.readFile).toHaveBeenCalledWith(`private/journey/${OWNER}/pass.jpg`);
    const body = visionBodies[0];
    expect(body.systemInstruction.parts[0].text).toBe(AI_SERVER_SAFETY_RULES);
    expect(body.contents[0].parts[0].text).toContain('O candidato acabou de apresentar fisicamente o documento em anexo: "Passaporte"');
    expect(body.contents[0].parts[0].text).toContain('Candidato: 📎 Documento enviado: Passaporte');
    expect(body.contents[0].parts[1].inlineData.mimeType).toBe('image/jpeg');
    expect(body.contents[0].parts[0].text).toContain('[UPDATE: Vistos de estudo]');
    expect(deps.logBrainUsage).toHaveBeenCalledWith(BRAIN);
    expect(turn.usage.begin).toHaveBeenCalledWith(expect.objectContaining({ feature: 'gemini_vision', modelId: VISION }));
    expect(turn.usage.settle).toHaveBeenCalledWith(expect.objectContaining({ inputTokens: 2500, outputTokens: 60, modelId: VISION, tokensEstimated: false }));

    const stored = await conversation('interview');
    expect(stored.messages[1]).toMatchObject({ role: 'user', content: '📎 Documento enviado: Passaporte', attachments: [{ documentId: DOC, title: 'Passaporte' }] });
  });

  it('refuses a document whose file is outside the user’s own prefix, before any money or model', async () => {
    const { run, turn, deps } = interviewHarness({
      documentId: DOC,
      deps: { loadDocument: vi.fn(async () => ({ id: DOC, title: 'X', storage_key: 'private/journey/99999999-9999-4999-8999-999999999999/x.jpg' })) },
    });
    expect((await run('📎 Documento')).status).toBe(404);
    expect(deps.readFile).not.toHaveBeenCalled();
    expect(turn.usage.begin).not.toHaveBeenCalled();
    expect(deps.logBrainUsage).not.toHaveBeenCalled();
  });

  it('refuses a document without a file or of an unreadable type', async () => {
    const noFile = interviewHarness({ documentId: DOC, deps: { loadDocument: vi.fn(async () => ({ id: DOC, title: 'X', storage_key: null })) } });
    expect((await noFile.run('📎')).status).toBe(409);
    const html = interviewHarness({ documentId: DOC, deps: { readFile: vi.fn(async () => new TextEncoder().encode('<html>')) } });
    expect((await html.run('📎')).status).toBe(415);
    expect(html.turn.usage.begin).not.toHaveBeenCalled();
  });

  it('imports the interview chat the page stored before v2', async () => {
    const { run, settle, modelCalls } = interviewHarness({
      legacy: [
        { role: 'assistant', content: 'Bom dia. (antigo)', createdAt: null },
        { role: 'user', content: 'Bom dia.', createdAt: null },
      ],
    });
    await readEvents(await run('Venho estudar.'));
    await settle();
    expect(modelCalls[0].conversation.slice(1).map((m) => m.content)).toEqual(['Bom dia. (antigo)', 'Bom dia.', 'Venho estudar.']);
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
