import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('./supabase', () => ({
  supabase: {
    auth: {
      getSession: async () => ({ data: { session: { access_token: 'test-token' } } }),
    },
  },
}));

import {
  AssistantUnavailableError,
  __setAssistantIdleTimeoutMsForTests,
  getJourneyConversation,
  streamAssistantTurn,
} from './aiAssistantClient';
import { AiLimitError } from './aiClient';

const IDS = {
  conversationId: '11111111-1111-4111-8111-111111111111',
  userMessageId: '22222222-2222-4222-8222-222222222222',
  assistantMessageId: '33333333-3333-4333-8333-333333333333',
};

function sse(events: Array<Record<string, unknown> | string>, opts: { stallForever?: boolean } = {}, signal?: AbortSignal) {
  const encoder = new TextEncoder();
  let index = 0;
  return new ReadableStream<Uint8Array>({
    start(controller) {
      signal?.addEventListener('abort', () => {
        const err = new Error('The operation was aborted.');
        err.name = 'AbortError';
        controller.error(err);
      }, { once: true });
    },
    pull(controller) {
      if (index >= events.length) {
        if (opts.stallForever) return new Promise<void>(() => {});
        controller.close();
        return;
      }
      const event = events[index++];
      controller.enqueue(encoder.encode(typeof event === 'string' ? event : `data: ${JSON.stringify(event)}\n\n`));
    },
  });
}

const turn = (overrides: Partial<Parameters<typeof streamAssistantTurn>[0]> = {}) =>
  streamAssistantTurn({ assistant: 'discovery', message: 'Olá', language: 'pt', onToken: () => {}, ...overrides });

afterEach(() => {
  vi.unstubAllGlobals();
  __setAssistantIdleTimeoutMsForTests(20_000);
});

describe('streamAssistantTurn', () => {
  it('sends only the new message, streams the tokens and returns the stored ids', async () => {
    const fetchMock = vi.fn(async () => new Response(sse([
      { type: 'start', ...IDS },
      ': keep-alive\n\n',
      { type: 'delta', text: 'Olá' },
      { type: 'delta', text: ', Ana' },
      { type: 'done', ...IDS, usage: { session: { used: 4 } } },
    ]), { status: 200, headers: { 'X-AI-Usage-Status': btoa(encodeURIComponent(JSON.stringify({ session: { used: 5 } }))) } }));
    vi.stubGlobal('fetch', fetchMock);

    const tokens: string[] = [];
    const starts: unknown[] = [];
    const usages: unknown[] = [];
    const result = await turn({ onToken: (t) => tokens.push(t), onStart: (ids) => starts.push(ids), onUsage: (u) => usages.push(u) });

    expect(result).toEqual({ ...IDS, text: 'Olá, Ana' });
    expect(tokens).toEqual(['Olá', ', Ana']);
    expect(starts).toEqual([IDS]);
    expect(usages).toEqual([{ session: { used: 5 } }, { session: { used: 4 } }]);

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/ai/turn');
    const body = JSON.parse(String(init.body));
    expect(body).toMatchObject({ assistant: 'discovery', message: 'Olá', language: 'pt' });
    expect(body).not.toHaveProperty('system');
    expect(body).not.toHaveProperty('messages');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer test-token');
  });

  it('sends the interview persona, mode and handed-over document, and nothing else of the conversation', async () => {
    const fetchMock = vi.fn(async () => new Response(sse([{ type: 'start', ...IDS }, { type: 'delta', text: 'Ok.' }, { type: 'done', ...IDS }]), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    await turn({ assistant: 'interview', interview: { role: 'embassy_agent', mode: 'interview' }, documentId: IDS.conversationId, message: '📎 Passaporte' });
    const body = JSON.parse(String((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body));
    expect(body).toMatchObject({ assistant: 'interview', role: 'embassy_agent', mode: 'interview', documentId: IDS.conversationId, message: '📎 Passaporte' });
    expect(body).not.toHaveProperty('system');
    expect(body).not.toHaveProperty('messages');
  });

  it('hands the proposals of a turn to the page before the answer — a booking with the facts the card shows, anything half-formed without them', async () => {
    const preview = {
      kind: 'booking', serviceId: 'svc-1', serviceTitle: 'Consulta de visto', businessName: 'Ana Advogada',
      startsAt: '2027-02-02T10:00:00.000Z', endsAt: '2027-02-02T10:45:00.000Z', timeZone: 'Europe/Lisbon', minutes: 45,
      price: 80, currency: 'EUR', confirmation: 'manual', mode: 'standard', note: null,
    };
    vi.stubGlobal('fetch', vi.fn(async () => new Response(sse([
      { type: 'start', ...IDS },
      { type: 'proposals', items: [
        { tool: 'book_service', summary: 'Marcar', args: { service_id: 'svc-1' }, token: 'tok-1', expiresAt: 1_900_000_000_000, preview },
        { tool: 'create_or_update_task', summary: 'Criar a tarefa', args: { title: 'x' }, token: 'tok-2', expiresAt: 1_900_000_000_000 },
        { tool: 'book_service', summary: 'Marcar outra', args: {}, token: 'tok-3', expiresAt: 1, preview: { ...preview, minutes: 0 } },
        { tool: 'broken' },
      ] },
      { type: 'delta', text: 'Tens aqui a marcação.' },
      { type: 'done', ...IDS },
    ]), { status: 200 })));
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
    vi.stubGlobal('fetch', vi.fn(async () => new Response(sse([
      { type: 'start', ...IDS },
      { type: 'delta', text: 'Sem oferta, há boas vias. ' },
      { type: 'delta', text: 'A mais comum é procurar um' },
      { type: 'done', ...IDS, text: 'Sem oferta, há boas vias.' },
    ]), { status: 200 })));
    expect(await turn()).toEqual({ ...IDS, text: 'Sem oferta, há boas vias.' });
  });

  it('returns an empty answer (so the page can retry) when the model completed with nothing visible', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(sse([
      { type: 'start', ...IDS },
      { type: 'error', code: 'empty', message: 'Sem resposta válida do assistente.' },
    ]), { status: 200 })));
    expect(await turn()).toEqual({ ...IDS, text: '' });
  });

  it('rejects with the server message when the stream is interrupted', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(sse([
      { type: 'start', ...IDS },
      { type: 'delta', text: 'Meia' },
      { type: 'error', code: 'interrupted', message: 'A resposta foi interrompida. Tenta novamente.' },
    ]), { status: 200 })));
    await expect(turn()).rejects.toThrow('A resposta foi interrompida. Tenta novamente.');
  });

  it('rejects when the stream ends without a final event', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(sse([{ type: 'start', ...IDS }, { type: 'delta', text: 'x' }]), { status: 200 })));
    await expect(turn()).rejects.toThrow('A resposta foi interrompida');
  });

  it('maps a 404 to AssistantUnavailableError (v2 off for this account)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: 'Not found.' }), { status: 404 })));
    await expect(turn()).rejects.toBeInstanceOf(AssistantUnavailableError);
  });

  it('maps a structured 429 to AiLimitError, like /api/chat', async () => {
    const limit = { type: 'session', resetsAt: null, planCode: 'passport', planName: 'Passaporte', sessionLimit: 150, weeklyLimit: 1200, weeklyAdvancedLimit: 100, cost: 2, balance: 0 };
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: 'Atingiste o limite.', limit }), { status: 429 })));
    const error = await turn().catch((e) => e);
    expect(error).toBeInstanceOf(AiLimitError);
    expect(error.limit).toEqual(limit);
  });

  it('surfaces the server message for a turn already in progress', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: 'Já há uma resposta a ser escrita.' }), { status: 409 })));
    await expect(turn()).rejects.toThrow('Já há uma resposta a ser escrita.');
  });

  it('fails as a real error (not an AbortError) when no byte arrives for the idle window', async () => {
    __setAssistantIdleTimeoutMsForTests(50);
    vi.stubGlobal('fetch', vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) =>
      new Response(sse([{ type: 'start', ...IDS }], { stallForever: true }, init?.signal ?? undefined), { status: 200 })));
    const error = await turn().catch((e) => e);
    expect(error.message).toBe('O assistente demorou demasiado tempo a responder.');
    expect(error.name).not.toBe('AbortError');
  });
});

describe('getJourneyConversation', () => {
  it('reports v2 as unavailable on 404', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 404 })));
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
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: 'down' }), { status: 503 })));
    await expect(getJourneyConversation('discovery')).rejects.toThrow('down');
  });
});
