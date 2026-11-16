import { afterEach, describe, expect, it, vi } from 'vitest';
import { callGenerationStreamed, GenerationStreamError } from './generationStream';

const CLOCKS = { firstByteMs: 30_000, idleMs: 20_000, deadline: Number.POSITIVE_INFINITY };
const encoder = new TextEncoder();
const event = (chunk: unknown) => `data: ${JSON.stringify(chunk)}\r\n\r\n`;
const piece = (text: string, finishReason?: string) => event({ candidates: [{ content: { parts: [{ text }] }, ...(finishReason ? { finishReason } : {}) }] });

/** A streamed answer whose bytes arrive when the test says, possibly cut in the middle of an event. */
function streamed() {
  let push!: (bytes: string) => void;
  let end!: () => void;
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      push = (bytes) => controller.enqueue(encoder.encode(bytes));
      end = () => controller.close();
    },
  });
  return { response: new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } }), push: (bytes: string) => push(bytes), end: () => end() };
}

/** fetch that honours the abort signal, as the runtime's does. */
function fetchAnswering(response: Response | (() => Promise<Response>)) {
  return vi.fn((_url: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((resolve, reject) => {
    init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
    if (typeof response === 'function') response().then(resolve, reject);
    else resolve(response);
  }));
}

async function failure(promise: Promise<unknown>): Promise<GenerationStreamError> {
  const outcome = await promise.then(() => 'answered', (error: unknown) => error);
  if (outcome instanceof GenerationStreamError) return outcome;
  throw new Error(`expected a GenerationStreamError, got ${String(outcome)}`);
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('a generation answer read as it is written', () => {
  it('joins the pieces of the answer, events cut anywhere, thoughts left out, and stops at the model\'s finish', async () => {
    const stream = streamed();
    const fetchMock = fetchAnswering(stream.response);
    vi.stubGlobal('fetch', fetchMock);
    const answer = callGenerationStreamed('https://gateway.test/models/m:streamGenerateContent?alt=sse', { method: 'POST', body: '{}' }, CLOCKS);
    const all = piece('Pergunta 1: ') + event({ candidates: [{ content: { parts: [{ text: 'a pensar…', thought: true }] } }] }) + piece('porque vai a Portugal?') + piece('\n\nPergunta 2…', 'STOP');
    stream.push(all.slice(0, 17));
    stream.push(all.slice(17, 140));
    stream.push(all.slice(140));
    stream.end();
    expect((await answer).text).toBe('Pergunta 1: porque vai a Portugal?\n\nPergunta 2…');
    expect(fetchMock.mock.calls[0][0]).toBe('https://gateway.test/models/m:streamGenerateContent?alt=sse');
  });

  it('waits as long as the model keeps writing — far past what one clock on the whole answer allowed', async () => {
    vi.useFakeTimers();
    const stream = streamed();
    vi.stubGlobal('fetch', fetchAnswering(stream.response));
    const answer = callGenerationStreamed('u', {}, CLOCKS);
    for (let second = 0; second < 60; second += 10) {
      await vi.advanceTimersByTimeAsync(10_000);
      stream.push(piece(`${second} `));
    }
    stream.push(piece('fim', 'STOP'));
    stream.end();
    expect((await answer).text).toBe('0 10 20 30 40 50 fim');
  });

  it('gives up — as a timeout, so the next model may be tried — when the first words, or the next ones, do not come', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', fetchAnswering(() => new Promise<Response>(() => {})));
    const silent = failure(callGenerationStreamed('u', {}, CLOCKS));
    await vi.advanceTimersByTimeAsync(30_000);
    expect((await silent).status).toBe(0);

    const stream = streamed();
    vi.stubGlobal('fetch', fetchAnswering(stream.response));
    const stalled = failure(callGenerationStreamed('u', {}, CLOCKS));
    await vi.advanceTimersByTimeAsync(1_000);
    stream.push(piece('Pergunta 1'));
    await vi.advanceTimersByTimeAsync(20_000);
    expect((await stalled).status).toBe(0);
  });

  it('never waits past the deadline the caller set, even while the model is still writing', async () => {
    vi.useFakeTimers();
    const stream = streamed();
    vi.stubGlobal('fetch', fetchAnswering(stream.response));
    const answer = failure(callGenerationStreamed('u', {}, { ...CLOCKS, deadline: Date.now() + 25_000 }));
    // A piece every 4 s — no pause is ever long — until the deadline passes.
    for (let second = 4; second <= 24; second += 4) {
      await vi.advanceTimersByTimeAsync(4_000);
      stream.push(piece('mais '));
    }
    await vi.advanceTimersByTimeAsync(2_000);
    expect((await answer).status).toBe(0);
  });

  it('says what the provider refused with its status, a refused prompt as a refusal, and a stream that ended unfinished as a timeout', async () => {
    vi.stubGlobal('fetch', fetchAnswering(new Response('{"error":"quota"}', { status: 429 })));
    expect((await failure(callGenerationStreamed('u', {}, CLOCKS))).status).toBe(429);
    vi.stubGlobal('fetch', fetchAnswering(new Response('bad', { status: 400 })));
    expect((await failure(callGenerationStreamed('u', {}, CLOCKS))).status).toBe(400);

    const blocked = streamed();
    vi.stubGlobal('fetch', fetchAnswering(blocked.response));
    const refused = failure(callGenerationStreamed('u', {}, CLOCKS));
    blocked.push(event({ promptFeedback: { blockReason: 'SAFETY' } }));
    blocked.end();
    expect((await refused).status).toBe(400);

    const cut = streamed();
    vi.stubGlobal('fetch', fetchAnswering(cut.response));
    const unfinished = failure(callGenerationStreamed('u', {}, CLOCKS));
    cut.push(piece('Pergunta 1: porque'));
    cut.end();
    expect((await unfinished).status).toBe(0);

    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('network'); }));
    expect((await failure(callGenerationStreamed('u', {}, CLOCKS))).status).toBe(0);
  });
});
