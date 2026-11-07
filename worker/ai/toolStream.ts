import { SETTLE_CHARS_PER_TOKEN, readOrIdle, readProviderUsage } from "./turn";
import type { ModelToolCall, StreamedRound } from "./toolTurn";

/**
 * Reads the start of a model's STREAMED answer to a prompt that carries the tool list, to see what
 * the model chose — and, when it chose to write, hands the stream on untouched.
 *
 * WHY. A tool-aware turn used to begin with a plain (non-streaming) call: the member waited for
 * the whole answer, then saw it appear at once. The panel chat is the discovery chat, which has
 * always written its answers token by token, and almost every turn there needs no tool. So the
 * first call is streamed with the tools offered, and this decides what it is as soon as the model
 * shows its hand:
 *   - the first visible text arrives: the model answers. Everything read so far is replayed
 *     byte for byte in front of the rest of the stream, and the caller streams that to the member
 *     — one call, the same speed as before the tools existed;
 *   - tool calls arrive first: the stream is read to its end (they are short), the calls are
 *     reassembled and handed back for the executor — nothing was shown to the member;
 *   - neither arrives (the stream ends, or goes silent): the caller falls back to plain rounds.
 *
 * Hidden reasoning deltas, role-only deltas and comments are neither: they are waited through.
 * Chat-completions providers send a tool call in fragments keyed by `index`; some send it whole in
 * `message.tool_calls`. Both are read.
 *
 * TEXT, THEN A TOOL. A model often says what it is about to do ("Vou ver os horários livres") and
 * only then asks for the tool. That text is already the member's, so the stream keeps going to
 * them — but it is still read: when it ends with tool calls, `continueAfter` runs them and the
 * answer that follows is joined to the same stream. Without it the turn ended on the promise and
 * the tool never ran (2026-10-24, a member asking Panfilo to book a session).
 */

/** No byte for this long before the model has shown its hand: the provider is stuck. */
export const TOOL_STREAM_IDLE_MS = 20_000;
/** While the tools a late call asked for run, the stream still says it is alive this often. */
export const CONTINUATION_KEEPALIVE_MS = 5_000;

/** Runs the calls a stream asked for after its text, and returns the answer that follows — or null. */
export type ContinueAfter = (input: { calls: ModelToolCall[]; text: string }) => Promise<Response | null>;

interface PendingCall {
  id: string;
  name: string;
  args: string;
}

function mergeFragments(into: Map<number, PendingCall>, fragments: unknown[]): void {
  fragments.forEach((raw, position) => {
    if (!raw || typeof raw !== "object") return;
    const fragment = raw as { index?: unknown; id?: unknown; function?: { name?: unknown; arguments?: unknown } };
    const index = typeof fragment.index === "number" ? fragment.index : position;
    const entry = into.get(index) ?? { id: "", name: "", args: "" };
    if (typeof fragment.id === "string" && fragment.id) entry.id = fragment.id;
    if (typeof fragment.function?.name === "string" && !entry.name) entry.name = fragment.function.name;
    const args = fragment.function?.arguments;
    if (typeof args === "string") entry.args += args;
    else if (args && typeof args === "object") entry.args = JSON.stringify(args);
    into.set(index, entry);
  });
}

function callsOf(pending: Map<number, PendingCall>): ModelToolCall[] {
  return [...pending.entries()]
    .sort(([a], [b]) => a - b)
    .flatMap(([, entry]) => (entry.name ? [{ id: entry.id || crypto.randomUUID(), name: entry.name, arguments: entry.args }] : []));
}

type Usage = ReturnType<typeof readProviderUsage>;

/** The SSE data lines of a stream, as they arrive in chunks that may cut a line in two. */
function lineReader(onLine: (line: string) => void): { push: (chunk: Uint8Array) => void; end: () => void } {
  const decoder = new TextDecoder();
  let partial = "";
  return {
    push: (chunk) => {
      partial += decoder.decode(chunk, { stream: true });
      const lines = partial.split("\n");
      partial = lines.pop() ?? "";
      for (const line of lines) onLine(line);
    },
    end: () => {
      partial += decoder.decode();
      if (partial) onLine(partial);
      partial = "";
    },
  };
}

function parseData(line: string): any {
  const trimmed = line.trim();
  if (!trimmed.startsWith("data:")) return null;
  const payload = trimmed.slice(5).trim();
  if (!payload || payload === "[DONE]") return null;
  try {
    return JSON.parse(payload);
  } catch {
    return null;
  }
}

/**
 * What the two calls of a joined answer cost together. A side that reported no usage is estimated —
 * it read about the prompt the other side read, and wrote its own text — so neither is ever free.
 * Neither reported: null, and the turn estimates the whole answer itself.
 */
function joinedUsage(first: Usage, firstText: string, second: Usage, secondText: string): Usage {
  if (!first && !second) return null;
  const estimate = (known: NonNullable<Usage>, text: string) => ({ inputTokens: known.inputTokens, outputTokens: Math.ceil(text.length / SETTLE_CHARS_PER_TOKEN) });
  const a = first ?? estimate(second!, firstText);
  const b = second ?? estimate(first!, secondText);
  return { inputTokens: a.inputTokens + b.inputTokens, outputTokens: a.outputTokens + b.outputTokens };
}

const encoder = new TextEncoder();
const sseData = (value: unknown) => encoder.encode(`data: ${JSON.stringify(value)}\n\n`);

export async function readToolStream(
  upstream: Response,
  options: { idleMs?: number; continueAfter?: ContinueAfter; keepAliveMs?: number } = {},
): Promise<StreamedRound> {
  const idleMs = options.idleMs ?? TOOL_STREAM_IDLE_MS;
  if (!upstream.ok || !upstream.body) {
    try { await upstream.body?.cancel(); } catch { /* best effort */ }
    return { kind: "unavailable", reason: "refused" };
  }
  const reader = upstream.body.getReader();
  const raw: Uint8Array[] = [];
  const pending = new Map<number, PendingCall>();
  let usage: Usage = null;
  let text = "";
  let answering = false;

  /** Reads one line; true when it is the first visible text of an answer (no tool call came before it). */
  const inspect = (line: string): boolean => {
    const parsed = parseData(line);
    if (!parsed) return false;
    usage = readProviderUsage(parsed?.usage) ?? usage;
    const choice = parsed?.choices?.[0];
    const part = choice?.delta ?? choice?.message;
    if (Array.isArray(part?.tool_calls)) mergeFragments(pending, part.tool_calls);
    const content = part?.content;
    if (typeof content === "string" && content !== "") {
      text += content;
      // A model that has asked for a tool is not answering, whatever else it wrote beside the call.
      return pending.size === 0;
    }
    return false;
  };
  const lines = lineReader((line) => {
    if (inspect(line)) answering = true;
  });

  /**
   * What the member's answer reads from now on: what was read, then the rest of the stream, byte for
   * byte — still read, so tool calls that come after the text are run (`continueAfter`) and their
   * answer follows in the same stream. Usage: the stream's own and the continuation's are summed into
   * one last usage line, the one the turn settles (it keeps the last it sees).
   */
  const replay = (): Response => {
    let source = reader;
    let continued = false;
    let continuationUsage: Usage = null;
    let continuationText = "";
    const continuationLines = lineReader((line) => {
      const parsed = parseData(line);
      continuationUsage = readProviderUsage(parsed?.usage) ?? continuationUsage;
      const choice = parsed?.choices?.[0];
      const content = (choice?.delta ?? choice?.message)?.content;
      if (typeof content === "string") continuationText += content;
    });
    const continueStream = async (controller: ReadableStreamDefaultController<Uint8Array>): Promise<boolean> => {
      const calls = callsOf(pending);
      if (calls.length === 0 || !options.continueAfter) return false;
      // The member's page says Panfilo is still working while the tools run (readUpstream: `working`),
      // instead of a text that stopped for seconds with no sign of life.
      controller.enqueue(sseData({ choices: [], working: true }));
      const keepAlive = setInterval(() => {
        try { controller.enqueue(encoder.encode(": keep-alive\n\n")); } catch { /* closed */ }
      }, options.keepAliveMs ?? CONTINUATION_KEEPALIVE_MS);
      let next: Response | null = null;
      try {
        next = await options.continueAfter({ calls, text });
      } catch {
        next = null;
      } finally {
        clearInterval(keepAlive);
      }
      if (!next?.ok || !next.body) {
        try { await next?.body?.cancel(); } catch { /* best effort */ }
        // Nothing follows the tools: the page stops saying Panfilo is still working.
        controller.enqueue(sseData({ choices: [], working: false }));
        return false;
      }
      if (text.trim()) controller.enqueue(sseData({ choices: [{ delta: { content: "\n\n" } }] }));
      source = next.body.getReader();
      continued = true;
      return true;
    };
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        for (const chunk of raw) controller.enqueue(chunk);
      },
      async pull(controller) {
        try {
          const next = await source.read();
          if (!next.done) {
            if (continued) continuationLines.push(next.value);
            else lines.push(next.value);
            controller.enqueue(next.value);
            return;
          }
          if (!continued) {
            lines.end();
            if (await continueStream(controller)) return;
          } else {
            continuationLines.end();
            // A continuation that wrote nothing: the page stops saying Panfilo is still working.
            if (!continuationText.trim()) controller.enqueue(sseData({ choices: [], working: false }));
            const total = joinedUsage(usage, text, continuationUsage, continuationText);
            if (total) controller.enqueue(sseData({ choices: [], usage: { prompt_tokens: total.inputTokens, completion_tokens: total.outputTokens } }));
          }
          controller.close();
        } catch (error) {
          controller.error(error);
        }
      },
      cancel(reason) {
        return source.cancel(reason);
      },
    });
    return new Response(body, { status: upstream.status, statusText: upstream.statusText, headers: upstream.headers });
  };

  try {
    while (true) {
      const next = await readOrIdle(reader, idleMs);
      if (next === "idle") {
        await reader.cancel().catch(() => {});
        return { kind: "unavailable", reason: "outage" };
      }
      if (next.done) break;
      raw.push(next.value);
      lines.push(next.value);
      if (answering) return { kind: "answer", upstream: replay() };
    }
    // The last line had no newline: it may be the answer's only text.
    lines.end();
    if (answering) return { kind: "answer", upstream: replay() };
  } catch {
    await reader.cancel().catch(() => {});
    return { kind: "unavailable", reason: "outage" };
  }

  const calls = callsOf(pending);
  // The whole stream was read. With text and no call, it is an answer too (a provider that sent it
  // in one piece); with calls, they are the round; with neither, an empty round.
  if (calls.length === 0 && text.trim()) return { kind: "answer", upstream: replay() };
  return { kind: "round", round: { ok: true, calls, text: text.trim() ? text : null, usage } };
}
