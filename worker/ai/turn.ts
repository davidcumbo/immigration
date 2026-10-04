import {
  DISCOVERY_PROMPT_VERSION,
  buildDiscoveryFastSystemPrompt,
  formatBrainInstructions,
  getDiscoveryOpening,
  isDiscoveryCatalogRelevant,
  type DiscoveryCatalog,
} from "../../src/lib/panfiloDiscovery";
import type { TurnHistoryMessage, TurnStartResult } from "./assistant";
import type { DiscoveryState, LegacyMessage } from "./journeyContext";
import { withServerSafetyRules } from "./safety";
import type {
  BeginTurnInput,
  BeginTurnResult,
  ReleaseTurnResult,
  SettleTurnInput,
  SettleTurnResult,
  TurnLimit,
} from "./usage";

/**
 * One v2 turn of a journey Panfilo.ai chat, end to end (POST /api/ai/turn).
 *
 * The browser sends only the new message. Everything else is the server's: the history comes
 * from the user's Durable Object, the system prompt is built here from the profile, documents
 * and brain read as the user, and the money is reserved before the model runs and settled
 * from the provider's own token counts when it ends.
 *
 *   1. object: take the per-user lock, read the conversation (importing the pre-v2 history
 *      first, once) — in parallel with the journey reads
 *   2. Postgres: reserve the most this turn can cost (plan first, then credits)
 *   3. model: GLM-4.7-Flash or Llama 3.2 by the same tiering as /api/chat, with its fallbacks
 *   4. stream our own small SSE protocol to the browser:
 *        {"type":"start",conversationId,userMessageId,assistantMessageId}
 *        {"type":"delta","text":…}            (one per content chunk)
 *        {"type":"done",…ids,usage}           (after settling and storing)
 *        {"type":"error","code":"empty"|"interrupted",message}
 *   5. settle, and store the question with the answer in one write; or, when there is no
 *      answer, release the lock and store nothing, so a retry never duplicates the question.
 *
 * If the browser goes away mid-answer, the model call is cancelled (nothing more is
 * generated or billed), what was produced is settled, and nothing is stored — the same
 * outcome the page had before v2, minus the tokens it kept spending.
 */

export const TURN_LOCK_TTL_MS = 120_000;
export const TURN_MAX_OUTPUT_TOKENS = 1536;
/** Enough to see the whole conversation: the one-time understanding check may be early on. */
const DISCOVERY_HISTORY_LIMIT = 200;
/** The reservation over-estimates the prompt; the settlement estimate (when the provider sent no usage) does not. */
const RESERVE_CHARS_PER_TOKEN = 3;
const SETTLE_CHARS_PER_TOKEN = 4;
/**
 * Only visible text is forwarded, so while GLM reasons silently the browser would see no
 * bytes and its stall timer (20 s) could fire. A comment line at most this often, sent only
 * while the provider is still producing, keeps a working answer alive and a dead one dead.
 */
const KEEPALIVE_INTERVAL_MS = 5_000;

const MESSAGES = Object.freeze({
  unavailable: "O assistente de IA está temporariamente indisponível.",
  upstream: "O assistente de IA está temporariamente indisponível. Tenta novamente em instantes.",
  busy: "Já há uma resposta a ser escrita. Espera que termine e tenta de novo.",
  invalid: "Mensagem inválida.",
  session: "Sessão inválida ou expirada.",
  interrupted: "A resposta foi interrompida. Tenta novamente.",
  empty: "Sem resposta válida do assistente.",
});

export type TurnAssistantId = "discovery";

export function isTurnAssistant(value: unknown): value is TurnAssistantId {
  return value === "discovery";
}

export type ChatTier = "fast" | "reasoning";

export interface ModelMessage {
  role: string;
  content: string;
}

export interface TurnModelCall {
  upstream: Response | null;
  stage: string;
  /** The model that actually answered (a fallback may replace the reserved one). */
  modelId: string;
}

export type AssistantObjectCall = (
  op: string,
  init?: { method?: "GET" | "POST"; params?: Record<string, string>; body?: unknown },
) => Promise<Response>;

export interface TurnInput {
  assistant: TurnAssistantId;
  /** The user's message, already normalised and bounded for storage. */
  message: string;
  language: string;
  /** Appended to the last user message for the model only; never stored. */
  dateContext: string;
}

export interface TurnDeps {
  assistant: AssistantObjectCall;
  loadState: () => Promise<DiscoveryState | null>;
  loadCatalog: () => Promise<DiscoveryCatalog | null>;
  loadLegacy: () => Promise<LegacyMessage[] | null>;
  logBrainUsage: (brain: DiscoveryState["brain"]) => Promise<void>;
  usage: {
    begin: (input: BeginTurnInput) => Promise<BeginTurnResult>;
    settle: (input: SettleTurnInput) => Promise<SettleTurnResult>;
    release: (reservationId: string, reason: string) => Promise<ReleaseTurnResult>;
  };
  models: Record<ChatTier, string>;
  callModel: (input: { tier: ChatTier; conversation: ModelMessage[]; maxTokens: number }) => Promise<TurnModelCall>;
  classifyTier: (messages: TurnHistoryMessage[], system: string) => ChatTier;
  /** The chat route's own history budget (message count, per-message and total characters). */
  boundHistory: (messages: TurnHistoryMessage[]) => TurnHistoryMessage[];
  limitResponse: (limit: TurnLimit) => Response;
  error: (status: number, message: string, headers?: Record<string, string>) => Response;
  sseHeaders: Record<string, string>;
  encodeUsage: (usage: unknown) => string;
  complianceMessage: string;
  waitUntil: (promise: Promise<unknown>) => void;
}

interface ProviderUsage {
  inputTokens: number;
  outputTokens: number;
}

/**
 * Token counts from an OpenAI-compatible usage object. Providers disagree on whether hidden
 * reasoning tokens are inside completion_tokens; when total_tokens says there were more, the
 * difference is billed as output too.
 */
export function readProviderUsage(raw: unknown): ProviderUsage | null {
  if (!raw || typeof raw !== "object") return null;
  const usage = raw as Record<string, unknown>;
  const prompt = Number(usage.prompt_tokens);
  const completion = Number(usage.completion_tokens);
  if (!Number.isFinite(prompt) || prompt < 0 || !Number.isFinite(completion) || completion < 0) return null;
  const total = Number(usage.total_tokens);
  const output = Number.isFinite(total) && total > prompt + completion ? total - prompt : completion;
  return { inputTokens: Math.trunc(prompt), outputTokens: Math.trunc(output) };
}

/**
 * Reads the provider's OpenAI-compatible SSE: hands every content delta to `onDelta`, keeps
 * the last usage object seen, and calls `onActivity` for every chunk the provider sends.
 * `ended` is false when the stream broke or was cancelled.
 */
export async function readUpstream(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  onDelta: (text: string) => Promise<void>,
  cancelled: () => boolean,
  onActivity: () => Promise<void> = async () => {},
): Promise<{ text: string; usage: ProviderUsage | null; ended: boolean }> {
  const decoder = new TextDecoder();
  let buffer = "";
  let text = "";
  let usage: ProviderUsage | null = null;

  const consume = async (line: string) => {
    const trimmed = line.trim();
    if (!trimmed.startsWith("data:")) return;
    const payload = trimmed.slice(5).trim();
    if (!payload || payload === "[DONE]") return;
    let parsed: any;
    try {
      parsed = JSON.parse(payload);
    } catch {
      return;
    }
    const delta = parsed?.choices?.[0]?.delta?.content;
    if (typeof delta === "string" && delta !== "") {
      text += delta;
      await onDelta(delta);
    }
    usage = readProviderUsage(parsed?.usage) ?? usage;
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      await onActivity();
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) await consume(line);
    }
    buffer += decoder.decode();
    if (buffer) await consume(buffer);
    return { text, usage, ended: !cancelled() };
  } catch {
    return { text, usage, ended: false };
  }
}

/**
 * Copies the conversation the page stored before v2 into the user's object, once. False when
 * the old history could not be read completely — then nothing is marked as imported.
 */
export async function ensureLegacyImported(deps: Pick<TurnDeps, "assistant" | "loadLegacy">): Promise<boolean> {
  const messages = await deps.loadLegacy();
  if (!messages) return false;
  try {
    const response = await deps.assistant("/conversation/import", { method: "POST", body: { kind: "discovery", messages } });
    return response.ok;
  } catch {
    return false;
  }
}

async function startInObject(deps: TurnDeps, turnId: string, opening: string): Promise<TurnStartResult | null> {
  try {
    const response = await deps.assistant("/turn/begin", {
      method: "POST",
      body: {
        kind: "discovery",
        turnId,
        ttlMs: TURN_LOCK_TTL_MS,
        historyLimit: DISCOVERY_HISTORY_LIMIT,
        opening,
        legacy: true,
      },
    });
    if (response.status !== 200 && response.status !== 409) return null;
    return (await response.json()) as TurnStartResult;
  } catch {
    return null;
  }
}

async function abortInObject(deps: TurnDeps, turnId: string): Promise<void> {
  try {
    await deps.assistant("/turn/abort", { method: "POST", body: { turnId } });
  } catch {
    // The lock expires on its own after TURN_LOCK_TTL_MS.
  }
}

async function discard(response: Response): Promise<void> {
  try {
    await response.body?.cancel();
  } catch {
    // Best effort; a provider error body is never read or logged.
  }
}

function reservationError(result: Exclude<BeginTurnResult, { ok: true }>, deps: TurnDeps): Response {
  switch (result.kind) {
    case "limit":
      return deps.limitResponse(result.limit);
    case "compliance":
      return deps.error(423, deps.complianceMessage);
    case "auth":
      return deps.error(401, MESSAGES.session);
    default:
      // "invalid" here means a misconfiguration (model unpriced or inactive), not the user's fault.
      console.error(JSON.stringify({ event: "ai_turn_reservation_refused", kind: result.kind }));
      return deps.error(503, MESSAGES.unavailable);
  }
}

export async function runAssistantTurn(input: TurnInput, deps: TurnDeps): Promise<Response> {
  const turnId = crypto.randomUUID();
  const opening = getDiscoveryOpening(input.language);
  const statePromise = deps.loadState();

  // 1. The lock and the history (after a one-time import of the pre-v2 conversation).
  let start = await startInObject(deps, turnId, opening);
  if (start?.status === "needs_import") {
    start = (await ensureLegacyImported(deps)) ? await startInObject(deps, turnId, opening) : null;
  }
  if (!start || start.status === "needs_import") {
    void statePromise.catch(() => {});
    return deps.error(503, MESSAGES.unavailable);
  }
  if (start.status === "busy") {
    void statePromise.catch(() => {});
    return deps.error(409, MESSAGES.busy, { "Retry-After": String(Math.max(1, Math.ceil(start.retryAfterMs / 1000))) });
  }

  // The lock is held from here on: every early exit releases it.
  const releaseLock = () => deps.waitUntil(abortInObject(deps, turnId));
  const conversationId = start.conversationId;

  const state = await statePromise;
  if (!state) {
    releaseLock();
    return deps.error(503, MESSAGES.unavailable);
  }

  const conversation: TurnHistoryMessage[] = [...start.history, { role: "user", content: input.message }];
  const catalog = isDiscoveryCatalogRelevant(conversation, state.profile) ? await deps.loadCatalog() : null;
  const system = buildDiscoveryFastSystemPrompt({
    language: input.language,
    conversation,
    profile: state.profile,
    documents: state.documents,
    catalog,
    brainInstructions: formatBrainInstructions(state.brain),
  });
  deps.waitUntil(deps.logBrainUsage(state.brain));

  const bounded = deps.boundHistory(conversation);
  if (bounded.length === 0 || bounded[bounded.length - 1].role !== "user") {
    releaseLock();
    return deps.error(400, MESSAGES.invalid);
  }
  const lastIndex = bounded.length - 1;
  const modelConversation: ModelMessage[] = [
    { role: "system", content: withServerSafetyRules(system) },
    ...bounded.map((message, index) =>
      index === lastIndex ? { role: message.role, content: message.content + input.dateContext } : message,
    ),
  ];
  const promptChars = modelConversation.reduce((sum, message) => sum + message.content.length, 0);
  const tier = deps.classifyTier(bounded, system);

  // 2. Reserve the most this turn can cost.
  const reservation = await deps.usage.begin({
    feature: "glm_chat",
    modelId: deps.models[tier],
    estimatedInputTokens: Math.ceil(promptChars / RESERVE_CHARS_PER_TOKEN),
    maxOutputTokens: TURN_MAX_OUTPUT_TOKENS,
  });
  if (!reservation.ok) {
    releaseLock();
    return reservationError(reservation, deps);
  }
  const reservationId = reservation.reservationId;

  // 3. The model.
  let call: TurnModelCall;
  try {
    call = await deps.callModel({ tier, conversation: modelConversation, maxTokens: TURN_MAX_OUTPUT_TOKENS });
  } catch {
    call = { upstream: null, stage: "exception", modelId: deps.models[tier] };
  }
  if (!call.upstream || !call.upstream.ok || !call.upstream.body) {
    if (call.upstream) await discard(call.upstream);
    console.error(JSON.stringify({ event: "ai_turn_upstream_unavailable", stage: call.stage, status: call.upstream?.status ?? 0 }));
    deps.waitUntil(deps.usage.release(reservationId, "O modelo não respondeu"));
    releaseLock();
    return deps.error(502, MESSAGES.upstream);
  }
  console.log(JSON.stringify({ event: "ai_turn_served", assistant: input.assistant, stage: call.stage, tier }));

  // 4–5. Stream, then settle and store (or release).
  const ids = { conversationId, userMessageId: crypto.randomUUID(), assistantMessageId: crypto.randomUUID() };
  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
  const upstreamReader = call.upstream.body.getReader();
  const modelId = call.modelId;

  const pipeline = (async () => {
    const writer = writable.getWriter();
    const encoder = new TextEncoder();
    let clientGone = false;
    const stopUpstream = () => {
      if (clientGone) return;
      clientGone = true;
      upstreamReader.cancel().catch(() => {});
    };
    writer.closed.catch(stopUpstream);
    const send = async (event: Record<string, unknown>) => {
      if (clientGone) return;
      try {
        await writer.write(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
      } catch {
        stopUpstream();
      }
    };

    let lastWrite = Date.now();
    const sendDelta = async (text: string) => {
      lastWrite = Date.now();
      await send({ type: "delta", text });
    };
    const keepAlive = async () => {
      if (clientGone || Date.now() - lastWrite < KEEPALIVE_INTERVAL_MS) return;
      lastWrite = Date.now();
      try {
        await writer.write(encoder.encode(": keep-alive\n\n"));
      } catch {
        stopUpstream();
      }
    };

    await send({ type: "start", ...ids });
    const result = await readUpstream(upstreamReader, sendDelta, () => clientGone, keepAlive);
    const answered = result.ended && result.text.trim().length > 0;
    const tokens = result.usage ?? {
      inputTokens: Math.ceil(promptChars / SETTLE_CHARS_PER_TOKEN),
      outputTokens: Math.ceil(result.text.length / SETTLE_CHARS_PER_TOKEN),
    };

    const settling = deps.usage.settle({
      reservationId,
      inputTokens: tokens.inputTokens,
      outputTokens: tokens.outputTokens,
      modelId,
      tokensEstimated: !result.usage,
      promptVersion: DISCOVERY_PROMPT_VERSION,
    });
    const storing = answered
      ? deps.assistant("/turn/finish", {
          method: "POST",
          body: {
            turnId,
            conversationId,
            user: { id: ids.userMessageId, content: input.message },
            assistant: {
              id: ids.assistantMessageId,
              content: result.text,
              model: modelId,
              promptVersion: DISCOVERY_PROMPT_VERSION,
              inputTokens: tokens.inputTokens,
              outputTokens: tokens.outputTokens,
              reservationId,
            },
          },
        }).then((response) => {
          if (!response.ok) console.error(JSON.stringify({ event: "ai_turn_store_failed", status: response.status }));
        }).catch(() => console.error(JSON.stringify({ event: "ai_turn_store_failed", status: 0 })))
      : abortInObject(deps, turnId);
    const [settled] = await Promise.all([settling, storing]);

    if (answered) {
      await send({ type: "done", ...ids, usage: settled.ok ? settled.usage : null });
    } else {
      const code = result.ended ? "empty" : "interrupted";
      console.warn(JSON.stringify({ event: "ai_turn_unanswered", code, clientGone }));
      await send({ type: "error", code, message: code === "empty" ? MESSAGES.empty : MESSAGES.interrupted });
    }
    try {
      await writer.close();
    } catch {
      // The browser already went away.
    }
  })();
  deps.waitUntil(pipeline);

  return new Response(readable, {
    headers: { ...deps.sseHeaders, "X-AI-Usage-Status": deps.encodeUsage(reservation.usage) },
  });
}
