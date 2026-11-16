import PremiumModelSdk from "@anthropic-ai/sdk";
import type { ModelMessage } from "./turn";

/**
 * The premium chat model as a provider of the journey chats, through its vendor's SDK.
 *
 * The rest of the turn (toolStream.ts, readUpstream in turn.ts) reads one stream shape: the
 * chat-completions SSE every Workers AI and AI Gateway provider sends. So this asks the model with
 * its Messages API and writes its answer back in that shape — text deltas as `delta.content`, each
 * finished tool call as one `delta.tool_calls` entry, the stop reason as `finish_reason`, and one
 * usage line at the end — and nothing downstream has to know which provider answered.
 *
 * A tool call is written only once its block has closed: a call cut by max_tokens never reaches the
 * executor. API errors come back as a Response with the provider's status (and Retry-After), so the
 * provider chain and the breaker treat this model exactly like any other provider.
 */

export const PREMIUM_CHAT_MODEL = "claude-haiku-5-5";
/** Above this many input tokens the whole request is priced at the long rate. */
export const PREMIUM_LONG_CONTEXT_TOKENS = 100_000;

const PREMIUM_VISION_TYPES = new Set(["image/jpeg", "image/png", "image/gif", "image/webp", "application/pdf"]);

export interface PremiumVisionRequest {
  system: string;
  prompt: string;
  mimeType: string;
  data: string;
  maxTokens: number;
}

export interface PremiumVisionAnswer {
  text: string;
  usage: { inputTokens: number; outputTokens: number } | null;
}

/** One non-streamed read of a photo or PDF. Null when this model cannot take the file or the call failed. */
export async function askPremiumVision(
  input: PremiumVisionRequest,
  deps: { apiKey: string; fetch?: typeof fetch; signal?: AbortSignal },
): Promise<PremiumVisionAnswer | null> {
  if (!PREMIUM_VISION_TYPES.has(input.mimeType) || !input.data) return null;
  const client = new PremiumModelSdk({ apiKey: deps.apiKey, authToken: null, maxRetries: 0, ...(deps.fetch ? { fetch: deps.fetch } : {}) });
  const file = input.mimeType === "application/pdf"
    ? { type: "document" as const, source: { type: "base64" as const, media_type: "application/pdf" as const, data: input.data } }
    : { type: "image" as const, source: { type: "base64" as const, media_type: input.mimeType as "image/jpeg" | "image/png" | "image/gif" | "image/webp", data: input.data } };
  try {
    const message = await client.messages.create({
      model: PREMIUM_CHAT_MODEL,
      max_tokens: input.maxTokens,
      system: input.system,
      messages: [{ role: "user", content: [{ type: "text", text: input.prompt }, file] }],
      output_config: { effort: "low" },
    }, { signal: deps.signal });
    const blocks = Array.isArray(message.content) ? message.content : [];
    const text = blocks.filter((block) => block.type === "text").map((block) => block.text).join("");
    if (!text.trim()) return null;
    const usage = message.usage;
    const inputTokens = usage.input_tokens + (usage.cache_creation_input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0);
    return { text, usage: { inputTokens, outputTokens: usage.output_tokens } };
  } catch (error) {
    if (error instanceof PremiumModelSdk.APIError) return null;
    throw error;
  }
}

interface ChainTool {
  function?: { name?: unknown; description?: unknown; parameters?: unknown };
}

export interface PremiumChatRequest {
  system: string;
  messages: PremiumModelSdk.MessageParam[];
  tools: PremiumModelSdk.Tool[];
}

/**
 * The chain's conversation as the premium chat model takes it: every system message joined into `system`, and the
 * user/assistant turns in order. The model needs the first turn to be the member's, so an opening the
 * assistant wrote is told in `system`. It refuses a last turn that is the assistant's own (prefill),
 * so a text it already showed in this answer (a continuation after tools) becomes a system message
 * at the very end, right after the member's question — told only in `system`, the model wrote the whole
 * answer again ("Obrigado, David…" twice, 2026-10-25).
 */
export function premiumChatRequest(conversation: ReadonlyArray<ModelMessage>, tools: ReadonlyArray<unknown> = []): PremiumChatRequest | null {
  const system: string[] = [];
  const turns: Array<{ role: "user" | "assistant"; content: string }> = [];
  for (const message of conversation) {
    if (!message.content) continue;
    if (message.role === "system") system.push(message.content);
    else if (message.role === "user" || message.role === "assistant") turns.push({ role: message.role, content: message.content });
  }
  const opening: string[] = [];
  while (turns.length > 0 && turns[0].role === "assistant") opening.push(turns.shift()!.content);
  const shown: string[] = [];
  while (turns.length > 0 && turns[turns.length - 1].role === "assistant") shown.unshift(turns.pop()!.content);
  if (turns.length === 0) return null;
  if (opening.length > 0) system.push(`A conversa começou com esta mensagem tua:\n«${opening.join("\n\n")}»`);
  const messages: PremiumModelSdk.MessageParam[] = [...turns];
  if (shown.length > 0) {
    messages.push({
      role: "system",
      content: `Nesta resposta já escreveste ao utilizador o texto abaixo, e as ferramentas que pediste depois dele já correram (os resultados estão nas instruções). Continua a resposta a partir da frase seguinte: não repitas, não reformules e não recomeces nada do que já está escrito.\n\n«${shown.join("\n\n")}»`,
    });
  }
  return {
    system: system.join("\n\n"),
    messages,
    tools: tools.flatMap((raw) => {
      const fn = (raw as ChainTool | null)?.function;
      if (!fn || typeof fn.name !== "string") return [];
      const schema = fn.parameters && typeof fn.parameters === "object" ? (fn.parameters as PremiumModelSdk.Tool.InputSchema) : { type: "object" as const };
      return [{ name: fn.name, description: typeof fn.description === "string" ? fn.description : "", input_schema: schema, eager_input_streaming: true }];
    }),
  };
}

const FINISH: Record<string, string> = { end_turn: "stop", stop_sequence: "stop", max_tokens: "length", tool_use: "tool_calls", refusal: "stop", pause_turn: "stop" };

/**
 * One streamed call to the premium chat model. Resolves when the model accepted the request (its stream then starts at
 * once); an API error resolves to an empty Response with its status; a network failure throws.
 */
export async function streamPremiumChat(
  input: { conversation: ReadonlyArray<ModelMessage>; tools?: ReadonlyArray<unknown>; maxTokens: number; signal?: AbortSignal },
  deps: { apiKey: string; fetch?: typeof fetch },
): Promise<Response> {
  const request = premiumChatRequest(input.conversation, input.tools);
  if (!request) return new Response(null, { status: 400 });
  // Only the Worker's own key: no credential the SDK could pick up from the environment instead.
  const client = new PremiumModelSdk({ apiKey: deps.apiKey, authToken: null, maxRetries: 0, ...(deps.fetch ? { fetch: deps.fetch } : {}) });
  let stream: AsyncIterable<PremiumModelSdk.MessageStreamEvent> & { controller: AbortController };
  try {
    stream = await client.messages.create({
      model: PREMIUM_CHAT_MODEL,
      max_tokens: input.maxTokens,
      system: request.system,
      messages: request.messages,
      ...(request.tools.length > 0 ? { tools: request.tools, tool_choice: { type: "auto" as const } } : {}),
      // A chat answer: "low" keeps the hidden thinking short, so the first word comes quickly.
      output_config: { effort: "low" },
      stream: true,
    }, { signal: input.signal });
  } catch (error) {
    if (error instanceof PremiumModelSdk.APIError && typeof error.status === "number") {
      const retryAfter = error.headers?.get("retry-after");
      return new Response(null, { status: error.status, headers: retryAfter ? { "Retry-After": retryAfter } : {} });
    }
    throw error;
  }

  const encoder = new TextEncoder();
  const data = (value: unknown) => encoder.encode(`data: ${JSON.stringify(value)}\n\n`);
  const tools = new Map<number, { id: string; name: string; json: string; position: number }>();
  let toolCount = 0;
  let inputTokens = 0;
  let outputTokens = 0;
  let stopReason: string | null = null;
  const events = stream[Symbol.asyncIterator]();

  /** The SSE lines one model event becomes (none for most). */
  const translate = (event: PremiumModelSdk.MessageStreamEvent): Uint8Array[] => {
    switch (event.type) {
      case "message_start": {
        const usage = event.message.usage;
        inputTokens = usage.input_tokens + (usage.cache_creation_input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0);
        outputTokens = usage.output_tokens;
        return [encoder.encode(": premium-chat\n\n")];
      }
      case "content_block_start":
        if (event.content_block.type === "tool_use") {
          tools.set(event.index, { id: event.content_block.id, name: event.content_block.name, json: "", position: toolCount });
          toolCount += 1;
        }
        return [];
      case "content_block_delta":
        if (event.delta.type === "text_delta") return [data({ choices: [{ index: 0, delta: { content: event.delta.text } }] })];
        if (event.delta.type === "input_json_delta") {
          const tool = tools.get(event.index);
          if (tool) tool.json += event.delta.partial_json;
        }
        return [];
      case "content_block_stop": {
        const tool = tools.get(event.index);
        if (!tool) return [];
        tools.delete(event.index);
        return [data({ choices: [{ index: 0, delta: { tool_calls: [{ index: tool.position, id: tool.id, type: "function", function: { name: tool.name, arguments: tool.json || "{}" } }] } }] })];
      }
      case "message_delta":
        stopReason = event.delta.stop_reason ?? stopReason;
        outputTokens = event.usage.output_tokens;
        return [];
      case "message_stop":
        if (stopReason === "refusal") console.warn(JSON.stringify({ event: "ai_premium_chat_refusal" }));
        return [
          data({ choices: [{ index: 0, delta: {}, finish_reason: FINISH[stopReason ?? "end_turn"] ?? "stop" }] }),
          data({ choices: [], usage: { prompt_tokens: inputTokens, completion_tokens: outputTokens } }),
          encoder.encode("data: [DONE]\n\n"),
        ];
      default:
        return [];
    }
  };

  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        while (true) {
          const next = await events.next();
          if (next.done) {
            controller.close();
            return;
          }
          const lines = translate(next.value);
          if (lines.length > 0) {
            for (const line of lines) controller.enqueue(line);
            return;
          }
        }
      } catch (error) {
        controller.error(error);
      }
    },
    cancel() {
      stream.controller.abort();
    },
  });
  return new Response(body, { status: 200, headers: { "Content-Type": "text/event-stream" } });
}
