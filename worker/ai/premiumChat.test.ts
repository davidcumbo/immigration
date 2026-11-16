import { describe, expect, it, vi } from 'vitest';
import { askPremiumVision, PREMIUM_CHAT_MODEL, premiumChatRequest, streamPremiumChat } from './premiumChat';
import { readToolStream } from './toolStream';
import { readUpstream } from './turn';

const event = (type: string, body: Record<string, unknown>) => `event: ${type}\ndata: ${JSON.stringify({ type, ...body })}\n\n`;
const start = (input = 1200) => event('message_start', { message: { id: 'msg_1', type: 'message', role: 'assistant', model: PREMIUM_CHAT_MODEL, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: input, output_tokens: 1, cache_creation_input_tokens: 0, cache_read_input_tokens: 300 } } });
const text = (index: number, value: string) => event('content_block_delta', { index, delta: { type: 'text_delta', text: value } });
const blockStart = (index: number, block: Record<string, unknown>) => event('content_block_start', { index, content_block: block });
const blockStop = (index: number) => event('content_block_stop', { index });
const finish = (reason: string, output: number) => event('message_delta', { delta: { stop_reason: reason, stop_sequence: null }, usage: { output_tokens: output } }) + event('message_stop', {});

/** A fetch that answers like the Messages API, and remembers what it was asked. */
function fakeFetch(body: string, status = 200, headers: Record<string, string> = {}) {
  const requests: Array<Record<string, unknown>> = [];
  const fn = vi.fn(async (_url: unknown, init?: RequestInit) => {
    requests.push(JSON.parse(String(init?.body ?? '{}')));
    return new Response(body, { status, headers: { 'content-type': status === 200 ? 'text/event-stream' : 'application/json', ...headers } });
  });
  return { fetch: fn as unknown as typeof fetch, requests };
}

const conversation = [
  { role: 'system', content: 'És o Panfilo.' },
  { role: 'assistant', content: 'Olá! Para onde queres emigrar?' },
  { role: 'user', content: 'Portugal. Quero marcar uma mentoria.' },
];
const tools = [{ type: 'function', function: { name: 'get_service_slots', description: 'Horários livres', parameters: { type: 'object', properties: { service_id: { type: 'string' } }, required: ['service_id'] } } }];

describe('premiumChatRequest: the chain conversation as the premium chat model takes it', () => {
  it('puts the system messages and the assistant opening in system, and starts with the member', () => {
    const request = premiumChatRequest(conversation, tools)!;
    expect(request.system).toContain('És o Panfilo.');
    expect(request.system).toContain('Olá! Para onde queres emigrar?');
    expect(request.messages).toEqual([{ role: 'user', content: 'Portugal. Quero marcar uma mentoria.' }]);
    expect(request.tools).toEqual([{ name: 'get_service_slots', description: 'Horários livres', input_schema: tools[0].function.parameters, eager_input_streaming: true }]);
  });

  it('never ends on the assistant: a text already shown is a system message right after the question, so the model goes on from it', () => {
    const request = premiumChatRequest([...conversation, { role: 'assistant', content: 'Vou ver os horários livres.' }])!;
    const last = request.messages[request.messages.length - 1];
    expect(last.role).toBe('system');
    expect(request.messages[request.messages.length - 2].role).toBe('user');
    expect(String(last.content)).toContain('não repitas, não reformules e não recomeces');
    expect(String(last.content)).toContain('«Vou ver os horários livres.»');
    expect(request.system).not.toContain('Vou ver os horários livres.');
  });

  it('is null without a message from the member', () => {
    expect(premiumChatRequest([{ role: 'system', content: 'x' }, { role: 'assistant', content: 'y' }])).toBeNull();
  });
});

describe('streamPremiumChat: the premium chat model answers in the stream shape the turn already reads', () => {
  it('asks the premium chat model with the tools, low effort and no temperature', async () => {
    const fake = fakeFetch(start() + finish('end_turn', 3));
    await (await streamPremiumChat({ conversation, tools, maxTokens: 900 }, { apiKey: 'k', fetch: fake.fetch })).text();
    expect(fake.requests[0]).toMatchObject({ model: PREMIUM_CHAT_MODEL, max_tokens: 900, stream: true, output_config: { effort: 'low' }, tool_choice: { type: 'auto' } });
    expect(fake.requests[0]).not.toHaveProperty('temperature');
  });

  it('streams its text as content deltas, and settles input (cached included) and output tokens', async () => {
    const fake = fakeFetch(start(1200) + blockStart(0, { type: 'text', text: '' }) + text(0, 'Tenho ') + text(0, 'segunda às 10h.') + blockStop(0) + finish('end_turn', 40));
    const response = await streamPremiumChat({ conversation, maxTokens: 900 }, { apiKey: 'k', fetch: fake.fetch });
    const deltas: string[] = [];
    const result = await readUpstream(response.body!.getReader(), async (d) => { deltas.push(d); }, () => false);
    expect(deltas.join('')).toBe('Tenho segunda às 10h.');
    expect(result).toMatchObject({ ended: true, finishReason: 'stop', usage: { inputTokens: 1500, outputTokens: 40 } });
  });

  it('hands a finished tool call to the tool rounds, and shows the member nothing', async () => {
    const fake = fakeFetch(start() + blockStart(0, { type: 'tool_use', id: 'toolu_1', name: 'get_service_slots', input: {} })
      + event('content_block_delta', { index: 0, delta: { type: 'input_json_delta', partial_json: '{"service_' } })
      + event('content_block_delta', { index: 0, delta: { type: 'input_json_delta', partial_json: 'id":"s1"}' } })
      + blockStop(0) + finish('tool_use', 25));
    const round = await readToolStream(await streamPremiumChat({ conversation, tools, maxTokens: 900 }, { apiKey: 'k', fetch: fake.fetch }));
    expect(round).toEqual({ kind: 'round', round: { ok: true, calls: [{ id: 'toolu_1', name: 'get_service_slots', arguments: '{"service_id":"s1"}' }], text: null, usage: { inputTokens: 1500, outputTokens: 25 } } });
  });

  it('never hands on a tool call that max_tokens cut before its block closed', async () => {
    const fake = fakeFetch(start() + blockStart(0, { type: 'text', text: '' }) + text(0, 'Vou ver.') + blockStop(0)
      + blockStart(1, { type: 'tool_use', id: 'toolu_2', name: 'get_service_slots', input: {} })
      + event('content_block_delta', { index: 1, delta: { type: 'input_json_delta', partial_json: '{"serv' } })
      + finish('max_tokens', 900));
    const body = await (await streamPremiumChat({ conversation, tools, maxTokens: 900 }, { apiKey: 'k', fetch: fake.fetch })).text();
    expect(body).not.toContain('tool_calls');
    expect(body).toContain('"finish_reason":"length"');
  });

  it('answers an API error with its status and Retry-After, so the breaker treats it like any provider', async () => {
    const fake = fakeFetch(JSON.stringify({ type: 'error', error: { type: 'rate_limit_error', message: 'slow down' } }), 429, { 'retry-after': '7' });
    const response = await streamPremiumChat({ conversation, maxTokens: 900 }, { apiKey: 'k', fetch: fake.fetch });
    expect(response.status).toBe(429);
    expect(response.headers.get('Retry-After')).toBe('7');
  });

  it('reads a photo as one Haiku message, low effort, and counts cached input', async () => {
    const fake = fakeFetch(JSON.stringify({
      id: 'msg_v', type: 'message', role: 'assistant', model: PREMIUM_CHAT_MODEL,
      content: [{ type: 'text', text: '{"status":"approved","feedback":"Válido.","suggestions":[]}' }],
      stop_reason: 'end_turn', usage: { input_tokens: 400, output_tokens: 30, cache_read_input_tokens: 50 },
    }), 200, { 'content-type': 'application/json' });
    const answer = await askPremiumVision(
      { system: 'Regras.', prompt: 'Analisa.', mimeType: 'image/jpeg', data: 'QUJD', maxTokens: 4096 },
      { apiKey: 'k', fetch: fake.fetch },
    );
    expect(answer).toEqual({ text: '{"status":"approved","feedback":"Válido.","suggestions":[]}', usage: { inputTokens: 450, outputTokens: 30 } });
    expect(fake.requests[0]).toMatchObject({
      model: PREMIUM_CHAT_MODEL,
      max_tokens: 4096,
      output_config: { effort: 'low' },
      messages: [{ role: 'user', content: [{ type: 'text', text: 'Analisa.' }, { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'QUJD' } }] }],
    });
  });

  it('sends a PDF as a document and skips a type Haiku cannot read without calling', async () => {
    const fake = fakeFetch(JSON.stringify({ content: [{ type: 'text', text: 'lido' }], usage: { input_tokens: 10, output_tokens: 2 } }), 200, { 'content-type': 'application/json' });
    await askPremiumVision({ system: '', prompt: 'Lê.', mimeType: 'application/pdf', data: 'JVBE', maxTokens: 100 }, { apiKey: 'k', fetch: fake.fetch });
    expect(fake.requests[0].messages).toEqual([{ role: 'user', content: [{ type: 'text', text: 'Lê.' }, { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: 'JVBE' } }] }]);
    expect(await askPremiumVision({ system: '', prompt: 'Lê.', mimeType: 'image/heic', data: 'aGVpYw', maxTokens: 100 }, { apiKey: 'k', fetch: fake.fetch })).toBeNull();
    expect(fake.fetch).toHaveBeenCalledTimes(1);
  });

  it('returns null on an API error so the review can fall through', async () => {
    const fake = fakeFetch(JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message: 'credit balance is too low' } }), 400);
    expect(await askPremiumVision({ system: '', prompt: 'Lê.', mimeType: 'image/png', data: 'eA', maxTokens: 100 }, { apiKey: 'k', fetch: fake.fetch })).toBeNull();
  });

  it('refuses locally, without a call, a conversation with nothing from the member', async () => {
    const fake = fakeFetch('');
    const response = await streamPremiumChat({ conversation: [{ role: 'system', content: 'x' }], maxTokens: 900 }, { apiKey: 'k', fetch: fake.fetch });
    expect(response.status).toBe(400);
    expect(fake.fetch).not.toHaveBeenCalled();
  });
});
