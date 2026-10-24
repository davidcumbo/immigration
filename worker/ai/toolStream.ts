import { readProviderUsage } from "./turn";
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
 * OpenAI-style providers send a tool call in fragments keyed by `index`; some send it whole in
 * `message.tool_calls`. Both are read.
 */

/** No byte for this long before the model has shown its hand: the provider is stuck. */
export const TOOL_STREAM_IDLE_MS = 20_000;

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

/** One read, or the end of the wait. */
async function readOrIdle(reader: ReadableStreamDefaultReader<Uint8Array>, idleMs: number): Promise<ReadableStreamReadResult<Uint8Array> | "idle"> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      reader.read(),
      new Promise<"idle">((resolve) => { timer = setTimeout(() => resolve("idle"), idleMs); }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

export async function readToolStream(upstream: Response, options: { idleMs?: number } = {}): Promise<StreamedRound> {
  const idleMs = options.idleMs ?? TOOL_STREAM_IDLE_MS;
  if (!upstream.ok || !upstream.body) {
    try { await upstream.body?.cancel(); } catch { /* best effort */ }
    return { kind: "unavailable", reason: "refused" };
  }
  const reader = upstream.body.getReader();
  const decoder = new TextDecoder();
  const raw: Uint8Array[] = [];
  const pending = new Map<number, PendingCall>();
  let partial = "";
  let usage: ReturnType<typeof readProviderUsage> = null;
  let text = "";
  let answering = false;

  /** True when this line is the first visible text of an answer (no tool call came before it). */
  const inspect = (line: string): boolean => {
    const trimmed = line.trim();
    if (!trimmed.startsWith("data:")) return false;
    const payload = trimmed.slice(5).trim();
    if (!payload || payload === "[DONE]") return false;
    let parsed: any;
    try {
      parsed = JSON.parse(payload);
    } catch {
      return false;
    }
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

  /** What the member's answer reads from now on: what was read, then the rest of the stream. */
  const replay = (): Response => {
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        for (const chunk of raw) controller.enqueue(chunk);
      },
      async pull(controller) {
        try {
          const next = await reader.read();
          if (next.done) controller.close();
          else controller.enqueue(next.value);
        } catch (error) {
          controller.error(error);
        }
      },
      cancel(reason) {
        return reader.cancel(reason);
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
      partial += decoder.decode(next.value, { stream: true });
      const lines = partial.split("\n");
      partial = lines.pop() ?? "";
      for (const line of lines) {
        if (inspect(line)) {
          answering = true;
          break;
        }
      }
      if (answering) return { kind: "answer", upstream: replay() };
    }
    partial += decoder.decode();
    if (partial) {
      // The last line had no newline: it may be the answer's only text.
      if (inspect(partial)) return { kind: "answer", upstream: replay() };
    }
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
