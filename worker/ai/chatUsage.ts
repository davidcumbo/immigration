/**
 * Reads a chat-completions stream as it is forwarded, then settles.
 * The client's read does not finish until `onDone` does, so the charge is in
 * before the page asks for the usage again.
 */

export interface ChatMeter {
  usage: { inputTokens: number; outputTokens: number } | null;
  answer: string;
}

const ANSWER_CAP = 4000;

export function noteChatSseLine(state: ChatMeter, line: string): void {
  const trimmed = line.trim();
  if (!trimmed.startsWith("data:")) return;
  const payload = trimmed.slice(5).trim();
  if (!payload || payload === "[DONE]") return;
  let body: { choices?: Array<{ delta?: { content?: unknown } }>; usage?: { prompt_tokens?: unknown; completion_tokens?: unknown } };
  try {
    body = JSON.parse(payload);
  } catch {
    return;
  }
  const delta = body.choices?.[0]?.delta?.content;
  if (typeof delta === "string" && state.answer.length < ANSWER_CAP) state.answer += delta;
  const input = Number(body.usage?.prompt_tokens);
  const output = Number(body.usage?.completion_tokens);
  if (Number.isFinite(input) && Number.isFinite(output)) {
    state.usage = { inputTokens: Math.max(0, Math.trunc(input)), outputTokens: Math.max(0, Math.trunc(output)) };
  }
}

export function meterChatBody(body: ReadableStream<Uint8Array>, onDone: (state: ChatMeter) => Promise<void>): ReadableStream<Uint8Array> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  const state: ChatMeter = { usage: null, answer: "" };
  let buffer = "";
  let finished = false;
  return new ReadableStream({
    async pull(controller) {
      try {
        const read = await reader.read();
        if (read.done) {
          if (!finished) {
            finished = true;
            if (buffer.trim()) noteChatSseLine(state, buffer);
            await onDone(state);
          }
          controller.close();
          return;
        }
        buffer += decoder.decode(read.value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) noteChatSseLine(state, line);
        controller.enqueue(read.value);
      } catch (error) {
        if (!finished) {
          finished = true;
          await onDone(state).catch(() => undefined);
        }
        controller.error(error);
      }
    },
    cancel(reason) {
      return reader.cancel(reason);
    },
  });
}
