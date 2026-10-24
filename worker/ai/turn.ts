import {
  DISCOVERY_PROMPT_VERSION,
  buildDiscoveryFastSystemPrompt,
  getDiscoveryOpening,
} from "../../src/lib/panfiloDiscovery";
import { selectBrainInstructions, type BrainInstruction } from "../../src/lib/panfiloBrain";
import {
  EMPTY_PLATFORM_FINDING,
  allowedPlatformLinks,
  keepKnownPlatformLinks,
  knownItemTitles,
  linkNamedItems,
  type PlatformFinding,
} from "../../src/lib/panfiloPlatform";
import { finalizeAssistantText, stripInternalContext } from "../../src/lib/panfiloText";
import {
  INTERVIEW_PROMPT_VERSION,
  buildInterviewDocumentPrompt,
  buildInterviewSystemPrompt,
  getInterviewOpening,
  interviewTranscript,
  type InterviewMode,
  type InterviewRole,
} from "../../src/lib/panfiloInterview";
import type { TurnHistoryMessage, TurnStartResult } from "./assistant";
import { sniffReviewMimeType, toBase64, type ReviewDocumentRow, type VisionCall } from "./documentReview";
import type { DiscoveryState, LegacyMessage } from "./journeyContext";
import { AI_SERVER_SAFETY_RULES, withServerSafetyRules } from "./safety";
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
 * from the user's Durable Object, the prompt is built here from data read as the user, and the
 * money is reserved before the model runs and settled from the provider's own token counts.
 *
 * runAssistantTurn() is the part every assistant shares:
 *   1. object: take the per-user lock, read the conversation (importing the pre-v2 history
 *      first, once)
 *   2. plan.prepare(): the assistant's own prompt, reservation and model call
 *   3. Postgres: reserve the most this turn can cost (plan first, then credits)
 *   4. stream our own small SSE protocol to the browser:
 *        {"type":"start",conversationId,userMessageId,assistantMessageId}
 *        {"type":"delta","text":…}            (one per content chunk)
 *        {"type":"done",…ids,usage}           (after settling and storing)
 *        {"type":"error","code":"empty"|"interrupted",message}
 *   5. settle, and store the question with the answer in one write; or, when there is no
 *      answer, release the lock and store nothing, so a retry never duplicates the question.
 *
 * If the browser goes away mid-answer, the model call is cancelled (nothing more is
 * generated or billed), what was produced is settled, and nothing is stored.
 *
 * The plans: discoveryPlan() (the journey's "organise my idea" chat) and interviewPlan() (the
 * interview simulation, including the turn where the candidate hands the officer a document,
 * which the server reads from private storage itself).
 */

export const TURN_LOCK_TTL_MS = 120_000;
/**
 * The most one answer may produce, hidden reasoning included. At 1536 the reasoning model spent
 * the whole budget thinking on half the turns and the visible answer was cut mid-sentence (or
 * never started); the journey model reasons briefly, and this leaves room for a long answer.
 */
export const TURN_MAX_OUTPUT_TOKENS = 4096;
const VISION_MAX_OUTPUT_TOKENS = 4096;
/** The newest messages a discovery turn reads; the model itself sees fewer (boundHistory). */
export const DISCOVERY_HISTORY_LIMIT = 200;
/**
 * And the first ones, when a long conversation pushed them out of that window: the one-time
 * understanding check happens there, and without it Panfilo would start the check again.
 */
export const DISCOVERY_HEAD_LIMIT = 20;
const INTERVIEW_HISTORY_LIMIT = 20;
/** The reservation over-estimates the prompt; the settlement estimate (when the provider sent no usage) does not. */
const RESERVE_CHARS_PER_TOKEN = 3;
const SETTLE_CHARS_PER_TOKEN = 4;
/** What an image or a short PDF adds to the prompt, for the reservation only. */
const FILE_TOKEN_ALLOWANCE = 4000;
/**
 * Only visible text is forwarded, so while GLM reasons silently the browser would see no
 * bytes and its stall timer (20 s) could fire. A comment line at most this often, sent only
 * while the provider is still producing, keeps a working answer alive and a dead one dead.
 */
const KEEPALIVE_INTERVAL_MS = 5_000;

export const MESSAGES = Object.freeze({
  unavailable: "O assistente de IA está temporariamente indisponível.",
  upstream: "O assistente de IA está temporariamente indisponível. Tenta novamente em instantes.",
  busy: "Já há uma resposta a ser escrita. Espera que termine e tenta de novo.",
  invalid: "Mensagem inválida.",
  session: "Sessão inválida ou expirada.",
  interrupted: "A resposta foi interrompida. Tenta novamente.",
  empty: "Sem resposta válida do assistente.",
  documentNotFound: "Documento não encontrado.",
  documentNoFile: "Este documento ainda não tem ficheiro. Faz o upload na aba Documentos.",
  documentTooLarge: "O ficheiro é demasiado grande para o oficial analisar (máximo 8 MB).",
  documentUnsupported: "Este tipo de ficheiro não pode ser analisado. Usa uma foto (JPG, PNG, WEBP, HEIC) ou um PDF.",
});

export type TurnAssistantId = "discovery" | "interview";

export function isTurnAssistant(value: unknown): value is TurnAssistantId {
  return value === "discovery" || value === "interview";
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
  /**
   * Events the browser must see before the first delta (the dashboard assistant's proposals
   * awaiting confirmation). Sent as they are, right after "start".
   */
  events?: ReadonlyArray<Record<string, unknown>>;
  /** Tokens already spent before the streamed answer (the tool rounds), settled with it. */
  extraUsage?: { inputTokens: number; outputTokens: number } | null;
}

export type AssistantObjectCall = (
  op: string,
  init?: { method?: "GET" | "POST"; params?: Record<string, string>; body?: unknown },
) => Promise<Response>;

export interface PreparedTurn {
  promptVersion: string;
  reservation: BeginTurnInput;
  /** Characters the model reads — the settlement estimate when the provider reports no usage. */
  promptChars: number;
  call: () => Promise<TurnModelCall>;
  /** Stored with the user's message (e.g. the document a candidate handed over). */
  attachments?: unknown[];
  /**
   * Runs once the turn is paid for and the model is about to read the prompt — e.g. recording
   * which brain instructions it carried, so a refused or failed turn is never counted.
   */
  onReserved?: () => void;
  /**
   * The answer as stored and shown, from the text the model wrote — e.g. every internal link it
   * may not keep turned back into words (panfiloPlatform.ts keepKnownPlatformLinks).
   */
  finalize?: (text: string) => string;
}

export interface TurnPlan {
  assistant: TurnAssistantId;
  /** Conversation kind in the object; every journey chat keeps one conversation of its kind. */
  kind: string;
  /** The assistant's first message when the conversation has to be created. */
  opening: string;
  historyLimit: number;
  /** Also read the conversation's first messages that fall outside `historyLimit` (see assistant.ts). */
  headLimit?: number;
  /** The pre-v2 history for the one-time import; null when it could not be read completely. */
  loadLegacy: () => Promise<LegacyMessage[] | null>;
  /** `head`: the conversation's first messages that are not in `history` (usually none). */
  prepare: (history: TurnHistoryMessage[], message: string, head: TurnHistoryMessage[]) => Promise<PreparedTurn | Response>;
}

export interface TurnDeps {
  assistant: AssistantObjectCall;
  usage: {
    begin: (input: BeginTurnInput) => Promise<BeginTurnResult>;
    settle: (input: SettleTurnInput) => Promise<SettleTurnResult>;
    release: (reservationId: string, reason: string) => Promise<ReleaseTurnResult>;
  };
  limitResponse: (limit: TurnLimit) => Response;
  error: (status: number, message: string, headers?: Record<string, string>) => Response;
  sseHeaders: Record<string, string>;
  encodeUsage: (usage: unknown) => string;
  complianceMessage: string;
  waitUntil: (promise: Promise<unknown>) => void;
}

/**
 * The text-model side every plan shares (the provider chain lives in worker/index.ts). Journey
 * chats always use the journey model: the old "fast" tier (a 3B model) answered short turns
 * and broke the conversation, so there is no tier choice here any more.
 */
export interface TextModelDeps {
  /** The model the reservation is priced for (the chain's first choice). */
  modelId: string;
  callModel: (input: { conversation: ModelMessage[]; maxTokens: number; temperature?: number }) => Promise<TurnModelCall>;
  /** The chat route's own history budget (message count, per-message and total characters). */
  boundHistory: (messages: TurnHistoryMessage[]) => TurnHistoryMessage[];
  error: (status: number, message: string) => Response;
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
 * the last usage object and finish reason seen, and calls `onActivity` for every chunk the
 * provider sends. `ended` is false when the stream broke or was cancelled; `finishReason`
 * "length" means the provider stopped because the answer ran out of room.
 */
export async function readUpstream(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  onDelta: (text: string) => Promise<void>,
  cancelled: () => boolean,
  onActivity: () => Promise<void> = async () => {},
): Promise<{ text: string; usage: ProviderUsage | null; ended: boolean; finishReason: string | null }> {
  const decoder = new TextDecoder();
  let buffer = "";
  let text = "";
  let usage: ProviderUsage | null = null;
  let finishReason: string | null = null;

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
    const reason = parsed?.choices?.[0]?.finish_reason;
    if (typeof reason === "string" && reason) finishReason = reason;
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
    return { text, usage, ended: !cancelled(), finishReason };
  } catch {
    return { text, usage, ended: false, finishReason };
  }
}

/** A one-shot answer (the vision model) in the same SSE shape a streaming provider sends. */
export function syntheticUpstream(text: string, usage: ProviderUsage | null): Response {
  const events = [`data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`];
  if (usage) {
    events.push(`data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: usage.inputTokens, completion_tokens: usage.outputTokens } })}\n\n`);
  }
  events.push("data: [DONE]\n\n");
  return new Response(events.join(""), { status: 200, headers: { "Content-Type": "text/event-stream" } });
}

/**
 * Copies the conversation the page stored before v2 into the user's object, once. False when
 * the old history could not be read completely — then nothing is marked as imported.
 */
export async function ensureLegacyImported(
  kind: string,
  loadLegacy: () => Promise<LegacyMessage[] | null>,
  assistant: AssistantObjectCall,
): Promise<boolean> {
  const messages = await loadLegacy();
  if (!messages) return false;
  try {
    const response = await assistant("/conversation/import", { method: "POST", body: { kind, messages } });
    return response.ok;
  } catch {
    return false;
  }
}

async function startInObject(deps: TurnDeps, plan: TurnPlan, turnId: string): Promise<TurnStartResult | null> {
  try {
    const response = await deps.assistant("/turn/begin", {
      method: "POST",
      body: {
        kind: plan.kind,
        turnId,
        ttlMs: TURN_LOCK_TTL_MS,
        historyLimit: plan.historyLimit,
        ...(plan.headLimit ? { headLimit: plan.headLimit } : {}),
        opening: plan.opening,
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

export async function runAssistantTurn(message: string, plan: TurnPlan, deps: TurnDeps): Promise<Response> {
  const turnId = crypto.randomUUID();

  // 1. The lock and the history (after a one-time import of the pre-v2 conversation).
  let start = await startInObject(deps, plan, turnId);
  if (start?.status === "needs_import") {
    start = (await ensureLegacyImported(plan.kind, plan.loadLegacy, deps.assistant)) ? await startInObject(deps, plan, turnId) : null;
  }
  if (!start || start.status === "needs_import") return deps.error(503, MESSAGES.unavailable);
  if (start.status === "busy") {
    return deps.error(409, MESSAGES.busy, { "Retry-After": String(Math.max(1, Math.ceil(start.retryAfterMs / 1000))) });
  }

  // The lock is held from here on: every early exit releases it.
  const releaseLock = () => deps.waitUntil(abortInObject(deps, turnId));
  const conversationId = start.conversationId;

  // 2. The assistant's own prompt, reservation and model call.
  let prepared: PreparedTurn | Response;
  try {
    prepared = await plan.prepare(start.history, message, start.head ?? []);
  } catch {
    prepared = deps.error(503, MESSAGES.unavailable);
  }
  if (prepared instanceof Response) {
    releaseLock();
    return prepared;
  }

  // 3. Reserve the most this turn can cost.
  const reservation = await deps.usage.begin(prepared.reservation);
  if (!reservation.ok) {
    releaseLock();
    return reservationError(reservation, deps);
  }
  const reservationId = reservation.reservationId;
  try {
    prepared.onReserved?.();
  } catch {
    // Bookkeeping only; it never stands between a paid turn and its answer.
  }

  // The model.
  let call: TurnModelCall;
  try {
    call = await prepared.call();
  } catch {
    call = { upstream: null, stage: "exception", modelId: prepared.reservation.modelId };
  }
  if (!call.upstream || !call.upstream.ok || !call.upstream.body) {
    if (call.upstream) await discard(call.upstream);
    console.error(JSON.stringify({ event: "ai_turn_upstream_unavailable", assistant: plan.assistant, stage: call.stage, status: call.upstream?.status ?? 0 }));
    deps.waitUntil(deps.usage.release(reservationId, "O modelo não respondeu"));
    releaseLock();
    return deps.error(502, MESSAGES.upstream);
  }
  console.log(JSON.stringify({ event: "ai_turn_served", assistant: plan.assistant, stage: call.stage }));

  // 4–5. Stream, then settle and store (or release).
  const ids = { conversationId, userMessageId: crypto.randomUUID(), assistantMessageId: crypto.randomUUID() };
  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
  const upstreamReader = call.upstream.body.getReader();
  const modelId = call.modelId;
  const { promptChars, promptVersion, attachments, finalize } = prepared;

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
    for (const event of call.events ?? []) await send(event);
    const result = await readUpstream(upstreamReader, sendDelta, () => clientGone, keepAlive);
    // What is stored and shown: no internal context the model echoed, an answer that ran out of
    // room cut back to its last complete sentence instead of ending in the middle of a word, and
    // only the links the plan allows.
    const cleaned = result.ended ? finalizeAssistantText(result.text, result.finishReason) : "";
    const finalText = cleaned && finalize ? finalize(cleaned) : cleaned;
    const answered = result.ended && finalText.length > 0;
    if (result.finishReason === "length") {
      console.warn(JSON.stringify({ event: "ai_turn_truncated", assistant: plan.assistant, model: modelId, kept: answered }));
    }
    const streamed = result.usage ?? {
      inputTokens: Math.ceil(promptChars / SETTLE_CHARS_PER_TOKEN),
      outputTokens: Math.ceil(result.text.length / SETTLE_CHARS_PER_TOKEN),
    };
    // What the tool rounds spent before the answer streamed is settled with it.
    const tokens = {
      inputTokens: streamed.inputTokens + (call.extraUsage?.inputTokens ?? 0),
      outputTokens: streamed.outputTokens + (call.extraUsage?.outputTokens ?? 0),
    };

    const settling = deps.usage.settle({
      reservationId,
      inputTokens: tokens.inputTokens,
      outputTokens: tokens.outputTokens,
      modelId,
      tokensEstimated: !result.usage,
      promptVersion,
    });
    const storing = answered
      ? deps.assistant("/turn/finish", {
          method: "POST",
          body: {
            turnId,
            conversationId,
            user: { id: ids.userMessageId, content: message, ...(attachments?.length ? { attachments } : {}) },
            assistant: {
              id: ids.assistantMessageId,
              content: finalText,
              model: modelId,
              promptVersion,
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
      // The page replaces what it painted from the deltas with this text when they differ.
      await send({ type: "done", ...ids, usage: settled.ok ? settled.usage : null, ...(finalText !== result.text ? { text: finalText } : {}) });
    } else {
      const code = result.ended ? "empty" : "interrupted";
      console.warn(JSON.stringify({ event: "ai_turn_unanswered", assistant: plan.assistant, code, clientGone }));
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

/**
 * The brain instructions a prompt will carry (the same selection the prompt builders make), so
 * the usage charts count what the model really read — and an over-budget brain is never silent.
 */
export function brainForPrompt<T extends BrainInstruction>(brain: ReadonlyArray<T>, assistant: TurnAssistantId | "dashboard"): T[] {
  const selection = selectBrainInstructions(brain);
  if (selection.omitted.length > 0) {
    console.warn(JSON.stringify({
      event: "ai_brain_over_budget",
      assistant,
      included: selection.included.length,
      omitted: selection.omitted.length,
      totalChars: selection.totalChars,
    }));
  }
  return selection.included;
}

// ---------------------------------------------------------------------------------------
// Text turns: the history cleaned and trimmed to the chat budget, then the new message.
// ---------------------------------------------------------------------------------------

/** History as the model reads it back: without internal context an older answer echoed. */
export function cleanHistory(history: TurnHistoryMessage[]): TurnHistoryMessage[] {
  return history
    .map((m) => ({ role: m.role, content: stripInternalContext(m.content) }))
    .filter((m) => m.content.length > 0);
}

function textTurn(
  d: TextModelDeps,
  input: { system: string; history: TurnHistoryMessage[]; message: string; promptVersion: string; temperature?: number },
): PreparedTurn | Response {
  const bounded = d.boundHistory([...cleanHistory(input.history), { role: "user", content: input.message }]);
  if (bounded.length === 0 || bounded[bounded.length - 1].role !== "user") return d.error(400, MESSAGES.invalid);
  const conversation: ModelMessage[] = [
    { role: "system", content: withServerSafetyRules(input.system) },
    ...bounded,
  ];
  const promptChars = conversation.reduce((sum, m) => sum + m.content.length, 0);
  return {
    promptVersion: input.promptVersion,
    reservation: {
      feature: "glm_chat",
      modelId: d.modelId,
      estimatedInputTokens: Math.ceil(promptChars / RESERVE_CHARS_PER_TOKEN),
      maxOutputTokens: TURN_MAX_OUTPUT_TOKENS,
    },
    promptChars,
    call: () => d.callModel({ conversation, maxTokens: TURN_MAX_OUTPUT_TOKENS, temperature: input.temperature }),
  };
}

// ---------------------------------------------------------------------------------------
// Discovery: "Organizar a minha ideia com o Panfilo.ai".
// ---------------------------------------------------------------------------------------

/**
 * The platform for what the user said: `userMessages` are their own messages, oldest first, the
 * one being answered last (worker/ai/platformContext.ts). Never fails: no items is an answer.
 */
export type FindPlatform = (userMessages: string[]) => Promise<PlatformFinding>;

/** The user's own messages of a conversation, oldest first, then the one being answered. */
export function userMessagesOf(history: readonly TurnHistoryMessage[], message: string): string[] {
  return [...history.filter((m) => m.role === "user").map((m) => m.content), message];
}

/**
 * Keeps only the platform links this answer may carry: sections, the items it was given, and items
 * already linked earlier — and drops a listed item that does not exist (keepKnownPlatformLinks).
 */
function platformLinkCheck(finding: PlatformFinding, history: readonly TurnHistoryMessage[]): (text: string) => string {
  const earlier = history.filter((m) => m.role === "assistant").map((m) => m.content);
  const allowed = allowedPlatformLinks(finding.items, earlier);
  const titles = knownItemTitles(finding.items, earlier);
  return (text) => {
    const kept = keepKnownPlatformLinks(text, allowed, titles);
    if (kept !== text) {
      console.warn(JSON.stringify({
        event: "ai_turn_unknown_link_removed",
        linesDropped: text.split("\n").length - kept.split("\n").length,
      }));
    }
    // What exists and was only written as words (a group, a specialist) opens on a tap.
    return linkNamedItems(kept, finding.items, earlier);
  };
}

export interface DiscoveryPlanDeps extends TextModelDeps {
  loadState: () => Promise<DiscoveryState | null>;
  findPlatform: FindPlatform;
  loadLegacy: () => Promise<LegacyMessage[] | null>;
  /** Records the instructions the prompt carried (feature "discovery_chat"). */
  logBrainUsage: (included: ReadonlyArray<BrainInstruction>) => Promise<void>;
  waitUntil: (promise: Promise<unknown>) => void;
}

/** `now`: the user's date and time as the prompt shows it (formatPromptNow in panfiloText.ts). */
export function discoveryPlan(input: { language: string; now: string }, d: DiscoveryPlanDeps): TurnPlan {
  // Started now, in parallel with the object's lock and history.
  const statePromise = d.loadState().catch(() => null);
  return {
    assistant: "discovery",
    kind: "discovery",
    opening: getDiscoveryOpening(input.language),
    historyLimit: DISCOVERY_HISTORY_LIMIT,
    headLimit: DISCOVERY_HEAD_LIMIT,
    loadLegacy: d.loadLegacy,
    prepare: async (history, message, head) => {
      // What the platform has for what the user said is looked up from their own messages —
      // never from the profile — while the profile, documents and brain finish loading.
      const [state, platform] = await Promise.all([
        statePromise,
        d.findPlatform(userMessagesOf([...head, ...history], message)).catch(() => EMPTY_PLATFORM_FINDING),
      ]);
      if (!state) return d.error(503, MESSAGES.unavailable);
      // The state lines (understanding check) read the opening too; the model gets the newest messages.
      const conversation: TurnHistoryMessage[] = [...head, ...history, { role: "user", content: message }];
      const brain = brainForPrompt(state.brain, "discovery");
      const system = buildDiscoveryFastSystemPrompt({
        language: input.language,
        conversation,
        profile: state.profile,
        documents: state.documents,
        platform,
        brain,
        now: input.now,
      });
      const turn = textTurn(d, { system, history, message, promptVersion: DISCOVERY_PROMPT_VERSION });
      if (turn instanceof Response) return turn;
      return {
        ...turn,
        onReserved: () => d.waitUntil(d.logBrainUsage(brain)),
        finalize: platformLinkCheck(platform, [...head, ...history]),
      };
    },
  };
}

// ---------------------------------------------------------------------------------------
// Interview simulation: officer / specialist personas, and the document hand-over turn.
// ---------------------------------------------------------------------------------------

export interface InterviewPlanDeps extends TextModelDeps {
  userId: string;
  loadProfile: () => Promise<Record<string, unknown> | null>;
  loadBrain: () => Promise<BrainInstruction[] | null>;
  /** Records the instructions the prompt carried (feature "interview_chat"). */
  logBrainUsage: (included: ReadonlyArray<BrainInstruction>) => Promise<void>;
  waitUntil: (promise: Promise<unknown>) => void;
  loadLegacy: () => Promise<LegacyMessage[] | null>;
  loadDocument: (documentId: string) => Promise<ReviewDocumentRow | null | "error">;
  readFile: (key: string) => Promise<Uint8Array | null | "too_large">;
  visionModelId: string;
  callVision: (body: unknown) => Promise<VisionCall>;
  /** Only the questions mode looks anything up: the officer of the simulation recommends nothing. */
  findPlatform: FindPlatform;
}

export function interviewPlan(
  input: { language: string; now: string; role: InterviewRole; mode: InterviewMode; documentId: string | null },
  d: InterviewPlanDeps,
): TurnPlan {
  const profilePromise = d.loadProfile().catch(() => null);
  const brainPromise = d.loadBrain().catch(() => null);
  return {
    assistant: "interview",
    kind: "interview",
    opening: getInterviewOpening(input.role, input.mode, input.language),
    historyLimit: INTERVIEW_HISTORY_LIMIT,
    loadLegacy: d.loadLegacy,
    prepare: async (history, message) => {
      const doubts = input.mode === "doubts" && !input.documentId;
      const [profile, allBrain, platform] = await Promise.all([
        profilePromise,
        brainPromise,
        doubts ? d.findPlatform(userMessagesOf(history, message)).catch(() => EMPTY_PLATFORM_FINDING) : Promise.resolve(EMPTY_PLATFORM_FINDING),
      ]);
      if (!profile || !allBrain) return d.error(503, MESSAGES.unavailable);
      const brain = brainForPrompt(allBrain, "interview");
      const system = buildInterviewSystemPrompt(input.mode, input.role, input.language, profile, brain, input.now, doubts ? platform : undefined);
      const onReserved = () => d.waitUntil(d.logBrainUsage(brain));
      // Every answer, the officer's too, keeps only links that exist.
      const finalize = platformLinkCheck(platform, history);
      if (!input.documentId) {
        const turn = textTurn(d, { system, history, message, promptVersion: INTERVIEW_PROMPT_VERSION, temperature: 0.5 });
        return turn instanceof Response ? turn : { ...turn, onReserved, finalize };
      }

      // The candidate hands over a document: the server reads the file itself.
      const document = await d.loadDocument(input.documentId);
      if (document === "error") return d.error(503, MESSAGES.unavailable);
      if (!document) return d.error(404, MESSAGES.documentNotFound);
      if (!document.storage_key) return d.error(409, MESSAGES.documentNoFile);
      if (!document.storage_key.startsWith(`private/journey/${d.userId}/`)) {
        console.error(JSON.stringify({ event: "ai_turn_foreign_document_key" }));
        return d.error(404, MESSAGES.documentNotFound);
      }
      const file = await d.readFile(document.storage_key);
      if (file === "too_large") return d.error(413, MESSAGES.documentTooLarge);
      if (!file) return d.error(409, MESSAGES.documentNoFile);
      const mimeType = sniffReviewMimeType(file);
      if (!mimeType) return d.error(415, MESSAGES.documentUnsupported);

      const prompt = buildInterviewDocumentPrompt({
        system,
        transcript: interviewTranscript([...cleanHistory(history), { role: "user", content: message }]),
        documentTitle: document.title,
      });
      const promptChars = prompt.length + AI_SERVER_SAFETY_RULES.length;
      const data = toBase64(file);
      return {
        promptVersion: INTERVIEW_PROMPT_VERSION,
        reservation: {
          feature: "gemini_vision",
          modelId: d.visionModelId,
          estimatedInputTokens: Math.ceil(promptChars / RESERVE_CHARS_PER_TOKEN) + FILE_TOKEN_ALLOWANCE,
          maxOutputTokens: VISION_MAX_OUTPUT_TOKENS,
        },
        promptChars,
        attachments: [{ documentId: document.id, title: document.title }],
        onReserved,
        finalize,
        call: async () => {
          const vision = await d.callVision({
            systemInstruction: { parts: [{ text: AI_SERVER_SAFETY_RULES }] },
            contents: [{ role: "user", parts: [{ text: prompt }, { inlineData: { mimeType, data } }] }],
            generationConfig: { maxOutputTokens: VISION_MAX_OUTPUT_TOKENS },
          });
          if (!vision.ok) return { upstream: null, stage: "vision", modelId: d.visionModelId };
          return { upstream: syntheticUpstream(vision.text, vision.usage), stage: "vision", modelId: d.visionModelId };
        },
      };
    },
  };
}
