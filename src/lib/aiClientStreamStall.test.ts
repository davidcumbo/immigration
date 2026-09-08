import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('./supabase', () => ({
  supabase: {
    auth: {
      getSession: async () => ({ data: { session: { access_token: 'test-token' } } }),
    },
  },
}));

import { streamChat, __setStreamIdleTimeoutMsForTests } from './aiClient';

const DEFAULT_IDLE_TIMEOUT_MS = 20_000;

/** A ReadableStream that enqueues each chunk with the given delay (ms) between them, then
 *  optionally stalls forever instead of closing. Wired to `signal` because our stall is
 *  meaningless unless aborting it actually errors the reader — exactly what a real
 *  fetch()'d response body does when its AbortSignal fires, which a plain mocked Response
 *  wrapping a manual ReadableStream does NOT do on its own. */
function sseStream(
  chunks: string[],
  opts: { delayMs?: number; stallForever?: boolean } = {},
  signal?: AbortSignal,
): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  const { delayMs = 0, stallForever = false } = opts;
  let i = 0;
  return new ReadableStream({
    start(controller) {
      signal?.addEventListener('abort', () => {
        const err = new Error('The operation was aborted.');
        err.name = 'AbortError';
        controller.error(err);
      }, { once: true });
    },
    async pull(controller) {
      if (i >= chunks.length) {
        if (stallForever) return; // never close, never enqueue again — simulates a stalled connection
        return controller.close();
      }
      if (delayMs > 0) await new Promise((r) => setTimeout(r, delayMs));
      controller.enqueue(encoder.encode(chunks[i++]));
    },
  });
}

describe('streamChat stall timeout', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    __setStreamIdleTimeoutMsForTests(DEFAULT_IDLE_TIMEOUT_MS);
  });

  it('rejects with a real, non-swallowed error when the stream stalls (no bytes for the idle window)', async () => {
    __setStreamIdleTimeoutMsForTests(50);
    vi.stubGlobal('fetch', vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const stream = sseStream(['data: {"choices":[{"delta":{"content":"oi"}}]}\n\n'], { stallForever: true }, init?.signal ?? undefined);
      return new Response(stream, { status: 200 });
    }));

    await expect(streamChat([{ role: 'user', content: 'oi' }], vi.fn()))
      .rejects.toThrow('O assistente demorou demasiado tempo a responder.');
  });

  it('does not treat a stall as AbortError (would otherwise be silently swallowed by callers)', async () => {
    __setStreamIdleTimeoutMsForTests(50);
    vi.stubGlobal('fetch', vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const stream = sseStream([], { stallForever: true }, init?.signal ?? undefined);
      return new Response(stream, { status: 200 });
    }));

    const error = await streamChat([{ role: 'user', content: 'oi' }], () => {}).catch((e) => e);
    expect(error).toBeInstanceOf(Error);
    expect(error.name).not.toBe('AbortError');
  });

  it('completes normally when chunks keep arriving well within the idle window', async () => {
    __setStreamIdleTimeoutMsForTests(200); // each gap below is well inside this
    const stream = sseStream([
      'data: {"choices":[{"delta":{"content":"Ola"}}]}\n\n',
      'data: {"choices":[{"delta":{"content":" mundo"}}]}\n\n',
      'data: [DONE]\n\n',
    ], { delayMs: 20 });
    vi.stubGlobal('fetch', vi.fn(async () => new Response(stream, { status: 200 })));

    const tokens: string[] = [];
    const result = await streamChat([{ role: 'user', content: 'oi' }], (t) => tokens.push(t));

    expect(result).toBe('Ola mundo');
    expect(tokens).toEqual(['Ola', ' mundo']);
  });

  it('still resolves as a plain AbortError when the caller explicitly cancels', async () => {
    const stream = sseStream(['data: {"choices":[{"delta":{"content":"oi"}}]}\n\ndata: [DONE]\n\n']);
    vi.stubGlobal('fetch', vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const signal = init?.signal as AbortSignal | undefined;
      if (signal?.aborted) {
        const err = new Error('aborted');
        err.name = 'AbortError';
        throw err;
      }
      return new Response(stream, { status: 200 });
    }));

    const controller = new AbortController();
    controller.abort();
    await expect(streamChat([{ role: 'user', content: 'oi' }], () => {}, { signal: controller.signal }))
      .rejects.toMatchObject({ name: 'AbortError' });
  });
});
