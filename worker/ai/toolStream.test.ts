import { describe, expect, it, vi } from 'vitest';
import { readToolStream } from './toolStream';
import { readUpstream } from './turn';

const encoder = new TextEncoder();
const data = (value: unknown) => `data: ${JSON.stringify(value)}\n\n`;
const delta = (part: Record<string, unknown>, rest: Record<string, unknown> = {}) => data({ choices: [{ delta: part, ...rest }] });
const DONE = 'data: [DONE]\n\n';

/** A provider's SSE, delivered in the chunks given (a chunk may end in the middle of a line). */
function sse(chunks: string[], status = 200): Response {
  return new Response(new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  }), { status, headers: { 'Content-Type': 'text/event-stream' } });
}

/** A stream that never says anything and never ends. */
function silent(): Response {
  return new Response(new ReadableStream<Uint8Array>({ start() { /* nothing, ever */ } }), { status: 200 });
}

const textOf = async (response: Response) => await response.text();

describe('readToolStream: the model answers', () => {
  it('hands the stream on, byte for byte, as soon as the first visible text arrives', async () => {
    const chunks = [
      delta({ role: 'assistant', content: '' }),
      delta({ content: 'Olá' }),
      delta({ content: ', tudo bem?' }),
      delta({}, { finish_reason: 'stop' }),
      data({ choices: [], usage: { prompt_tokens: 900, completion_tokens: 12 } }),
      DONE,
    ];
    const result = await readToolStream(sse(chunks));
    expect(result.kind).toBe('answer');
    if (result.kind !== 'answer') return;
    expect(await textOf(result.upstream)).toBe(chunks.join(''));
  });

  it('waits through hidden reasoning, and never mistakes it for the answer', async () => {
    const chunks = [
      delta({ reasoning_content: 'O utilizador pergunta…' }),
      delta({ reasoning_content: ' vou responder.' }),
      delta({ content: 'Claro.' }),
      DONE,
    ];
    const result = await readToolStream(sse(chunks));
    expect(result.kind).toBe('answer');
    if (result.kind === 'answer') expect(await textOf(result.upstream)).toBe(chunks.join(''));
  });

  it('reads a line that a network chunk cut in the middle', async () => {
    const line = delta({ content: 'Boa tarde' });
    const cut = Math.floor(line.length / 2);
    const chunks = [line.slice(0, cut), line.slice(cut), delta({ content: '!' }), DONE];
    const result = await readToolStream(sse(chunks));
    expect(result.kind).toBe('answer');
    if (result.kind === 'answer') expect(await textOf(result.upstream)).toBe(chunks.join(''));
  });

  it('is an answer too when the only text comes in the last line, with no newline after it', async () => {
    const result = await readToolStream(sse([`data: ${JSON.stringify({ choices: [{ delta: { content: 'Fim.' } }] })}`]));
    expect(result.kind).toBe('answer');
    if (result.kind === 'answer') expect(await textOf(result.upstream)).toContain('Fim.');
  });

  it('skips lines it cannot read, comments and keep-alives', async () => {
    const chunks = [': keep-alive\n\n', 'data: {not json\n\n', delta({ content: 'Sim.' }), DONE];
    const result = await readToolStream(sse(chunks));
    expect(result.kind).toBe('answer');
  });
});

describe('readToolStream: the model asks for tools', () => {
  it('reassembles a call sent in fragments, with the usage of the stream, and shows the member nothing', async () => {
    const result = await readToolStream(sse([
      delta({ role: 'assistant', content: null, tool_calls: [{ index: 0, id: 'call_1', type: 'function', function: { name: 'get_pending_tasks', arguments: '' } }] }),
      delta({ tool_calls: [{ index: 0, function: { arguments: '{"lim' } }] }),
      delta({ tool_calls: [{ index: 0, function: { arguments: 'it": 3}' } }] }),
      delta({}, { finish_reason: 'tool_calls' }),
      data({ choices: [], usage: { prompt_tokens: 1200, completion_tokens: 30 } }),
      DONE,
    ]));
    expect(result).toEqual({
      kind: 'round',
      round: { ok: true, calls: [{ id: 'call_1', name: 'get_pending_tasks', arguments: '{"limit": 3}' }], text: null, usage: { inputTokens: 1200, outputTokens: 30 } },
    });
  });

  it('keeps several calls apart by their index, in order', async () => {
    const result = await readToolStream(sse([
      delta({ tool_calls: [{ index: 1, id: 'b', function: { name: 'search_groups', arguments: '{}' } }, { index: 0, id: 'a', function: { name: 'search_jobs', arguments: '{"q":"x"}' } }] }),
      DONE,
    ]));
    expect(result.kind).toBe('round');
    if (result.kind !== 'round') return;
    expect(result.round.calls.map((call) => [call.id, call.name])).toEqual([['a', 'search_jobs'], ['b', 'search_groups']]);
  });

  it('reads a call a provider sent whole, in a message, with object arguments', async () => {
    const result = await readToolStream(sse([
      data({ choices: [{ message: { role: 'assistant', content: null, tool_calls: [{ id: 'c', function: { name: 'get_budget_summary', arguments: { currency: 'EUR' } } }] } }] }),
      DONE,
    ]));
    expect(result.kind).toBe('round');
    if (result.kind === 'round') expect(result.round.calls).toEqual([{ id: 'c', name: 'get_budget_summary', arguments: '{"currency":"EUR"}' }]);
  });

  it('is not an answer when text comes beside, or after, a call: the call wins and the text is only kept', async () => {
    const result = await readToolStream(sse([
      delta({ tool_calls: [{ index: 0, id: 'x', function: { name: 'search_jobs', arguments: '{}' } }] }),
      delta({ content: 'Vou procurar.' }),
      DONE,
    ]));
    expect(result.kind).toBe('round');
    if (result.kind === 'round') {
      expect(result.round.calls).toHaveLength(1);
      expect(result.round.text).toBe('Vou procurar.');
    }
  });

  it('gives a call that arrives without an id one of its own, and drops a call that has no name', async () => {
    const result = await readToolStream(sse([
      delta({ tool_calls: [{ index: 0, function: { name: 'get_dashboard_summary', arguments: '{}' } }, { index: 1, function: { arguments: '{}' } }] }),
      DONE,
    ]));
    expect(result.kind).toBe('round');
    if (result.kind !== 'round') return;
    expect(result.round.calls).toHaveLength(1);
    expect(result.round.calls[0].id.length).toBeGreaterThan(8);
  });
});

describe('readToolStream: text first, then a tool (the model says what it is about to do)', () => {
  const preamble = [
    delta({ content: 'Consigo sim. ' }),
    delta({ content: 'Vou ver os horários livres.' }),
    delta({ tool_calls: [{ index: 0, id: 'slots', function: { name: 'get_service_slots', arguments: '{"service_id":"s1"}' } }] }),
    delta({}, { finish_reason: 'tool_calls' }),
    data({ choices: [], usage: { prompt_tokens: 1000, completion_tokens: 40 } }),
    DONE,
  ];

  it('shows the text at once, runs the tool after it, and joins the answer that follows to the same stream', async () => {
    const continueAfter = vi.fn(async () => sse([
      delta({ content: 'Tenho segunda às 10h.' }),
      data({ choices: [], usage: { prompt_tokens: 1500, completion_tokens: 20 } }),
      DONE,
    ]));
    const result = await readToolStream(sse(preamble), { continueAfter });
    expect(result.kind).toBe('answer');
    if (result.kind !== 'answer') return;
    const body = await textOf(result.upstream);
    expect(continueAfter).toHaveBeenCalledWith({
      calls: [{ id: 'slots', name: 'get_service_slots', arguments: '{"service_id":"s1"}' }],
      text: 'Consigo sim. Vou ver os horários livres.',
    });
    const contents = body.split('\n').flatMap((line) => {
      try { const c = JSON.parse(line.replace(/^data:\s*/, ''))?.choices?.[0]?.delta?.content; return typeof c === 'string' ? [c] : []; } catch { return []; }
    });
    expect(contents.join('')).toBe('Consigo sim. Vou ver os horários livres.\n\nTenho segunda às 10h.');
    // The last usage line is what the turn settles: both calls together.
    const usages = body.split('\n').flatMap((line) => {
      try { const u = JSON.parse(line.replace(/^data:\s*/, ''))?.usage; return u ? [u] : []; } catch { return []; }
    });
    expect(usages[usages.length - 1]).toEqual({ prompt_tokens: 2500, completion_tokens: 60 });
  });

  it('never lets a continuation that reports no usage go unbilled: its text is estimated from the prompt the first call read', async () => {
    const continueAfter = async () => sse([delta({ content: 'x'.repeat(400) }), DONE]);
    const result = await readToolStream(sse(preamble), { continueAfter });
    if (result.kind !== 'answer') throw new Error('expected an answer');
    const body = await textOf(result.upstream);
    const usages = body.split('\n').flatMap((line) => {
      try { const u = JSON.parse(line.replace(/^data:\s*/, ''))?.usage; return u ? [u] : []; } catch { return []; }
    });
    // 1000 + 40 from the first call; the continuation read about as much and wrote 400 chars ≈ 100 tokens.
    expect(usages[usages.length - 1]).toEqual({ prompt_tokens: 2000, completion_tokens: 140 });
  });

  it('tells the member\'s page that Panfilo is still working while the tools run, then the answer goes on', async () => {
    const continueAfter = async () => sse([delta({ content: 'Tenho segunda às 10h.' }), DONE]);
    const result = await readToolStream(sse(preamble), { continueAfter });
    if (result.kind !== 'answer') throw new Error('expected an answer');
    const seen: string[] = [];
    await readUpstream(result.upstream.body!.getReader(), async (text) => { seen.push(text); }, () => false, { onWorking: async (active) => { seen.push(active ? '[working]' : '[done]'); } });
    expect(seen.join('')).toBe('Consigo sim. Vou ver os horários livres.[working]\n\nTenho segunda às 10h.');
  });

  it('tells the page the work is over when the answer after the tools writes nothing', async () => {
    const result = await readToolStream(sse(preamble), { continueAfter: async () => sse([delta({ content: '' }), DONE]) });
    if (result.kind !== 'answer') throw new Error('expected an answer');
    const seen: string[] = [];
    await readUpstream(result.upstream.body!.getReader(), async (text) => { seen.push(text); }, () => false, { onWorking: async (active) => { seen.push(active ? '[working]' : '[done]'); } });
    expect(seen.join('')).toContain('[working]');
    expect(seen.join('')).toMatch(/\[done\]$/);
  });

  it('tells the page the work is over when the tools ran and nothing follows them', async () => {
    const result = await readToolStream(sse(preamble), { continueAfter: async () => null });
    if (result.kind !== 'answer') throw new Error('expected an answer');
    const seen: string[] = [];
    await readUpstream(result.upstream.body!.getReader(), async (text) => { seen.push(text); }, () => false, { onWorking: async (active) => { seen.push(active ? '[working]' : '[done]'); } });
    expect(seen.join('')).toBe('Consigo sim. Vou ver os horários livres.[working][done]');
  });

  it('keeps the stream alive while the tools run', async () => {
    let finish: (value: Response) => void = () => {};
    const continueAfter = vi.fn(() => new Promise<Response>((resolve) => { finish = resolve; }));
    const result = await readToolStream(sse(preamble), { continueAfter, keepAliveMs: 10 });
    if (result.kind !== 'answer') throw new Error('expected an answer');
    const reading = textOf(result.upstream);
    await new Promise((resolve) => setTimeout(resolve, 300));
    finish(sse([delta({ content: 'Pronto.' }), DONE]));
    const body = await reading;
    expect(body.match(/: keep-alive/g)?.length ?? 0).toBeGreaterThanOrEqual(2);
    expect(body).toContain('Pronto.');
  });

  it('ends on the text when the continuation gives nothing — the member is never left with a broken stream', async () => {
    const result = await readToolStream(sse(preamble), { continueAfter: async () => null });
    if (result.kind !== 'answer') throw new Error('expected an answer');
    const body = await textOf(result.upstream);
    expect(body).toContain('Vou ver os horários livres.');
    expect(body).not.toContain('\\n\\n');
  });

  it('ends on the text when the continuation fails, or answers with an error status', async () => {
    for (const continueAfter of [async () => { throw new Error('boom'); }, async () => new Response('no', { status: 503 })]) {
      const result = await readToolStream(sse(preamble), { continueAfter });
      if (result.kind !== 'answer') throw new Error('expected an answer');
      expect(await textOf(result.upstream)).toContain('Vou ver os horários livres.');
    }
  });

  it('never calls the continuation for an answer that asked for no tool', async () => {
    const continueAfter = vi.fn(async () => null);
    const result = await readToolStream(sse([delta({ content: 'Olá.' }), DONE]), { continueAfter });
    if (result.kind !== 'answer') throw new Error('expected an answer');
    await textOf(result.upstream);
    expect(continueAfter).not.toHaveBeenCalled();
  });
});

describe('readToolStream: it did not work', () => {
  it('is an empty round when the model says nothing at all', async () => {
    expect(await readToolStream(sse([DONE]))).toEqual({ kind: 'round', round: { ok: true, calls: [], text: null, usage: null } });
  });

  it('is "refused" when the provider answers, but not with a stream it can read', async () => {
    expect(await readToolStream(sse([], 400))).toEqual({ kind: 'unavailable', reason: 'refused' });
    expect(await readToolStream(new Response(null, { status: 200 }))).toEqual({ kind: 'unavailable', reason: 'refused' });
  });

  it('is an "outage" when the stream goes silent before the model shows its hand', async () => {
    expect(await readToolStream(silent(), { idleMs: 25 })).toEqual({ kind: 'unavailable', reason: 'outage' });
  });

  it('is an "outage" when reading the stream fails', async () => {
    const broken = new Response(new ReadableStream<Uint8Array>({
      start(controller) { controller.error(new Error('connection reset')); },
    }), { status: 200 });
    expect(await readToolStream(broken)).toEqual({ kind: 'unavailable', reason: 'outage' });
  });
});
