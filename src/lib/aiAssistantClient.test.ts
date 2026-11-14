import { afterEach, describe, expect, it, vi } from 'vitest';

type SessionReply = { data: { session: { access_token: string } | null }; error: { message: string } | null };
const auth = vi.hoisted(() => ({
  getSession: vi.fn(async (): Promise<SessionReply> => ({ data: { session: { access_token: 'test-token' } }, error: null })),
  refreshSession: vi.fn(async (): Promise<SessionReply> => ({ data: { session: { access_token: 'fresh-token' } }, error: null })),
}));
vi.mock('./supabase', () => ({ supabase: { auth } }));

// The JSON calls' clocks (15 s reads, 90 s review): recorded here, and stopped at once on request.
const clocks = vi.hoisted(() => ({ asked: [] as number[], expired: false }));
vi.mock('./timeoutSignal', () => ({
  timeoutSignal: (ms: number) => {
    clocks.asked.push(ms);
    return clocks.expired ? AbortSignal.abort(new DOMException('The operation timed out.', 'TimeoutError')) : new AbortController().signal;
  },
}));

import {
  AssistantError,
  __setAssistantStreamWindowsForTests,
  deleteAssistantConversation,
  getJourneyConversation,
  isAssistantOff,
  refreshAssistantSession,
  reviewJourneyDocument,
  streamAssistantTurn,
  toAssistantError,
} from './aiAssistantClient';
import { AiLimitError } from './aiClient';

const IDS = {
  conversationId: '11111111-1111-4111-8111-111111111111',
  userMessageId: '22222222-2222-4222-8222-222222222222',
  assistantMessageId: '33333333-3333-4333-8333-333333333333',
};

const encoder = new TextEncoder();
const frame = (event: Record<string, unknown> | string) => encoder.encode(typeof event === 'string' ? event : `data: ${JSON.stringify(event)}\n\n`);
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * A server stream: each step is an event, an `{ afterMs }` pause before the next one, 'stall'
 * (no byte ever again) or 'break' (the connection dies). Wired to the fetch's signal, so an abort
 * errors the read the way a real fetch does.
 */
type Step = Record<string, unknown> | string | { afterMs: number } | 'stall' | 'break';
function sse(steps: Step[], signal?: AbortSignal | null) {
  let index = 0;
  return new ReadableStream<Uint8Array>({
    start(controller) {
      const abort = () => controller.error(new DOMException('The operation was aborted.', 'AbortError'));
      if (signal?.aborted) abort();
      else signal?.addEventListener('abort', abort, { once: true });
    },
    async pull(controller) {
      for (;;) {
        if (index >= steps.length) {
          controller.close();
          return;
        }
        const step = steps[index++];
        if (step === 'stall') return new Promise<void>(() => {});
        if (step === 'break') {
          controller.error(new TypeError('network error'));
          return;
        }
        if (typeof step === 'object' && 'afterMs' in step && typeof step.afterMs === 'number') {
          await sleep(step.afterMs);
          continue;
        }
        controller.enqueue(frame(step));
        return;
      }
    },
  });
}

/** Like fetch: a request whose signal is already aborted is never sent. */
const streamResponse = (steps: Step[], init: ResponseInit = { status: 200 }) =>
  vi.fn(async (_input: RequestInfo | URL, request?: RequestInit) => {
    if (request?.signal?.aborted) throw new DOMException('The operation was aborted.', 'AbortError');
    return new Response(sse(steps, request?.signal), init);
  });

const refusal = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  vi.fn(async () => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers }));

const turn = (overrides: Partial<Parameters<typeof streamAssistantTurn>[0]> = {}) =>
  streamAssistantTurn({ assistant: 'discovery', message: 'Olá', language: 'pt', onToken: () => {}, ...overrides });

/** The AssistantError a call failed with (any other outcome fails the test). */
async function failureOf(promise: Promise<unknown>): Promise<AssistantError> {
  const outcome = await promise.then(() => 'answered', (reason: unknown) => reason);
  if (outcome instanceof AssistantError) return outcome;
  throw new Error(`expected an AssistantError, got ${String(outcome)}`);
}

/** A page whose visibility the test drives (node has no document). */
function stubPage() {
  const state: { visibilityState: 'visible' | 'hidden' } = { visibilityState: 'visible' };
  const page = Object.assign(new EventTarget(), state);
  vi.stubGlobal('document', page);
  return {
    hide() { page.visibilityState = 'hidden'; page.dispatchEvent(new Event('visibilitychange')); },
    show() { page.visibilityState = 'visible'; page.dispatchEvent(new Event('visibilitychange')); },
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  __setAssistantStreamWindowsForTests();
  auth.getSession.mockImplementation(async () => ({ data: { session: { access_token: 'test-token' } }, error: null }));
  clocks.asked = [];
  clocks.expired = false;
});

describe('streamAssistantTurn — what it sends and returns', () => {
  it('sends only the new message with its clientMessageId, streams the tokens and returns the stored ids', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => new Response(sse([
      { type: 'start', ...IDS },
      ': keep-alive\n\n',
      { type: 'delta', text: 'Olá' },
      { type: 'delta', text: ', Ana' },
      { type: 'done', ...IDS, usage: { session: { used: 4 } } },
    ], init?.signal), { status: 200, headers: { 'X-AI-Usage-Status': btoa(encodeURIComponent(JSON.stringify({ session: { used: 5 } }))) } }));
    vi.stubGlobal('fetch', fetchMock);

    const tokens: string[] = [];
    const starts: unknown[] = [];
    const usages: unknown[] = [];
    const result = await turn({ clientMessageId: IDS.userMessageId, onToken: (t) => tokens.push(t), onStart: (ids) => starts.push(ids), onUsage: (u) => usages.push(u) });

    expect(result).toEqual({ ...IDS, text: 'Olá, Ana' });
    expect(tokens).toEqual(['Olá', ', Ana']);
    expect(starts).toEqual([IDS]);
    expect(usages).toEqual([{ session: { used: 5 } }, { session: { used: 4 } }]);

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/ai/turn');
    const body = JSON.parse(String(init?.body));
    expect(body).toMatchObject({ assistant: 'discovery', message: 'Olá', language: 'pt', clientMessageId: IDS.userMessageId });
    expect(body).not.toHaveProperty('system');
    expect(body).not.toHaveProperty('messages');
    expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer test-token');
  });

  it('sends the interview persona, mode and handed-over document, and nothing else of the conversation', async () => {
    const fetchMock = streamResponse([{ type: 'start', ...IDS }, { type: 'delta', text: 'Ok.' }, { type: 'done', ...IDS }]);
    vi.stubGlobal('fetch', fetchMock);
    await turn({ assistant: 'interview', interview: { role: 'embassy_agent', mode: 'interview' }, documentId: IDS.conversationId, message: '📎 Passaporte' });
    const body = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
    expect(body).toMatchObject({ assistant: 'interview', role: 'embassy_agent', mode: 'interview', documentId: IDS.conversationId, message: '📎 Passaporte' });
    expect(body).not.toHaveProperty('system');
    expect(body).not.toHaveProperty('messages');
  });

  it('asks Panfilo\'s word on a specialist\'s answer naming only the specialist\'s row, and takes the server\'s "nothing to say" (204) as no answer — for an event only', async () => {
    const answered = streamResponse([{ type: 'start', ...IDS }, { type: 'delta', text: 'A Ana respondeu.' }, { type: 'done', ...IDS }]);
    vi.stubGlobal('fetch', answered);
    expect(await turn({ message: '[PANFILO_UPDATE]', panfiloEvent: { recipientId: IDS.conversationId } })).toEqual({ ...IDS, text: 'A Ana respondeu.' });
    expect(JSON.parse(String(answered.mock.calls[0][1]?.body))).toMatchObject({ assistant: 'discovery', event: { kind: 'panfilo_update', recipientId: IDS.conversationId } });

    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 204 })));
    expect(await turn({ message: '[PANFILO_UPDATE]', panfiloEvent: { recipientId: IDS.conversationId } })).toBeNull();
    // A question of the member's never ends silently: a 204 there is the assistant failing.
    expect((await failureOf(turn())).kind).toBe('unavailable');
  });

  it('tells the page when tools run after the words so far, and when they ended with nothing more — an older server\'s bare event means running', async () => {
    vi.stubGlobal('fetch', streamResponse([
      { type: 'start', ...IDS },
      { type: 'delta', text: 'Vou ver.' },
      { type: 'working', active: true },
      { type: 'working', active: false },
      { type: 'working' },
      { type: 'done', ...IDS },
    ]));
    const seen: boolean[] = [];
    await turn({ onWorking: (active) => seen.push(active) });
    expect(seen).toEqual([true, false, true]);
  });

  it('hands the proposals of a turn to the page before the answer — a booking with the facts the card shows, anything half-formed without them', async () => {
    const preview = {
      kind: 'booking', serviceId: 'svc-1', serviceTitle: 'Consulta de visto', businessName: 'Ana Advogada',
      startsAt: '2027-02-02T10:00:00.000Z', endsAt: '2027-02-02T10:45:00.000Z', timeZone: 'Europe/Lisbon', minutes: 45,
      price: 80, currency: 'EUR', confirmation: 'manual', mode: 'standard', note: null,
    };
    vi.stubGlobal('fetch', streamResponse([
      { type: 'start', ...IDS },
      { type: 'proposals', items: [
        { tool: 'book_service', summary: 'Marcar', args: { service_id: 'svc-1' }, token: 'tok-1', expiresAt: 1_900_000_000_000, preview },
        { tool: 'create_or_update_task', summary: 'Criar a tarefa', args: { title: 'x' }, token: 'tok-2', expiresAt: 1_900_000_000_000 },
        { tool: 'book_service', summary: 'Marcar outra', args: {}, token: 'tok-3', expiresAt: 1, preview: { ...preview, minutes: 0 } },
        { tool: 'broken' },
      ] },
      { type: 'delta', text: 'Tens aqui a marcação.' },
      { type: 'done', ...IDS },
    ]));
    const received: unknown[] = [];
    await turn({ onProposals: (items) => received.push(...items) });
    expect(received).toEqual([
      { tool: 'book_service', summary: 'Marcar', args: { service_id: 'svc-1' }, token: 'tok-1', expiresAt: 1_900_000_000_000, preview },
      { tool: 'create_or_update_task', summary: 'Criar a tarefa', args: { title: 'x' }, token: 'tok-2', expiresAt: 1_900_000_000_000 },
      // A preview that is not a whole booking is dropped, never drawn half: the card falls back to the summary.
      { tool: 'book_service', summary: 'Marcar outra', args: {}, token: 'tok-3', expiresAt: 1 },
    ]);
  });

  it('returns the server’s final text when it differs from the streamed deltas', async () => {
    vi.stubGlobal('fetch', streamResponse([
      { type: 'start', ...IDS },
      { type: 'delta', text: 'Sem oferta, há boas vias. ' },
      { type: 'delta', text: 'A mais comum é procurar um' },
      { type: 'done', ...IDS, text: 'Sem oferta, há boas vias.' },
    ]));
    expect(await turn()).toEqual({ ...IDS, text: 'Sem oferta, há boas vias.' });
  });

  it('takes a replay — the question the server had already answered — with the ids it stored, not the bubble’s', async () => {
    const stored = { conversationId: IDS.conversationId, userMessageId: '44444444-4444-4444-8444-444444444444', assistantMessageId: '55555555-5555-4555-8555-555555555555' };
    vi.stubGlobal('fetch', streamResponse([
      { type: 'start', ...stored },
      { type: 'delta', text: 'A resposta guardada.' },
      { type: 'done', ...stored, replayed: true },
    ]));
    const starts: unknown[] = [];
    expect(await turn({ clientMessageId: IDS.userMessageId, onStart: (ids) => starts.push(ids) })).toEqual({ ...stored, text: 'A resposta guardada.' });
    expect(starts).toEqual([stored]);
  });
});

describe('streamAssistantTurn — every failure says what it was', () => {
  it('fails as "empty" when the model finished with nothing to show — even after text was painted', async () => {
    vi.stubGlobal('fetch', streamResponse([
      { type: 'start', ...IDS },
      { type: 'delta', text: '[CONTEXTO]' },
      { type: 'error', code: 'empty', message: 'Sem resposta válida do assistente.' },
    ]));
    expect(await failureOf(turn())).toMatchObject({ kind: 'empty' });
    vi.stubGlobal('fetch', streamResponse([{ type: 'start', ...IDS }, { type: 'done', ...IDS }]));
    expect(await failureOf(turn())).toMatchObject({ kind: 'empty' });
  });

  it.each([
    ['interrupted', 'interrupted'],
    ['upstream', 'upstream'],
    ['timeout', 'timeout'],
    ['something-new', 'unavailable'],
  ])('reads the stream error "%s" as %s, with the server’s words kept', async (code, kind) => {
    vi.stubGlobal('fetch', streamResponse([
      { type: 'start', ...IDS },
      { type: 'error', code, message: 'Palavras do servidor.' },
    ]));
    expect(await failureOf(turn())).toMatchObject({ kind, detail: 'Palavras do servidor.' });
  });

  it('fails as "interrupted" when the stream ends without a final event', async () => {
    vi.stubGlobal('fetch', streamResponse([{ type: 'start', ...IDS }, { type: 'delta', text: 'x' }]));
    expect(await failureOf(turn())).toMatchObject({ kind: 'interrupted' });
  });

  it.each([
    [401, { error: 'Invalid or expired session.' }, {}, { kind: 'session' }],
    [404, { error: 'Not found.', code: 'assistant_off' }, {}, { kind: 'assistant_off' }],
    [404, { error: 'Not found.' }, {}, { kind: 'assistant_off' }],
    [404, { error: 'Documento não encontrado.' }, {}, { kind: 'invalid', detail: 'Documento não encontrado.' }],
    [409, { error: 'Já há uma resposta a ser escrita.', code: 'busy' }, { 'Retry-After': '7' }, { kind: 'busy', retryAfterMs: 7000 }],
    [409, { error: 'Já há uma resposta a ser escrita.' }, { 'Retry-After': '3' }, { kind: 'busy', retryAfterMs: 3000 }],
    [409, { error: 'Este documento ainda não tem ficheiro.' }, {}, { kind: 'invalid', detail: 'Este documento ainda não tem ficheiro.' }],
    [423, { error: 'Conta bloqueada.' }, {}, { kind: 'compliance' }],
    [429, { error: 'Chegaste ao limite por hora.' }, { 'Retry-After': '3600' }, { kind: 'limit', retryAfterMs: 3_600_000, limitError: null }],
    [400, { error: 'No message provided.' }, {}, { kind: 'invalid', status: 400 }],
    [413, { error: 'Request body too large.' }, {}, { kind: 'invalid', status: 413 }],
    [502, { error: 'Indisponível.' }, {}, { kind: 'upstream' }],
    [503, { error: 'down' }, {}, { kind: 'unavailable', detail: 'down' }],
    [520, '<html>Cloudflare</html>', {}, { kind: 'unavailable', detail: null }],
  ])('reads a %s refusal for what it is', async (status, body, headers, expected) => {
    vi.stubGlobal('fetch', refusal(status, body, headers));
    const error = await failureOf(turn());
    expect(error).toBeInstanceOf(AssistantError);
    expect(error).toMatchObject({ status, ...expected });
  });

  it('keeps the usage banner’s data with a plan or credit limit', async () => {
    const limit = { type: 'session', resetsAt: null, planCode: 'passport', planName: 'Passaporte', sessionLimit: 150, weeklyLimit: 1200, weeklyAdvancedLimit: 100, cost: 2, balance: 0 };
    vi.stubGlobal('fetch', refusal(429, { error: 'Atingiste o limite.', limit }));
    const error = await failureOf(turn());
    expect(error).toMatchObject({ kind: 'limit' });
    expect(error.limitError).toBeInstanceOf(AiLimitError);
    expect(error.limitError?.limit).toEqual(limit);
    expect(error.limitError?.message).toBe('Atingiste o limite.');
  });

  it('calls a request that never reached the server the network, not the engine’s "Load failed"', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Load failed'); }));
    expect(await failureOf(turn())).toMatchObject({ kind: 'network' });
  });

  it('calls a connection that broke mid-answer the network too', async () => {
    vi.stubGlobal('fetch', streamResponse([{ type: 'start', ...IDS }, { type: 'delta', text: 'Meia' }, 'break']));
    expect(await failureOf(turn())).toMatchObject({ kind: 'network' });
  });

  it('is a session failure when there is no session at all', async () => {
    auth.getSession.mockImplementation(async () => ({ data: { session: null }, error: null }));
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    expect(await failureOf(turn())).toMatchObject({ kind: 'session' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('leaves the caller’s own cancellation an AbortError: nothing went wrong', async () => {
    vi.stubGlobal('fetch', streamResponse([{ type: 'start', ...IDS }, 'stall']));
    const controller = new AbortController();
    const pending = turn({ signal: controller.signal });
    await sleep(10);
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    await expect(pending).rejects.not.toBeInstanceOf(AssistantError);
  });
});

describe('streamAssistantTurn — its clocks', () => {
  it('fails as "timeout" (not as an AbortError) when no byte arrives for the idle window', async () => {
    __setAssistantStreamWindowsForTests({ idleMs: 50 });
    vi.stubGlobal('fetch', streamResponse([{ type: 'start', ...IDS }, 'stall']));
    const error = await failureOf(turn());
    expect(error).toMatchObject({ kind: 'timeout' });
    expect(error.name).toBe('AssistantError');
  });

  it('lets keep-alive comments carry a slow answer far past the idle window', async () => {
    __setAssistantStreamWindowsForTests({ idleMs: 60 });
    const alive: Step[] = [];
    for (let i = 0; i < 6; i += 1) alive.push({ afterMs: 30 }, ': keep-alive\n\n');
    vi.stubGlobal('fetch', streamResponse([{ type: 'start', ...IDS }, ...alive, { type: 'delta', text: 'Enfim.' }, { type: 'done', ...IDS }]));
    expect(await turn()).toEqual({ ...IDS, text: 'Enfim.' });
  });

  it('gives the response its own, longer window: the server takes the lock and the money before it answers', async () => {
    __setAssistantStreamWindowsForTests({ headersMs: 200, idleMs: 40 });
    // Like fetch: the response comes after 90 ms unless the request is aborted first.
    vi.stubGlobal('fetch', vi.fn((_input: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((resolve, reject) => {
      const timer = setTimeout(() => resolve(new Response(sse([{ type: 'start', ...IDS }, { type: 'delta', text: 'Já.' }, { type: 'done', ...IDS }], init?.signal), { status: 200 })), 90);
      init?.signal?.addEventListener('abort', () => {
        clearTimeout(timer);
        reject(new DOMException('The operation was aborted.', 'AbortError'));
      }, { once: true });
    })));
    expect(await turn()).toEqual({ ...IDS, text: 'Já.' });
  });

  it('gives up as "timeout" when the response itself never comes within its window', async () => {
    __setAssistantStreamWindowsForTests({ headersMs: 60, idleMs: 20 });
    vi.stubGlobal('fetch', vi.fn((_input: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((_, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('The operation was aborted.', 'AbortError')));
    })));
    expect(await failureOf(turn())).toMatchObject({ kind: 'timeout' });
  });

  it('starts its clock only once the session is read: a token refresh after a resume is not the server’s silence', async () => {
    __setAssistantStreamWindowsForTests({ headersMs: 40, idleMs: 40 });
    auth.getSession.mockImplementation(async () => {
      await sleep(120);
      return { data: { session: { access_token: 'test-token' } }, error: null };
    });
    vi.stubGlobal('fetch', streamResponse([{ type: 'start', ...IDS }, { type: 'delta', text: 'Ok.' }, { type: 'done', ...IDS }]));
    expect(await turn()).toEqual({ ...IDS, text: 'Ok.' });
  });

  it('stops its clock while the page is hidden (a locked phone) and restarts it in full on the way back', async () => {
    // Without the pause the clock would fire at 80 ms, while the page is away; with it, at
    // 150 + 80 ms — after the answer arrived at 180 ms.
    __setAssistantStreamWindowsForTests({ idleMs: 80 });
    const page = stubPage();
    vi.stubGlobal('fetch', streamResponse([{ type: 'start', ...IDS }, { afterMs: 180 }, { type: 'delta', text: 'Voltei.' }, { type: 'done', ...IDS }]));
    const pending = turn();
    await sleep(10);
    page.hide();
    await sleep(140);
    page.show();
    expect(await pending).toEqual({ ...IDS, text: 'Voltei.' });
  });

  it('calls a stream that died across a hidden period "suspended" — the page lost it, not the server', async () => {
    __setAssistantStreamWindowsForTests({ idleMs: 50 });
    const page = stubPage();
    vi.stubGlobal('fetch', streamResponse([{ type: 'start', ...IDS }, { afterMs: 40 }, 'break']));
    const pending = failureOf(turn());
    await sleep(10);
    page.hide();
    expect(await pending).toMatchObject({ kind: 'suspended' });
  });

  it('calls it "suspended" too when the socket outlived the screen lock but no byte came after it', async () => {
    __setAssistantStreamWindowsForTests({ idleMs: 40 });
    const page = stubPage();
    vi.stubGlobal('fetch', streamResponse([{ type: 'start', ...IDS }, 'stall']));
    const pending = failureOf(turn());
    await sleep(10);
    page.hide();
    await sleep(80);
    page.show();
    expect(await pending).toMatchObject({ kind: 'suspended' });
  });

  it('waits on the case stream with queuedMs, not the short idle window, after a 202', async () => {
    __setAssistantStreamWindowsForTests({ idleMs: 40, queuedMs: 250 });
    const caseId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, request?: RequestInit) => {
      if (request?.signal?.aborted) throw new DOMException('The operation was aborted.', 'AbortError');
      const url = String(input);
      if (url.includes('/api/ai/turn')) {
        return new Response(JSON.stringify({
          status: 'queued',
          caseId,
          conversationId: 'journey:user',
          eventId: IDS.assistantMessageId,
          clientMessageId: IDS.userMessageId,
        }), { status: 202, headers: { 'content-type': 'application/json' } });
      }
      // First token arrives after the short idle would have fired, still inside queuedMs.
      const body = new ReadableStream<Uint8Array>({
        async start(controller) {
          await sleep(90);
          controller.enqueue(encoder.encode(`event: agent_response\ndata: ${JSON.stringify({ text: 'Perfil ok.', lane: 'chat' })}\n\n`));
          controller.close();
        },
      });
      return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
    }));
    expect(await turn()).toEqual({
      conversationId: 'journey:user',
      userMessageId: IDS.userMessageId,
      assistantMessageId: IDS.assistantMessageId,
      text: 'Perfil ok.',
    });
  });
});

describe('getJourneyConversation', () => {
  it('reports v2 as unavailable only for the flag gate', async () => {
    vi.stubGlobal('fetch', refusal(404, { error: 'Not found.', code: 'assistant_off' }));
    expect(await getJourneyConversation('discovery')).toEqual({ available: false });
    vi.stubGlobal('fetch', refusal(404, { error: 'Not found.' }));
    expect(await getJourneyConversation('discovery')).toEqual({ available: false });
  });

  it('returns the stored conversation, keeping only chat messages', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
      status: 'ok',
      conversation: {
        id: IDS.conversationId,
        title: 'Quero emigrar',
        truncated: false,
        messages: [
          { id: 'm1', role: 'assistant', content: 'Olá!', createdAt: 1 },
          { id: 'm2', role: 'system', content: 'never shown', createdAt: 2 },
          { id: 'm3', role: 'user', content: 'Quero emigrar', createdAt: 3 },
        ],
      },
    }), { status: 200 })));
    const result = await getJourneyConversation('discovery');
    expect(result).toEqual({
      available: true,
      conversation: {
        id: IDS.conversationId,
        title: 'Quero emigrar',
        truncated: false,
        messages: [
          { id: 'm1', role: 'assistant', content: 'Olá!', createdAt: 1 },
          { id: 'm3', role: 'user', content: 'Quero emigrar', createdAt: 3 },
        ],
      },
    });
  });

  it('returns no conversation when the account has none yet', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ status: 'ok', conversation: null }), { status: 200 })));
    expect(await getJourneyConversation('discovery')).toEqual({ available: true, conversation: null });
  });

  it('throws on a server failure instead of pretending v2 is off', async () => {
    vi.stubGlobal('fetch', refusal(503, { error: 'down' }));
    expect(await failureOf(getJourneyConversation('discovery'))).toMatchObject({ kind: 'unavailable', detail: 'down' });
    vi.stubGlobal('fetch', refusal(429, { error: 'Demasiados pedidos.' }, { 'Retry-After': '60' }));
    expect(await failureOf(getJourneyConversation('discovery'))).toMatchObject({ kind: 'limit' });
  });

  it('never hangs the page: a read that stops answering is a "timeout" after 15 s', async () => {
    clocks.expired = true;
    vi.stubGlobal('fetch', vi.fn((_input: RequestInfo | URL, init?: RequestInit) => (init?.signal?.aborted
      ? Promise.reject(init.signal.reason)
      : new Promise<Response>(() => {}))));
    expect(await failureOf(getJourneyConversation('interview'))).toMatchObject({ kind: 'timeout' });
    expect(clocks.asked).toEqual([15_000]);
  });

  it('calls a read that never arrives the network', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    expect(await failureOf(getJourneyConversation('discovery'))).toMatchObject({ kind: 'network' });
  });
});

describe('deleteAssistantConversation', () => {
  it('takes a 404 as already deleted, and fails on anything else', async () => {
    vi.stubGlobal('fetch', refusal(404, { error: 'not_found' }));
    await expect(deleteAssistantConversation(IDS.conversationId)).resolves.toBeUndefined();
    vi.stubGlobal('fetch', refusal(500, { error: 'boom' }));
    expect(await failureOf(deleteAssistantConversation(IDS.conversationId))).toMatchObject({ kind: 'unavailable' });
    expect(clocks.asked).toEqual([15_000, 15_000]);
  });
});

describe('reviewJourneyDocument', () => {
  it('gives the review the vision model’s time (90 s) and reads the verdict', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ status: 'approved', feedback: 'Válido.', suggestions: ['Nada'], aiVerified: true })));
    expect(await reviewJourneyDocument(IDS.conversationId, 'pt')).toEqual({ status: 'approved', feedback: 'Válido.', suggestions: ['Nada'], aiVerified: true });
    expect(clocks.asked).toEqual([90_000]);
  });

  it('refuses a verdict outside the contract, and says when v2 is off for the page to analyse it itself', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ status: 'maybe' })));
    expect(await failureOf(reviewJourneyDocument(IDS.conversationId, 'pt'))).toMatchObject({ kind: 'unavailable' });
    vi.stubGlobal('fetch', refusal(404, { error: 'Not found.', code: 'assistant_off' }));
    expect(isAssistantOff(await failureOf(reviewJourneyDocument(IDS.conversationId, 'pt')))).toBe(true);
    vi.stubGlobal('fetch', refusal(404, { error: 'Documento não encontrado.' }));
    expect(isAssistantOff(await failureOf(reviewJourneyDocument(IDS.conversationId, 'pt')))).toBe(false);
  });
});

describe('toAssistantError', () => {
  it('reads the failures of the /api/chat path in the same words', () => {
    const limited = new AiLimitError('Sem créditos.', {
      type: 'credits', resetsAt: null, planCode: null, planName: null, sessionLimit: 0, weeklyLimit: 0, weeklyAdvancedLimit: 0, cost: 1, balance: 0,
    });
    expect(toAssistantError(limited)).toMatchObject({ kind: 'limit', limitError: limited });
    expect(toAssistantError(new TypeError('Failed to fetch'))).toMatchObject({ kind: 'network' });
    expect(toAssistantError(new Error('O assistente demorou demasiado tempo a responder.'))).toMatchObject({ kind: 'unavailable' });
    const own = new AssistantError('busy', { retryAfterMs: 1000 });
    expect(toAssistantError(own)).toBe(own);
  });
});

describe('refreshAssistantSession', () => {
  it('is true only when a fresh session came back', async () => {
    expect(await refreshAssistantSession()).toBe(true);
    auth.refreshSession.mockImplementationOnce(async () => ({ data: { session: null }, error: { message: 'Invalid Refresh Token' } }));
    expect(await refreshAssistantSession()).toBe(false);
    auth.refreshSession.mockImplementationOnce(async () => { throw new TypeError('Failed to fetch'); });
    expect(await refreshAssistantSession()).toBe(false);
  });
});
