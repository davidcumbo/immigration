/**
 * One generation answer read as it is written (streamGenerateContent, server-sent events), for POST /api/generate.
 *
 * A long answer — the interview preparation runs to six to eleven thousand characters — takes longer than any
 * single timeout on the whole answer would allow. Measured 2026-10-31 on production: with 25 s for the whole
 * answer, half of the interview preparations failed (both models cut mid-answer, status 0) and the page said
 * «Não foi possível gerar o conteúdo». Here the clocks are for the first words and for each pause, under one
 * overall deadline the caller sets: while the model is writing, the Worker waits — and an answer half written is
 * never thrown away to start again on another model.
 */

export interface StreamClocks {
  /** Silence allowed before the first words. */
  firstByteMs: number;
  /** Silence allowed between two pieces of the answer. */
  idleMs: number;
  /** Epoch ms past which nothing more is awaited, whatever the model is doing. */
  deadline: number;
}

/** A failed call, with the HTTP status that decides whether the next model is tried (0: a timeout or the network). */
export class GenerationStreamError extends Error {
  readonly status: number;
  constructor(status: number) {
    super("GENERATION_UPSTREAM_ERROR");
    this.status = status;
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

export interface GenerationUsage {
  inputTokens: number;
  outputTokens: number;
}

/** The text pieces and the finish signal one streamed chunk carries; `blocked` when the prompt itself was refused. */
function readChunk(chunk: unknown): { text: string; finished: boolean; blocked: boolean; usage: GenerationUsage | null } {
  if (!isRecord(chunk)) return { text: "", finished: false, blocked: false, usage: null };
  const usage = readUsage(chunk.usageMetadata);
  const feedback = chunk.promptFeedback;
  if (isRecord(feedback) && typeof feedback.blockReason === "string") return { text: "", finished: true, blocked: true, usage };
  const candidate = Array.isArray(chunk.candidates) && isRecord(chunk.candidates[0]) ? chunk.candidates[0] : null;
  if (!candidate) return { text: "", finished: false, blocked: false, usage };
  const content = isRecord(candidate.content) ? candidate.content : null;
  const parts = content && Array.isArray(content.parts) ? content.parts : [];
  // Thought summaries, when a model sends them, are not the answer.
  const text = parts.map((part) => (isRecord(part) && part.thought !== true && typeof part.text === "string" ? part.text : "")).join("");
  return { text, finished: typeof candidate.finishReason === "string", blocked: false, usage };
}

function readUsage(value: unknown): GenerationUsage | null {
  if (!isRecord(value)) return null;
  const input = Number(value.promptTokenCount);
  const output = Number(value.candidatesTokenCount ?? 0) + Number(value.thoughtsTokenCount ?? 0);
  if (!Number.isFinite(input) || !Number.isFinite(output)) return null;
  return { inputTokens: Math.max(0, Math.trunc(input)), outputTokens: Math.max(0, Math.trunc(output)) };
}

/**
 * The whole answer of one streamed call. Throws GenerationStreamError: the HTTP status of a refusal; 0 when the first
 * words, a pause or the deadline ran out, the network failed, or the stream ended without the model finishing.
 */
export async function callGenerationStreamed(url: string, init: RequestInit, clocks: StreamClocks, now: () => number = Date.now): Promise<{ text: string; usage: GenerationUsage | null }> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const arm = (ms: number) => {
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(() => controller.abort(), Math.max(0, Math.min(ms, clocks.deadline - now())));
  };
  arm(clocks.firstByteMs);
  try {
    let response: Response;
    try {
      response = await fetch(url, { ...init, signal: controller.signal });
    } catch {
      throw new GenerationStreamError(0);
    }
    if (!response.ok || !response.body) {
      await response.body?.cancel().catch(() => undefined);
      throw new GenerationStreamError(response.ok ? 0 : response.status);
    }
    const reader = response.body.getReader();
    // A clock that runs out ends the read itself, whether or not the runtime ties the body to the signal.
    controller.signal.addEventListener("abort", () => {
      reader.cancel().catch(() => undefined);
    }, { once: true });
    const decoder = new TextDecoder();
    let buffer = "";
    let text = "";
    let finished = false;
    let usage: GenerationUsage | null = null;
    for (;;) {
      let read: ReadableStreamReadResult<Uint8Array>;
      try {
        read = await reader.read();
      } catch {
        throw new GenerationStreamError(0);
      }
      if (read.done) break;
      buffer += decoder.decode(read.value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const raw of lines) {
        const line = raw.trim();
        if (!line.startsWith("data:")) continue;
        let chunk: unknown;
        try {
          chunk = JSON.parse(line.slice(5).trim());
        } catch {
          continue;
        }
        const piece = readChunk(chunk);
        if (piece.blocked) throw new GenerationStreamError(400);
        text += piece.text;
        finished = finished || piece.finished;
        if (piece.usage) usage = piece.usage;
      }
      // Every byte that arrives — the first words or the next ones — restarts the pause clock.
      arm(clocks.idleMs);
    }
    if (!finished) throw new GenerationStreamError(0);
    return { text, usage };
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}
